"""Pre-processing utilities that normalize orientation, clarity, and framing before AI studio rendering."""

from __future__ import annotations

import io

from PIL import Image, ImageFilter, ImageOps

ASPECT_DIMENSIONS: dict[str, tuple[int, int]] = {
    "1:1": (1024, 1024),
    "4:5": (896, 1152),
    "9:16": (768, 1344),
}


def preprocess_for_studio(
    raw_bytes: bytes,
    *,
    aspect_ratio: str = "1:1",
    pad_to_aspect: bool = False,
    max_long_edge: int = 1536,
) -> tuple[bytes, str]:
    """
    Prepare a user's smartphone photo for clean 3D multimodal editing (FLUX.1-Kontext / Gemini Image):
    1. Apply EXIF orientation so rotated phone shots stand upright.
    2. Normalize oversized phone captures cleanly down to max_long_edge using Lanczos before sharpening.
    3. Apply mild edge-preserving unsharp mask so small brand decals/stitching stay crisp through VAE encoding.
    4. Keep native framing intact for FluxKontextImageScale (avoiding artificial letterbox seams), or
       optionally pad cleanly to the target aspect ratio with a soft neutral matte when requested.
    """
    with Image.open(io.BytesIO(raw_bytes)) as opened:
        im = ImageOps.exif_transpose(opened).convert("RGB")

    if max(im.width, im.height) > max_long_edge:
        im.thumbnail((max_long_edge, max_long_edge), Image.Resampling.LANCZOS)

    # Gentle micro-contrast sharpening for logos & stitching without introducing ringing halos
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=45, threshold=3))

    target_w, target_h = ASPECT_DIMENSIONS.get(aspect_ratio, (1024, 1024))
    if not pad_to_aspect:
        buf = io.BytesIO()
        im.save(buf, format="PNG")
        return buf.getvalue(), "image/png"

    src_ratio = im.width / max(1, im.height)
    tgt_ratio = target_w / target_h

    # If ratios are already very close (<8% diff), resize directly without padding bands
    if abs(src_ratio - tgt_ratio) / tgt_ratio < 0.08:
        fitted = ImageOps.fit(im, (target_w, target_h), method=Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        fitted.save(buf, format="PNG")
        return buf.getvalue(), "image/png"

    # Clean neutral studio matte padding (avoids duplicating blurry background clutter into margins)
    bg = Image.new("RGB", (target_w, target_h), (238, 236, 232))

    fit_scale = min((target_w * 0.94) / max(1, im.width), (target_h * 0.90) / max(1, im.height))
    fg_w = max(1, round(im.width * fit_scale))
    fg_h = max(1, round(im.height * fit_scale))
    fg = im.resize((fg_w, fg_h), Image.Resampling.LANCZOS)

    x = (target_w - fg_w) // 2
    y = (target_h - fg_h) // 2
    bg.paste(fg, (x, y))
    buf = io.BytesIO()
    bg.save(buf, format="PNG")
    return buf.getvalue(), "image/png"
