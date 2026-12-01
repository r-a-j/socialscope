# Headless ComfyUI Worker Setup (Local RTX 3070 8 GB or Modal GPU)

Social Scope **never** exposes ComfyUI's node UI to end users. Instead, `socialscope-api` automatically switches between local **Headless ComfyUI** (when running locally on your RTX 3070 at $0/render) and **Gemini Nano Banana 2** (`gemini-3.1-flash-image` on Vercel production), falling back gracefully to the deterministic Pillow processor if neither is active.

## Hybrid Routing Behavior (`engine="auto"`)

- **Local Development (`STUDIO_AUTO_PRIORITY=auto`):** `Headless ComfyUI (127.0.0.1:8188) -> Gemini Cloud -> Local Studio Fallback`
- **Vercel Production (`VERCEL=1`):** `Gemini Cloud (Nano Banana 2) -> Remote ComfyUI (if configured) -> Local Studio Fallback`

## Option A: Local RTX 3070 (8 GB VRAM, $0/render)

1. Custom node installed in `ComfyUI/custom_nodes/`:
   - `ComfyUI-RMBG` (`RMBG-2.0` neural cutout with `unload_model=true` to keep full 8 GB VRAM free for generation)
2. Single open-weights checkpoint in `ComfyUI/models/checkpoints/`:
   - `RealVisXL_V5.0_Lightning_fp16.safetensors` (~6.94 GB, 8-step photorealism, ~6s per render on RTX 3070)
3. Start ComfyUI headlessly from the Social Scope workspace root:
   ```bash
   pnpm run dev:comfy
   ```
   Or directly:
   ```powershell
   powershell -ExecutionPolicy Bypass -File comfy-worker/start_local_comfyui.ps1
   ```

## Option B: Scale-to-Zero Serverless GPU (Modal)

```bash
pip install modal
modal setup
modal deploy comfy-worker/modal_comfy.py
```
Set `COMFYUI_BASE_URL` to your deployed Modal HTTPS endpoint. When ComfyUI is offline, Social Scope automatically routes visual jobs to **Gemini Nano Banana 2 (`gemini-3.1-flash-image`)** on Vercel with zero downtime.
