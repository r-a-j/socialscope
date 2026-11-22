"""Official Google GenAI (google-genai) multimodal extraction & studio image rendering."""

from __future__ import annotations

import io
import json
import re
from typing import Any

from PIL import Image

from app.config import Settings
from app.models.listing import (
    BrandDNA,
    CanonicalProduct,
    ProductScale,
    QualityAuditReport,
    ScenePreset,
    StudioWorkflowMode,
)


def default_scene_presets_for_scale(scale: ProductScale) -> list[ScenePreset]:
    """Physically accurate studio environments matched to real-world object scale."""
    if scale == "large_floor":
        return [
            ScenePreset(
                label="Architectural Concrete Gallery",
                prompt=(
                    "Place this exact product standing naturally on a sunlit smooth brushed concrete floor "
                    "inside a spacious minimalist architectural showroom, crisp warm morning side-light casting "
                    "realistic ground shadows across the concrete, clean plaster wall far behind, matching daylight reflections"
                ),
            ),
            ScenePreset(
                label="Sunlit European Courtyard",
                prompt=(
                    "Place this exact product resting naturally on warm sunlit limestone cobblestones in a quiet "
                    "minimalist European courtyard, golden-hour sunlight casting natural directional shadows on the ground, "
                    "soft-focus warm sandstone architecture behind, matching golden light reflections on the product"
                ),
            ),
            ScenePreset(
                label="Seamless Studio Cyclorama",
                prompt=(
                    "Place this exact product standing on a clean warm-grey seamless commercial cyclorama studio floor "
                    "with overhead softbox lighting, crisp rim highlights, realistic grounded floor shadow directly beneath, "
                    "high-craft editorial lookbook photography"
                ),
            ),
        ]
    if scale == "apparel":
        return [
            ScenePreset(
                label="Minimalist Showroom",
                prompt=(
                    "Present this exact garment in a clean sunlit minimalist fashion atelier with warm limewash walls, "
                    "soft architectural window daylight, natural fabric folds and soft grounded shadow, editorial lookbook mood"
                ),
            ),
            ScenePreset(
                label="Editorial Stone Backdrop",
                prompt=(
                    "Present this exact garment against a honed travertine architectural backdrop with warm golden side-lighting, "
                    "crisp fabric texture detail, refined luxury fashion campaign lighting"
                ),
            ),
            ScenePreset(
                label="Clean Studio Softbox",
                prompt=(
                    "Present this exact garment in a bright seamless warm-ivory fashion studio with diffused commercial softbox lighting, "
                    "true-to-life color accuracy, crisp stitching detail, magazine editorial styling"
                ),
            ),
        ]
    if scale == "tabletop_small":
        return [
            ScenePreset(
                label="Honed Travertine Pedestal",
                prompt=(
                    "Place this exact product resting naturally on a honed warm travertine stone block with crisp morning "
                    "architectural side-lighting, subtle macro depth of field, warm plaster wall behind, matching warm specular highlights"
                ),
            ),
            ScenePreset(
                label="Obsidian Acrylic Studio",
                prompt=(
                    "Place this exact product on a matte dark obsidian acrylic surface with subtle soft reflection beneath, "
                    "precision overhead commercial softbox lighting, crisp rim highlights, luxury cosmetic lookbook feel"
                ),
            ),
            ScenePreset(
                label="Warm Gallery Daylight",
                prompt=(
                    "Place this exact product on pale sandstone steps bathed in soft golden-hour window sunlight, "
                    "delicate leaf shadows far in the background, airy gallery paper tone, matching natural highlights"
                ),
            ),
        ]
    return [
        ScenePreset(
            label="Travertine Plinth",
            prompt=(
                "Place this exact product resting naturally on a honed warm travertine stone plinth with crisp morning "
                "architectural side-lighting, realistic grounded shadow on the stone, warm basalt backdrop, matching warm light reflections"
            ),
        ),
        ScenePreset(
            label="Brushed Concrete Studio",
            prompt=(
                "Place this exact product on a raw brushed concrete pedestal with dramatic directional studio rim light, "
                "moody warm charcoal studio backdrop, realistic contact shadow and matching surface reflections"
            ),
        ),
        ScenePreset(
            label="Gallery Daylight",
            prompt=(
                "Place this exact product resting on pale sandstone steps with natural golden-hour window shadows, "
                "airy gallery atmosphere, clean upper negative space, realistic grounded shadows and matching daylight"
            ),
        ),
    ]


