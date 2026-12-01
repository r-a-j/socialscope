import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  BrandDNA,
  CanonicalProduct,
  DemoInstagramPost,
  ExtractResponse,
  HealthResponse,
  MarketplaceId,
  MarketplaceValidationResult,
  ProductScale,
  StudioEnginePreference,
  StudioGenerateResponse,
  StudioProgressEvent,
  StudioQualityMode,
  StudioWorkflowMode,
} from '../models/studio.models';

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  fetchHealth(): Promise<HealthResponse> {
    return firstValueFrom(this.http.get<HealthResponse>(`${this.base}/api/health`));
  }

  fetchInstagramPosts(): Promise<{ posts: DemoInstagramPost[] }> {
    return firstValueFrom(
      this.http.get<{ posts: DemoInstagramPost[] }>(`${this.base}/api/instagram/posts`),
    );
  }

  extractListing(payload: {
    caption: string;
    image_base64?: string | null;
    image_mime_type?: string;
    demo_fixture_id?: string | null;
    brand_dna: BrandDNA;
    marketplaces: MarketplaceId[];
    client_safety_verified: boolean;
  }): Promise<ExtractResponse> {
    return firstValueFrom(this.http.post<ExtractResponse>(`${this.base}/api/extract`, payload));
  }

  validateMarketplaces(payload: {
    product: CanonicalProduct;
    brand_dna: BrandDNA;
    marketplaces: MarketplaceId[];
  }): Promise<{ validations: Record<MarketplaceId, MarketplaceValidationResult> }> {
    return firstValueFrom(
      this.http.post<{ validations: Record<MarketplaceId, MarketplaceValidationResult> }>(
        `${this.base}/api/marketplaces/validate`,
        payload,
      ),
    );
  }

  generateStudio(payload: {
    mode: StudioWorkflowMode;
    engine: StudioEnginePreference;
    quality?: StudioQualityMode;
    auto_qc_retry?: boolean;
    product_image_base64: string;
    product_mime_type: string;
    style_reference_base64: string | null;
    style_reference_mime_type: string | null;
    product_title: string;
    product_scale?: ProductScale;
    custom_prompt: string;
    aspect_ratio: '1:1' | '4:5' | '9:16';
    brand_dna: BrandDNA;
    client_safety_verified: boolean;
  }): Promise<StudioGenerateResponse> {
    return firstValueFrom(
      this.http.post<StudioGenerateResponse>(`${this.base}/api/studio/generate`, payload),
    );
  }

  async generateStudioStream(
    payload: {
      mode: StudioWorkflowMode;
      engine: StudioEnginePreference;
      quality?: StudioQualityMode;
      auto_qc_retry?: boolean;
      product_image_base64: string;
      product_mime_type: string;
      style_reference_base64: string | null;
      style_reference_mime_type: string | null;
      product_title: string;
      product_scale?: ProductScale;
      custom_prompt: string;
      aspect_ratio: '1:1' | '4:5' | '9:16';
      brand_dna: BrandDNA;
      client_safety_verified: boolean;
    },
    onProgress: (ev: StudioProgressEvent) => void,
  ): Promise<StudioGenerateResponse> {
    const resp = await fetch(`${this.base}/api/studio/generate/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(payload),
    });

    if (!resp.ok || !resp.body) {
      return this.generateStudio(payload);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalResult: StudioGenerateResponse | null = null;

    const processFrame = (frame: string): void => {
      const lines = frame.split(/\r?\n/);
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim());
        }
      }
      if (!dataLines.length) return;
      const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      if (eventName === 'progress') {
        onProgress(parsed as unknown as StudioProgressEvent);
      } else if (eventName === 'result') {
        finalResult = parsed as unknown as StudioGenerateResponse;
      } else if (eventName === 'error') {
        throw new Error(String(parsed['detail'] || 'Studio generation error.'));
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        if (frame.trim()) {
          processFrame(frame);
        }
      }
    }
    if (buffer.trim()) {
      processFrame(buffer);
    }

    if (!finalResult) {
      throw new Error('Studio stream ended before returning an image.');
    }
    return finalResult;
  }
}
