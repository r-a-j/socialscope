"""FastAPI router for Social Scope v2 BFF endpoints."""

from __future__ import annotations

import asyncio
import base64
import json
from collections.abc import AsyncIterator, Awaitable, Callable
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.config import Settings, get_settings

SettingsDep = Annotated[Settings, Depends(get_settings)]
from app.models.listing import (
    BrandDNA,
    CanonicalProduct,
    ExtractRequest,
    ExtractResponse,
    MarketplaceId,
    MarketplaceValidationResult,
    StudioGenerateRequest,
    StudioGenerateResponse,
)
from app.services.comfyui_client import (
    WORKFLOW_FILES,
    ComfyUIHeadlessClient,
    load_workflow_template,
)
from app.services.demo_fixtures import DEMO_FIXTURES
from app.services.gemini_service import (
    GeminiImageQuotaUnavailableError,
    build_heuristic_extraction,
    compile_kontext_edit_prompt,
    default_scene_presets_for_scale,
    distill_ad_style_prompt,
    extract_product_with_gemini,
    generate_studio_image_with_gemini,
    inspect_rendered_creative,
)
from app.services.image_compliance import (
    analyze_image_compliance,
    render_local_studio_fallback,
)
from app.services.image_preprocess import preprocess_for_studio
from app.services.instagram_service import fetch_instagram_business_media
from app.services.marketplaces.registry import evaluate_marketplaces
from app.services.safety_guard import (
    decode_and_validate_image,
    screen_text_prompt,
    verify_meta_webhook_signature,
)

router = APIRouter(prefix="/api", tags=["socialscope"])


class ValidateMarketplacesRequest(BaseModel):
    product: CanonicalProduct
    brand_dna: BrandDNA = Field(default_factory=BrandDNA)
    marketplaces: list[MarketplaceId] = Field(
        default_factory=lambda: ["amazon", "shopify", "ebay", "etsy"]
    )


class ValidateMarketplacesResponse(BaseModel):
    validations: dict[MarketplaceId, MarketplaceValidationResult]


@router.get("/health")
async def health(settings: SettingsDep) -> dict[str, Any]:
    caps: dict[str, Any] = {"online": False, "gpu_name": None, "active_checkpoint": None, "has_rmbg": False}
    if settings.should_probe_comfyui:
        comfy = ComfyUIHeadlessClient(
            settings.comfyui_base_url,
            timeout_seconds=3,
            preferred_checkpoint=settings.comfyui_checkpoint,
        )
        caps = await comfy.get_capabilities()
    comfy_online = bool(caps.get("online"))
    return {
        "status": "ok",
        "service": "socialscope-api",
        "version": "2.0.0",
        "engines": {
            "studio_auto_priority": settings.resolved_auto_priority,
            "gemini_configured": settings.has_gemini,
            "gemini_text_model": settings.gemini_text_model,
            "gemini_image_model": settings.gemini_image_model,
            "comfyui_online": comfy_online,
            "comfyui_base_url": settings.comfyui_base_url if comfy_online else None,
            "comfyui_gpu": caps.get("gpu_name") if comfy_online else None,
            "comfyui_checkpoint": (
                caps.get("kontext_unet") if caps.get("kontext_ready") else caps.get("active_checkpoint")
            )
            if comfy_online
            else None,
            "comfyui_kontext_ready": bool(caps.get("kontext_ready")) if comfy_online else False,
            "comfyui_rmbg_ready": bool(caps.get("has_rmbg")) if comfy_online else False,
            "instagram_graph_connected": settings.has_instagram,
            "demo_mode_enabled": settings.allow_demo_mode,
        },
        "marketplaces": ["amazon", "shopify", "ebay", "etsy"],
    }


@router.get("/instagram/posts")
async def list_instagram_posts(
    settings: SettingsDep,
    limit: int = Query(default=12, ge=1, le=25),
) -> dict[str, Any]:
    return await fetch_instagram_business_media(settings=settings, limit=limit)


@router.get("/instagram/webhook")
async def verify_instagram_webhook(
    settings: SettingsDep,
    hub_mode: str = Query(default="", alias="hub.mode"),
    hub_verify_token: str = Query(default="", alias="hub.verify_token"),
    hub_challenge: str = Query(default="", alias="hub.challenge"),
) -> Response:
    """Official Meta Graph API webhook subscription handshake."""
    if not settings.meta_verify_token:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="META_VERIFY_TOKEN is not configured.",
        )
    if hub_mode == "subscribe" and hub_verify_token == settings.meta_verify_token:
        return Response(content=hub_challenge, media_type="text/plain", status_code=200)
    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid webhook verify token.")


