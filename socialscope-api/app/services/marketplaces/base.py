"""Shared helpers for multi-marketplace schema validation and HITL field scoring."""

from __future__ import annotations

import csv
import io
import re
from typing import Any

from app.models.listing import (
    CanonicalProduct,
    ConfidenceStatus,
    FieldSuggestion,
    ListingField,
)


def slugify(text: str, max_len: int = 70) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:max_len].strip("-") or "social-scope-item"


def suggest_sku(product: CanonicalProduct) -> list[FieldSuggestion]:
    brand_code = re.sub(r"[^A-Z0-9]", "", (product.brand or "SS").upper())[:3] or "SS"
    cat_code = re.sub(r"[^A-Z0-9]", "", (product.category or "ITEM").upper())[:4] or "ITEM"
    col_code = re.sub(r"[^A-Z0-9]", "", (product.color or "STD").upper())[:3] or "STD"
    return [
        FieldSuggestion(value=f"{brand_code}-{cat_code}-{col_code}-01", rationale="Structured Brand-Category-Color SKU"),
        FieldSuggestion(value=f"{brand_code}-{col_code}-001", rationale="Compact storefront SKU"),
    ]


def suggest_dimensions(category: str) -> list[FieldSuggestion]:
    cat = (category or "").upper()
    if "BAG" in cat or "APPAREL" in cat:
        return [
            FieldSuggestion(value="24 x 18 x 8 cm", rationale="Standard compact crossbody size"),
            FieldSuggestion(value="26 x 20 x 9 cm", rationale="Everyday tablet-fit leather bag"),
            FieldSuggestion(value="30 x 22 x 10 cm", rationale="Medium structured shoulder bag"),
        ]
    if "COFFEE" in cat or "CARAFE" in cat or "HOME" in cat:
        return [
            FieldSuggestion(value="13 x 13 x 19 cm", rationale="Typical 600 ml pour-over carafe"),
            FieldSuggestion(value="11 x 11 x 16 cm", rationale="Compact 450 ml ceramic vessel"),
        ]
    return [
        FieldSuggestion(value="8 x 8 x 7 cm", rationale="Compact tabletop / jar footprint"),
        FieldSuggestion(value="12 x 10 x 6 cm", rationale="Small boxed retail unit"),
    ]


def suggest_price(category: str, currency: str) -> list[FieldSuggestion]:
    cat = (category or "").upper()
    if "BAG" in cat:
        vals = [("89.00", "Accessible artisan D2C tier"), ("118.00", "Mid-premium full-grain leather tier")]
    elif "COFFEE" in cat or "CARAFE" in cat:
        vals = [("48.00", "Boutique ceramics entry price"), ("58.00", "Hand-thrown stoneware tier")]
    else:
        vals = [("29.00", "Clean boutique everyday price"), ("38.00", "Gift-ready premium tier")]
    return [FieldSuggestion(value=v, rationale=f"{r} ({currency})") for v, r in vals]


def suggest_weight(category: str) -> list[FieldSuggestion]:
    cat = (category or "").upper()
    if "BAG" in cat:
        return [
            FieldSuggestion(value="480", rationale="Typical full-grain crossbody weight (g)"),
            FieldSuggestion(value="620", rationale="Structured leather bag with brass hardware (g)"),
        ]
    if "COFFEE" in cat or "CARAFE" in cat:
        return [
            FieldSuggestion(value="450", rationale="Standard stoneware carafe (g)"),
            FieldSuggestion(value="540", rationale="Thick-walled artisan ceramic (g)"),
        ]
    return [
        FieldSuggestion(value="180", rationale="Small retail unit + glass jar (g)"),
        FieldSuggestion(value="250", rationale="Boxed shipping-ready weight (g)"),
    ]


def classify_field(
    *,
    key: str,
    label: str,
    value: Any,
    required: bool,
    confidence: float,
    rule: str,
    help_text: str = "",
    suggestions: list[FieldSuggestion] | None = None,
    force_review: bool = False,
) -> ListingField:
    is_empty = value is None or value == "" or (isinstance(value, list) and len(value) == 0)
    status: ConfidenceStatus
    if is_empty:
        status = "missing_required" if required else "needs_review"
        eff_conf = 0.0
    elif force_review or confidence < 0.80:
        status = "needs_review"
        eff_conf = round(max(0.0, min(1.0, confidence)), 2)
    else:
        status = "verified"
        eff_conf = round(max(0.0, min(1.0, confidence)), 2)

    return ListingField(
        key=key,
        label=label,
        value=value,
        status=status,
        confidence=eff_conf,
        required=required,
        suggestions=suggestions or [],
        marketplace_rule=rule,
        help_text=help_text,
    )


def build_csv_row(headers: list[str], row: list[Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    writer.writerow(["" if v is None else str(v) for v in row])
    return buf.getvalue().strip()


def summarize_scores(fields: list[ListingField]) -> tuple[int, int, int, int, int, int]:
    req_fields = [f for f in fields if f.required]
    req_total = len(req_fields)
    req_filled = sum(1 for f in req_fields if f.status != "missing_required")
    missing_req = sum(1 for f in fields if f.status == "missing_required")
    needs_review = sum(1 for f in fields if f.status == "needs_review")
    verified = sum(1 for f in fields if f.status == "verified")

    # Weighted readiness: required coverage (70%) + verified precision (30%)
    req_ratio = (req_filled / req_total) if req_total else 1.0
    ver_ratio = (verified / len(fields)) if fields else 1.0
    score = round((req_ratio * 0.7 + ver_ratio * 0.3) * 100)
    return score, req_filled, req_total, missing_req, needs_review, verified
