"""Headless ComfyUI API client (zero ComfyUI UI exposed; pre-configured 8GB VRAM API workflows)."""

from __future__ import annotations

import asyncio
import copy
import io
import json
import secrets
import uuid
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageDraw, ImageFilter

from app.models.listing import StudioWorkflowMode

WORKFLOWS_DIR = Path(__file__).resolve().parent.parent / "workflows"

WORKFLOW_FILES: dict[StudioWorkflowMode, str] = {
    "amazon_white_hero": "amazon_white_hero.api.json",
    "ad_style_transfer": "ad_style_transfer.api.json",
    "lifestyle_studio": "lifestyle_studio.api.json",
}

DEFAULT_CHECKPOINT = "RealVisXL_V5.0_Lightning_fp16.safetensors"


def load_workflow_template(mode: StudioWorkflowMode) -> tuple[str, dict[str, Any]]:
    filename = WORKFLOW_FILES[mode]
    path = WORKFLOWS_DIR / filename
    with path.open("r", encoding="utf-8") as fh:
        return filename, json.load(fh)


def inject_workflow_parameters(
    template: dict[str, Any],
    *,
    product_image_name: str,
    style_image_name: str | None = None,
    checkpoint_name: str = DEFAULT_CHECKPOINT,
    positive_prompt: str = "",
    negative_prompt: str = (
        "extra objects, duplicate product, second item, pair, additional shoes, extra bottles, "
        "clutter, props behind subject, text, typography, watermark, logo overlay, "
        "deformed, floating, unrealistic shadow, blurry, low quality, cartoon, CGI plastic"
    ),
    seed: int | None = None,
    width: int = 1024,
    height: int = 1024,
) -> dict[str, Any]:
    """Deep-copy a ComfyUI API graph, strip _meta, and substitute placeholders safely."""
    graph = {k: copy.deepcopy(v) for k, v in template.items() if not k.startswith("_")}
    resolved_seed = seed if seed is not None else secrets.randbelow(2**31 - 1)
    replacements: dict[str, Any] = {
        "__CHECKPOINT__": checkpoint_name,
        "__PRODUCT_IMAGE__": product_image_name,
        "__STYLE_REFERENCE__": style_image_name or product_image_name,
        "__POSITIVE_PROMPT__": positive_prompt,
        "__NEGATIVE_PROMPT__": negative_prompt,
        "__SEED__": resolved_seed,
        "__WIDTH__": width,
        "__HEIGHT__": height,
    }

    for node in graph.values():
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs")
        if not isinstance(inputs, dict):
            continue
        for key, val in list(inputs.items()):
            if isinstance(val, str) and val in replacements:
                inputs[key] = replacements[val]
    return graph


def _trim_alpha_cutout(rgba_bytes: bytes) -> Image.Image:
    """Trim transparent margins from an RGBA cutout PNG safely."""
    im = Image.open(io.BytesIO(rgba_bytes)).convert("RGBA")
    alpha = im.getchannel("A")
    # Threshold faint dust pixels (<18/255) before computing tight bbox
    clean_mask = alpha.point(lambda p: 255 if p >= 18 else 0)
    bbox = clean_mask.getbbox()
    if bbox:
        im = im.crop(bbox)
    return im


def _compose_amazon_white_hero(cutout_rgba: Image.Image) -> bytes:
    """Compose neural cutout onto pure #FFFFFF 1200x1200 canvas at ~85% fill with soft contact shadow."""
    size = 1200
    canvas = Image.new("RGBA", (size, size), (255, 255, 255, 255))

    target_max = int(size * 0.845)
    scale = target_max / max(1, max(cutout_rgba.width, cutout_rgba.height))
    new_w = max(1, round(cutout_rgba.width * scale))
    new_h = max(1, round(cutout_rgba.height * scale))
    prod = cutout_rgba.resize((new_w, new_h), Image.Resampling.LANCZOS)

    x = (size - new_w) // 2
    y = (size - new_h) // 2

    # Soft grounded elliptical contact shadow directly beneath the product bottom edge
    shadow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(shadow_layer)
    sh_w = int(new_w * 0.82)
    sh_h = max(16, int(new_h * 0.065))
    sh_x0 = (size - sh_w) // 2
    sh_y0 = min(size - sh_h - 12, y + new_h - sh_h // 2)
    draw.ellipse([sh_x0, sh_y0, sh_x0 + sh_w, sh_y0 + sh_h], fill=(24, 22, 20, 38))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=14))

    canvas = Image.alpha_composite(canvas, shadow_layer)
    canvas.alpha_composite(prod, dest=(x, y))

    buf = io.BytesIO()
    canvas.convert("RGB").save(buf, format="WEBP", quality=93, method=6)
    return buf.getvalue()


