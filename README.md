# Social Scope v2

**Snap once. Sell everywhere.**

Social Scope v2 is a private cross-platform AI commerce studio (Web, Android via Capacitor 8, and future iOS) that converts official Instagram Business posts and product photographs into schema-validated listings across **Amazon SP-API**, **Shopify**, **eBay**, and **Etsy**, paired with a **Brand DNA** layered creative studio and an on-device **MobileNetV2 ONNX** safety shield.

## Architecture

- **`socialscope/`** (Angular 22.3 + Ionic 9 + Capacitor 8.6 + NgRx SignalStore 22 + RxDB 17 + Dexie 4.4 + `onnxruntime-web 1.31`):
  - Reactive local-first persistence via **RxDB 17** (`getRxStorageDexie` + AJV schema validation in dev + pure-JS SHA-256 fallback for Capacitor Wi-Fi live reload) and reactive state management via **NgRx SignalStore (`BrandStore`, `WorkspaceStore`)**.
  - Brand Book design system (`Playfair Display`, `DM Sans`, `JetBrains Mono`, Gallery Terracotta `#D97757`, Sandstone `#D8C3A5`, Obsidian `#0F0E0D`, Basalt `#1B1917`, Gallery Paper `#FAF7F2`).
  - Dedicated Web Worker (`image-safety.worker.ts`) running `nsfwjs.onnx` locally before any image leaves the device.
  - Client-side Canvas normalizer keeping uploads cleanly under Vercel's 4.5 MB serverless cap.
  - Scoped Node 22 LTS runtime (`useNodeVersion: 22.23.5` in `pnpm-workspace.yaml`) so Angular 22.3 builds cleanly without altering system Node versions.
- **`socialscope-api/`** (Vercel Python 3.13 FastAPI BFF):
  - Multi-marketplace schema validation and HITL gap resolver (`amazon`, `shopify`, `ebay`, `etsy`).
  - Official `google-genai` SDK (`gemini-2.5-flash` structured extraction + `gemini-2.5-flash-image` ad-style transfer & studio photography).
  - Official Meta Instagram Graph API Business sync + constant-time HMAC-SHA256 webhook verification (zero scraping / zero `instaloader`).
  - Headless ComfyUI API client with 3 pre-configured 8 GB VRAM API workflow templates.
- **`comfy-worker/`**: Optional local RTX 3070 & scale-to-zero Modal GPU deployment scripts.

## Local Development

```bash
# 1. Start the FastAPI BFF (port 8000)
socialscope-api\.venv\Scripts\python.exe socialscope-api/api/index.py

# 2. Start the Angular/Ionic Studio UI (port 4200, proxies /api -> 8000)
pnpm run dev:ui

# 3. Run all verification & security audits
pnpm run test:api
pnpm run lint
pnpm run build
pnpm run audit:ui
pnpm run audit:api
```