def _clean_word_truncate(text: str, max_len: int) -> str:
    clean = " ".join(text.split()).strip()
    if len(clean) <= max_len:
        return clean
    cut = clean[:max_len].rsplit(" ", 1)[0].strip(" -–—,:;")
    return cut or clean[:max_len].strip()


def infer_product_scale(category: str, text: str) -> ProductScale:
    hay = f"{category} {text}".lower()
    if any(
        k in hay
        for k in (
            "bike",
            "bicycle",
            "mtb",
            "scooter",
            "chair",
            "sofa",
            "table",
            "desk",
            "cabinet",
            "luggage",
            "suitcase",
            "guitar",
            "stroller",
            "treadmill",
            "lamp_floor",
            "furniture",
        )
    ):
        return "large_floor"
    if any(k in hay for k in ("shirt", "jacket", "hoodie", "dress", "coat", "sweater", "jeans", "apparel", "trouser")):
        return "apparel"
    if any(k in hay for k in ("ring", "necklace", "watch", "earring", "serum", "balm", "perfume", "lipstick", "cream", "oil", "jewelry")):
        return "tabletop_small"
    return "tabletop_medium"


class GeminiImageQuotaUnavailableError(RuntimeError):
    """Raised when the configured API key has 0/0 quota for Gemini image generation (Free Tier)."""


def _extract_json_block(raw_text: str) -> dict[str, Any]:
    text = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


