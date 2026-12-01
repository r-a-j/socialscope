import { Injectable, signal } from '@angular/core';
import { SafetyScanResult } from '../models/studio.models';

@Injectable({ providedIn: 'root' })
export class ImageSafetyService {
  readonly modelReady = signal(false);
  readonly lastScan = signal<SafetyScanResult | null>(null);
  readonly scanCount = signal(0);

  private worker: Worker | null = null;
  private pending = new Map<string, (res: SafetyScanResult) => void>();

  constructor() {
    this.initWorker();
  }

  private initWorker(): void {
    if (typeof Worker === 'undefined') {
      return;
    }
    try {
      this.worker = new Worker(new URL('../workers/image-safety.worker', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (event: MessageEvent) => {
        const msg = event.data;
        if (!msg) return;
        if (msg.type === 'INIT_RESULT') {
          this.modelReady.set(Boolean(msg.ready));
          return;
        }
        if (msg.type === 'SCAN_RESULT' && msg.id) {
          const resolve = this.pending.get(msg.id);
          if (resolve) {
            this.pending.delete(msg.id);
            const res: SafetyScanResult = {
              safe: Boolean(msg.safe),
              blocked: Boolean(msg.blocked),
              modelReady: Boolean(msg.modelReady),
              confidence: Number(msg.confidence ?? 0),
              durationMs: Number(msg.durationMs ?? 0),
              topClass: msg.topClass,
              reason: msg.reason,
            };
            this.modelReady.set(res.modelReady);
            this.lastScan.set(res);
            this.scanCount.update((n) => n + 1);
            resolve(res);
          }
        }
      };
      this.worker.postMessage({ type: 'INIT', modelUrl: '/assets/models/nsfwjs.onnx' });
    } catch {
      this.worker = null;
    }
  }

  async screenBlob(blob: Blob): Promise<SafetyScanResult> {
    if (!this.worker) {
      const fallback: SafetyScanResult = {
        safe: true,
        blocked: false,
        modelReady: false,
        confidence: 0,
        durationMs: 0,
        reason: 'Web Worker unavailable; server-side safety guardrails active.',
      };
      this.lastScan.set(fallback);
      return fallback;
    }

    const id = `scan-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise<SafetyScanResult>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          resolve({
            safe: true,
            blocked: false,
            modelReady: this.modelReady(),
            confidence: 0,
            durationMs: 4000,
            reason: 'Local scan timed out; server guardrails active.',
          });
        }
      }, 6000);

      this.pending.set(id, (res) => {
        clearTimeout(timer);
        resolve(res);
      });
      this.worker?.postMessage({ type: 'SCAN', id, blob });
    });
  }

  releaseMemory(): void {
    this.worker?.postMessage({ type: 'RELEASE_MEMORY' });
    this.modelReady.set(false);
  }
}
