"""Shopify Admin GraphQL productSet & Shopify CSV export adapter."""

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
    slugify,
    suggest_price,
    suggest_sku,
    suggest_weight,
    summarize_scores,
)


def evaluate_shopify(
    product: CanonicalProduct,
    brand_dna: BrandDNA,
) -> MarketplaceValidationResult:
    conf = product.field_confidence
    issues: list[str] = []
    handle = slugify(product.title or product.id)
    seo_title = (product.title or "")[:70]

    fields = [
        classify_field(
            key="title",
            label="Product Title",
            value=product.title,
            required=True,
            confidence=conf.get("title", 0.92 if product.title else 0.0),
            rule="Required · Clean storefront heading",
        ),
        classify_field(
            key="description",
            label="Body HTML / Story Copy",
            value=product.description,
            required=True,
            confidence=conf.get("description", 0.92 if product.description else 0.0),
            rule="Required · Supports rich HTML & Brand DNA storytelling",
        ),
        classify_field(
            key="brand",
            label="Vendor",
            value=product.brand or brand_dna.brand_name,
            required=True,
            confidence=conf.get("brand", 0.94),
            rule="Required · Storefront vendor & collection filter",
        ),
        classify_field(
            key="sku",
            label="Variant SKU",
            value=product.sku,
            required=True,
            confidence=conf.get("sku", 0.95 if product.sku else 0.0),
            rule="Required for inventory sync across channels",
            suggestions=suggest_sku(product),
        ),
        classify_field(
            key="price",
            label=f"Variant Price ({product.currency})",
            value=product.price,
            required=True,
            confidence=conf.get("price", 0.95 if product.price is not None else 0.0),
            rule="Required · Decimal price string in productSet",
            suggestions=suggest_price(product.category, product.currency),
        ),
        classify_field(
            key="tags",
            label="Collection Tags",
            value=", ".join(product.tags) if product.tags else "",
            required=False,
            confidence=0.9 if product.tags else 0.5,
            rule="Drives smart collections & storefront search",
            suggestions=[
                FieldSuggestion(
                    value=", ".join([product.category.lower().replace("_", " "), product.color.lower(), "new arrival"]),
                    rationale="Auto-curated Shopify collection tags",
                )
            ]
            if not product.tags
            else [],
        ),
        classify_field(
            key="weight_grams",
            label="Shipping Weight (g)",
            value=product.weight_grams,
            required=False,
            confidence=conf.get("weight_grams", 0.7 if product.weight_grams else 0.0),
            rule="Used for live carrier shipping rates at checkout",
            suggestions=suggest_weight(product.category),
        ),
    ]

    for f in fields:
        if f.status == "missing_required":
            issues.append(f"Missing required Shopify field: {f.label}")

    bullets_html = "".join(f"<li>{b}</li>" for b in product.bullet_points)
    description_html = f"<p>{product.description}</p>" + (f"<ul>{bullets_html}</ul>" if bullets_html else "")

    api_payload = {
        "operation": "mutation productSet($input: ProductSetInput!)",
        "variables": {
            "input": {
                "title": product.title,
                "handle": handle,
                "vendor": product.brand or brand_dna.brand_name,
                "productType": product.category.replace("_", " ").title(),
                "status": "DRAFT",
                "descriptionHtml": description_html,
                "tags": product.tags,
                "seo": {
                    "title": seo_title,
                    "description": (product.description or "")[:160],
                },
                "variants": [
                    {
                        "sku": product.sku or "UNASSIGNED-SKU",
                        "price": f"{product.price:.2f}" if product.price is not None else "0.00",
                        "optionValues": [{"optionName": "Color", "name": product.color or "Default"}],
                    }
                ],
            }
        },
    }

    csv_preview = build_csv_row(
        ["Handle", "Title", "Body (HTML)", "Vendor", "Type", "Tags", "Variant SKU", "Variant Price", "Variant Grams", "Status"],
        [
            handle,
            product.title,
            description_html,
            product.brand or brand_dna.brand_name,
            product.category.replace("_", " ").title(),
            ", ".join(product.tags),
            product.sku,
            product.price,
            product.weight_grams or "",
            "draft",
        ],
    )

    score, req_filled, req_total, missing_req, needs_review, verified = summarize_scores(fields)
    return MarketplaceValidationResult(
        marketplace="shopify",
        display_name="Shopify",
        schema_version="Admin GraphQL 2025-04",
        ready_score_pct=score,
        required_filled=req_filled,
        required_total=req_total,
        missing_required_count=missing_req,
        needs_review_count=needs_review,
        verified_count=verified,
        fields=fields,
        issues=issues,
        image_requirements=[
            "Supports editorial lifestyle & Brand DNA gallery scenes as hero images.",
            "Recommended square 1:1 (2048x2048px) or portrait 4:5 (1600x2000px) WebP.",
        ],
        api_payload=api_payload,
        csv_preview=csv_preview,
    )
