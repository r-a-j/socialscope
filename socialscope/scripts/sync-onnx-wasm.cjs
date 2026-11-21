const fs = require('node:fs');
const path = require('node:path');

const srcDir = path.resolve(__dirname, '../node_modules/onnxruntime-web/dist');
const dstDir = path.resolve(__dirname, '../src/assets/wasm');
fs.mkdirSync(dstDir, { recursive: true });

if (fs.existsSync(srcDir)) {
  for (const file of fs.readdirSync(srcDir)) {
    if (file.startsWith('ort-wasm-simd-threaded') && (file.endsWith('.wasm') || file.endsWith('.mjs'))) {
      fs.copyFileSync(path.join(srcDir, file), path.join(dstDir, file));
    }
  }
  console.log('[sync-onnx-wasm] Synced onnxruntime-web WASM assets.');
}
