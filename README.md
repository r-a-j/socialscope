# Social Scope v2

**Snap once. Sell everywhere.**

![Social Scope eBay Seller Workflow — Before & After](docs/portfolio/socialscope-showcase.webp)

Social Scope v2 turns a casual smartphone product photo into a pure-white marketplace catalog hero, editorial campaign ad creatives, and publish-ready listings across **Amazon**, **Shopify**, **eBay**, and **Etsy**.

## Highlights

- **Local-First Product & Photo Library (`socialscopedb_v3`):** Relational RxDB 17 + Dexie IndexedDB collections (`products`, `studio_assets`, `settings`) store every product, generated studio shot, ad layout, and channel score per item with reload continuity.
- **Pristine 3D Multimodal Studio:** Pre-processing (EXIF fix, Lanczos resize, gentle decal sharpening) + surgical FLUX.1-Kontext prompt compilation + native 18-step **FLUX.1-Kontext-dev GGUF** relighting on local 8 GB RTX GPUs (`DualCLIPLoader` T5-FP8 on CPU) + automated Vision QA with 1x self-healing retry.
- **Zero-Downtime Hybrid Router:** Uses local RTX GPU in development (`$0`), auto-switches to cloud Gemini (`gemini-3.1-flash-image`) on Vercel production, and streams real-time progress via SSE.
- **4-Marketplace Readiness & Export:** Real field validation for Amazon, Shopify, eBay (80-char titles & Item Specifics), and Etsy (13-tag / 20-char rules) with one-click suggested fills, seller CSV export, and 4-channel JSON bundles.
- **Privacy-First Pre-Flight Safety:** Silent on-device MobileNetV2 ONNX screening in an isolated Web Worker before images upload.

## Architecture

- **`socialscope/`** (Angular 22.3 + Ionic 9 + Capacitor 8.6 + NgRx SignalStore 22 + RxDB 17 + Dexie 4.4 + `onnxruntime-web 1.31`):
  - Reactive local-first persistence (`products`, `studio_assets`, `settings`) and signal state management (`BrandStore`, `WorkspaceStore`).
  - Guided 3-step seller flow (`1. Products -> 2. Studio Photos -> 3. Listings`) with a sticky product switcher bar and Brand & Settings page.
  - Scoped Node 22 LTS runtime (`useNodeVersion: 22.23.5` in `pnpm-workspace.yaml`).
- **`socialscope-api/`** (Vercel Python 3.13 FastAPI BFF):
  - Multi-marketplace validators (`amazon`, `shopify`, `ebay`, `etsy`).
  - Official `google-genai` SDK (`gemini-3.5-flash-lite` extraction, prompt compilation & Vision QA; `gemini-3.1-flash-image` cloud rendering).
  - Headless ComfyUI API client with FLUX.1-Kontext-dev GGUF and `RMBG-2.0` + `RealVisXL` workflows.
  - Official Meta Instagram Graph API Business sync with HMAC-SHA256 webhook verification.
- **`comfy-worker/`**: Local RTX 3070 headless launcher (`start_local_comfyui.ps1`) and scale-to-zero Modal GPU deployment scripts.

## Local Development

```bash
# 1. Start the FastAPI BFF (port 8000)
socialscope-api\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir socialscope-api --host 127.0.0.1 --port 8000

# 2. Start the Angular/Ionic Studio UI (port 4200, proxies /api -> 8000)
pnpm run dev:ui

# 3. (Optional) Start local RTX 3070 Headless ComfyUI GPU worker (port 8188)
pnpm run dev:comfy

# 4. Run all verification & security audits
pnpm run test:api
pnpm run lint
pnpm run build
pnpm run audit:ui
pnpm run audit:api
```
