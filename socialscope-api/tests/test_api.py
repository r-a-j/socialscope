"""End-to-end FastAPI endpoint tests for Social Scope v2 BFF."""

import base64
import io

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

from app.main import app

client = TestClient(app)


def _sample_image_b64() -> str:
    img = Image.new("RGB", (600, 600), (242, 234, 222))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([80, 80, 520, 520], radius=40, fill=(145, 88, 52))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def test_health_endpoint():
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["marketplaces"] == ["amazon", "shopify", "ebay", "etsy"]


def test_instagram_posts_demo_mode():
    resp = client.get("/api/instagram/posts")
    assert resp.status_code == 200
    data = resp.json()
    assert data["mode"] == "demo"
    assert len(data["posts"]) == 3


def test_extract_demo_fixture_and_revalidate_after_hitl_fix():
    resp = client.post(
        "/api/extract",
        json={"demo_fixture_id": "leather-crossbody", "client_safety_verified": True},
    )
    assert resp.status_code == 200
    payload = resp.json()
    assert payload["product"]["category"] == "HANDBAG"
    assert payload["validations"]["amazon"]["missing_required_count"] >= 3

    # Simulate human clicking AI suggestions for SKU, price, weight, and GPSR
    prod = payload["product"]
    prod["sku"] = "AT-HAN-SAD-01"
    prod["price"] = 118.0
    prod["weight_grams"] = 480.0
    prod["gpsr_contact"] = "Atelier Valle EU, support@ateliervalle.com"

    reval = client.post(
        "/api/marketplaces/validate",
        json={"product": prod, "marketplaces": ["amazon", "shopify", "ebay", "etsy"]},
    )
    assert reval.status_code == 200
    assert reval.json()["validations"]["amazon"]["missing_required_count"] == 0


def test_studio_generate_white_hero_and_ad_style():
    img_b64 = _sample_image_b64()
    resp = client.post(
        "/api/studio/generate",
        json={
            "mode": "amazon_white_hero",
            "engine": "local_fallback",
            "product_image_base64": img_b64,
            "product_mime_type": "image/png",
            "product_title": "Saddle Tan Leather Bag",
            "client_safety_verified": True,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["engine_used"] == "local_fallback"
    assert data["compliance"]["overall_pass"] is True

    # Also test ad_style_transfer with reference screenshot
    resp2 = client.post(
        "/api/studio/generate",
        json={
            "mode": "ad_style_transfer",
            "engine": "local_fallback",
            "product_image_base64": img_b64,
            "style_reference_base64": img_b64,
            "aspect_ratio": "4:5",
            "product_title": "Saddle Tan Leather Bag",
            "client_safety_verified": True,
        },
    )
    assert resp2.status_code == 200
    assert resp2.json()["compliance"]["width"] == 1080
    assert resp2.json()["compliance"]["height"] == 1350


def test_workflows_endpoint_lists_all_three_templates():
    resp = client.get("/api/studio/workflows")
    assert resp.status_code == 200
    modes = {w["mode"] for w in resp.json()["workflows"]}
    assert modes == {"amazon_white_hero", "ad_style_transfer", "lifestyle_studio"}


def test_studio_generate_stream_emits_progress_and_result():
    img_b64 = _sample_image_b64()
    resp = client.post(
        "/api/studio/generate/stream",
        json={
            "mode": "amazon_white_hero",
            "engine": "local_fallback",
            "product_image_base64": img_b64,
            "product_mime_type": "image/png",
            "product_title": "Saddle Tan Leather Bag",
            "client_safety_verified": True,
        },
    )
    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers.get("content-type", "")
    assert "event: progress" in resp.text
    assert "event: result" in resp.text
    assert '"percent": 100' in resp.text
