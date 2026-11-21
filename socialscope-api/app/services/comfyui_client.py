"""Headless ComfyUI API client (zero ComfyUI UI exposed; pre-configured API JSON workflows)."""

from __future__ import annotations

import asyncio
import copy
import json
import secrets
import uuid
from pathlib import Path
from typing import Any

import httpx

from app.models.listing import StudioWorkflowMode

WORKFLOWS_DIR = Path(__file__).resolve().parent.parent / "workflows"

WORKFLOW_FILES: dict[StudioWorkflowMode, str] = {
    "amazon_white_hero": "amazon_white_hero.api.json",
    "ad_style_transfer": "ad_style_transfer.api.json",
    "lifestyle_studio": "lifestyle_studio.api.json",
}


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
    positive_prompt: str = "",
    negative_prompt: str = "text, watermark, blurry, deformed product, mutated logo, low quality",
    seed: int | None = None,
    width: int = 1024,
    height: int = 1024,
) -> dict[str, Any]:
    """Deep-copy a ComfyUI API graph, strip _meta, and substitute placeholders safely."""
    graph = {k: copy.deepcopy(v) for k, v in template.items() if not k.startswith("_")}
    resolved_seed = seed if seed is not None else secrets.randbelow(2**31 - 1)
    replacements: dict[str, Any] = {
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


class ComfyUIHeadlessClient:
    """Async HTTP client talking exclusively to ComfyUI's headless REST endpoints."""

    def __init__(self, base_url: str, timeout_seconds: int = 120) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    async def is_available(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.get(f"{self.base_url}/system_stats")
                return resp.status_code == 200
        except (httpx.HTTPError, OSError):
            return False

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
        template_name, template = load_workflow_template(mode)
        width, height = {
            "1:1": (1024, 1024),
            "4:5": (896, 1120),
            "9:16": (768, 1344),
        }.get(aspect_ratio, (1024, 1024))

        run_id = uuid.uuid4().hex[:10]
        prod_ext = product_mime.split("/")[-1].replace("jpeg", "jpg")
        prod_name = await self.upload_image(product_bytes, f"ss_prod_{run_id}.{prod_ext}", product_mime)

        style_name: str | None = None
        if style_bytes is not None:
            st_mime = style_mime or "image/jpeg"
            st_ext = st_mime.split("/")[-1].replace("jpeg", "jpg")
            style_name = await self.upload_image(style_bytes, f"ss_style_{run_id}.{st_ext}", st_mime)

        prompt_graph = inject_workflow_parameters(
            template,
            product_image_name=prod_name,
            style_image_name=style_name,
            positive_prompt=positive_prompt,
            width=width,
            height=height,
        )

        client_id = f"socialscope-{run_id}"
        async with httpx.AsyncClient(timeout=self.timeout_seconds) as client:
            queue_resp = await client.post(
                f"{self.base_url}/prompt",
                json={"prompt": prompt_graph, "client_id": client_id},
            )
            queue_resp.raise_for_status()
            prompt_id = queue_resp.json()["prompt_id"]

            # Poll /history/{prompt_id} cleanly without leaving stale WS connections on serverless
            deadline = asyncio.get_running_loop().time() + self.timeout_seconds
            output_file: dict[str, str] | None = None
            while asyncio.get_running_loop().time() < deadline:
                hist_resp = await client.get(f"{self.base_url}/history/{prompt_id}")
                hist_resp.raise_for_status()
                hist = hist_resp.json()
                if prompt_id in hist:
                    outputs = hist[prompt_id].get("outputs", {})
                    for node_out in outputs.values():
                        images = node_out.get("images") or []
                        if images:
                            output_file = images[0]
                            break
                    if output_file:
                        break
                await asyncio.sleep(1.0)

            if not output_file:
                raise TimeoutError(f"ComfyUI workflow '{template_name}' did not return an image within {self.timeout_seconds}s.")

            view_resp = await client.get(
                f"{self.base_url}/view",
                params={
                    "filename": output_file["filename"],
                    "subfolder": output_file.get("subfolder", ""),
                    "type": output_file.get("type", "output"),
                },
            )
            view_resp.raise_for_status()
            return view_resp.content, template_name
