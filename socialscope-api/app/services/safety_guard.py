"""Server-side security & content safety guardrails for Social Scope v2 BFF."""

from __future__ import annotations

import base64
import hashlib
import hmac
import ipaddress
import re
from urllib.parse import urlparse

from fastapi import HTTPException, status

ALLOWED_MIME_TYPES = frozenset({"image/jpeg", "image/png", "image/webp"})

# Official Meta CDN domains permitted when fetching authorized Instagram media
ALLOWED_MEDIA_HOST_SUFFIXES = (
    ".cdninstagram.com",
    ".fbcdn.net",
    "scontent.cdninstagram.com",
    "graph.instagram.com",
    "graph.facebook.com",
)

# Server-side text safety blocklist (defense-in-depth behind the client ONNX model)
_BLOCKED_PROMPT_PATTERNS = (
    re.compile(r"\b(nsfw|porn|pornographic|nude|nudity|explicit\s+sex|hentai|erotic|xxx)\b", re.IGNORECASE),
    re.compile(r"\b(csam|child\s+exploit|non[- ]?consensual|deepfake\s+nude)\b", re.IGNORECASE),
    re.compile(r"\b(gore|dismember|self[- ]?harm|suicide\s+method)\b", re.IGNORECASE),
    re.compile(r"\b(counterfeit\s+passport|fake\s+currency|bomb\s+making)\b", re.IGNORECASE),
)


def decode_and_validate_image(
    data_b64: str,
    declared_mime: str,
    max_bytes: int = 3_800_000,
) -> tuple[bytes, str]:
    """Decode base64 image, verify size cap, and validate true file magic bytes."""
    if not data_b64 or not data_b64.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Image payload is empty.",
        )

    cleaned = data_b64.strip()
    if "," in cleaned and cleaned.lower().startswith("data:"):
        cleaned = cleaned.split(",", 1)[1]

    try:
        raw = base64.b64decode(cleaned, validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid base64 image payload.",
        ) from exc

    if len(raw) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Decoded image payload is empty.",
        )

    if len(raw) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Image exceeds {max_bytes // 1_000_000:.1f} MB upload limit. Resize client-side before sending.",
        )

    detected_mime = sniff_image_mime(raw)
    if detected_mime is None or detected_mime not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported or invalid image binary. Only JPEG, PNG, and WebP are accepted.",
        )

    # Ignore mismatched client label and trust actual magic bytes
    _ = declared_mime
    return raw, detected_mime


def sniff_image_mime(raw: bytes) -> str | None:
    """Inspect magic bytes to prevent polyglot or spoofed Content-Type uploads."""
    if len(raw) < 12:
        return None
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def screen_text_prompt(*texts: str) -> None:
    """Reject unsafe or policy-violating prompt text server-side."""
    combined = " ".join(t for t in texts if t)
    for pattern in _BLOCKED_PROMPT_PATTERNS:
        if pattern.search(combined):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Request blocked by Social Scope safety guardrails. Please submit compliant commercial product content.",
            )


def verify_meta_webhook_signature(
    raw_body: bytes,
    signature_header: str | None,
    app_secret: str,
) -> bool:
    """Constant-time HMAC-SHA256 verification for Meta X-Hub-Signature-256."""
    if not app_secret or not signature_header:
        return False
    if not signature_header.startswith("sha256="):
        return False
    provided_hex = signature_header[7:].strip()
    expected_hex = hmac.new(
        app_secret.encode("utf-8"),
        raw_body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected_hex, provided_hex)


def validate_safe_meta_media_url(url: str) -> str:
    """SSRF-safe allowlist validation for official Meta CDN URLs."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only HTTPS URLs from official Meta CDN hosts are permitted.",
        )

    host = parsed.hostname.lower().rstrip(".")
    # Explicitly block IP literals (loopback, link-local, RFC1918, cloud metadata)
    try:
        ipaddress.ip_address(host)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Direct IP addresses are not permitted for media fetches.",
        )
    except ValueError:
        pass

    if host in {"localhost", "127.0.0.1", "0.0.0.0"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Loopback hosts are forbidden.",
        )

    allowed = any(
        host == suffix.lstrip(".") or host.endswith(suffix)
        for suffix in ALLOWED_MEDIA_HOST_SUFFIXES
    )
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Host '{host}' is not on the official Meta media CDN allowlist.",
        )
    return url
