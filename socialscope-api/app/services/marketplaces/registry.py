"""Unified multi-marketplace evaluation registry (Amazon, Shopify, eBay, Etsy)."""

from __future__ import annotations

from app.config import Settings
from app.models.listing import (
    BrandDNA,
    CanonicalProduct,
    MarketplaceId,
    MarketplaceValidationResult,
)
from app.services.marketplaces.amazon import evaluate_amazon
from app.services.marketplaces.ebay import evaluate_ebay
from app.services.marketplaces.etsy import evaluate_etsy
from app.services.marketplaces.shopify import evaluate_shopify


def evaluate_marketplaces(
    product: CanonicalProduct,
    brand_dna: BrandDNA,
    marketplaces: list[MarketplaceId],
    settings: Settings,
) -> dict[MarketplaceId, MarketplaceValidationResult]:
    results: dict[MarketplaceId, MarketplaceValidationResult] = {}
    for mp in marketplaces:
        if mp == "amazon":
            results["amazon"] = evaluate_amazon(
                product,
                brand_dna,
                seller_id=settings.amazon_seller_id,
                marketplace_id=settings.amazon_marketplace_id,
            )
        elif mp == "shopify":
            results["shopify"] = evaluate_shopify(product, brand_dna)
        elif mp == "ebay":
            results["ebay"] = evaluate_ebay(product, brand_dna)
        elif mp == "etsy":
            results["etsy"] = evaluate_etsy(product, brand_dna)
    return results