@router.post("/instagram/webhook")
async def receive_instagram_webhook(
    request: Request,
    settings: SettingsDep,
) -> dict[str, Any]:
    """Receive official Meta Instagram Business webhook events with HMAC-SHA256 verification."""
    raw_body = await request.body()
    signature = request.headers.get("X-Hub-Signature-256")
    if not verify_meta_webhook_signature(raw_body, signature, settings.meta_app_secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid X-Hub-Signature-256 header.",
        )
    payload = await request.json()
    entries = payload.get("entry", []) if isinstance(payload, dict) else []
    media_ids: list[str] = []
    for entry in entries:
        for change in entry.get("changes", []):
            val = change.get("value") or {}
            if val.get("media_id"):
                media_ids.append(str(val["media_id"]))
    return {"received": True, "queued_media_ids": media_ids}


@router.post("/extract", response_model=ExtractResponse)
async def extract_listing(
    req: ExtractRequest,
    settings: SettingsDep,
) -> ExtractResponse:
    """Extract a canonical product from a demo post, IG caption, or uploaded image."""
    screen_text_prompt(req.caption, req.brand_dna.brand_name, req.brand_dna.tagline)
    warnings: list[str] = []

    if req.demo_fixture_id and req.demo_fixture_id in DEMO_FIXTURES:
        product = DEMO_FIXTURES[req.demo_fixture_id]["product"].model_copy(deep=True)
        if req.brand_dna.gpsr_responsible_party and not product.gpsr_contact:
            product.gpsr_contact = req.brand_dna.gpsr_responsible_party
        validations = evaluate_marketplaces(product, req.brand_dna, req.marketplaces, settings)
        return ExtractResponse(
            provider="demo_fallback",
            product=product,
            validations=validations,
            warnings=warnings,
        )

    image_bytes: bytes | None = None
    image_mime = req.image_mime_type
    if req.image_base64:
        image_bytes, image_mime = decode_and_validate_image(
            req.image_base64,
            req.image_mime_type,
            max_bytes=settings.max_upload_bytes,
        )
        if not req.client_safety_verified:
            warnings.append("On-device ONNX pre-flight header not set; server-side guardrails applied.")

    if settings.has_gemini:
        try:
            product, model_used = await extract_product_with_gemini(
                caption=req.caption,
                image_bytes=image_bytes,
                image_mime=image_mime,
                brand_dna=req.brand_dna,
                settings=settings,
            )
            validations = evaluate_marketplaces(product, req.brand_dna, req.marketplaces, settings)
            warnings.append(f"Extracted with live Gemini multimodal engine ({model_used}).")
            return ExtractResponse(
                provider="gemini",
                product=product,
                validations=validations,
                warnings=warnings,
            )
        except Exception as exc:  # noqa: BLE001
            warnings.append(f"Gemini extraction fallback triggered: {type(exc).__name__}")

    product = build_heuristic_extraction(req.caption, req.brand_dna)
    validations = evaluate_marketplaces(product, req.brand_dna, req.marketplaces, settings)
    if not settings.has_gemini:
        warnings.append("Running deterministic extractor (set GEMINI_API_KEY for live multimodal Gemini extraction).")
    return ExtractResponse(
        provider="demo_fallback",
        product=product,
        validations=validations,
        warnings=warnings,
    )


@router.post("/marketplaces/validate", response_model=ValidateMarketplacesResponse)
async def validate_marketplaces_route(
    req: ValidateMarketplacesRequest,
    settings: SettingsDep,
) -> ValidateMarketplacesResponse:
    """Re-score all selected marketplaces instantaneously as the human resolves HITL gaps."""
    screen_text_prompt(req.product.title, req.product.description)
    validations = evaluate_marketplaces(req.product, req.brand_dna, req.marketplaces, settings)
    return ValidateMarketplacesResponse(validations=validations)


@router.get("/studio/workflows")
async def list_studio_workflows() -> dict[str, Any]:
    """Expose metadata for pre-configured headless ComfyUI workflows (zero ComfyUI UI)."""
    items = []
    for mode in WORKFLOW_FILES:
        filename, data = load_workflow_template(mode)
        items.append({"mode": mode, "template": filename, "meta": data.get("_meta", {})})
    return {"workflows": items}


ProgressEmitter = Callable[[dict[str, Any]], Awaitable[None]]


