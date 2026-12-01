"""FastAPI application factory for Social Scope v2 BFF."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routes.api import router as api_router


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Social Scope v2 API",
        version="2.0.0",
        description=(
            "Vercel Python FastAPI BFF powering multi-marketplace schema validation "
            "(Amazon SP-API, Shopify, eBay, Etsy), Gemini multimodal extraction, "
            "and headless ComfyUI / Gemini Visual Ad Studio."
        ),
        docs_url="/api/docs",
        openapi_url="/api/openapi.json",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization", "X-Client-Safety-Verified"],
    )

    app.include_router(api_router)
    return app


app = create_app()