async def extract_product_with_gemini(
    *,
    caption: str,
    image_bytes: bytes | None,
    image_mime: str,
    brand_dna: BrandDNA,
    settings: Settings,
) -> tuple[CanonicalProduct, str]:
    """Use official google-genai SDK with automatic model waterfall across Flash-Lite & Flash."""
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)

    system_prompt = (
        "You are an expert e-commerce catalog architect for Amazon SP-API, Shopify, eBay, and Etsy. "
        "Extract factual product attributes from the user's image and/or social caption. "
        "NEVER fabricate SKU, price, weight, dimensions, or EU GPSR contact if not explicitly stated; "
        "leave unknown fields empty/null and assign field_confidence 0.0 so the human reviewer fills them. "
        f"Brand context: {brand_dna.brand_name} ({', '.join(brand_dna.tone_of_voice)}). "
        "Respond strictly with valid JSON matching this schema:\n"
        "{\n"
        '  "title": "concise factual product title <= 140 chars",\n'
        '  "brand": "brand name",\n'
        '  "description": "editorial yet factual 2-3 sentence storefront description",\n'
        '  "bullet_points": ["3 to 5 factual bullet points"],\n'
        '  "category": "UPPER_SNAKE_CASE Amazon productType e.g. HANDBAG, COFFEE_CARAFE, SHIRT, HOME_DECOR",\n'
        '  "color": "primary color",\n'
        '  "material": "primary material(s)",\n'
        '  "dimensions_cm": "L x W x H cm or empty string if uncertain",\n'
        '  "weight_grams": null or number,\n'
        '  "price": null or number,\n'
        '  "currency": "EUR or USD",\n'
        '  "sku": "",\n'
        '  "tags": ["6 to 10 concise <=20 char Etsy/Shopify search tags"],\n'
        '  "product_scale": "EXACTLY one of: tabletop_small | tabletop_medium | apparel | large_floor (use large_floor for bikes, furniture, luggage, large sports gear)",\n'
        '  "ad_headline": "punchy 3 to 5 word agency campaign headline (complete words, NEVER cut mid-word, e.g. Ride Bold. Stand Apart.)",\n'
        '  "ad_subtext": "crisp 4 to 8 word editorial campaign subtitle (NOT just a single raw material word)",\n'
        '  "ad_cta": "2 to 3 word call-to-action button label",\n'
        '  "scene_presets": [\n'
        '    {"label": "Short 2-3 word scene title", "prompt": "Describe ONLY the physically scale-accurate empty environment, floor/surface material, lighting angle, shadows, and clean backdrop for THIS object scale (e.g. sunlit forest gravel trail, architectural concrete showroom floor, honed travertine plinth). Do NOT describe the product itself inside the scene prompt."}\n'
        '  ],\n'
        '  "field_confidence": {"title": 0.95, "brand": 0.9, "material": 0.85, "color": 0.9, "dimensions_cm": 0.0, "weight_grams": 0.0, "price": 0.0, "sku": 0.0}\n'
        "}"
    )

    parts: list[Any] = [system_prompt]
    if caption.strip():
        parts.append(f"Social caption / product notes:\n{caption.strip()}")
    if image_bytes:
        parts.append(types.Part.from_bytes(data=image_bytes, mime_type=image_mime))

    last_exc: Exception | None = None
    response = None
    model_used = settings.gemini_text_model
    for candidate_model in settings.text_model_chain:
        try:
            response = client.models.generate_content(
                model=candidate_model,
                contents=parts,
                config=types.GenerateContentConfig(
                    temperature=0.2,
                    response_mime_type="application/json",
                ),
            )
            if response and (response.text or "").strip():
                model_used = candidate_model
                break
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            continue

    if response is None or not (response.text or "").strip():
        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Gemini extraction returned empty response across all fallback models.")

    data = _extract_json_block(response.text or "{}")
    title_val = str(data.get("title") or "").strip()
    cat_val = str(data.get("category") or "HOME_DECOR").strip().upper().replace(" ", "_")
    raw_scale = str(data.get("product_scale") or "").strip().lower()
    scale: ProductScale = (
        raw_scale  # type: ignore[assignment]
        if raw_scale in ("tabletop_small", "tabletop_medium", "apparel", "large_floor")
        else infer_product_scale(cat_val, f"{title_val} {caption}")
    )

    parsed_presets: list[ScenePreset] = []
    for item in data.get("scene_presets") or []:
        if isinstance(item, dict) and str(item.get("label") or "").strip() and str(item.get("prompt") or "").strip():
            parsed_presets.append(
                ScenePreset(
                    label=str(item["label"]).strip()[:48],
                    prompt=str(item["prompt"]).strip()[:600],
                )
            )
    if len(parsed_presets) < 2:
        parsed_presets = default_scene_presets_for_scale(scale)

    raw_headline = str(data.get("ad_headline") or "").strip()
    ad_headline = _clean_word_truncate(raw_headline or title_val or "New Studio Release", 42)
    raw_subtext = str(data.get("ad_subtext") or "").strip()
    ad_subtext = _clean_word_truncate(raw_subtext or brand_dna.tagline, 80)
    ad_cta = str(data.get("ad_cta") or "Shop the Collection").strip()[:32]

    product = CanonicalProduct(
        source_type="upload",
        source_caption=caption,
        title=title_val,
        brand=str(data.get("brand") or brand_dna.brand_name).strip(),
        description=str(data.get("description") or "").strip(),
        bullet_points=[str(b).strip() for b in (data.get("bullet_points") or []) if str(b).strip()][:5],
        category=cat_val,
        color=str(data.get("color") or "").strip(),
        material=str(data.get("material") or "").strip(),
        dimensions_cm=str(data.get("dimensions_cm") or "").strip(),
        weight_grams=data.get("weight_grams"),
        price=data.get("price"),
        currency=str(data.get("currency") or brand_dna.default_currency).upper()[:3],
        sku=str(data.get("sku") or "").strip(),
        tags=[str(t).strip()[:20] for t in (data.get("tags") or []) if str(t).strip()][:13],
        gpsr_contact=brand_dna.gpsr_responsible_party,
        product_scale=scale,
        ad_headline=ad_headline,
        ad_subtext=ad_subtext,
        ad_cta=ad_cta,
        scene_presets=parsed_presets[:4],
        field_confidence={
            str(k): float(max(0.0, min(1.0, float(v))))
            for k, v in (data.get("field_confidence") or {}).items()
            if isinstance(v, (int, float))
        },
    )
    return product, model_used


