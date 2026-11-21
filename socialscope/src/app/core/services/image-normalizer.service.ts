import { Injectable } from '@angular/core';

export interface NormalizedImage {
  base64: string;
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

@Injectable({ providedIn: 'root' })
export class ImageNormalizerService {
  /**
   * Resizes & compresses uploaded images client-side (max 1440px, WebP/JPEG <1.4 MB)
   * so uploads stay well inside Vercel's 4.5 MB serverless request cap.
   */
  async normalizeBlob(blob: Blob, maxDimension = 1440): Promise<NormalizedImage> {
    const bitmap = await createImageBitmap(blob);
    try {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context unavailable.');
      }
      ctx.drawImage(bitmap, 0, 0, width, height);

      let dataUrl = canvas.toDataURL('image/webp', 0.88);
      let mimeType = 'image/webp';
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        mimeType = 'image/jpeg';
      }

      const base64 = dataUrl.split(',')[1] ?? '';
      const bytes = Math.round((base64.length * 3) / 4);
      return { base64, mimeType, dataUrl, width, height, bytes };
    } finally {
      bitmap.close();
    }
  }

  dataUrlToBlob(dataUrl: string): Blob {
    const [meta, b64] = dataUrl.split(',');
    const mimeMatch = /data:([^;]+);/.exec(meta ?? '');
    const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
    const bin = atob(b64 ?? '');
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      arr[i] = bin.charCodeAt(i);
    }
    return new Blob([arr], { type: mime });
  }
}
