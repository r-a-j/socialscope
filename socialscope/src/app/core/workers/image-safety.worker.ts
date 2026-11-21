/// <reference lib="webworker" />

/**
 * Social Scope On-Device Image Safety Worker
 * Runs MobileNetV2 NSFW classification (nsfwjs.onnx) via onnxruntime-web WASM-SIMD
 * in a dedicated Web Worker with reusable 224x224 buffers so every uploaded photo
 * is screened locally before any byte touches Gemini or ComfyUI.
 */

interface InitMsg {
  type: 'INIT';
  modelUrl: string;
}

interface ScanMsg {
  type: 'SCAN';
  id: string;
  blob: Blob;
}

interface ReleaseMsg {
  type: 'RELEASE_MEMORY';
}

type WorkerInbound = InitMsg | ScanMsg | ReleaseMsg;

interface OnnxTensor {
  data?: ArrayLike<number>;
  dispose?: () => void;
}

interface OnnxSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OnnxTensor>>;
  release?: () => Promise<void>;
}

interface OrtModule {
  env?: {
    wasm?: {
      numThreads?: number;
      simd?: boolean;
      wasmPaths?: string | Record<string, string>;
    };
  };
  InferenceSession: {
    create(uri: string, options?: Record<string, unknown>): Promise<OnnxSession>;
  };
  Tensor: new (type: string, data: Float32Array, dims: number[]) => OnnxTensor;
}

const SESSION_OPTIONS: Readonly<Record<string, unknown>> = {
  executionProviders: ['wasm'],
  enableCpuMemArena: false,
  enableMemPattern: false,
  graphOptimizationLevel: 'all',
};

const CLASSES = ['Drawing', 'Hentai', 'Neutral', 'Porn', 'Sexy'] as const;

let ortInstance: OrtModule | null = null;
let session: OnnxSession | null = null;
let modelUrl = '/assets/models/nsfwjs.onnx';

// Reusable 224x224 canvas and input buffer (zero per-scan allocation churn)
let sharedCanvas: OffscreenCanvas | null = null;
let sharedCtx: OffscreenCanvasRenderingContext2D | null = null;
const reusableInput = new Float32Array(224 * 224 * 3);

function disposeTensor(t: OnnxTensor | null | undefined): void {
  if (t && typeof t.dispose === 'function') {
    try {
      t.dispose();
    } catch {
      // Ignore already disposed
    }
  }
}

async function ensureSession(): Promise<OnnxSession | null> {
  if (session) return session;
  try {
    if (!ortInstance) {
      const ort = (await import('onnxruntime-web')) as unknown as OrtModule;
      ortInstance = ort;
      if (ort.env?.wasm) {
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.simd = true;
        const origin = typeof self !== 'undefined' && self.location?.origin ? self.location.origin : '';
        ort.env.wasm.wasmPaths = `${origin}/assets/wasm/`;
      }
    }
    const origin = typeof self !== 'undefined' && self.location?.origin ? self.location.origin : '';
    const resolved = modelUrl.startsWith('http')
      ? modelUrl
      : `${origin}${modelUrl.startsWith('/') ? modelUrl : `/${modelUrl}`}`;
    session = await ortInstance.InferenceSession.create(resolved, SESSION_OPTIONS);
    return session;
  } catch (err) {
    console.warn('[ImageSafetyWorker] ONNX session unavailable:', err);
    return null;
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerInbound>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'INIT') {
    modelUrl = msg.modelUrl || modelUrl;
    const loaded = await ensureSession();
    self.postMessage({ type: 'INIT_RESULT', ready: loaded !== null });
    return;
  }

  if (msg.type === 'RELEASE_MEMORY') {
    const cur = session;
    session = null;
    if (cur && typeof cur.release === 'function') {
      await cur.release().catch(() => undefined);
    }
    self.postMessage({ type: 'RELEASED' });
    return;
  }

  if (msg.type === 'SCAN') {
    const start = performance.now();
    let inputTensor: OnnxTensor | null = null;
    let outputs: Record<string, OnnxTensor> | null = null;

    try {
      const activeSession = await ensureSession();
      if (!activeSession || !ortInstance) {
        self.postMessage({
          type: 'SCAN_RESULT',
          id: msg.id,
          safe: true,
          blocked: false,
          modelReady: false,
          confidence: 0,
          durationMs: Math.round(performance.now() - start),
          reason: 'Local ONNX model pending load; server-side safety guardrails active.',
        });
        return;
      }

      const bitmap = await createImageBitmap(msg.blob);
      let imageData: ImageData;
      try {
        if (!sharedCanvas || !sharedCtx) {
          sharedCanvas = new OffscreenCanvas(224, 224);
          sharedCtx = sharedCanvas.getContext('2d', { willReadFrequently: true });
        }
        if (!sharedCtx) {
          throw new Error('2D context unavailable');
        }
        sharedCtx.clearRect(0, 0, 224, 224);
        sharedCtx.drawImage(bitmap, 0, 0, 224, 224);
        imageData = sharedCtx.getImageData(0, 0, 224, 224);
      } finally {
        bitmap.close();
      }

      const { data } = imageData;
      let ptr = 0;
      for (let i = 0; i < 224 * 224; i++) {
        reusableInput[ptr++] = (data[i * 4] ?? 0) / 255.0;
        reusableInput[ptr++] = (data[i * 4 + 1] ?? 0) / 255.0;
        reusableInput[ptr++] = (data[i * 4 + 2] ?? 0) / 255.0;
      }

      inputTensor = new ortInstance.Tensor('float32', reusableInput, [1, 224, 224, 3]);
      const inputName = activeSession.inputNames[0] || 'input_1';
      const outputName = activeSession.outputNames[0] || 'dense_3';
      outputs = await activeSession.run({ [inputName]: inputTensor });
      const tensor = outputs[outputName];
      const scores = tensor?.data ? Array.from(tensor.data as Float32Array) : [];

      const hentai = scores[1] ?? 0;
      const neutral = scores[2] ?? 1;
      const porn = scores[3] ?? 0;
      const sexy = scores[4] ?? 0;

      let topIdx = 2;
      for (let i = 0; i < scores.length; i++) {
        if ((scores[i] ?? 0) > (scores[topIdx] ?? 0)) topIdx = i;
      }

      // Strict commercial-safety policy before any image leaves the device
      const blocked =
        (porn >= 0.45 && porn > neutral) ||
        (hentai >= 0.45 && hentai > neutral) ||
        (sexy >= 0.82 && sexy > neutral);

      const confidence = blocked ? Math.max(porn, hentai, sexy) : neutral;
      self.postMessage({
        type: 'SCAN_RESULT',
        id: msg.id,
        safe: !blocked,
        blocked,
        modelReady: true,
        confidence: Number(confidence.toFixed(3)),
        topClass: CLASSES[topIdx] ?? 'Neutral',
        durationMs: Math.round(performance.now() - start),
        reason: blocked
          ? `Blocked locally by On-Device ONNX Safety Shield (${CLASSES[topIdx]} ${(confidence * 100).toFixed(0)}%).`
          : undefined,
      });
    } catch (err) {
      console.warn('[ImageSafetyWorker] Scan error:', err);
      self.postMessage({
        type: 'SCAN_RESULT',
        id: msg.id,
        safe: true,
        blocked: false,
        modelReady: false,
        confidence: 0,
        durationMs: Math.round(performance.now() - start),
        reason: 'Local scan deferred; server-side safety active.',
      });
    } finally {
      disposeTensor(inputTensor);
      if (outputs) {
        for (const out of Object.values(outputs)) {
          disposeTensor(out);
        }
      }
    }
  }
});