def build_heuristic_extraction(
    caption: str,
    brand_dna: BrandDNA,
) -> CanonicalProduct:
    """Deterministic parser when Gemini API key is absent (keeps demo & tests reliable)."""
    clean = caption.strip()
    price_match = re.search(r"(?:€|\$|EUR|USD)\s?(\d+(?:\.\d{1,2})?)", clean, re.IGNORECASE)
    price_val = float(price_match.group(1)) if price_match else None
    currency = "USD" if "$" in clean else brand_dna.default_currency

    hashtags = [h.lstrip("#").replace("_", " ")[:20] for h in re.findall(r"#[A-Za-z0-9_]+", clean)]
    plain = re.sub(r"#[A-Za-z0-9_]+", "", clean).strip()
    first_sentence = re.split(r"[.!?\n]", plain)[0].strip() if plain else f"{brand_dna.brand_name} Studio Piece"
    title = first_sentence[:110] if len(first_sentence) >= 8 else f"{brand_dna.brand_name} Artisan Product"

    lower = clean.lower()
    category = "HOME_DECOR"
    if any(k in lower for k in ("bag", "tote", "crossbody", "wallet")):
        category = "HANDBAG"
    elif any(k in lower for k in ("coffee", "mug", "carafe", "ceramic", "cup")):
        category = "COFFEE_CARAFE"
    elif any(k in lower for k in ("shirt", "jacket", "hoodie", "dress")):
        category = "SHIRT"
    elif any(k in lower for k in ("balm", "serum", "cream", "oil")):
        category = "SKIN_MOISTURIZER"

    color = ""
    for col in ("Saddle Tan", "Matte Black", "Obsidian", "Ivory", "Terracotta", "Sage", "Amber", "Oat", "Sandstone"):
        if col.lower() in lower:
            color = col
            break

    material = ""
    for mat in ("Full-Grain Leather", "Leather", "Stoneware Ceramic", "Ceramic", "Stainless Steel", "Organic Cotton", "Glass"):
        if mat.lower() in lower:
            material = mat
            break

    bullets = [s.strip() for s in re.split(r"[.!?]+", plain) if len(s.strip()) > 16][:4]
    if len(bullets) < 3:
        bullets.append(f"Designed under {brand_dna.brand_name} quality and visual consistency guidelines")

    scale = infer_product_scale(category, f"{title} {clean}")
    return CanonicalProduct(
        source_type="upload",
        source_caption=clean,
        title=title,
        brand=brand_dna.brand_name,
        description=plain or f"Crafted product presented by {brand_dna.brand_name}.",
        bullet_points=bullets,
        category=category,
        color=color,
        material=material,
        price=price_val,
        currency=currency,
        sku="",
        tags=hashtags[:10] if hashtags else [category.lower().replace("_", " "), "artisan", "small batch"],
        gpsr_contact=brand_dna.gpsr_responsible_party,
        product_scale=scale,
        ad_headline=_clean_word_truncate(title, 36),
        ad_subtext=_clean_word_truncate(f"{material} · {brand_dna.tagline}" if material else brand_dna.tagline, 72),
        ad_cta="Shop the Collection",
        scene_presets=default_scene_presets_for_scale(scale),
        field_confidence={
            "title": 0.84 if clean else 0.5,
            "brand": 0.90,
            "description": 0.82 if plain else 0.5,
            "bullet_points": 0.78 if len(bullets) >= 3 else 0.55,
            "category": 0.85,
            "color": 0.88 if color else 0.0,
            "material": 0.86 if material else 0.0,
            "dimensions_cm": 0.0,
            "weight_grams": 0.0,
            "price": 0.92 if price_val is not None else 0.0,
            "sku": 0.0,
            "gpsr_contact": 0.9 if brand_dna.gpsr_responsible_party else 0.0,
        },
    )