def _stage_editorial_rgba_canvas(
    cutout_rgba: Image.Image,
    width: int,
    height: int,
    *,
    aspect_ratio: str,
) -> bytes:
    """Place the neural cutout at balanced editorial proportions with alpha=0 studio background."""
    # Neutral warm-stone RGB under alpha=0 avoids harsh black/white boundary bleeding in VAE
    staged = Image.new("RGBA", (width, height), (168, 160, 150, 0))

    max_w = int(width * (0.64 if aspect_ratio == "1:1" else 0.68))
    max_h = int(height * (0.54 if aspect_ratio == "1:1" else 0.48))
    scale = min(max_w / max(1, cutout_rgba.width), max_h / max(1, cutout_rgba.height))
    new_w = max(1, round(cutout_rgba.width * scale))
    new_h = max(1, round(cutout_rgba.height * scale))
    prod = cutout_rgba.resize((new_w, new_h), Image.Resampling.LANCZOS)

    x = (width - new_w) // 2
    # Slightly lower-center so a stone plinth/pedestal sits naturally under the product
    anchor_bottom = int(height * (0.77 if aspect_ratio == "1:1" else 0.74 if aspect_ratio == "4:5" else 0.70))
    y = max(int(height * 0.14), anchor_bottom - new_h)

    staged.paste(prod, (x, y), prod)

    buf = io.BytesIO()
    staged.save(buf, format="PNG")
    return buf.getvalue()


