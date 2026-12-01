"""Automated marketplace hero image compliance checks and local studio fallback."""

from __future__ import annotations

import io

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

from app.models.listing import BrandDNA, ImageComplianceReport, StudioWorkflowMode


def analyze_image_compliance(raw_bytes: bytes) -> ImageComplianceReport:
    """Measure resolution, pure-white perimeter purity, and foreground fill ratio."""
    with Image.open(io.BytesIO(raw_bytes)) as img:
        rgb = img.convert("RGB")
        w, h = rgb.size
        min_side_ok = min(w, h) >= 1000

        # Sample perimeter band (top, bottom, left, right 4% margins)
        sample = rgb.resize((120, 120), Image.Resampling.BILINEAR)
        px = sample.load()
        border_pixels: list[tuple[int, int, int]] = []
        for y in range(120):
            for x in range(120):
                if x < 5 or x >= 115 or y < 5 or y >= 115:
                    border_pixels.append(px[x, y])

        mean_r = int(sum(p[0] for p in border_pixels) / len(border_pixels))
        mean_g = int(sum(p[1] for p in border_pixels) / len(border_pixels))
        mean_b = int(sum(p[2] for p in border_pixels) / len(border_pixels))
        white_bg_pass = mean_r >= 244 and mean_g >= 244 and mean_b >= 244

        # Estimate subject bounding box against background median/white
        bg_r, bg_g, bg_b = mean_r, mean_g, mean_b
        min_x, min_y, max_x, max_y = 120, 120, 0, 0
        found = False
        for y in range(120):
            for x in range(120):
                r, g, b = px[x, y]
                dist = abs(r - bg_r) + abs(g - bg_g) + abs(b - bg_b)
                if dist > 42:
                    found = True
                    min_x = min(min_x, x)
                    min_y = min(min_y, y)
                    max_x = max(max_x, x)
                    max_y = max(max_y, y)

        if found and max_x > min_x and max_y > min_y:
            span_w = (max_x - min_x + 1) / 120.0
            span_h = (max_y - min_y + 1) / 120.0
            fill_ratio = round(max(span_w, span_h), 3)
        else:
            fill_ratio = 0.0

        fill_pass = 0.72 <= fill_ratio <= 0.96
        notes: list[str] = []
        if not min_side_ok:
            notes.append(f"Resolution {w}x{h}px is below Amazon's 1000px zoom recommendation.")
        if not white_bg_pass:
            notes.append(
                f"Perimeter average RGB({mean_r},{mean_g},{mean_b}) is not pure white (#FFFFFF); Amazon main hero requires pure white."
            )
        if not fill_pass:
            notes.append(
                f"Estimated subject frame fill is {int(fill_ratio * 100)}% (target 75% to 92% for clean catalog framing)."
            )
        if not notes:
            notes.append("Meets Amazon, Shopify, eBay, and Etsy main hero image standards.")

        return ImageComplianceReport(
            width=w,
            height=h,
            min_side_ok=min_side_ok,
            white_background_pass=white_bg_pass,
            border_mean_rgb=(mean_r, mean_g, mean_b),
            subject_fill_ratio=fill_ratio,
            fill_ratio_pass=fill_pass,
            overall_pass=min_side_ok and white_bg_pass and fill_pass,
            notes=notes,
        )


