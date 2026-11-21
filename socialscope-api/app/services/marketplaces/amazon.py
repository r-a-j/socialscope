"""Amazon SP-API Product Type Definitions JSON Schema & Listings Items adapter."""

from __future__ import annotations

import jsonschema

from app.models.listing import (
    BrandDNA,
    CanonicalProduct,
    FieldSuggestion,
    MarketplaceValidationResult,
)
from app.services.marketplaces.base import (
    build_csv_row,
    classify_field,
    suggest_dimensions,
    suggest_price,
    suggest_sku,
    suggest_weight,
    summarize_scores,
)

# Subset of official Amazon SP-API Listings Items v2021-08-01 JSON Schema
AMAZON_LISTING_JSON_SCHEMA = {
    "type": "object",
    "required": ["productType", "requirements", "attributes"],
    "properties": {
        "productType": {"type": "string", "minLength": 2},
        "requirements": {"type": "string", "enum": ["LISTING", "LISTING_PRODUCT_ONLY"]},
        "attributes": {
            "type": "object",
            "required": ["item_name", "brand", "bullet_point", "product_description"],
            "properties": {
                "item_name": {"type": "array", "minItems": 1},
                "brand": {"type": "array", "minItems": 1},
                "bullet_point": {"type": "array", "minItems": 1},
                "product_description": {"type": "array", "minItems": 1},
            },
        },
    },
}


