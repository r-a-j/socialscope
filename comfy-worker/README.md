# Headless ComfyUI Worker Setup (Local RTX 3070 8 GB or Modal GPU)

Social Scope **never** exposes ComfyUI's node UI to end users. Instead, `socialscope-api` dispatches pre-configured API workflow JSON templates from `socialscope-api/app/workflows/` directly to ComfyUI's REST API (`/upload/image`, `/prompt`, `/history`, `/view`).

## Option A: Local RTX 3070 (8 GB VRAM)

1. Install ComfyUI locally and add these custom nodes:
   - `ComfyUI-RMBG` (BiRefNet-general cutout)
   - `ComfyUI-GGUF` (quantized Flux loader for 8 GB VRAM)
   - `ComfyUI-IC-Light-Native` (optional relighting)
2. Place 8 GB-friendly weights into `ComfyUI/models/`:
   - `unet/flux1-dev-Q4_K_S.gguf`
   - `clip/t5xxl_fp8_e4m3fn.safetensors` and `clip/clip_l.safetensors`
   - `vae/ae.safetensors`
3. Start ComfyUI headlessly:
   ```bash
   python main.py --listen 127.0.0.1 --port 8188 --disable-auto-launch --medvram
   ```
4. Set `COMFYUI_BASE_URL=http://127.0.0.1:8188` in `.env`.

## Option B: Scale-to-Zero Serverless GPU (Modal)

Uses Modal's monthly free developer credits and shuts down automatically when idle:
```bash
pip install modal
modal setup
modal deploy comfy-worker/modal_comfy.py
```
Copy the deployed HTTPS URL into `COMFYUI_BASE_URL`. When ComfyUI is offline, Social Scope automatically routes visual jobs to **Gemini Image (`gemini-2.5-flash-image`)** on Vercel with zero downtime.