async def generate_studio_image_with_gemini(
    *,
    product_bytes: bytes,
    style_reference_bytes: bytes | None,
    mode: StudioWorkflowMode,
    product_title: str,
    product_scale: ProductScale = "tabletop_medium",
    custom_prompt: str,
    aspect_ratio: str,
    brand_dna: BrandDNA,
    settings: Settings,
) -> tuple[bytes, str]:
    """Serverless product photography & Ad-Style Transfer via Nano Banana 2 / Gemini image cascade."""
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    prod_img = Image.open(io.BytesIO(product_bytes)).convert("RGB")
    contents: list[Any] = [prod_img]

    scale_rule = (
        "Maintain true life-size floor-standing scale on a wide, completely clean swept ground surface (NEVER shrink onto a tabletop)."
        if product_scale == "large_floor"
        else "Maintain accurate physical scale resting solidly on a clean, swept surface."
    )

    if mode == "amazon_white_hero":
        prompt = (
            f"Create an ultra-clean commercial e-commerce main hero photograph of the exact product ({product_title}) "
            "from the input image. Isolate the product with 100% geometric, color, and brand-decal fidelity, cleaning through any spokes or gaps. "
            "Place it centered on a pure solid white (#FFFFFF) seamless studio background with only a subtle, "
            "natural soft contact shadow directly beneath the product. Product should occupy ~85% of the frame height. "
            "No text overlays, no watermarks, no extra props, zero ground debris, razor-sharp commercial catalog lighting."
        )
    elif mode == "ad_style_transfer" and style_reference_bytes is not None:
        style_img = Image.open(io.BytesIO(style_reference_bytes)).convert("RGB")
        contents.append(style_img)
        prompt = (
            f"Create a museum-grade commercial advertisement photograph featuring the EXACT product ({product_title}) "
            "from Image 1. Preserve the product's exact shape, material, color, and brand lettering unchanged. "
            f"{scale_rule} "
            "Adopt the lighting direction, color grade, surface material, composition mood, and editorial atmosphere "
            "from Image 2 (the reference ad style), harmonized with brand aesthetic "
            f"({brand_dna.lighting_style}, accent mood {brand_dna.primary_color} / {brand_dna.secondary_color}). "
            "Keep the surface directly beneath and around the product completely swept and empty with zero loose debris or stray objects. "
            "Do NOT render any text, watermarks, or fake brand words on the image. "
            f"Target framing ratio {aspect_ratio}. {custom_prompt}".strip()
        )
    else:
        prompt = (
            f"Create a high-end editorial lifestyle product photograph of the EXACT product ({product_title}) "
            "from the input image, preserving all physical geometry, brand decals, and surface textures faithfully while relighting naturally. "
            f"{scale_rule} "
            f"Lighting and aesthetic direction: {brand_dna.lighting_style}. "
            "Keep the ground directly beneath and around the base completely swept and empty with zero loose debris, zero extra objects, and natural directional shadows. "
            f"Medium-format commercial photography look, clean negative space, zero text overlays, framing {aspect_ratio}. "
            f"{custom_prompt}".strip()
        )

    contents.append(prompt)
    last_exc: Exception | None = None
    saw_quota_zero = False

    for candidate_model in settings.image_model_chain:
        try:
            response = client.models.generate_content(
                model=candidate_model,
                contents=contents,
                config=types.GenerateContentConfig(response_modalities=["IMAGE"]),
            )
            for candidate in response.candidates or []:
                for part in candidate.content.parts or []:
                    if getattr(part, "inline_data", None) and part.inline_data.data:
                        raw_out = part.inline_data.data
                        with Image.open(io.BytesIO(raw_out)) as im:
                            buf = io.BytesIO()
                            im.convert("RGB").save(buf, format="WEBP", quality=92, method=6)
                            return buf.getvalue(), candidate_model
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            msg = str(exc)
            if "429" in msg or "RESOURCE_EXHAUSTED" in msg or "quota" in msg.lower():
                saw_quota_zero = True
            continue

    if saw_quota_zero:
        raise GeminiImageQuotaUnavailableError(
            "Gemini image models require Tier 1 billing (Free Tier image quota is 0/0)."
        )
    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Gemini image model returned no image bytes.")


