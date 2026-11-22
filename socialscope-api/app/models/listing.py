"""Canonical domain models for Social Scope v2 multi-marketplace catalog & visual studio."""

from typing import Any, Literal

from pydantic import BaseModel, Field

MarketplaceId = Literal["amazon", "shopify", "ebay", "etsy"]
ConfidenceStatus = Literal["verified", "needs_review", "missing_required"]
StudioWorkflowMode = Literal["amazon_white_hero", "ad_style_transfer", "lifestyle_studio"]
StudioEnginePreference = Literal["auto", "gemini", "comfyui", "local_fallback"]
StudioQualityMode = Literal["pristine", "fast"]
ProductScale = Literal["tabletop_small", "tabletop_medium", "apparel", "large_floor"]


class ScenePreset(BaseModel):
    label: str = Field(max_length=48)
    prompt: str = Field(max_length=600)


class BrandDNA(BaseModel):
    """Seller brand identity profile anchored across listings and ad creatives."""

    brand_name: str = Field(default="Social Scope Studio", max_length=120)
    tagline: str = Field(default="Snap once. Sell everywhere.", max_length=160)
    primary_color: str = Field(default="#D97757", pattern=r"^#[0-9A-Fa-f]{6}$")
    secondary_color: str = Field(default="#D8C3A5", pattern=r"^#[0-9A-Fa-f]{6}$")
    canvas_color: str = Field(default="#0F0E0D", pattern=r"^#[0-9A-Fa-f]{6}$")
    light_color: str = Field(default="#FAF7F2", pattern=r"^#[0-9A-Fa-f]{6}$")
    display_font: str = Field(default="Playfair Display", max_length=80)
    body_font: str = Field(default="DM Sans", max_length=80)
    tone_of_voice: list[str] = Field(
        default_factory=lambda: ["Sharp", "Direct", "Practical", "Encouraging"]
    )
    lighting_style: str = Field(
        default="Warm natural architectural side-lighting with subtle editorial shadows",
        max_length=240,
    )
    default_currency: str = Field(default="EUR", max_length=3)
    gpsr_responsible_party: str = Field(default="", max_length=240)


class FieldSuggestion(BaseModel):
    value: str
    rationale: str = ""


class ListingField(BaseModel):
    """Single marketplace attribute scored for Human-in-the-Loop (HITL) gap resolution."""

    key: str
    label: str
    value: Any = None
    status: ConfidenceStatus
    confidence: float = Field(ge=0.0, le=1.0)
    required: bool = False
    suggestions: list[FieldSuggestion] = Field(default_factory=list)
    marketplace_rule: str = ""
    help_text: str = ""


class CanonicalProduct(BaseModel):
    """Unified product representation extracted once and adapted to 4 marketplaces."""

    id: str = Field(default="draft-001", max_length=64)
    source_type: Literal["instagram", "upload", "demo"] = "upload"
    source_post_id: str | None = None
    source_caption: str = Field(default="", max_length=4000)

    title: str = Field(default="", max_length=250)
    brand: str = Field(default="", max_length=120)
    description: str = Field(default="", max_length=4000)
    bullet_points: list[str] = Field(default_factory=list)
    category: str = Field(default="HOME_DECOR", max_length=80)
    color: str = Field(default="", max_length=80)
    material: str = Field(default="", max_length=120)
    dimensions_cm: str = Field(default="", max_length=80)
    weight_grams: float | None = Field(default=None, ge=0)
    price: float | None = Field(default=None, ge=0)
    currency: str = Field(default="EUR", max_length=3)
    sku: str = Field(default="", max_length=64)
    quantity: int = Field(default=10, ge=0)
    condition: str = Field(default="NEW", max_length=32)
    tags: list[str] = Field(default_factory=list)
    who_made: str = Field(default="i_did", max_length=40)
    when_made: str = Field(default="made_to_order", max_length=40)
    gpsr_contact: str = Field(default="", max_length=240)
    image_urls: list[str] = Field(default_factory=list)

    # AI Creative Director fields (scale-aware photography & real agency ad copy)
    product_scale: ProductScale = "tabletop_medium"
    ad_headline: str = Field(default="", max_length=72)
    ad_subtext: str = Field(default="", max_length=120)
    ad_cta: str = Field(default="Shop Now", max_length=32)
    scene_presets: list[ScenePreset] = Field(default_factory=list)

    # Per-field AI confidence map populated by extractor (0.0..1.0)
    field_confidence: dict[str, float] = Field(default_factory=dict)


