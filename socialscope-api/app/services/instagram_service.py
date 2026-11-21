"""Official Meta Instagram Graph API integration (Business/Creator only, zero scraping)."""

from __future__ import annotations

import httpx

from app.config import Settings
from app.services.demo_fixtures import list_demo_posts
from app.services.safety_guard import validate_safe_meta_media_url


async def fetch_instagram_business_media(settings: Settings, limit: int = 12) -> dict:
    """Fetch recent authorized posts via official Meta Graph API (or return demo posts)."""
    if not settings.has_instagram:
        return {
            "mode": "demo",
            "connected": False,
            "note": "Connect META_ACCESS_TOKEN and META_IG_BUSINESS_ID for live Instagram Business sync. Showing built-in demo posts.",
            "posts": list_demo_posts(),
        }

    url = f"https://graph.facebook.com/{settings.meta_graph_api_version}/{settings.meta_ig_business_id}/media"
    params = {
        "fields": "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp",
        "limit": min(max(1, limit), 25),
        "access_token": settings.meta_access_token,
    }
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.get(url, params=params)
        resp.raise_for_status()
        payload = resp.json()

    posts = []
    for item in payload.get("data", []):
        if item.get("media_type") not in {"IMAGE", "CAROUSEL_ALBUM", "VIDEO"}:
            continue
        media_url = item.get("media_url") or item.get("thumbnail_url")
        if not media_url:
            continue
        posts.append(
            {
                "id": item["id"],
                "instagram_handle": "Instagram Business",
                "posted_at": item.get("timestamp", ""),
                "caption": item.get("caption", ""),
                "permalink": item.get("permalink", ""),
                "media_type": item.get("media_type"),
                "media_url": validate_safe_meta_media_url(media_url),
            }
        )

    return {
        "mode": "live",
        "connected": True,
        "posts": posts,
    }
