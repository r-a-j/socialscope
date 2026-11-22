"""Headless ComfyUI API client (zero ComfyUI UI exposed; pre-configured 8GB VRAM API workflows)."""

from __future__ import annotations

import asyncio
import contextlib
import copy
import io
import json
import secrets
import uuid
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageStat

from app.models.listing import StudioQualityMode, StudioWorkflowMode
from app.services.image_preprocess import preprocess_for_studio

ProgressCallback = Callable[[dict[str, Any]], Awaitable[None]]

WORKFLOWS_DIR = Path(__file__).resolve().parent.parent / "workflows"

WORKFLOW_FILES: dict[StudioWorkflowMode, str] = {
    "amazon_white_hero": "amazon_white_hero.api.json",
    "ad_style_transfer": "ad_style_transfer.api.json",
    "lifestyle_studio": "lifestyle_studio.api.json",
}

KONTEXT_WORKFLOW_FILE = "flux_kontext_studio.api.json"
DEFAULT_CHECKPOINT = "RealVisXL_V5.0_Lightning_fp16.safetensors"


def load_workflow_template(mode: StudioWorkflowMode) -> tuple[str, dict[str, Any]]:
    filename = WORKFLOW_FILES[mode]
    path = WORKFLOWS_DIR / filename
    with path.open("r", encoding="utf-8") as fh:
        return filename, json.load(fh)


def load_named_workflow(filename: str) -> tuple[str, dict[str, Any]]:
    path = WORKFLOWS_DIR / filename
    with path.open("r", encoding="utf-8") as fh:
        return filename, json.load(fh)


def inject_workflow_parameters(
    template: dict[str, Any],
    *,
    product_image_name: str,
    style_image_name: str | None = None,
    checkpoint_name: str = DEFAULT_CHECKPOINT,
    kontext_unet: str = "flux1-kontext-dev-Q4_K_S.gguf",
    t5_clip: str = "t5-v1_1-xxl-encoder-Q4_K_M.gguf",
    clip_l: str = "clip_l.safetensors",
    flux_vae: str = "ae.safetensors",
    turbo_lora: str = "FLUX.1-Turbo-Alpha.safetensors",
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
        "__KONTEXT_UNET__": kontext_unet,
        "__T5_CLIP__": t5_clip,
        "__CLIP_L__": clip_l,
        "__FLUX_VAE__": flux_vae,
        "__TURBO_LORA__": turbo_lora,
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
) -> tuple[bytes, Image.Image, tuple[int, int]]:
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
    return buf.getvalue(), prod, (x, y)