class MarketplaceValidationResult(BaseModel):
    marketplace: MarketplaceId
    display_name: str
    schema_version: str
    ready_score_pct: int = Field(ge=0, le=100)
    required_filled: int = Field(ge=0)
    required_total: int = Field(ge=0)
    missing_required_count: int = Field(ge=0)
    needs_review_count: int = Field(ge=0)
    verified_count: int = Field(ge=0)
    fields: list[ListingField]
    issues: list[str] = Field(default_factory=list)
    image_requirements: list[str] = Field(default_factory=list)
    api_payload: dict[str, Any] = Field(default_factory=dict)
    csv_preview: str = ""


class ExtractRequest(BaseModel):
    caption: str = Field(default="", max_length=4000)
    image_base64: str | None = Field(default=None)
    image_mime_type: str = Field(default="image/jpeg")
    brand_dna: BrandDNA = Field(default_factory=BrandDNA)
    marketplaces: list[MarketplaceId] = Field(
        default_factory=lambda: ["amazon", "shopify", "ebay", "etsy"]
    )
    demo_fixture_id: str | None = None
    client_safety_verified: bool = Field(
        default=False,
        description="Set true by client after on-device MobileNetV2 ONNX screening passes.",
    )


class ExtractResponse(BaseModel):
    provider: Literal["gemini", "demo_fallback"]
    product: CanonicalProduct
    validations: dict[MarketplaceId, MarketplaceValidationResult]
    warnings: list[str] = Field(default_factory=list)


class ImageComplianceReport(BaseModel):
    width: int
    height: int
    min_side_ok: bool
    white_background_pass: bool
    border_mean_rgb: tuple[int, int, int]
    subject_fill_ratio: float
    fill_ratio_pass: bool
    overall_pass: bool
    notes: list[str] = Field(default_factory=list)


class QualityAuditReport(BaseModel):
    passed: bool = True
    score: int = Field(default=90, ge=0, le=100)
    product_fidelity_ok: bool = True
    lighting_match_ok: bool = True
    artifacts_found: list[str] = Field(default_factory=list)
    fix_hint: str = ""
    auto_retried: bool = False


class StudioGenerateRequest(BaseModel):
    mode: StudioWorkflowMode = "amazon_white_hero"
    engine: StudioEnginePreference = "auto"
    quality: StudioQualityMode = "pristine"
    auto_qc_retry: bool = True
    product_image_base64: str
    product_mime_type: str = "image/jpeg"
    style_reference_base64: str | None = None
    style_reference_mime_type: str | None = None
    product_title: str = Field(default="Product", max_length=200)
    product_scale: ProductScale = "tabletop_medium"
    custom_prompt: str = Field(default="", max_length=1000)
    aspect_ratio: Literal["1:1", "4:5", "9:16"] = "1:1"
    brand_dna: BrandDNA = Field(default_factory=BrandDNA)
    client_safety_verified: bool = Field(default=False)


class StudioGenerateResponse(BaseModel):
    engine_used: Literal["gemini", "comfyui", "local_fallback"]
    mode: StudioWorkflowMode
    image_base64: str
    mime_type: str = "image/webp"
    compliance: ImageComplianceReport
    quality_audit: QualityAuditReport | None = None
    workflow_template: str | None = None
    notes: list[str] = Field(default_factory=list)