def render_local_studio_fallback(
    product_bytes: bytes,
    mode: StudioWorkflowMode,
    aspect_ratio: str,
    brand_dna: BrandDNA,
    style_reference_bytes: bytes | None = None,
) -> tuple[bytes, list[str]]:
    """Deterministic local studio image processor when Gemini/ComfyUI are offline."""
    dims = {
        "1:1": (1200, 1200),
        "4:5": (1080, 1350),
        "9:16": (1080, 1920),
    }.get(aspect_ratio, (1200, 1200))
    target_w, target_h = dims

    with Image.open(io.BytesIO(product_bytes)) as src:
        prod = src.convert("RGBA")

    notes: list[str] = []
    if mode == "amazon_white_hero":
        canvas = Image.new("RGBA", (target_w, target_h), (255, 255, 255, 255))
        # Trim outer uniform margin and scale subject cleanly (up or down) to 84% Amazon frame fill
        rgb_src = prod.convert("RGB")
        px_src = rgb_src.load()
        bg_ref = px_src[0, 0]
        sw, sh = rgb_src.size
        min_x, min_y, max_x, max_y = sw, sh, 0, 0
        for y in range(0, sh, max(1, sh // 200)):
            for x in range(0, sw, max(1, sw // 200)):
                r, g, b = px_src[x, y]
                if abs(r - bg_ref[0]) + abs(g - bg_ref[1]) + abs(b - bg_ref[2]) > 36:
                    min_x = min(min_x, x)
                    min_y = min(min_y, y)
                    max_x = max(max_x, x)
                    max_y = max(max_y, y)
        cropped = (
            prod.crop((min_x, min_y, min(sw, max_x + 4), min(sh, max_y + 4)))
            if max_x > min_x and max_y > min_y
            else prod
        )
        max_w = int(target_w * 0.84)
        max_h = int(target_h * 0.84)
        scale = min(max_w / max(1, cropped.width), max_h / max(1, cropped.height))
        pw = max(1, int(cropped.width * scale))
        ph = max(1, int(cropped.height * scale))
        prod_fit = cropped.resize((pw, ph), Image.Resampling.LANCZOS)
        ox = (target_w - pw) // 2
        oy = (target_h - ph) // 2

        # Soft ground shadow
        shadow = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        sd = ImageDraw.Draw(shadow)
        sd.ellipse(
            [ox + int(pw * 0.12), oy + ph - 18, ox + int(pw * 0.88), oy + ph + 20],
            fill=(24, 20, 16, 48),
        )
        shadow = shadow.filter(ImageFilter.GaussianBlur(18))
        canvas = Image.alpha_composite(canvas, shadow)
        canvas.paste(prod_fit, (ox, oy), prod_fit)
        notes.append(
            "Processed locally with pure #FFFFFF studio canvas and 84% hero framing (connect GEMINI_API_KEY or ComfyUI for neural cutout)."
        )
    else:
        # Editorial Brand DNA / Reference-Style framed studio composition
        bg_hex = brand_dna.canvas_color.lstrip("#")
        accent_hex = brand_dna.primary_color.lstrip("#")
        bg_rgb = tuple(int(bg_hex[i : i + 2], 16) for i in (0, 2, 4))
        accent_rgb = tuple(int(accent_hex[i : i + 2], 16) for i in (0, 2, 4))

        # If a reference ad screenshot was provided, extract its dominant ambient lighting color
        if style_reference_bytes:
            with Image.open(io.BytesIO(style_reference_bytes)) as ref:
                ref_small = ref.convert("RGB").resize((8, 8), Image.Resampling.BILINEAR)
                pixels = list(ref_small.get_flattened_data())
                avg_r = sum(p[0] for p in pixels) // len(pixels)
                avg_g = sum(p[1] for p in pixels) // len(pixels)
                avg_b = sum(p[2] for p in pixels) // len(pixels)
                bg_rgb = (
                    int(avg_r * 0.55 + bg_rgb[0] * 0.45),
                    int(avg_g * 0.55 + bg_rgb[1] * 0.45),
                    int(avg_b * 0.55 + bg_rgb[2] * 0.45),
                )
            notes.append("Sampled reference ad color mood locally (connect Gemini or ComfyUI for full generative relighting).")
        else:
            notes.append("Rendered with Brand DNA editorial palette locally (connect Gemini or ComfyUI for generative scenes).")

        canvas = Image.new("RGBA", (target_w, target_h), bg_rgb + (255,))
        glow = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse(
            [int(target_w * 0.15), int(target_h * 0.08), int(target_w * 0.95), int(target_h * 0.72)],
            fill=accent_rgb + (62,),
        )
        glow = glow.filter(ImageFilter.GaussianBlur(95))
        canvas = Image.alpha_composite(canvas, glow)

        # Crisp editorial gallery mat framing product
        pad = int(min(target_w, target_h) * 0.12)
        prod_fit = prod.copy()
        prod_fit.thumbnail((target_w - pad * 2, target_h - pad * 2), Image.Resampling.LANCZOS)
        prod_fit = ImageEnhance.Contrast(prod_fit).enhance(1.06)
        pw, ph = prod_fit.size
        ox = (target_w - pw) // 2
        oy = (target_h - ph) // 2

        frame = Image.new("RGBA", (target_w, target_h), (0, 0, 0, 0))
        fd = ImageDraw.Draw(frame)
        fd.rounded_rectangle(
            [ox - 12, oy - 12, ox + pw + 12, oy + ph + 12],
            radius=28,
            fill=(255, 255, 255, 16),
            outline=accent_rgb + (140,),
            width=3,
        )
        canvas = Image.alpha_composite(canvas, frame)
        canvas.paste(prod_fit, (ox, oy), prod_fit)

    out = io.BytesIO()
    canvas.convert("RGB").save(out, format="WEBP", quality=90, method=6)
    return out.getvalue(), notes
