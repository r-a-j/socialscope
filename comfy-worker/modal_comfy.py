"""Optional scale-to-zero Modal serverless GPU worker for headless ComfyUI.

Deploy with:
    pip install modal
    modal setup
    modal deploy comfy-worker/modal_comfy.py

Then copy the printed HTTPS endpoint URL into COMFYUI_BASE_URL in .env.
"""

try:
    import modal
except ImportError:
    modal = None


if modal is not None:
    image = (
        modal.Image.debian_slim(python_version="3.12")
        .apt_install("git", "libgl1", "libglib2.0-0")
        .pip_install("comfy-cli>=1.3.0", "fastapi[standard]", "httpx")
        .run_commands("comfy --skip-prompt install --fast-deps --nvidia")
    )

    app = modal.App("socialscope-comfy-worker", image=image)
    vol = modal.Volume.from_name("socialscope-comfy-models", create_if_missing=True)

    @app.function(
        gpu="L4",
        scaledown_window=180,
        volumes={"/root/comfy/ComfyUI/models": vol},
    )
    @modal.concurrent(max_inputs=4)
    @modal.web_server(8188, startup_timeout=180)
    def comfy_headless_server():
        import subprocess

        subprocess.Popen(
            [
                "python",
                "/root/comfy/ComfyUI/main.py",
                "--listen",
                "0.0.0.0",
                "--port",
                "8188",
                "--disable-auto-launch",
                "--highvram",
            ]
        )