async def distill_ad_style_prompt(
    *,
    style_reference_bytes: bytes,
    style_mime: str,
    brand_dna: BrandDNA,
    settings: Settings,
) -> str:
    """Use free-tier Gemini Vision (3.5 Flash Lite) to extract lighting & surface mood from a reference ad."""
    if not settings.has_gemini:
        return ""

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    instruction = (
        "Analyze ONLY the photography art direction of this reference advertisement: "
        "lighting direction and warmth, pedestal or surface material, backdrop texture and color palette, "
        "shadow softness, and camera mood. Do NOT mention the original product, brand name, or any text overlays. "
        f"Harmonize subtly with {brand_dna.lighting_style}. "
        "Return a single concise comma-separated photographic scene description under 45 words."
    )
    parts: list[Any] = [
        instruction,
        types.Part.from_bytes(data=style_reference_bytes, mime_type=style_mime or "image/jpeg"),
    ]
    for candidate_model in settings.text_model_chain:
        try:
            resp = client.models.generate_content(
                model=candidate_model,
                contents=parts,
                config=types.GenerateContentConfig(temperature=0.3, max_output_tokens=100),
            )
            text = (resp.text or "").strip().replace("\n", " ")
            if text:
                return text[:320]
        except Exception as exc:  # noqa: BLE001
            _ = exc
            continue
    return ""


async def compile_kontext_edit_prompt(
    *,
    mode: StudioWorkflowMode,
    product_title: str,
    product_scale: ProductScale,
    user_direction: str,
    style_cue: str,
    brand_dna: BrandDNA,
    fix_hint: str = "",
    settings: Settings,
) -> str:
    """Compile a concise, Black-Forest-Labs-grade FLUX.1-Kontext edit instruction (55-80 words)."""
    if mode == "amazon_white_hero":
        base = (
            f"Replace the entire background around the {product_title} with a seamless pure solid white (#FFFFFF) "
            "commercial studio sweep. Remove all original background clutter including through spokes, handles, or gaps. "
            "Preserve the exact product geometry, colors, brand decals, and details completely unchanged. "
            "Center the product cleanly with even commercial studio softbox lighting, completely clean empty white floor "
            "under the base with only a soft natural contact shadow, zero debris, zero props, zero text."
        )
        return f"{base} {fix_hint}".strip()

    ground_rule = (
        "standing upright on a completely clean, smooth, swept full-size ground surface at true life-size scale"
        if product_scale == "large_floor"
        else "resting solidly on a completely clean, clear surface at accurate physical scale"
    )
    fallback_prompt = (
        f"Replace the entire background around the exact {product_title} while preserving its exact shape, colors, "
        "brand decals, and mechanical details unchanged, and physically relight the product to match the new scene. "
        f"Place it {ground_rule} in this setting: {user_direction or style_cue or brand_dna.lighting_style}. "
        "Keep the ground directly beneath and around the base completely swept and empty with zero loose debris, zero extra objects, "
        "accurate perspective, natural directional shadows, and matching reflections. Zero text or watermarks."
    )
    if fix_hint:
        fallback_prompt = f"{fallback_prompt} Critical fix: {fix_hint}."

    if not settings.has_gemini:
        return fallback_prompt

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    compiler_instruction = (
        "You are an expert FLUX.1-Kontext prompt engineer. Rewrite the user's photography request into ONE tight, "
        "surgical edit instruction (STRICTLY 55 to 80 words) following Black Forest Labs Kontext rules:\n"
        "1. Start with a direct edit verb ('Replace the entire background around the exact ...').\n"
        "2. Explicitly preserve the product's exact shape, colors, brand lettering, and details unchanged while cleaning through all spokes/openings.\n"
        "3. Specify physically accurate scale and ground contact (NEVER put a full-size floor product on a tabletop).\n"
        "4. Explicitly require a completely clean, swept surface beneath the product with ZERO debris, ZERO loose objects, and realistic shadows/relighting.\n"
        "5. Output ONLY the final prompt text with no quotes or markdown.\n"
        f"Product: {product_title} (scale: {product_scale})\n"
        f"Direction: {user_direction or 'Clean luxury studio environment'}\n"
        f"Style cue: {style_cue or brand_dna.lighting_style}\n"
        f"Retry fix hint: {fix_hint or 'none'}"
    )
    for candidate_model in settings.text_model_chain:
        try:
            resp = client.models.generate_content(
                model=candidate_model,
                contents=[compiler_instruction],
                config=types.GenerateContentConfig(temperature=0.2, max_output_tokens=150),
            )
            compiled = " ".join((resp.text or "").split()).strip().strip('"')
            if 25 <= len(compiled) <= 650:
                return compiled
        except Exception as exc:  # noqa: BLE001
            _ = exc
            continue
    return fallback_prompt


