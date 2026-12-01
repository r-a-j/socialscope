"""Tests for multi-marketplace schema validation (Amazon, Shopify, eBay, Etsy)."""

from app.config import Settings
from app.models.listing import BrandDNA, CanonicalProduct
from app.services.marketplaces.registry import evaluate_marketplaces


def _sample_product() -> CanonicalProduct:
    return CanonicalProduct(
        id="test-bag",
        title="Atelier Valle Full-Grain Vegetable-Tanned Leather Crossbody Bag - Saddle Tan Edition for Everyday Travel",
        brand="Atelier Valle",
        description="Hand-stitched full-grain vegetable-tanned leather bag with solid brass hardware.",
        bullet_points=[
            "Full-grain vegetable-tanned Italian leather",
            "Brushed brass hardware and adjustable strap",
            "Fits 11-inch tablet and notebook",
        ],
        category="HANDBAG",
        color="Saddle Tan",
        material="Full-Grain Leather",
        dimensions_cm="25 x 19 x 8 cm",
        weight_grams=None,
        price=None,
        currency="EUR",
        sku="",
        tags=["leather bag", "crossbody", "this-tag-is-way-too-long-for-etsy"],
        field_confidence={"title": 0.96, "brand": 0.95, "material": 0.92, "color": 0.95, "dimensions_cm": 0.65},
    )


def test_evaluates_all_four_marketplaces_and_flags_real_gaps():
    settings = Settings()
    brand = BrandDNA()
    results = evaluate_marketplaces(_sample_product(), brand, ["amazon", "shopify", "ebay", "etsy"], settings)

    assert set(results.keys()) == {"amazon", "shopify", "ebay", "etsy"}

    # Amazon must catch missing SKU, Price, Weight, EU GPSR and review Dimensions
    amz = results["amazon"]
    assert amz.missing_required_count >= 4
    assert amz.needs_review_count >= 1
    sku_field = next(f for f in amz.fields if f.key == "sku")
    assert sku_field.status == "missing_required"
    assert len(sku_field.suggestions) >= 1
    assert "PUT /listings/2021-08-01/items/" in amz.api_payload["endpoint"]

    # eBay must flag >80-char title and provide <=80-char suggestion
    ebay = results["ebay"]
    ebay_title = next(f for f in ebay.fields if f.key == "title")
    assert ebay_title.status == "needs_review"
    assert len(ebay_title.suggestions) == 1
    assert len(ebay_title.suggestions[0].value) <= 80

    # Etsy must flag >20-char tag and suggest compliant tag pack
    etsy = results["etsy"]
    assert any("20-char" in issue for issue in etsy.issues)
    etsy_tags = next(f for f in etsy.fields if f.key == "tags")
    assert etsy_tags.status == "needs_review"
    assert len(etsy_tags.suggestions) == 1

    # Shopify must generate slug handle & productSet mutation payload
    shop = results["shopify"]
    assert shop.api_payload["variables"]["input"]["handle"].startswith("atelier-valle-")
    assert "Handle,Title" in shop.csv_preview


def test_resolving_all_required_fields_reaches_high_readiness():
    settings = Settings()
    brand = BrandDNA(gpsr_responsible_party="Atelier Valle GmbH, Dortmund, compliance@valle.de")
    prod = _sample_product()
    prod.title = "Atelier Valle Saddle Tan Leather Crossbody Bag"  # <= 80 chars for eBay too
    prod.sku = "AV-BAG-TAN-01"
    prod.price = 118.0
    prod.weight_grams = 520.0
    prod.gpsr_contact = brand.gpsr_responsible_party
    prod.tags = ["leather bag", "crossbody", "saddle tan", "handmade", "italian leather"]
    prod.field_confidence.update(
        {"dimensions_cm": 0.95, "weight_grams": 0.95, "price": 0.99, "sku": 0.99, "gpsr_contact": 0.99}
    )

    results = evaluate_marketplaces(prod, brand, ["amazon", "shopify", "ebay", "etsy"], settings)
    for mp, res in results.items():
        assert res.missing_required_count == 0, f"{mp} still had missing required fields: {res.issues}"
        assert res.ready_score_pct >= 95
