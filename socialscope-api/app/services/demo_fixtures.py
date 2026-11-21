"""Deterministic realistic demo fixtures so Social Scope works with zero API keys."""

from __future__ import annotations

import base64
import io

from PIL import Image, ImageDraw

from app.models.listing import CanonicalProduct


def _generate_fixture_image_b64(
    bg_rgb: tuple[int, int, int],
    accent_rgb: tuple[int, int, int],
    object_rgb: tuple[int, int, int],
    shape: str,
) -> str:
    """Create a crisp 1080x1080 synthetic editorial product photo for offline demos/tests."""
    img = Image.new("RGB", (1080, 1080), bg_rgb)
    d = ImageDraw.Draw(img)
    # Soft studio plinth
    d.rectangle([0, 740, 1080, 1080], fill=(max(0, bg_rgb[0] - 18), max(0, bg_rgb[1] - 16), max(0, bg_rgb[2] - 14)))
    d.line([(0, 740), (1080, 740)], fill=accent_rgb, width=4)

    if shape == "bag":
        # Crossbody leather silhouette
        d.arc([370, 190, 710, 560], 180, 360, fill=object_rgb, width=22)
        d.rounded_rectangle([290, 380, 790, 790], radius=76, fill=object_rgb, outline=accent_rgb, width=6)
        d.rounded_rectangle([320, 410, 760, 595], radius=48, fill=(max(0, object_rgb[0] - 18), max(0, object_rgb[1] - 12), max(0, object_rgb[2] - 8)))
        d.rounded_rectangle([506, 558, 574, 628], radius=14, fill=accent_rgb)
    elif shape == "carafe":
        # Ceramic pour-over vessel
        d.polygon([(410, 260), (670, 260), (740, 790), (340, 790)], fill=object_rgb)
        d.rounded_rectangle([390, 236, 690, 276], radius=16, fill=accent_rgb)
        d.arc([635, 360, 815, 630], 270, 90, fill=object_rgb, width=24)
    else:
        # Botanical balm jar
        d.rounded_rectangle([310, 400, 770, 790], radius=54, fill=object_rgb, outline=accent_rgb, width=6)
        d.rounded_rectangle([330, 315, 750, 415], radius=26, fill=(28, 25, 22), outline=accent_rgb, width=4)
        d.rounded_rectangle([375, 495, 705, 695], radius=18, fill=(250, 247, 242))
        d.rectangle([425, 555, 655, 572], fill=(28, 25, 22))
        d.rectangle([465, 598, 615, 610], fill=accent_rgb)

    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=88)
    return base64.b64encode(buf.getvalue()).decode("ascii")