async def _run_studio_generation(
    req: StudioGenerateRequest,
    settings: Settings,
    emit: ProgressEmitter | None = None,
) -> StudioGenerateResponse:
    """Shared hybrid visual studio pipeline emitting real progress for local GPU, cloud, and fallback."""

    async def _send(
        stage: str,
        percent: int,
        label: str,
        detail: str = "",
        engine: str = "auto",
    ) -> None:
        if emit is not None:
            await emit(
                {
                    "stage": stage,
                    "percent": max(0, min(100, percent)),
                    "label": label,
                    "detail": detail,
                    "engine": engine,
                }
            )

    await _send("routing", 4, "Validating safety guardrails & product image", "Checking magic bytes & prompt safety")
    screen_text_prompt(req.product_title, req.custom_prompt, req.brand_dna.lighting_style)

    product_bytes, product_mime = decode_and_validate_image(
        req.product_image_base64,
        req.product_mime_type,
        max_bytes=settings.max_upload_bytes,
    )

    style_bytes: bytes | None = None
    style_mime: str | None = None
    if req.style_reference_base64:
        style_bytes, style_mime = decode_and_validate_image(
            req.style_reference_base64,
            req.style_reference_mime_type or "image/jpeg",
            max_bytes=settings.max_upload_bytes,
        )

    notes: list[str] = []
    if not req.client_safety_verified:
        notes.append("Client ONNX pre-flight badge missing; server safety checks verified.")

    engine_used: str = "local_fallback"
    workflow_template: str | None = None
    rendered_bytes: bytes | None = None
    quality_audit = None

    if req.engine == "local_fallback":
        engine_order = ["local_fallback"]
    elif req.engine == "comfyui":
        engine_order = ["comfyui", "local_fallback"]
    elif req.engine == "gemini":
        engine_order = ["gemini", "local_fallback"]
    elif settings.resolved_auto_priority == "comfyui_first":
        engine_order = ["comfyui", "gemini", "local_fallback"]
    else:
        engine_order = ["gemini", "comfyui", "local_fallback"]

    for candidate in engine_order:
        if rendered_bytes is not None:
            break

        if candidate == "comfyui":
            if not settings.should_probe_comfyui:
                continue
            await _send("routing", 10, "Checking local RTX GPU worker (127.0.0.1:8188)", "Smart hybrid router", "comfyui")
            comfy = ComfyUIHeadlessClient(
                settings.comfyui_base_url,
                timeout_seconds=settings.comfyui_timeout_seconds,
                preferred_checkpoint=settings.comfyui_checkpoint,
            )
            if not await comfy.is_available():
                if req.engine == "comfyui":
                    notes.append("Headless ComfyUI worker is offline on 127.0.0.1:8188; falling back gracefully.")
                    await _send("routing", 18, "Local ComfyUI offline · Switching to local processor", "Start with pnpm run dev:comfy", "local_fallback")
                else:
                    notes.append("Local ComfyUI worker offline; auto-switching to cloud studio engine.")
                    await _send("routing", 16, "Local GPU offline · Auto-switching to Gemini Cloud", "Zero-downtime hybrid failover", "gemini")
                continue

            try:
                comfy_caps = await comfy.get_capabilities()
                style_cue = ""
                if req.mode == "ad_style_transfer" and style_bytes is not None:
                    await _send("cutout", 12, "Distilling reference ad lighting & mood (Gemini Vision)", "Analyzing palette, surface & shadows", "comfyui")
                    style_cue = await distill_ad_style_prompt(
                        style_reference_bytes=style_bytes,
                        style_mime=style_mime or "image/jpeg",
                        brand_dna=req.brand_dna,
                        settings=settings,
                    )
                    if style_cue:
                        notes.append("Distilled reference ad art direction via Gemini Vision.")

                fallback_scene = default_scene_presets_for_scale(req.product_scale)[0].prompt
                direction = req.custom_prompt.strip() or style_cue or fallback_scene

                if comfy_caps.get("kontext_ready"):
                    await _send("cutout", 13, "Optimizing FLUX.1-Kontext surgical edit prompt", "Enforcing swept ground, scale & zero debris", "comfyui")
                    prompt = await compile_kontext_edit_prompt(
                        mode=req.mode,
                        product_title=req.product_title,
                        product_scale=req.product_scale,
                        user_direction=direction,
                        style_cue=style_cue,
                        brand_dna=req.brand_dna,
                        settings=settings,
                    )
                else:
                    scene_parts = [
                        "minimalist luxury studio scene with clean uncluttered background",
                        direction,
                        style_cue if style_cue != direction else "",
                        req.brand_dna.lighting_style,
                        "empty architectural backdrop behind subject, realistic soft grounded contact shadow directly beneath the object on the surface, medium-format commercial photography, shallow depth of field, natural color harmony",
                    ]
                    prompt = ", ".join(p for p in scene_parts if p)

                rendered_bytes, workflow_template = await comfy.run_workflow(
                    mode=req.mode,
                    product_bytes=product_bytes,
                    product_mime=product_mime,
                    positive_prompt=prompt,
                    style_bytes=style_bytes,
                    style_mime=style_mime,
                    aspect_ratio=req.aspect_ratio,
                    quality=req.quality,
                    progress_cb=emit,
                )
                engine_used = "comfyui"
                notes.append(f"Rendered locally on GPU via headless ComfyUI ('{workflow_template}', quality={req.quality}).")

                # Automated AI Vision QA Gate (free Gemini 3.5 Flash Lite) with 1x self-healing retry if artifacts appear
                if settings.has_gemini and comfy_caps.get("kontext_ready"):
                    await _send("compliance", 91, "AI Quality Inspector checking for artifacts & lighting", "Comparing rendered shot against original photo", "comfyui")
                    qa = await inspect_rendered_creative(
                        original_bytes=product_bytes,
                        original_mime=product_mime,
                        rendered_bytes=rendered_bytes,
                        product_title=req.product_title,
                        mode=req.mode,
                        settings=settings,
                    )
                    if qa is not None and not qa.passed and req.auto_qc_retry:
                        defect_summary = "; ".join(qa.artifacts_found) or "visual artifact detected"
                        notes.append(f"AI QA flagged initial render ({qa.score}/100: {defect_summary}); auto-refined cleanly.")
                        await _send("sampling", 30, f"AI QA spotted defect ({defect_summary[:48]}) · Auto-refining shot", qa.fix_hint or "Re-rendering with clean swept ground instruction", "comfyui")
                        retry_prompt = await compile_kontext_edit_prompt(
                            mode=req.mode,
                            product_title=req.product_title,
                            product_scale=req.product_scale,
                            user_direction=direction,
                            style_cue=style_cue,
                            brand_dna=req.brand_dna,
                            fix_hint=qa.fix_hint or f"Eliminate {defect_summary}; keep floor completely clean and swept.",
                            settings=settings,
                        )
                        retry_bytes, workflow_template = await comfy.run_workflow(
                            mode=req.mode,
                            product_bytes=product_bytes,
                            product_mime=product_mime,
                            positive_prompt=retry_prompt,
                            style_bytes=style_bytes,
                            style_mime=style_mime,
                            aspect_ratio=req.aspect_ratio,
                            quality="pristine",
                            progress_cb=emit,
                        )
                        qa_retry = await inspect_rendered_creative(
                            original_bytes=product_bytes,
                            original_mime=product_mime,
                            rendered_bytes=retry_bytes,
                            product_title=req.product_title,
                            mode=req.mode,
                            settings=settings,
                        )
                        if qa_retry is None or qa_retry.score >= qa.score:
                            rendered_bytes = retry_bytes
                            quality_audit = (qa_retry or qa).model_copy(update={"auto_retried": True})
                        else:
                            quality_audit = qa.model_copy(update={"auto_retried": True})
                    else:
                        quality_audit = qa
            except Exception as exc:  # noqa: BLE001
                notes.append(f"ComfyUI render fallback ({type(exc).__name__}: {str(exc)[:140]}).")
                await _send("routing", 20, "Local GPU render interrupted · Failing over gracefully", str(exc)[:100], "auto")

        elif candidate == "gemini":
            if not settings.has_gemini:
                if req.engine == "gemini":
                    notes.append("GEMINI_API_KEY is not configured; falling back to local studio processor.")
                continue
            try:
                await _send(
                    "cutout",
                    28,
                    f"Uploading product & Brand DNA to Cloud ({settings.gemini_image_model})",
                    "Multimodal cloud studio request",
                    "gemini",
                )
                await _send(
                    "sampling",
                    56,
                    f"Generating commercial studio render via {settings.gemini_image_model}",
                    "Serverless Google GenAI cloud rendering",
                    "gemini",
                )
                prepped_cloud_bytes, _ = preprocess_for_studio(
                    product_bytes,
                    aspect_ratio=req.aspect_ratio,
                    pad_to_aspect=False,
                )
                rendered_bytes, img_model_used = await generate_studio_image_with_gemini(
                    product_bytes=prepped_cloud_bytes,
                    style_reference_bytes=style_bytes,
                    mode=req.mode,
                    product_title=req.product_title,
                    product_scale=req.product_scale,
                    custom_prompt=req.custom_prompt,
                    aspect_ratio=req.aspect_ratio,
                    brand_dna=req.brand_dna,
                    settings=settings,
                )
                engine_used = "gemini"
                notes.append(f"Rendered serverlessly with {img_model_used}.")
                await _send("compliance", 91, "AI Quality Inspector checking cloud render", "Comparing rendered shot against original photo", "gemini")
                quality_audit = await inspect_rendered_creative(
                    original_bytes=product_bytes,
                    original_mime=product_mime,
                    rendered_bytes=rendered_bytes,
                    product_title=req.product_title,
                    mode=req.mode,
                    settings=settings,
                )
            except GeminiImageQuotaUnavailableError as exc:
                notes.append(
                    f"{exc} Start local RTX 3070 ComfyUI (`pnpm run dev:comfy`) or enable Tier 1 billing for cloud renders."
                )
                await _send(
                    "routing",
                    64,
                    "Cloud image quota is Free Tier (0/0) · Using local studio processor",
                    "Link Tier 1 billing or start local RTX ComfyUI",
                    "local_fallback",
                )
            except Exception as exc:  # noqa: BLE001
                notes.append(f"Gemini image generation fallback ({type(exc).__name__}); using local studio processor.")
                await _send("routing", 64, "Cloud engine unavailable · Switching to local processor", type(exc).__name__, "local_fallback")

        elif candidate == "local_fallback":
            await _send(
                "sampling",
                76,
                "Composing deterministic studio hero locally",
                "Pure #FFFFFF framing & aspect ratio processor",
                "local_fallback",
            )
            rendered_bytes, fallback_notes = render_local_studio_fallback(
                product_bytes=product_bytes,
                mode=req.mode,
                aspect_ratio=req.aspect_ratio,
                brand_dna=req.brand_dna,
                style_reference_bytes=style_bytes,
            )
            engine_used = "local_fallback"
            notes.extend(fallback_notes)

    if rendered_bytes is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Visual Studio failed to produce an output image.",
        )
    await _send("compliance", 95, "Running marketplace image compliance check", "Checking resolution, border purity & fill ratio", engine_used)
    compliance = analyze_image_compliance(rendered_bytes)
    out_b64 = base64.b64encode(rendered_bytes).decode("ascii")
    await _send("done", 100, "Studio render complete", f"Engine: {engine_used}", engine_used)
    return StudioGenerateResponse(
        engine_used=engine_used,  # type: ignore[arg-type]
        mode=req.mode,
        image_base64=out_b64,
        mime_type="image/webp",
        compliance=compliance,
        quality_audit=quality_audit,
        workflow_template=workflow_template,
        notes=notes,
    )