def evaluate_amazon(
    product: CanonicalProduct,
    brand_dna: BrandDNA,
    seller_id: str = "DEMO-SELLER",
    marketplace_id: str = "ATVPDKIKX0DER",
) -> MarketplaceValidationResult:
    conf = product.field_confidence
    issues: list[str] = []

    title_too_long = len(product.title) > 200
    if title_too_long:
        issues.append(f"Amazon title exceeds 200-character limit ({len(product.title)} chars).")

    effective_gpsr = product.gpsr_contact or brand_dna.gpsr_responsible_party
    gpsr_suggestions = [
        FieldSuggestion(
            value=f"{brand_dna.brand_name} EU Compliance, support@{brand_dna.brand_name.lower().replace(' ', '')}.com",
            rationale="Standard EU GPSR responsible economic operator contact",
        )
    ]

    fields = [
        classify_field(
            key="title",
            label="Item Name (Title)",
            value=product.title,
            required=True,
            confidence=conf.get("title", 0.9 if product.title else 0.0),
            rule="Required · Max 200 chars · Title Case, no promo text",
            force_review=title_too_long,
            suggestions=(
                [FieldSuggestion(value=product.title[:197].rstrip() + "...", rationale="Trim to <=200 chars")]
                if title_too_long
                else []
            ),
        ),
        classify_field(
            key="brand",
            label="Brand Name",
            value=product.brand or brand_dna.brand_name,
            required=True,
            confidence=conf.get("brand", 0.92),
            rule="Required · Must match Brand Registry or Generic",
        ),
        classify_field(
            key="sku",
            label="Seller SKU",
            value=product.sku,
            required=True,
            confidence=conf.get("sku", 0.95 if product.sku else 0.0),
            rule="Required · Unique path key in PUT /listings/2021-08-01/items/{sellerId}/{sku}",
            suggestions=suggest_sku(product),
        ),
        classify_field(
            key="price",
            label=f"Offer Price ({product.currency})",
            value=product.price,
            required=True,
            confidence=conf.get("price", 0.95 if product.price is not None else 0.0),
            rule="Required · purchasable_offer.our_price",
            suggestions=suggest_price(product.category, product.currency),
        ),
        classify_field(
            key="bullet_points",
            label="Key Bullet Points (3-5)",
            value=product.bullet_points,
            required=True,
            confidence=conf.get("bullet_points", 0.9 if len(product.bullet_points) >= 3 else 0.5),
            rule="Required · Minimum 3 concise feature bullets",
            force_review=len(product.bullet_points) < 3,
        ),
        classify_field(
            key="material",
            label="Material Type",
            value=product.material,
            required=True,
            confidence=conf.get("material", 0.9 if product.material else 0.0),
            rule="Required for Apparel / Home / Accessories Product Types",
        ),
        classify_field(
            key="color",
            label="Color Name",
            value=product.color,
            required=True,
            confidence=conf.get("color", 0.92 if product.color else 0.0),
            rule="Required · color[0].value",
        ),
        classify_field(
            key="dimensions_cm",
            label="Item Dimensions (L x W x H)",
            value=product.dimensions_cm,
            required=True,
            confidence=conf.get("dimensions_cm", 0.65 if product.dimensions_cm else 0.0),
            rule="Required for FBA fee tier & shipping box sizing",
            suggestions=suggest_dimensions(product.category),
        ),
        classify_field(
            key="weight_grams",
            label="Item Weight (g)",
            value=product.weight_grams,
            required=True,
            confidence=conf.get("weight_grams", 0.7 if product.weight_grams else 0.0),
            rule="Required for shipping & fulfillment calculation",
            suggestions=suggest_weight(product.category),
        ),
        classify_field(
            key="gpsr_contact",
            label="EU GPSR Responsible Contact",
            value=effective_gpsr,
            required=True,
            confidence=conf.get("gpsr_contact", 0.9 if effective_gpsr else 0.0),
            rule="Mandatory for EU marketplaces (Amazon.de / .fr / .it / .es) to prevent suppression",
            suggestions=gpsr_suggestions,
        ),
    ]

    api_payload = {
        "endpoint": f"PUT /listings/2021-08-01/items/{seller_id}/{product.sku or 'UNASSIGNED-SKU'}",
        "marketplaceIds": [marketplace_id],
        "productType": (product.category or "HOME_DECOR").upper().replace(" ", "_"),
        "requirements": "LISTING",
        "attributes": {
            "item_name": [
                {"value": product.title, "language_tag": "en_US", "marketplace_id": marketplace_id}
            ]
            if product.title
            else [],
            "brand": [
                {"value": product.brand or brand_dna.brand_name, "marketplace_id": marketplace_id}
            ],
            "product_description": [
                {"value": product.description, "language_tag": "en_US", "marketplace_id": marketplace_id}
            ]
            if product.description
            else [],
            "bullet_point": [
                {"value": b, "language_tag": "en_US", "marketplace_id": marketplace_id}
                for b in product.bullet_points[:5]
            ],
            "color": [{"value": product.color, "marketplace_id": marketplace_id}] if product.color else [],
            "material": [{"value": product.material, "marketplace_id": marketplace_id}] if product.material else [],
            "condition_type": [{"value": "new_new", "marketplace_id": marketplace_id}],
            "purchasable_offer": (
                [
                    {
                        "currency": product.currency,
                        "our_price": [{"schedule": [{"value_with_tax": product.price}]}],
                        "marketplace_id": marketplace_id,
                    }
                ]
                if product.price is not None
                else []
            ),
            "fulfillment_availability": [
                {"fulfillment_channel_code": "DEFAULT", "quantity": product.quantity}
            ],
            "gpsr_safety_attestation": [{"value": bool(effective_gpsr), "marketplace_id": marketplace_id}],
        },
    }

    # Run real jsonschema validation on the SP-API payload structure
    validator = jsonschema.Draft7Validator(AMAZON_LISTING_JSON_SCHEMA)
    for err in validator.iter_errors(api_payload):
        issues.append(f"SP-API Schema: {err.message}")

    for f in fields:
        if f.status == "missing_required":
            issues.append(f"Missing required field: {f.label}")

    csv_preview = build_csv_row(
        ["item_sku", "feed_product_type", "item_name", "brand_name", "standard_price", "quantity", "color_name", "material_type"],
        [
            product.sku,
            api_payload["productType"],
            product.title,
            product.brand or brand_dna.brand_name,
            product.price,
            product.quantity,
            product.color,
            product.material,
        ],
    )

    score, req_filled, req_total, missing_req, needs_review, verified = summarize_scores(fields)
    return MarketplaceValidationResult(
        marketplace="amazon",
        display_name="Amazon SP-API",
        schema_version="Listings Items v2021-08-01",
        ready_score_pct=score,
        required_filled=req_filled,
        required_total=req_total,
        missing_required_count=missing_req,
        needs_review_count=needs_review,
        verified_count=verified,
        fields=fields,
        issues=issues,
        image_requirements=[
            "Main image must use pure white (#FFFFFF) background with zero text overlays.",
            "Product should fill >= 85% of the frame longest edge at >= 1000px for zoom.",
            "SP-API requires public HTTPS image URLs (binary upload is not accepted).",
        ],
        api_payload=api_payload,
        csv_preview=csv_preview,
    )
