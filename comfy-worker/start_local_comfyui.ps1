# Launches local ComfyUI headlessly on 127.0.0.1:8188 for Social Scope Visual Studio (RTX 3070 8GB)
param(
    [string]$ComfyPortableDir = "D:\Work\Testbench\ComfyUI\ComfyUI_windows_portable",
    [int]$Port = 8188
)

$ErrorActionPreference = "Stop"
$pythonExe = Join-Path $ComfyPortableDir "python_embeded\python.exe"
$mainPy = Join-Path $ComfyPortableDir "ComfyUI\main.py"

if (-not (Test-Path $pythonExe)) {
    throw "ComfyUI portable Python not found at $pythonExe"
}

Write-Host "Starting headless ComfyUI GPU worker (8GB VRAM --lowvram mode for FLUX.1 Kontext) on http://127.0.0.1:$Port ..." -ForegroundColor Cyan
Set-Location $ComfyPortableDir
& $pythonExe -s $mainPy --listen 127.0.0.1 --port $Port --disable-auto-launch --lowvram --windows-standalone-build