async def inspect_rendered_creative(
    *,
    original_bytes: bytes,
    original_mime: str,
    rendered_bytes: bytes,
    product_title: str,
    mode: StudioWorkflowMode,
    settings: Settings,
) -> QualityAuditReport | None:
    """Free-tier Gemini Vision QA inspector catching debris blobs, floating physics, or product distortion."""
    if not settings.has_gemini:
        return None

    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key)
    qa_prompt = (
        f"Compare Image 1 (original photo of '{product_title}') with Image 2 (AI-rendered commercial studio shot, mode={mode}). "
        "Inspect strictly like a senior e-commerce art director deciding if a paying brand can publish Image 2:\n"
        "- Are there ANY weird AI artifacts, stray blobs, debris, melted scraps, or extra objects near the tires/base/edges?\n"
        "- Are there duplicate ghost products or leftover original background clutter trapped in spokes/gaps?\n"
        "- Is the product's geometry/color faithful and physically grounded with plausible lighting and shadows?\n"
        "Respond strictly with JSON:\n"
        '{"passed": true/false, "score": 0-100, "product_fidelity_ok": true/false, "lighting_match_ok": true/false, '
        '"artifacts_found": ["short specific defect if any"], "fix_hint": "concise 10-18 word correction instruction if passed is false, else empty string"}\n'
        "Set passed=false if score < 80 OR if any obvious artifact/debris/duplicate/floating defect exists."
    )
    parts: list[Any] = [
        qa_prompt,
        types.Part.from_bytes(data=original_bytes, mime_type=original_mime or "image/jpeg"),
        types.Part.from_bytes(data=rendered_bytes, mime_type="image/webp"),
    ]
    for candidate_model in settings.text_model_chain:
        try:
            resp = client.models.generate_content(
                model=candidate_model,
                contents=parts,
                config=types.GenerateContentConfig(
                    temperature=0.1,
                    response_mime_type="application/json",
                ),
            )
            data = _extract_json_block(resp.text or "{}")
            score = max(0, min(100, int(data.get("score", 85))))
            artifacts = [str(a).strip() for a in (data.get("artifacts_found") or []) if str(a).strip()][:5]
            passed = bool(data.get("passed", score >= 80)) and score >= 80 and not artifacts
            return QualityAuditReport(
                passed=passed,
                score=score,
                product_fidelity_ok=bool(data.get("product_fidelity_ok", True)),
                lighting_match_ok=bool(data.get("lighting_match_ok", True)),
                artifacts_found=artifacts,
                fix_hint=str(data.get("fix_hint") or "").strip()[:220],
            )
        except Exception as exc:  # noqa: BLE001
            _ = exc
            continue
    return None
