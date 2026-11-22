"""Security, SSRF, HMAC webhook, image compliance, and ComfyUI injection tests."""

import base64
import hashlib
import hmac
import io

import pytest
from fastapi import HTTPException
from PIL import Image, ImageDraw

from app.models.listing import BrandDNA
from app.services.comfyui_client import inject_workflow_parameters, load_workflow_template
from app.services.image_compliance import analyze_image_compliance, render_local_studio_fallback
from app.services.safety_guard import (
    decode_and_validate_image,
    screen_text_prompt,
    validate_safe_meta_media_url,
    verify_meta_webhook_signature,
)


def _make_test_png(w: int = 400, h: int = 400, bg=(255, 255, 255), fg=(140, 80, 45)) -> bytes:
    img = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(img)
    pad = int(w * 0.08)
    d.rounded_rectangle([pad, pad, w - pad, h - pad], radius=24, fill=fg)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_magic_byte_validation_rejects_spoofed_text_payload():
    fake_b64 = base64.b64encode(b"<html>not an image</html>").decode("ascii")
    with pytest.raises(HTTPException) as exc:
        decode_and_validate_image(fake_b64, "image/png")
    assert exc.value.status_code == 415


def test_magic_byte_validation_accepts_real_png():
    png = _make_test_png()
    raw, mime = decode_and_validate_image(base64.b64encode(png).decode("ascii"), "image/jpeg")
    assert mime == "image/png"
    assert raw == png


def test_text_safety_guardrail_blocks_nsfw_prompts():
    with pytest.raises(HTTPException) as exc:
        screen_text_prompt("create an explicit nsfw nude ad")
    assert exc.value.status_code == 422

    # Clean commercial prompt passes
    screen_text_prompt("Luxury ceramic pour-over carafe on travertine pedestal")


def test_meta_webhook_hmac_verification():
    secret = "test_app_secret_123"
    body = b'{"object":"instagram","entry":[]}'
    sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()

    assert verify_meta_webhook_signature(body, sig, secret) is True
    assert verify_meta_webhook_signature(body, "sha256=deadbeef", secret) is False
    assert verify_meta_webhook_signature(body, None, secret) is False


def test_ssrf_allowlist_blocks_internal_ips_and_allows_meta_cdn():
    assert validate_safe_meta_media_url("https://scontent.cdninstagram.com/v/t51.2885/photo.jpg").startswith("https://")
    for bad in (
        "http://127.0.0.1:8188/system_stats",
        "https://169.254.169.254/latest/meta-data/",
        "https://evil.example.com/photo.jpg",
        "http://localhost:8000/api/health",
    ):
        with pytest.raises(HTTPException):
            validate_safe_meta_media_url(bad)


def test_local_white_hero_passes_amazon_compliance():
    raw = _make_test_png(600, 600, bg=(240, 235, 228), fg=(120, 70, 42))
    rendered, _ = render_local_studio_fallback(raw, "amazon_white_hero", "1:1", BrandDNA())
    report = analyze_image_compliance(rendered)
    assert report.width == 1200 and report.height == 1200
    assert report.min_side_ok is True
    assert report.white_background_pass is True
    assert report.fill_ratio_pass is True
    assert report.overall_pass is True


def test_comfyui_workflow_templates_strip_meta_and_inject_placeholders():
    for mode in ("amazon_white_hero", "ad_style_transfer", "lifestyle_studio"):
        _, template = load_workflow_template(mode)  # type: ignore[arg-type]
        injected = inject_workflow_parameters(
            template,
            product_image_name="prod_123.png",
            style_image_name="style_456.png",
            positive_prompt="Studio lighting",
            seed=42,
            width=896,
            height=1120,
        )
        assert "_meta" not in injected
        dumped = str(injected)
        assert "__PRODUCT_IMAGE__" not in dumped
        assert "__CHECKPOINT__" not in dumped
        assert "__WIDTH__" not in dumped
        assert "prod_123.png" in dumped


def test_hybrid_studio_auto_priority_switches_between_local_and_vercel(monkeypatch):
    from app.config import Settings

    monkeypatch.delenv("VERCEL", raising=False)
    local_cfg = Settings(socialscope_env="development", comfyui_base_url="http://127.0.0.1:8188")
    assert local_cfg.resolved_auto_priority == "comfyui_first"
    assert local_cfg.should_probe_comfyui is True

    monkeypatch.setenv("VERCEL", "1")
    vercel_cfg = Settings(socialscope_env="production", comfyui_base_url="http://127.0.0.1:8188")
    assert vercel_cfg.resolved_auto_priority == "gemini_first"
    assert vercel_cfg.should_probe_comfyui is False

    # Remote GPU tunnel (e.g. Modal) stays probeable even on Vercel
    remote_cfg = Settings(socialscope_env="production", comfyui_base_url="https://raj--socialscope-comfy.modal.run")
    assert remote_cfg.should_probe_comfyui is True


def test_preprocess_for_studio_normalizes_and_pads_cleanly():
    from app.services.image_preprocess import preprocess_for_studio

    raw_4x3 = _make_test_png(2000, 1500, bg=(220, 215, 205), fg=(190, 40, 120))

    # Default native-aspect mode caps long edge at 1536 and preserves 4:3 framing cleanly
    native_bytes, mime = preprocess_for_studio(raw_4x3, aspect_ratio="1:1", pad_to_aspect=False)
    assert mime == "image/png"
    with Image.open(io.BytesIO(native_bytes)) as im:
        assert im.size == (1536, 1152)

    # Padded mode outputs exact 1024x1024 without cropping product margins
    padded_bytes, padded_mime = preprocess_for_studio(raw_4x3, aspect_ratio="1:1", pad_to_aspect=True)
    assert padded_mime == "image/png"
    with Image.open(io.BytesIO(padded_bytes)) as im:
        assert im.size == (1024, 1024)