DEMO_FIXTURES: dict[str, dict] = {
    "leather-crossbody": {
        "id": "leather-crossbody",
        "instagram_handle": "@atelier.valle",
        "posted_at": "2 hours ago",
        "likes": 418,
        "caption": (
            "Fresh off the workbench: our Saddle Tan Everyday Crossbody Bag, hand-stitched from "
            "full-grain vegetable-tanned Italian leather with brushed brass buckle and adjustable strap. "
            "Fits an 11-inch tablet, notebook, and daily essentials. Small batch of 15 pieces. "
            "#leatherbag #handmadeleather #minimaliststyle #slowfashion"
        ),
        "preview_b64": _generate_fixture_image_b64((242, 234, 222), (217, 119, 87), (156, 92, 46), "bag"),
        "product": CanonicalProduct(
            id="draft-leather-crossbody",
            source_type="demo",
            source_post_id="ig_demo_18091234001",
            source_caption=(
                "Fresh off the workbench: our Saddle Tan Everyday Crossbody Bag, hand-stitched from "
                "full-grain vegetable-tanned Italian leather with brushed brass buckle and adjustable strap."
            ),
            title="Atelier Valle Full-Grain Vegetable-Tanned Leather Crossbody Bag - Saddle Tan",
            brand="Atelier Valle",
            description=(
                "Hand-stitched everyday crossbody bag crafted from full-grain vegetable-tanned Italian leather "
                "with solid brushed brass hardware and an adjustable shoulder strap. Sized for an 11-inch tablet, "
                "notebook, and daily essentials."
            ),
            bullet_points=[
                "Full-grain vegetable-tanned Italian leather that develops a rich natural patina",
                "Solid brushed brass buckle closure with adjustable crossbody strap",
                "Structured interior fits an 11-inch tablet, wallet, keys, and daily essentials",
                "Small-batch artisan saddle stitching reinforced at stress points",
            ],
            category="HANDBAG",
            color="Saddle Tan",
            material="Full-Grain Vegetable-Tanned Leather",
            dimensions_cm="25 x 19 x 8 cm",
            weight_grams=None,  # Deliberate HITL gap for realistic review demo!
            price=None,         # Deliberate missing required field!
            currency="EUR",
            sku="",             # Deliberate missing required field!
            quantity=15,
            condition="NEW",
            tags=[
                "leather crossbody",
                "saddle tan bag",
                "handmade leather",
                "minimalist tote",
                "italian leather",
                "everyday bag",
            ],
            who_made="i_did",
            when_made="2020_2026",
            gpsr_contact="",
            field_confidence={
                "title": 0.96,
                "brand": 0.94,
                "description": 0.93,
                "bullet_points": 0.91,
                "category": 0.95,
                "color": 0.97,
                "material": 0.95,
                "dimensions_cm": 0.68,  # Needs review -> triggers clickable AI estimates!
                "weight_grams": 0.0,
                "price": 0.0,
                "sku": 0.0,
                "gpsr_contact": 0.0,
            },
        ),
    },
    "ceramic-carafe": {
        "id": "ceramic-carafe",
        "instagram_handle": "@kiln.and.clay",
        "posted_at": "Yesterday",
        "likes": 892,
        "caption": (
            "Morning ritual upgrade. Wheel-thrown Matte Oat Stoneware Pour-Over Coffee Carafe (600 ml), "
            "finished in raw speckled glaze with heat-retaining wall thickness. Dishwasher safe. €54 via link in bio. "
            "#ceramics #pourovercoffee #stoneware #handmadepottery"
        ),
        "preview_b64": _generate_fixture_image_b64((27, 25, 23), (216, 195, 165), (214, 206, 192), "carafe"),
        "product": CanonicalProduct(
            id="draft-ceramic-carafe",
            source_type="demo",
            source_post_id="ig_demo_18091234002",
            source_caption="Wheel-thrown Matte Oat Stoneware Pour-Over Coffee Carafe (600 ml), dishwasher safe, €54.",
            title="Kiln & Clay Wheel-Thrown Matte Oat Stoneware Pour-Over Coffee Carafe (600 ml)",
            brand="Kiln & Clay",
            description=(
                "Hand-thrown 600 ml pour-over coffee carafe crafted from speckled matte oat stoneware. "
                "Thick-walled ceramic body retains brew temperature without scorching and cleans safely in the dishwasher."
            ),
            bullet_points=[
                "600 ml capacity sized for 2 to 3 cups of pour-over filter coffee",
                "Wheel-thrown speckled stoneware with tactile matte oat glaze",
                "Thick-walled silhouette retains heat naturally during slow mornings",
                "Food-safe, lead-free glaze and dishwasher safe for daily use",
            ],
            category="COFFEE_CARAFE",
            color="Matte Oat",
            material="Stoneware Ceramic",
            dimensions_cm="13 x 13 x 19 cm",
            weight_grams=480.0,
            price=54.0,
            currency="EUR",
            sku="KC-CARAFE-600",
            quantity=24,
            condition="NEW",
            tags=[
                "pour over carafe",
                "stoneware coffee",
                "matte ceramic",
                "handmade pottery",
                "coffee server",
            ],
            who_made="i_did",
            when_made="made_to_order",
            gpsr_contact="",
            field_confidence={
                "title": 0.97,
                "brand": 0.95,
                "description": 0.94,
                "bullet_points": 0.92,
                "category": 0.93,
                "color": 0.95,
                "material": 0.97,
                "dimensions_cm": 0.71,
                "weight_grams": 0.74,
                "price": 0.99,
                "sku": 0.88,
                "gpsr_contact": 0.0,
            },
        ),
    },
    "botanical-balm": {
        "id": "botanical-balm",
        "instagram_handle": "@nordic.botanica",
        "posted_at": "3 days ago",
        "likes": 635,
        "caption": (
            "Cold weather rescue in amber glass: Cedar & Vetiver Restorative Hand Balm (75 ml). "
            "Whipped organic shea butter, cold-pressed oat oil, and Atlas cedarwood. Vegan & cruelty-free. "
            "#skincare #handbalm #cleanbeauty #botanical"
        ),
        "preview_b64": _generate_fixture_image_b64((238, 228, 214), (217, 119, 87), (132, 76, 42), "balm"),
        "product": CanonicalProduct(
            id="draft-botanical-balm",
            source_type="demo",
            source_post_id="ig_demo_18091234003",
            source_caption="Cedar & Vetiver Restorative Hand Balm (75 ml) in recyclable amber glass jar.",
            title="Nordic Botanica Cedar & Vetiver Restorative Hand Balm in Amber Glass (75 ml)",
            brand="Nordic Botanica",
            description=(
                "Rich, fast-absorbing botanical hand balm formulated with organic shea butter, cold-pressed oat oil, "
                "and Atlas cedarwood essential oil. Packaged in UV-protective recyclable amber glass."
            ),
            bullet_points=[
                "Organic shea butter and cold-pressed oat oil nourish dry winter skin",
                "Warm woody scent from steam-distilled Atlas cedarwood and vetiver",
                "100% vegan, cruelty-free, and free from synthetic parabens or silicones",
                "75 ml UV-protective recyclable amber glass jar",
            ],
            category="SKIN_MOISTURIZER",
            color="Amber Glass",
            material="Organic Shea Butter, Oat Oil, Amber Glass",
            dimensions_cm="",
            weight_grams=195.0,
            price=28.0,
            currency="EUR",
            sku="",
            quantity=40,
            condition="NEW",
            tags=[
                "hand balm",
                "cedarwood skincare",
                "vegan hand cream",
                "amber glass jar",
                "organic shea",
            ],
            who_made="i_did",
            when_made="2020_2026",
            gpsr_contact="",
            field_confidence={
                "title": 0.96,
                "brand": 0.95,
                "description": 0.94,
                "bullet_points": 0.91,
                "category": 0.90,
                "color": 0.89,
                "material": 0.93,
                "dimensions_cm": 0.0,
                "weight_grams": 0.72,
                "price": 0.95,
                "sku": 0.0,
                "gpsr_contact": 0.0,
            },
        ),
    },
}


def list_demo_posts() -> list[dict]:
    """Return lightweight list of demo Instagram Business posts for zero-key UI testing."""
    return [
        {
            "id": item["id"],
            "instagram_handle": item["instagram_handle"],
            "posted_at": item["posted_at"],
            "likes": item["likes"],
            "caption": item["caption"],
            "title": item["product"].title,
            "category": item["product"].category,
            "preview_data_url": f"data:image/webp;base64,{item['preview_b64']}",
        }
        for item in DEMO_FIXTURES.values()
    ]