def _harmonize_and_ground_product(
    scene_bytes: bytes,
    prod_rgba: Image.Image,
    placement: tuple[int, int],
) -> bytes:
    """Apply realistic contour contact shadow + subtle scene ambient light harmony onto final render."""
    scene = Image.open(io.BytesIO(scene_bytes)).convert("RGBA")
    w, h = scene.size
    px, py = placement
    pw, ph = prod_rgba.size

    # 1. Sample average scene lighting color (clamped gentle so white products stay clean)
    sample = scene.convert("RGB").resize((32, 32), Image.Resampling.BILINEAR)
    mean_r, mean_g, mean_b = ImageStat.Stat(sample).mean
    tint_rgb = (
        max(185, min(255, round(mean_r * 0.6 + 102))),
        max(185, min(255, round(mean_g * 0.6 + 102))),
        max(185, min(255, round(mean_b * 0.6 + 102))),
    )
    shadow_rgb = (
        max(8, min(32, round(mean_r * 0.14))),
        max(7, min(28, round(mean_g * 0.13))),
        max(6, min(26, round(mean_b * 0.12))),
    )

    # 2. Gentle ambient tint (11%) + subtle underside contact darkening (bottom 6% of product)
    prod_rgb = prod_rgba.convert("RGB")
    prod_alpha = prod_rgba.getchannel("A")
    tint_img = Image.new("RGB", (pw, ph), tint_rgb)
    tinted = ImageChops.multiply(prod_rgb, tint_img)
    harmonized_rgb = Image.blend(prod_rgb, tinted, alpha=0.14)

    # Subtle bottom contact occlusion gradient on the lowest 6% of the product
    occ_strip_h = max(4, round(ph * 0.06))
    occ_mask = Image.new("L", (pw, ph), 255)
    occ_draw = ImageDraw.Draw(occ_mask)
    for dy in range(occ_strip_h):
        ratio = dy / max(1, occ_strip_h - 1)
        val = round(255 - ratio * 26)  # ~10% natural darkening right along sole contact edge
        occ_draw.line([(0, ph - occ_strip_h + dy), (pw, ph - occ_strip_h + dy)], fill=val)
    harmonized_rgb = ImageChops.multiply(harmonized_rgb, occ_mask.convert("RGB"))

    # Anti-alias outer edge gently so cutout integrates seamlessly into scene lighting
    soft_alpha = prod_alpha.filter(ImageFilter.GaussianBlur(radius=0.6))
    final_prod = Image.merge("RGBA", (*harmonized_rgb.split(), soft_alpha))

    # 3. Contour-matched two-layer contact shadow directly under product base
    base_slice_h = max(8, round(ph * 0.22))
    base_alpha = prod_alpha.crop((0, ph - base_slice_h, pw, ph))
    tight_h = max(6, round(base_slice_h * 0.22))
    soft_h = max(12, round(base_slice_h * 0.42))

    # Tight dark ambient-occlusion contact crease
    tight_mask = base_alpha.resize((pw, tight_h), Image.Resampling.BILINEAR)
    tight_mask = tight_mask.point(lambda p: min(255, round(p * 0.56)))
    tight_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    tight_fill = Image.new("RGBA", (pw, tight_h), (*shadow_rgb, 255))
    tight_fill.putalpha(tight_mask)
    tight_y = min(h - tight_h - 1, py + ph - round(tight_h * 0.45))
    tight_layer.alpha_composite(tight_fill, dest=(px + 1, tight_y))
    tight_layer = tight_layer.filter(ImageFilter.GaussianBlur(radius=4.5))

    # Broad soft directional shadow on plinth
    soft_w = round(pw * 1.04)
    soft_mask = base_alpha.resize((soft_w, soft_h), Image.Resampling.BILINEAR)
    soft_mask = soft_mask.point(lambda p: min(255, round(p * 0.28)))
    soft_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    soft_fill = Image.new("RGBA", (soft_w, soft_h), (*shadow_rgb, 255))
    soft_fill.putalpha(soft_mask)
    soft_x = max(0, min(w - soft_w, px + 8))
    soft_y = min(h - soft_h - 1, py + ph - round(soft_h * 0.25))
    soft_layer.alpha_composite(soft_fill, dest=(soft_x, soft_y))
    soft_layer = soft_layer.filter(ImageFilter.GaussianBlur(radius=18))

    # 4. Composite grounded shadows under the harmonized high-res product
    composed = Image.alpha_composite(scene, soft_layer)
    composed = Image.alpha_composite(composed, tight_layer)
    composed.alpha_composite(final_prod, dest=(px, py))

    buf = io.BytesIO()
    composed.convert("RGB").save(buf, format="WEBP", quality=93, method=6)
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
        """Inspect online status, GPU name, FLUX.1-Kontext GGUF readiness, SDXL checkpoints, and RMBG."""
        empty = {
            "online": False,
            "checkpoints": [],
            "active_checkpoint": None,
            "has_rmbg": False,
            "kontext_ready": False,
            "kontext_unet": None,
            "t5_clip": None,
            "clip_l": None,
            "flux_vae": None,
            "turbo_lora": None,
        }
        try:
            async with httpx.AsyncClient(timeout=2.5) as client:
                stats_resp = await client.get(f"{self.base_url}/system_stats")
                if stats_resp.status_code != 200:
                    return empty

                stats = stats_resp.json()
                devices = stats.get("devices") or []
                gpu_name = devices[0].get("name", "GPU") if devices else "CPU"

                async def _options(node: str, field: str) -> list[str]:
                    r = await client.get(f"{self.base_url}/object_info/{node}")
                    if r.status_code != 200:
                        return []
                    raw = r.json().get(node, {}).get("input", {}).get("required", {}).get(field, [[]])[0]
                    return [str(x) for x in raw] if isinstance(raw, list) else []

                ckpts, unets, clips, vaes, loras = await asyncio.gather(
                    _options("CheckpointLoaderSimple", "ckpt_name"),
                    _options("UnetLoaderGGUF", "unet_name"),
                    _options("DualCLIPLoader", "clip_name1"),
                    _options("VAELoader", "vae_name"),
                    _options("LoraLoaderModelOnly", "lora_name"),
                )

                rmbg_resp = await client.get(f"{self.base_url}/object_info/RMBG")
                has_rmbg = rmbg_resp.status_code == 200 and "RMBG" in (rmbg_resp.json() or {})

                kontext_unet = next((u for u in unets if "kontext" in u.lower()), None)
                t5_clip = next((c for c in clips if "t5" in c.lower()), None)
                clip_l = next((c for c in clips if "clip_l" in c.lower()), None)
                flux_vae = next((v for v in vaes if v.lower() in ("ae.safetensors", "flux_vae.safetensors") or "ae." in v.lower()), None)
                turbo_lora = next((lo for lo in loras if "turbo" in lo.lower() or "hyper-flux" in lo.lower()), None)
                kontext_ready = bool(kontext_unet and t5_clip and clip_l and flux_vae)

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
                    "kontext_ready": kontext_ready,
                    "kontext_unet": kontext_unet,
                    "t5_clip": t5_clip,
                    "clip_l": clip_l,
                    "flux_vae": flux_vae,
                    "turbo_lora": turbo_lora,
                }
        except (httpx.HTTPError, OSError, ValueError):
            return empty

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

    async def _emit(
        self,
        cb: ProgressCallback | None,
        *,
        stage: str,
        percent: int,
        label: str,
        detail: str = "",
        step: int | None = None,
        total_steps: int | None = None,
    ) -> None:
        if cb is None:
            return
        payload: dict[str, Any] = {
            "stage": stage,
            "percent": max(0, min(100, percent)),
            "label": label,
            "detail": detail,
            "engine": "comfyui",
        }
        if step is not None and total_steps is not None:
            payload["step"] = step
            payload["total_steps"] = total_steps
        await cb(payload)

    def _ws_url(self, client_id: str) -> str:
        ws_base = self.base_url.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
        return f"{ws_base}/ws?clientId={client_id}"

    async def _execute_graph(
        self,
        prompt_graph: dict[str, Any],
        label: str,
        *,
        progress_cb: ProgressCallback | None = None,
        progress_range: tuple[int, int] = (20, 88),
        node_labels: dict[str, tuple[str, str, int]] | None = None,
        model_label: str | None = None,
    ) -> bytes:
        client_id = f"socialscope-{uuid.uuid4().hex[:10]}"
        p_start, p_end = progress_range
        active_model_label = model_label or self.preferred_checkpoint

        async def _ws_listener(
            prompt_id_holder: list[str],
            connected_event: asyncio.Event,
            stop_event: asyncio.Event,
        ) -> None:
            if progress_cb is None:
                connected_event.set()
                return
            try:
                import websockets
            except ImportError:
                connected_event.set()
                return
            try:
                async with websockets.connect(self._ws_url(client_id), open_timeout=3) as ws:
                    connected_event.set()
                    while not stop_event.is_set():
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=0.6)
                        except TimeoutError:
                            continue
                        if not isinstance(raw, str):
                            continue
                        msg = json.loads(raw)
                        mtype = msg.get("type")
                        data = msg.get("data") or {}
                        target_id = prompt_id_holder[0] if prompt_id_holder else ""
                        if target_id and data.get("prompt_id") and data.get("prompt_id") != target_id:
                            continue
                        if mtype == "executing":
                            node_id = str(data.get("node") or "")
                            if not node_id and target_id:
                                return
                            if node_labels and node_id in node_labels:
                                stage_name, stage_label, node_pct = node_labels[node_id]
                                await self._emit(
                                    progress_cb,
                                    stage=stage_name,
                                    percent=node_pct,
                                    label=stage_label,
                                    detail=f"ComfyUI node #{node_id} on GPU",
                                )
                        elif mtype == "progress":
                            val = int(data.get("value") or 0)
                            mx = max(1, int(data.get("max") or 1))
                            pct = p_start + round((val / mx) * max(1, p_end - p_start))
                            await self._emit(
                                progress_cb,
                                stage="sampling",
                                percent=pct,
                                label=f"Rendering studio lighting & scene (Step {val}/{mx})",
                                detail=f"{active_model_label} on local RTX GPU",
                                step=val,
                                total_steps=mx,
                            )
            except Exception as exc:  # noqa: BLE001
                _ = exc
                connected_event.set()
                return

        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            stop_event = asyncio.Event()
            connected_event = asyncio.Event()
            prompt_id_holder: list[str] = []
            ws_task: asyncio.Task[None] | None = None
            if progress_cb is not None:
                ws_task = asyncio.create_task(_ws_listener(prompt_id_holder, connected_event, stop_event))
                try:
                    await asyncio.wait_for(connected_event.wait(), timeout=2.0)
                except TimeoutError:
                    pass

            try:
                queue_resp = await client.post(
                    f"{self.base_url}/prompt",
                    json={"prompt": prompt_graph, "client_id": client_id},
                )
                if queue_resp.status_code >= 400:
                    raise RuntimeError(f"ComfyUI rejected '{label}': {queue_resp.text[:300]}")
                prompt_id = queue_resp.json()["prompt_id"]
                prompt_id_holder.append(prompt_id)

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
                    await asyncio.sleep(0.4)
            finally:
                stop_event.set()
                if ws_task is not None:
                    ws_task.cancel()
                    with contextlib.suppress(asyncio.CancelledError, Exception):
                        await ws_task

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
        quality: StudioQualityMode = "pristine",
        progress_cb: ProgressCallback | None = None,
    ) -> tuple[bytes, str]:
        caps = await self.get_capabilities()
        if not caps["online"]:
            raise RuntimeError("Headless ComfyUI worker is offline.")

        gpu_short = str(caps.get("gpu_name") or "Local GPU").split(":")[1].strip() if ":" in str(caps.get("gpu_name") or "") else str(caps.get("gpu_name") or "Local GPU")
        width, height = {
            "1:1": (1024, 1024),
            "4:5": (896, 1152),
            "9:16": (768, 1344),
        }.get(aspect_ratio, (1024, 1024))

        run_id = uuid.uuid4().hex[:10]

        # Preferred 3D Multimodal Path: FLUX.1-Kontext-dev GGUF (true relighting, zero sticker cutouts!)
        if caps.get("kontext_ready"):
            await self._emit(
                progress_cb,
                stage="cutout",
                percent=16,
                label="Pre-processing clarity & orientation",
                detail="EXIF fix, Lanczos normalize & subtle decal sharpening",
            )
            prepped_bytes, prepped_mime = preprocess_for_studio(
                product_bytes,
                aspect_ratio=aspect_ratio,
                pad_to_aspect=False,
            )
            kontext_prod_name = await self.upload_image(
                prepped_bytes, f"ss_kontext_{run_id}.png", prepped_mime
            )

            tpl_name, tpl = load_named_workflow(KONTEXT_WORKFLOW_FILE)
            kontext_graph = inject_workflow_parameters(
                tpl,
                product_image_name=kontext_prod_name,
                kontext_unet=str(caps["kontext_unet"]),
                t5_clip=str(caps["t5_clip"]),
                clip_l=str(caps["clip_l"]),
                flux_vae=str(caps["flux_vae"]),
                turbo_lora=str(caps.get("turbo_lora") or "FLUX.1-Turbo-Alpha.safetensors"),
                positive_prompt=positive_prompt,
                width=width,
                height=height,
            )
            use_turbo = quality == "fast" and bool(caps.get("turbo_lora"))
            if use_turbo:
                # Tuned 0.75 strength + 12 steps avoids 1.0/10-step ground debris artifacts while staying fast
                kontext_graph["2"]["inputs"]["strength_model"] = 0.75
                kontext_graph["13"]["inputs"]["steps"] = 12
            else:
                # Pristine mode: pure native FLUX.1-Kontext-dev (zero Turbo LoRA distortion, sharpest decals & ground)
                kontext_graph.pop("2", None)
                kontext_graph["13"]["inputs"]["model"] = ["1", 0]
                kontext_graph["13"]["inputs"]["steps"] = 18

            mode_label = "Fast 12-step Turbo" if use_turbo else "Pristine 18-step Native FLUX.1-Kontext"
            await self._emit(
                progress_cb,
                stage="cutout",
                percent=22,
                label=f"Preparing {mode_label}",
                detail=f"{caps['kontext_unet']} ({gpu_short})",
            )
            raw_out = await self._execute_graph(
                kontext_graph,
                tpl_name,
                progress_cb=progress_cb,
                progress_range=(42, 86),
                model_label=str(caps["kontext_unet"]),
                node_labels={
                    "1": ("staging", f"Loading {caps['kontext_unet']} into RTX VRAM", 28),
                    "3": ("staging", "Encoding Kontext prompt (T5-FP8 on CPU)", 35),
                    "7": ("staging", "Encoding pre-processed photo into 3D reference latent", 40),
                    "13": ("sampling", f"Relighting product & scene ({mode_label})", 44),
                    "14": ("sampling", "Decoding pristine studio image from Flux VAE", 88),
                },
            )
            await self._emit(
                progress_cb,
                stage="compliance",
                percent=90,
                label="Encoding final studio photograph",
                detail="100% FLUX.1-Kontext physically relit output",
            )
            with Image.open(io.BytesIO(raw_out)) as im:
                out_im = im.convert("RGB")
                if mode == "amazon_white_hero" and min(out_im.size) < 1200:
                    up_scale = 1200 / max(1, min(out_im.size))
                    out_im = out_im.resize(
                        (round(out_im.width * up_scale), round(out_im.height * up_scale)),
                        Image.Resampling.LANCZOS,
                    )
                buf = io.BytesIO()
                out_im.save(buf, format="WEBP", quality=93, method=6)
                return buf.getvalue(), tpl_name

        # Legacy Fallback Path: RMBG-2.0 neural cutout + RealVisXL masked inpaint
        if not caps["has_rmbg"]:
            raise RuntimeError("Neither FLUX.1-Kontext nor ComfyUI-RMBG is loaded in ComfyUI.")
        await self._emit(
            progress_cb,
            stage="cutout",
            percent=14,
            label="Uploading photo to local RTX GPU worker",
            detail=gpu_short,
        )
        prod_ext = product_mime.split("/")[-1].replace("jpeg", "jpg")
        prod_name = await self.upload_image(product_bytes, f"ss_prod_{run_id}.{prod_ext}", product_mime)
        await self._emit(
            progress_cb,
            stage="cutout",
            percent=22,
            label="Isolating exact product with RMBG-2.0 neural cutout",
            detail="Preserving logos, stitching & silhouette on GPU",
        )
        cutout_tpl_name, cutout_tpl = load_workflow_template("amazon_white_hero")
        cutout_graph = inject_workflow_parameters(cutout_tpl, product_image_name=prod_name)
        cutout_png_bytes = await self._execute_graph(
            cutout_graph,
            cutout_tpl_name,
            progress_cb=progress_cb,
            progress_range=(24, 36 if mode != "amazon_white_hero" else 76),
        )
        cutout_rgba = _trim_alpha_cutout(cutout_png_bytes)

        if mode == "amazon_white_hero":
            await self._emit(
                progress_cb,
                stage="sampling",
                percent=84,
                label="Framing 85% Amazon #FFFFFF hero & grounded contact shadow",
                detail="1200x1200 pure-white commercial catalog export",
            )
            hero_webp = _compose_amazon_white_hero(cutout_rgba)
            return hero_webp, cutout_tpl_name

        # Stage 2: Frame cutout onto editorial canvas and run product-locked SDXL Lightning inpainting
        active_ckpt = caps.get("active_checkpoint")
        if not active_ckpt:
            raise RuntimeError(
                f"No SDXL checkpoint installed in ComfyUI/models/checkpoints (expected {self.preferred_checkpoint})."
            )

        await self._emit(
            progress_cb,
            stage="staging",
            percent=40,
            label=f"Framing {width}x{height} editorial canvas & locking product pixels",
            detail=f"Checkpoint: {active_ckpt}",
        )
        staged_rgba_bytes, prod_rgba_resized, placement_xy = _stage_editorial_rgba_canvas(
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
        raw_out = await self._execute_graph(
            scene_graph,
            template_name,
            progress_cb=progress_cb,
            progress_range=(46, 88),
            node_labels={
                "1": ("staging", f"Loading {active_ckpt} into RTX GPU VRAM", 44),
                "8": ("sampling", "Running 8-step RealVisXL Lightning lighting pass", 48),
                "9": ("sampling", "Decoding high-res scene from GPU latent space", 89),
                "12": ("sampling", "Compositing 100% original product over generated scene", 91),
            },
        )
        await self._emit(
            progress_cb,
            stage="compliance",
            percent=93,
            label="Grounding contact shadow & harmonizing studio light",
            detail="Blending ambient color temperature & encoding WebP",
        )
        grounded_webp = _harmonize_and_ground_product(raw_out, prod_rgba_resized, placement_xy)
        return grounded_webp, template_name
