import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  BrandDNA,
  CanonicalProduct,
  CreativeOverlayState,
  DEFAULT_BRAND_DNA,
  DemoInstagramPost,
  ExtractResponse,
  HealthResponse,
  MarketplaceId,
  MarketplaceValidationResult,
  StudioEnginePreference,
  StudioGenerateResponse,
  StudioWorkflowMode,
} from '../models/studio.models';
import { WorkspaceDbService } from './workspace-db.service';

@Injectable({ providedIn: 'root' })
export class StudioApiService {
  private readonly http = inject(HttpClient);
  private readonly db = inject(WorkspaceDbService);
  private readonly base = environment.apiBaseUrl;

  readonly theme = signal<'dark' | 'light'>('dark');
  readonly brandDNA = signal<BrandDNA>({ ...DEFAULT_BRAND_DNA });
  readonly health = signal<HealthResponse | null>(null);
  readonly demoPosts = signal<DemoInstagramPost[]>([]);

  // Active workspace session signals
  readonly sourceImageDataUrl = signal<string>('');
  readonly sourceImageBase64 = signal<string>('');
  readonly sourceImageMime = signal<string>('image/webp');
  readonly styleRefDataUrl = signal<string>('');
  readonly styleRefBase64 = signal<string>('');
  readonly styleRefMime = signal<string>('image/webp');

  readonly activeProduct = signal<CanonicalProduct | null>(null);
  readonly validations = signal<Partial<Record<MarketplaceId, MarketplaceValidationResult>>>({});
  readonly selectedMarketplace = signal<MarketplaceId>('amazon');
  readonly lastExtractProvider = signal<string>('');
  readonly extractWarnings = signal<string[]>([]);

  readonly studioResult = signal<StudioGenerateResponse | null>(null);
  readonly studioGallery = signal<StudioGenerateResponse[]>([]);
  readonly creativeOverlay = signal<CreativeOverlayState>({
    showHeader: true,
    headerText: 'Crafted for Everyday',
    showSubtext: true,
    subtext: 'Small-batch studio release',
    showCta: true,
    ctaText: 'Shop the Collection',
    showLogo: true,
    fontFamily: 'Playfair Display',
    accentColor: '#D97757',
    textColor: '#FAF7F2',
    position: 'bottom',
  });

  readonly activeValidation = computed<MarketplaceValidationResult | null>(() => {
    const mp = this.selectedMarketplace();
    return this.validations()[mp] ?? null;
  });

  constructor() {
    void this.hydrateFromLocalDb();
  }

  private async hydrateFromLocalDb(): Promise<void> {
    try {
      const [savedTheme, savedDna] = await Promise.all([
        this.db.loadTheme(),
        this.db.loadBrandDNA(),
      ]);
      this.applyTheme(savedTheme, false);
      this.brandDNA.set(savedDna);
    } catch {
      this.applyTheme('dark', false);
    }
  }

  applyTheme(next: 'dark' | 'light', persist = true): void {
    this.theme.set(next);
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', next);
    }
    if (persist) {
      void this.db.saveTheme(next);
    }
  }

  toggleTheme(): void {
    this.applyTheme(this.theme() === 'dark' ? 'light' : 'dark');
  }

  async updateBrandDNA(dna: BrandDNA): Promise<void> {
    this.brandDNA.set({ ...dna });
    await this.db.saveBrandDNA(dna);
    if (this.activeProduct()) {
      await this.revalidateActiveProduct();
    }
  }

  async fetchHealth(): Promise<HealthResponse | null> {
    try {
      const res = await firstValueFrom(this.http.get<HealthResponse>(`${this.base}/api/health`));
      this.health.set(res);
      return res;
    } catch {
      return null;
    }
  }

  async loadInstagramPosts(): Promise<DemoInstagramPost[]> {
    const res = await firstValueFrom(
      this.http.get<{ posts: DemoInstagramPost[] }>(`${this.base}/api/instagram/posts`),
    );
    this.demoPosts.set(res.posts ?? []);
    return res.posts ?? [];
  }

  async extractFromDemo(post: DemoInstagramPost): Promise<ExtractResponse> {
    if (post.preview_data_url) {
      this.sourceImageDataUrl.set(post.preview_data_url);
      this.sourceImageBase64.set(post.preview_data_url.split(',')[1] ?? '');
      this.sourceImageMime.set('image/webp');
    }

    const res = await firstValueFrom(
      this.http.post<ExtractResponse>(`${this.base}/api/extract`, {
        demo_fixture_id: post.id,
        caption: post.caption,
        brand_dna: this.brandDNA(),
        marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
        client_safety_verified: true,
      }),
    );

    this.applyExtractResult(res);
    return res;
  }

  async extractFromUpload(caption: string, safetyVerified: boolean): Promise<ExtractResponse> {
    const res = await firstValueFrom(
      this.http.post<ExtractResponse>(`${this.base}/api/extract`, {
        caption,
        image_base64: this.sourceImageBase64() || null,
        image_mime_type: this.sourceImageMime(),
        brand_dna: this.brandDNA(),
        marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
        client_safety_verified: safetyVerified,
      }),
    );
    this.applyExtractResult(res);
    return res;
  }

  private applyExtractResult(res: ExtractResponse): void {
    this.activeProduct.set(res.product);
    this.validations.set(res.validations);
    this.lastExtractProvider.set(res.provider);
    this.extractWarnings.set(res.warnings);
    this.creativeOverlay.update((ov) => ({
      ...ov,
      headerText: res.product.title.split('-')[0].trim().slice(0, 42) || 'New Studio Release',
      subtext: res.product.material || this.brandDNA().tagline,
      accentColor: this.brandDNA().primary_color,
    }));

    void this.db.saveDraft({
      id: res.product.id,
      updatedAt: Date.now(),
      product: res.product,
      sourceImageDataUrl: this.sourceImageDataUrl(),
    });
  }

  async revalidateActiveProduct(): Promise<void> {
    const prod = this.activeProduct();
    if (!prod) return;
    const res = await firstValueFrom(
      this.http.post<{ validations: Record<MarketplaceId, MarketplaceValidationResult> }>(
        `${this.base}/api/marketplaces/validate`,
        {
          product: prod,
          brand_dna: this.brandDNA(),
          marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
        },
      ),
    );
    this.validations.set(res.validations);
    void this.db.saveDraft({
      id: prod.id,
      updatedAt: Date.now(),
      product: prod,
      sourceImageDataUrl: this.sourceImageDataUrl(),
    });
  }

  async generateStudioCreative(params: {
    mode: StudioWorkflowMode;
    engine: StudioEnginePreference;
    aspectRatio: '1:1' | '4:5' | '9:16';
    customPrompt: string;
    safetyVerified: boolean;
  }): Promise<StudioGenerateResponse> {
    const product = this.activeProduct();
    const res = await firstValueFrom(
      this.http.post<StudioGenerateResponse>(`${this.base}/api/studio/generate`, {
        mode: params.mode,
        engine: params.engine,
        product_image_base64: this.sourceImageBase64(),
        product_mime_type: this.sourceImageMime(),
        style_reference_base64: this.styleRefBase64() || null,
        style_reference_mime_type: this.styleRefBase64() ? this.styleRefMime() : null,
        product_title: product?.title || 'Artisan Product',
        custom_prompt: params.customPrompt,
        aspect_ratio: params.aspectRatio,
        brand_dna: this.brandDNA(),
        client_safety_verified: params.safetyVerified,
      }),
    );

    this.studioResult.set(res);
    this.studioGallery.update((list) => [res, ...list].slice(0, 6));
    return res;
  }
}
