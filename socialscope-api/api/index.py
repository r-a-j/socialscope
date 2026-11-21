"""Vercel Python ASGI entrypoint and local dev server launcher."""

import sys
from pathlib import Path

# Ensure socialscope-api root is importable on Vercel serverless runtime
API_ROOT = Path(__file__).resolve().parent.parent
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from app.main import app  # noqa: F401

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="127.0.0.1", port=8000, reload=True)