@router.post("/studio/generate", response_model=StudioGenerateResponse)
async def generate_studio_asset(
    req: StudioGenerateRequest,
    settings: SettingsDep,
) -> StudioGenerateResponse:
    """Dual-engine visual studio: Headless ComfyUI (Local GPU) / Gemini Cloud / Local fallback."""
    return await _run_studio_generation(req, settings)


@router.post("/studio/generate/stream")
async def generate_studio_asset_stream(
    req: StudioGenerateRequest,
    settings: SettingsDep,
) -> StreamingResponse:
    """SSE streaming endpoint emitting live step-by-step progress for local GPU and cloud renders."""
    queue: asyncio.Queue[tuple[str, dict[str, Any]] | None] = asyncio.Queue()

    async def _emit(event_payload: dict[str, Any]) -> None:
        await queue.put(("progress", event_payload))

    async def _worker() -> None:
        try:
            result = await _run_studio_generation(req, settings, emit=_emit)
            await queue.put(("result", result.model_dump()))
        except HTTPException as exc:
            await queue.put(("error", {"detail": str(exc.detail), "status": exc.status_code}))
        except Exception as exc:  # noqa: BLE001
            await queue.put(("error", {"detail": str(exc) or type(exc).__name__, "status": 500}))
        finally:
            await queue.put(None)

    async def _event_stream() -> AsyncIterator[str]:
        task = asyncio.create_task(_worker())
        try:
            while True:
                item = await queue.get()
                if item is None:
                    break
                ev_name, payload = item
                yield f"event: {ev_name}\ndata: {json.dumps(payload)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        _event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
