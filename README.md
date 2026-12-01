# Social Scope

**Turn a single smartphone product photo into marketplace-ready studio images, ad cards, and validated listings for Amazon, Shopify, eBay, and Etsy.**

[Walkthrough Video & Case Study on rajpawar.in](https://rajpawar.in/project-details/social-scope) · [Backend API (`socialscope-api/`)](socialscope-api/) · [Web & Mobile Client (`socialscope/`)](socialscope/) · [Tests (`17` passing)](socialscope-api/tests/)

![Social Scope eBay Seller Workflow — Before & After](docs/portfolio/socialscope-showcase.webp)

## What It Solves

Listing a product across multiple online stores usually means cleaning up a phone photo in one tool, building ad graphics in another, and re-entering titles, SKUs, and required attributes separately for each channel. Social Scope combines that into one local-first workflow with automated image quality checks, hybrid local GPU / cloud routing, and strict schema validation before export.

## How It Works

```mermaid
flowchart LR
    A["Phone Photo + Short Note"] --> B["In-Browser ONNX Worker<br/>(MobileNetV2 Screening)"]
    B --> C["Python FastAPI + Pydantic<br/>(File-Header & SSRF Checks)"]
    C --> D["Image Pre-Processing<br/>(EXIF, Resize, Sharpen)"]
    D --> E{"Hybrid Image Router"}
    E -->|"Dev (Local 8 GB GPU)"| F["Headless ComfyUI<br/>(FLUX.1-Kontext GGUF)"]
    E -->|"Prod (Cloud)"| G["Gemini Image API"]
    F --> H["Automated Vision QA<br/>(Artifact Check + Auto-Retry)"]
    G --> H
    H --> I["4-Store Validators<br/>(Amazon, Shopify, eBay, Etsy)"]
    I --> J["Local RxDB + CSV / JSON Export"]
```

## Engineering & Reliability Highlights

| Area | What Is Implemented | Key Source Files |
| :--- | :--- | :--- |
| **Failure Handling & Vision QA** | Pre-processes raw phone photos (EXIF orientation, resizing, sharpening), runs a follow-up vision quality check after generation, and automatically retries once if visual artifacts or framing defects appear. | [`image_preprocess.py`](socialscope-api/app/services/image_preprocess.py), [`image_compliance.py`](socialscope-api/app/services/image_compliance.py), [`gemini_service.py`](socialscope-api/app/services/gemini_service.py) |
| **Input Safety & Security** | Screens uploads locally in a Web Worker using a MobileNetV2 ONNX classifier before leaving the browser, backed by server-side magic-byte file validation, SSRF protection, and HMAC-SHA256 webhook verification. | [`safety_guard.py`](socialscope-api/app/services/safety_guard.py), [`instagram_service.py`](socialscope-api/app/services/instagram_service.py) |
| **Hybrid GPU / Cloud Routing** | Runs headless ComfyUI (`FLUX.1-Kontext-dev GGUF` with CPU-offloaded text encoder) on a local 8 GB GPU during development, switches cleanly to cloud Gemini rendering in production, and streams progress over Server-Sent Events (SSE). | [`comfyui_client.py`](socialscope-api/app/services/comfyui_client.py), [`api.py`](socialscope-api/app/routes/api.py), [`comfy-worker/`](comfy-worker/) |
| **Deterministic Channel Validation** | Checks required attributes, title limits (e.g., eBay 80-char rules), and tag constraints (e.g., Etsy 13-tag / 20-char rules) across four marketplaces with suggested fixes before CSV/JSON export. | [`marketplaces/`](socialscope-api/app/services/marketplaces/), [`listing.py`](socialscope-api/app/models/listing.py) |
| **Local-First State & Persistence** | Stores products, generated studio shots, ad layouts, and listing state in indexed local RxDB / Dexie tables so work persists across refreshes without requiring user accounts. | [`socialscope/src/`](socialscope/src/) |
| **Automated Test Suite** | Verified `pytest` suite (`17` tests) covering API routes, four-channel marketplace validation rules, file-header / SSRF safety guards, and image compliance checks. | [`test_api.py`](socialscope-api/tests/test_api.py), [`test_marketplaces.py`](socialscope-api/tests/test_marketplaces.py), [`test_safety_and_compliance.py`](socialscope-api/tests/test_safety_and_compliance.py) |

## Tech Stack

- **Backend & AI Pipeline (`socialscope-api/`):** Python 3.13, FastAPI, Pydantic v2, `google-genai`, Pillow, Server-Sent Events (SSE), `pytest`
- **Local / Cloud Image Workers (`comfy-worker/`):** Headless ComfyUI API (`FLUX.1-Kontext-dev GGUF`), Modal scale-to-zero GPU script, Gemini Image fallback
- **Frontend & On-Device ML (`socialscope/`):** TypeScript, Angular 22, Ionic 9, Capacitor 8, NgRx SignalStore, RxDB 17 (Dexie / IndexedDB), `onnxruntime-web` (MobileNetV2 Web Worker)

## Repository Structure

```text
.
├── socialscope-api/         # Python 3.13 FastAPI backend, Vision QA, safety guards, 4-store validators, pytest suite
├── socialscope/             # Angular/Ionic/Capacitor client, RxDB local storage, ONNX Web Worker
├── comfy-worker/            # Local RTX GPU headless ComfyUI launcher & Modal GPU deployment script
└── docs/portfolio/          # Before/after showcase asset used above
```

## Local Development & Verification

```powershell
# 1. Start the FastAPI backend (port 8000)
socialscope-api\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir socialscope-api --host 127.0.0.1 --port 8000

# 2. Start the Angular/Ionic frontend (port 4200, proxies /api -> 8000)
pnpm run dev:ui

# 3. (Optional) Start local headless ComfyUI GPU worker (port 8188)
pnpm run dev:comfy

# 4. Run tests, lint, build, and security audits
pnpm run test:api
pnpm run lint
pnpm run build
pnpm run audit:ui
pnpm run audit:api
```