class ComfyUIHeadlessClient:
    """Async HTTP client talking exclusively to ComfyUI's headless REST endpoints."""

    def __init__(
        self,
        base_url: str,
        timeout_seconds: int = 180,
        preferred_checkpoint: str = DEFAULT_CHECKPOINT,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds
        self.preferred_checkpoint = preferred_checkpoint

    async def is_available(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=2.0) as client:
                resp = await client.get(f"{self.base_url}/system_stats")
                return resp.status_code == 200
        except (httpx.HTTPError, OSError):
            return False

    async def get_capabilities(self) -> dict[str, Any]:
        """Inspect online status, GPU name, available checkpoints, and RMBG node availability."""
        try:
            async with httpx.AsyncClient(timeout=2.5) as client:
                stats_resp = await client.get(f"{self.base_url}/system_stats")
                if stats_resp.status_code != 200:
                    return {"online": False, "checkpoints": [], "active_checkpoint": None, "has_rmbg": False}

                stats = stats_resp.json()
                devices = stats.get("devices") or []
                gpu_name = devices[0].get("name", "GPU") if devices else "CPU"

                ckpts: list[str] = []
                ckpt_resp = await client.get(f"{self.base_url}/object_info/CheckpointLoaderSimple")
                if ckpt_resp.status_code == 200:
                    info = ckpt_resp.json()
                    raw_ckpts = (
                        info.get("CheckpointLoaderSimple", {})
                        .get("input", {})
                        .get("required", {})
                        .get("ckpt_name", [[]])[0]
                    )
                    if isinstance(raw_ckpts, list):
                        ckpts = [str(c) for c in raw_ckpts]

                rmbg_resp = await client.get(f"{self.base_url}/object_info/RMBG")
                has_rmbg = rmbg_resp.status_code == 200 and "RMBG" in (rmbg_resp.json() or {})

                active_ckpt = (
                    self.preferred_checkpoint
                    if self.preferred_checkpoint in ckpts
                    else (ckpts[0] if ckpts else None)
                )
                return {
                    "online": True,
                    "gpu_name": gpu_name,
                    "checkpoints": ckpts,
                    "active_checkpoint": active_ckpt,
                    "has_rmbg": has_rmbg,
                }
        except (httpx.HTTPError, OSError, ValueError):
            return {"online": False, "checkpoints": [], "active_checkpoint": None, "has_rmbg": False}

    async def upload_image(self, image_bytes: bytes, filename: str, mime_type: str) -> str:
        async with httpx.AsyncClient(timeout=30.0) as client:
            files = {"image": (filename, image_bytes, mime_type)}
            resp = await client.post(
                f"{self.base_url}/upload/image",
                files=files,
                data={"overwrite": "true"},
            )
            resp.raise_for_status()
            payload = resp.json()
            return str(payload.get("name") or filename)

    async def _execute_graph(self, prompt_graph: dict[str, Any], label: str) -> bytes:
        client_id = f"socialscope-{uuid.uuid4().hex[:10]}"
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            queue_resp = await client.post(
                f"{self.base_url}/prompt",
                json={"prompt": prompt_graph, "client_id": client_id},
            )
            if queue_resp.status_code >= 400:
                raise RuntimeError(f"ComfyUI rejected '{label}': {queue_resp.text[:300]}")
            prompt_id = queue_resp.json()["prompt_id"]

            deadline = asyncio.get_running_loop().time() + self.timeout_seconds
            output_file: dict[str, str] | None = None
            while asyncio.get_running_loop().time() < deadline:
                hist_resp = await client.get(f"{self.base_url}/history/{prompt_id}")
                hist_resp.raise_for_status()
                hist = hist_resp.json()
                if prompt_id in hist:
                    entry = hist[prompt_id]
                    status_info = entry.get("status") or {}
                    if status_info.get("status_str") == "error":
                        raise RuntimeError(f"ComfyUI execution error in '{label}': {status_info}")
                    outputs = entry.get("outputs", {})
                    for node_out in outputs.values():
                        images = node_out.get("images") or []
                        if images:
                            output_file = images[0]
                            break
                    if output_file:
                        break
                await asyncio.sleep(0.8)

            if not output_file:
                raise TimeoutError(f"ComfyUI workflow '{label}' timed out after {self.timeout_seconds}s.")

            view_resp = await client.get(
                f"{self.base_url}/view",
                params={
                    "filename": output_file["filename"],
                    "subfolder": output_file.get("subfolder", ""),
                    "type": output_file.get("type", "output"),
                },
            )
            view_resp.raise_for_status()
            return view_resp.content

    async def run_workflow(
        self,
        *,
        mode: StudioWorkflowMode,
        product_bytes: bytes,
        product_mime: str,
        positive_prompt: str,
        style_bytes: bytes | None = None,
        style_mime: str | None = None,
        aspect_ratio: str = "1:1",
    ) -> tuple[bytes, str]:
        caps = await self.get_capabilities()
        if not caps["online"]:
            raise RuntimeError("Headless ComfyUI worker is offline.")

        width, height = {
            "1:1": (1024, 1024),
            "4:5": (896, 1120),
            "9:16": (768, 1344),
        }.get(aspect_ratio, (1024, 1024))

        run_id = uuid.uuid4().hex[:10]
        prod_ext = product_mime.split("/")[-1].replace("jpeg", "jpg")
        prod_name = await self.upload_image(product_bytes, f"ss_prod_{run_id}.{prod_ext}", product_mime)

        # Stage 1: Neural RMBG-2.0 cutout (100% product geometry preservation)
        if not caps["has_rmbg"]:
            raise RuntimeError("ComfyUI-RMBG custom node is not loaded in ComfyUI.")
        cutout_tpl_name, cutout_tpl = load_workflow_template("amazon_white_hero")
        cutout_graph = inject_workflow_parameters(cutout_tpl, product_image_name=prod_name)
        cutout_png_bytes = await self._execute_graph(cutout_graph, cutout_tpl_name)
        cutout_rgba = _trim_alpha_cutout(cutout_png_bytes)

        if mode == "amazon_white_hero":
            hero_webp = _compose_amazon_white_hero(cutout_rgba)
            return hero_webp, cutout_tpl_name

        # Stage 2: Frame cutout onto editorial canvas and run product-locked SDXL Lightning inpainting
        active_ckpt = caps.get("active_checkpoint")
        if not active_ckpt:
            raise RuntimeError(
                f"No SDXL checkpoint installed in ComfyUI/models/checkpoints (expected {self.preferred_checkpoint})."
            )

        staged_rgba_bytes = _stage_editorial_rgba_canvas(
            cutout_rgba, width, height, aspect_ratio=aspect_ratio
        )
        staged_name = await self.upload_image(staged_rgba_bytes, f"ss_staged_{run_id}.png", "image/png")

        template_name, template = load_workflow_template(mode)
        scene_graph = inject_workflow_parameters(
            template,
            product_image_name=staged_name,
            checkpoint_name=active_ckpt,
            positive_prompt=positive_prompt,
            width=width,
            height=height,
        )
        raw_out = await self._execute_graph(scene_graph, template_name)
        with Image.open(io.BytesIO(raw_out)) as im:
            buf = io.BytesIO()
            im.convert("RGB").save(buf, format="WEBP", quality=92, method=6)
            return buf.getvalue(), template_name
