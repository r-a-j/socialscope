"""Strict environment configuration for Social Scope v2 FastAPI BFF."""

import os
from functools import lru_cache
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    socialscope_env: str = Field(default="development")
    allow_demo_mode: bool = Field(default=True)
    allowed_origins: str = Field(
        default="http://localhost:4200,http://localhost:8100,https://localhost,capacitor://localhost"
    )

    # Google Gemini (official google-genai SDK)
    gemini_api_key: str = Field(default="")
    gemini_text_model: str = Field(default="gemini-3.5-flash-lite")
    gemini_text_fallback_models: str = Field(
        default="gemini-3.1-flash-lite,gemini-2.5-flash-lite,gemini-2.5-flash"
    )
    gemini_image_model: str = Field(default="gemini-3.1-flash-image")
    gemini_image_fallback_models: str = Field(
        default="gemini-3.1-flash-lite-image,gemini-2.5-flash-image"
    )

    # Hybrid Visual Studio Router (auto = ComfyUI-first locally, Gemini-first on Vercel/production)
    studio_auto_priority: Literal["auto", "comfyui_first", "gemini_first"] = Field(default="auto")

    # Headless ComfyUI Worker
    comfyui_base_url: str = Field(default="http://127.0.0.1:8188")
    comfyui_checkpoint: str = Field(default="RealVisXL_V5.0_Lightning_fp16.safetensors")
    comfyui_timeout_seconds: int = Field(default=360, ge=5, le=600)

    # Official Meta Instagram Graph API
    meta_app_secret: str = Field(default="")
    meta_verify_token: str = Field(default="")
    meta_access_token: str = Field(default="")
    meta_ig_business_id: str = Field(default="")
    meta_graph_api_version: str = Field(default="v22.0")

    # Optional Marketplace Credentials (Export & Dry-Run work without keys)
    amazon_seller_id: str = Field(default="DEMO-SELLER")
    amazon_marketplace_id: str = Field(default="ATVPDKIKX0DER")
    shopify_store_domain: str = Field(default="")
    shopify_admin_token: str = Field(default="")
    ebay_oauth_token: str = Field(default="")
    etsy_api_key: str = Field(default="")

    # Hard upload ceiling (stays cleanly under Vercel 4.5 MB serverless cap)
    max_upload_bytes: int = Field(default=3_800_000)

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def text_model_chain(self) -> list[str]:
        candidates = [self.gemini_text_model, *self.gemini_text_fallback_models.split(",")]
        return list(dict.fromkeys(m.strip() for m in candidates if m.strip()))

    @property
    def image_model_chain(self) -> list[str]:
        candidates = [self.gemini_image_model, *self.gemini_image_fallback_models.split(",")]
        return list(dict.fromkeys(m.strip() for m in candidates if m.strip()))

    @property
    def is_vercel(self) -> bool:
        return bool(os.environ.get("VERCEL"))

    @property
    def comfyui_is_local(self) -> bool:
        lower = self.comfyui_base_url.lower()
        return "127.0.0.1" in lower or "localhost" in lower

    @property
    def should_probe_comfyui(self) -> bool:
        """Skip probing unreachable localhost ComfyUI when deployed on Vercel serverless."""
        if self.is_vercel and self.comfyui_is_local:
            return False
        return bool(self.comfyui_base_url.strip())

    @property
    def resolved_auto_priority(self) -> Literal["comfyui_first", "gemini_first"]:
        if self.studio_auto_priority != "auto":
            return self.studio_auto_priority
        if self.is_vercel or (self.socialscope_env == "production" and self.comfyui_is_local):
            return "gemini_first"
        return "comfyui_first"

    @property
    def has_gemini(self) -> bool:
        return bool(self.gemini_api_key.strip())

    @property
    def has_instagram(self) -> bool:
        return bool(self.meta_access_token.strip() and self.meta_ig_business_id.strip())


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
