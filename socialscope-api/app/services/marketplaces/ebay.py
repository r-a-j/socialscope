"""eBay Inventory API & Item Specifics adapter (strict 80-char title rule)."""

from __future__ import annotations

from app.models.listing import (
    BrandDNA,
    CanonicalProduct,
    FieldSuggestion,
    MarketplaceValidationResult,
)
from app.services.marketplaces.base import (
    build_csv_row,
    classify_field,
    suggest_price,
    suggest_sku,
    summarize_scores,
)


def evaluate_ebay(
    product: CanonicalProduct,
    brand_dna: BrandDNA,
) -> MarketplaceValidationResult:
    conf = product.field_confidence
    issues: list[str] = []

    title_over_80 = len(product.title) > 80
    if title_over_80:
        issues.append(
            f"eBay strictly enforces an 80-character title limit (current: {len(product.title)} chars)."
        )

    compact_title_suggestion = ""
    if title_over_80:
        words = product.title.split()
        acc: list[str] = []
        for w in words:
            candidate = " ".join(acc + [w])
            if len(candidate) <= 80:
                acc.append(w)
            else:
                break
        compact_title_suggestion = " ".join(acc)

    fields = [
        classify_field(
            key="title",
            label="eBay Listing Title (<= 80 chars)",
            value=product.title,
            required=True,
            confidence=conf.get("title", 0.9 if product.title else 0.0),
            rule="Strict 80-character maximum in eBay Inventory API",
            force_review=title_over_80,
            suggestions=(
                [FieldSuggestion(value=compact_title_suggestion, rationale="Word-safe 80-character eBay title")]
                if compact_title_suggestion
                else []
            ),
        ),
        classify_field(
            key="sku",
            label="Inventory SKU",
            value=product.sku,
            required=True,
            confidence=conf.get("sku", 0.95 if product.sku else 0.0),
            rule="Required · PUT /sell/inventory/v1/inventory_item/{sku}",
            suggestions=suggest_sku(product),
        ),
        classify_field(
            key="price",
            label=f"Buy It Now Price ({product.currency})",
            value=product.price,
            required=True,
            confidence=conf.get("price", 0.95 if product.price is not None else 0.0),
            rule="Required · pricingSummary.price.value",
            suggestions=suggest_price(product.category, product.currency),
        ),
        classify_field(
            key="condition",
            label="Condition Enum",
            value=product.condition or "NEW",
            required=True,
            confidence=0.98,
            rule="Required · NEW, LIKE_NEW, USED_EXCELLENT, etc.",
        ),
        classify_field(
            key="brand",
            label="Item Specific: Brand",
            value=product.brand or brand_dna.brand_name,
            required=True,
            confidence=conf.get("brand", 0.92),
            rule="Required eBay Category Aspect",
        ),
        classify_field(
            key="color",
            label="Item Specific: Color",
            value=product.color,
            required=True,
            confidence=conf.get("color", 0.92 if product.color else 0.0),
            rule="Required eBay Category Aspect",
        ),
        classify_field(
            key="material",
            label="Item Specific: Material",
            value=product.material,
            required=True,
            confidence=conf.get("material", 0.9 if product.material else 0.0),
            rule="Required eBay Category Aspect",
        ),
    ]

    for f in fields:
        if f.status == "missing_required":
            issues.append(f"Missing required eBay field: {f.label}")

    api_payload = {
        "endpoint": f"PUT /sell/inventory/v1/inventory_item/{product.sku or 'UNASSIGNED-SKU'}",
        "availability": {"shipToLocationAvailability": {"quantity": product.quantity}},
        "condition": product.condition or "NEW",
        "product": {
            "title": (compact_title_suggestion or product.title)[:80],
            "description": product.description,
            "aspects": {
                "Brand": [product.brand or brand_dna.brand_name],
                "Color": [product.color] if product.color else [],
                "Material": [product.material] if product.material else [],
            },
        },
        "offer": {
            "format": "FIXED_PRICE",
            "pricingSummary": {
                "price": {
                    "value": f"{product.price:.2f}" if product.price is not None else "",
                    "currency": product.currency,
                }
            },
        },
    }

    csv_preview = build_csv_row(
        ["Custom label (SKU)", "Title", "Condition ID", "Start price", "Quantity", "C:Brand", "C:Color", "C:Material"],
        [
            product.sku,
            (compact_title_suggestion or product.title)[:80],
            "1000" if (product.condition or "NEW") == "NEW" else "3000",
            product.price,
            product.quantity,
            product.brand or brand_dna.brand_name,
            product.color,
            product.material,
        ],
    )

    score, req_filled, req_total, missing_req, needs_review, verified = summarize_scores(fields)
    return MarketplaceValidationResult(
        marketplace="ebay",
        display_name="eBay",
        schema_version="Sell Inventory API v1",
        ready_score_pct=score,
        required_filled=req_filled,
        required_total=req_total,
        missing_required_count=missing_req,
        needs_review_count=needs_review,
        verified_count=verified,
        fields=fields,
        issues=issues,
        image_requirements=[
            "Minimum 500px on longest side (1600px recommended for zoom).",
            "No seller text overlays, borders, or watermarks allowed.",
        ],
        api_payload=api_payload,
        csv_preview=csv_preview,
    )
