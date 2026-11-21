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
  StudioEnginePreference,
  StudioGenerateResponse,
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
    product_image_base64: string;
    product_mime_type: string;
    style_reference_base64: string | null;
    style_reference_mime_type: string | null;
    product_title: string;
    custom_prompt: string;
    aspect_ratio: '1:1' | '4:5' | '9:16';
    brand_dna: BrandDNA;
    client_safety_verified: boolean;
  }): Promise<StudioGenerateResponse> {
    return firstValueFrom(
      this.http.post<StudioGenerateResponse>(`${this.base}/api/studio/generate`, payload),
    );
  }
}
