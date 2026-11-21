"""Etsy Open API v3 Draft Listing adapter (13-tag / 20-char tag & handmade taxonomy)."""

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


def evaluate_etsy(
    product: CanonicalProduct,
    brand_dna: BrandDNA,
) -> MarketplaceValidationResult:
    conf = product.field_confidence
    issues: list[str] = []

    title_over_140 = len(product.title) > 140
    if title_over_140:
        issues.append(f"Etsy title exceeds 140-character limit ({len(product.title)} chars).")

    # Etsy tag rules: max 13 tags, each <= 20 chars
    long_tags = [t for t in product.tags if len(t) > 20]
    too_many_tags = len(product.tags) > 13
    too_few_tags = len(product.tags) < 5
    if long_tags:
        issues.append(f"Etsy tags over 20-char max: {', '.join(long_tags[:3])}")
    if too_many_tags:
        issues.append(f"Etsy allows at most 13 tags (found {len(product.tags)}).")

    clean_tags = [t[:20].strip() for t in product.tags if t.strip()][:13]
    tag_suggestions: list[FieldSuggestion] = []
    if too_few_tags or long_tags:
        extra = [
            product.color.lower(),
            product.material.split(",")[0].strip().lower()[:20],
            "handmade gift",
            "small batch",
            "artisan craft",
        ]
        merged = list(dict.fromkeys(clean_tags + [e for e in extra if e]))[:13]
        tag_suggestions.append(
            FieldSuggestion(value=", ".join(merged), rationale="Compliant Etsy SEO tag pack (<=20 chars each, <=13 total)")
        )

    fields = [
        classify_field(
            key="title",
            label="Etsy Listing Title (<= 140 chars)",
            value=product.title,
            required=True,
            confidence=conf.get("title", 0.92 if product.title else 0.0),
            rule="Required · Max 140 chars",
            force_review=title_over_140,
            suggestions=(
                [FieldSuggestion(value=product.title[:140].rstrip(), rationale="Trim to Etsy 140-char max")]
                if title_over_140
                else []
            ),
        ),
        classify_field(
            key="price",
            label=f"Listing Price ({product.currency})",
            value=product.price,
            required=True,
            confidence=conf.get("price", 0.95 if product.price is not None else 0.0),
            rule="Required · Positive float price",
            suggestions=suggest_price(product.category, product.currency),
        ),
        classify_field(
            key="who_made",
            label="Who Made It",
            value=product.who_made,
            required=True,
            confidence=0.95 if product.who_made else 0.0,
            rule="Required Etsy taxonomy · i_did | someone_else | collective",
            suggestions=[
                FieldSuggestion(value="i_did", rationale="Made directly by your studio"),
                FieldSuggestion(value="collective", rationale="Made by small workshop team"),
            ],
        ),
        classify_field(
            key="when_made",
            label="When Was It Made",
            value=product.when_made,
            required=True,
            confidence=0.95 if product.when_made else 0.0,
            rule="Required Etsy taxonomy · made_to_order | 2020_2026 | vintage",
            suggestions=[
                FieldSuggestion(value="made_to_order", rationale="Crafted on order"),
                FieldSuggestion(value="2020_2026", rationale="Recent small-batch release"),
            ],
        ),
        classify_field(
            key="material",
            label="Materials (up to 13)",
            value=product.material,
            required=True,
            confidence=conf.get("material", 0.9 if product.material else 0.0),
            rule="Required for Etsy buyer filters & handmade compliance",
        ),
        classify_field(
            key="tags",
            label="Search Tags (up to 13, <= 20 chars)",
            value=", ".join(product.tags),
            required=True,
            confidence=0.92 if (5 <= len(product.tags) <= 13 and not long_tags) else 0.65,
            rule="Core Etsy search ranking driver · Max 13 tags, <= 20 chars each",
            force_review=bool(long_tags or too_many_tags or too_few_tags),
            suggestions=tag_suggestions,
        ),
        classify_field(
            key="sku",
            label="Shop SKU",
            value=product.sku,
            required=False,
            confidence=conf.get("sku", 0.9 if product.sku else 0.0),
            rule="Optional on Etsy, recommended for multi-channel inventory sync",
            suggestions=suggest_sku(product),
        ),
    ]

    for f in fields:
        if f.status == "missing_required":
            issues.append(f"Missing required Etsy field: {f.label}")

    materials_list = [m.strip() for m in (product.material or "").split(",") if m.strip()][:13]
    api_payload = {
        "endpoint": "POST /v3/application/shops/{shop_id}/listings",
        "state": "draft",
        "title": product.title[:140],
        "description": product.description,
        "quantity": product.quantity,
        "price": product.price if product.price is not None else 0.0,
        "who_made": product.who_made or "i_did",
        "when_made": product.when_made or "2020_2026",
        "is_supply": False,
        "materials": materials_list,
        "tags": clean_tags,
        "shop_brand": product.brand or brand_dna.brand_name,
    }

    csv_preview = build_csv_row(
        ["TITLE", "DESCRIPTION", "PRICE", "CURRENCY_CODE", "QUANTITY", "TAGS", "MATERIALS", "SKU"],
        [
            product.title[:140],
            product.description,
            product.price,
            product.currency,
            product.quantity,
            ",".join(clean_tags),
            ",".join(materials_list),
            product.sku,
        ],
    )

    score, req_filled, req_total, missing_req, needs_review, verified = summarize_scores(fields)
    return MarketplaceValidationResult(
        marketplace="etsy",
        display_name="Etsy",
        schema_version="Open API v3 Draft",
        ready_score_pct=score,
        required_filled=req_filled,
        required_total=req_total,
        missing_required_count=missing_req,
        needs_review_count=needs_review,
        verified_count=verified,
        fields=fields,
        issues=issues,
        image_requirements=[
            "First photo should be warm, editorial, and clean (landscape 4:3 or square 1:1, >= 2000px wide).",
            "Up to 10 photos recommended showing scale, craft detail, and in-use context.",
        ],
        api_payload=api_payload,
        csv_preview=csv_preview,
    )
