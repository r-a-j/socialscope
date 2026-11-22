import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { DatabaseService } from '../database/database.service';
import { DraftListingDocType } from '../database/schemas/draft-listing.schema';
import {
  CanonicalProduct,
  CreativeOverlayState,
  DemoInstagramPost,
  ExtractResponse,
  HealthResponse,
  MarketplaceId,
  MarketplaceValidationResult,
  ProductScale,
  ScenePreset,
  StudioEnginePreference,
  StudioGenerateResponse,
  StudioProgressEvent,
  StudioQualityMode,
  StudioWorkflowMode,
} from '../models/studio.models';
import { ApiClientService } from '../services/api-client.service';
import { BrandStore } from './brand.store';

interface WorkspaceState {
  health: HealthResponse | null;
  demoPosts: DemoInstagramPost[];
  savedDrafts: DraftListingDocType[];
  sourceImageDataUrl: string;
  sourceImageBase64: string;
  sourceImageMime: string;
  styleRefDataUrl: string;
  styleRefBase64: string;
  styleRefMime: string;
  activeProduct: CanonicalProduct | null;
  validations: Partial<Record<MarketplaceId, MarketplaceValidationResult>>;
  selectedMarketplace: MarketplaceId;
  lastExtractProvider: string;
  extractWarnings: string[];
  studioResult: StudioGenerateResponse | null;
  studioProgress: StudioProgressEvent | null;
  studioGallery: StudioGenerateResponse[];
  creativeOverlay: CreativeOverlayState;
}

const initialState: WorkspaceState = {
  health: null,
  demoPosts: [],
  savedDrafts: [],
  sourceImageDataUrl: '',
  sourceImageBase64: '',
  sourceImageMime: 'image/webp',
  styleRefDataUrl: '',
  styleRefBase64: '',
  styleRefMime: 'image/webp',
  activeProduct: null,
  validations: {},
  selectedMarketplace: 'amazon',
  lastExtractProvider: '',
  extractWarnings: [],
  studioResult: null,
  studioProgress: null,
  studioGallery: [],
  creativeOverlay: {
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
    layout: 'card',
  },
};

function cleanWordTruncate(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 12 ? cut.slice(0, lastSpace) : cut).replace(/[\s\-–,:;]+$/, '');
}

function defaultPresetsForScale(scale: ProductScale): ScenePreset[] {
  if (scale === 'large_floor') {
    return [
      {
        label: 'Concrete Showroom',
        prompt:
          'Place this exact product standing naturally on a sunlit smooth brushed concrete floor inside a spacious minimalist architectural showroom, crisp warm morning side-light casting realistic ground shadows, clean plaster wall far behind, matching daylight reflections',
      },
      {
        label: 'European Courtyard',
        prompt:
          'Place this exact product resting naturally on warm sunlit limestone cobblestones in a quiet minimalist European courtyard, golden-hour sunlight casting natural directional shadows on the ground, soft-focus warm sandstone architecture behind',
      },
      {
        label: 'Studio Cyclorama',
        prompt:
          'Place this exact product standing on a clean warm-grey seamless commercial cyclorama studio floor with overhead softbox lighting, crisp rim highlights, realistic grounded floor shadow directly beneath, luxury editorial lookbook photography',
      },
    ];
  }
  if (scale === 'apparel') {
    return [
      {
        label: 'Minimalist Atelier',
        prompt:
          'Present this exact garment in a sunlit minimalist fashion atelier with warm limewash walls, soft architectural window daylight, natural fabric folds and soft grounded shadow',
      },
      {
        label: 'Travertine Studio',
        prompt:
          'Present this exact garment against a honed travertine architectural backdrop with warm golden side-lighting, crisp fabric texture detail, editorial fashion lookbook lighting',
      },
      {
        label: 'Seamless Ivory Softbox',
        prompt:
          'Present this exact garment in a bright seamless warm-ivory fashion studio with diffused commercial softbox lighting, true-to-life color accuracy and crisp stitching detail',
      },
    ];
  }
  return [
    {
      label: 'Travertine Plinth',
      prompt:
        'Place this exact product resting naturally on a honed warm travertine stone plinth with crisp morning architectural side-lighting, realistic grounded shadow on the stone, warm basalt backdrop, matching warm light reflections',
    },
    {
      label: 'Brushed Concrete',
      prompt:
        'Place this exact product on a raw brushed concrete pedestal with dramatic directional studio rim light, moody warm charcoal studio backdrop, realistic contact shadow and matching surface reflections',
    },
    {
      label: 'Gallery Daylight',
      prompt:
        'Place this exact product resting on pale sandstone steps with natural golden-hour window shadows, airy gallery atmosphere, clean upper negative space, realistic grounded shadows',
    },
  ];
}

export const WorkspaceStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    activeValidation: computed<MarketplaceValidationResult | null>(() => {
      const mp = store.selectedMarketplace();
      return store.validations()[mp] ?? null;
    }),
    activeHeroImage: computed<string>(() => {
      const studio = store.studioResult();
      if (studio) {
        return `data:${studio.mime_type};base64,${studio.image_base64}`;
      }
      return store.sourceImageDataUrl();
    }),
    activeProductScale: computed<ProductScale>(() => {
      const p = store.activeProduct();
      if (p?.product_scale) return p.product_scale;
      const hay = `${p?.category ?? ''} ${p?.title ?? ''}`.toLowerCase();
      if (/bike|bicycle|mtb|chair|sofa|table|desk|luggage|scooter|guitar|furniture/.test(hay)) {
        return 'large_floor';
      }
      if (/shirt|jacket|hoodie|dress|coat|apparel/.test(hay)) {
        return 'apparel';
      }
      return 'tabletop_medium';
    }),
    activeScenePresets: computed<ScenePreset[]>(() => {
      const p = store.activeProduct();
      if (p?.scene_presets && p.scene_presets.length >= 2) {
        return p.scene_presets;
      }
      const hay = `${p?.category ?? ''} ${p?.title ?? ''}`.toLowerCase();
      const inferred: ProductScale =
        p?.product_scale ??
        (/bike|bicycle|mtb|chair|sofa|table|desk|luggage|scooter|guitar|furniture/.test(hay)
          ? 'large_floor'
          : /shirt|jacket|hoodie|dress|coat|apparel/.test(hay)
            ? 'apparel'
            : 'tabletop_medium');
      return defaultPresetsForScale(inferred);
    }),
  })),
  withMethods(
    (
      store,
      api = inject(ApiClientService),
      brandStore = inject(BrandStore),
      dbService = inject(DatabaseService),
    ) => {
      const persistDraft = async (
        product: CanonicalProduct,
        sourceUrl: string,
        heroUrl = '',
      ): Promise<void> => {
        try {
          const db = await dbService.getDatabase();
          const doc = await db.drafts.findOne(product.id).exec();
          const patchFields = {
            updated_at: Date.now(),
            title: product.title || 'Untitled Draft',
            category: product.category || 'HOME_DECOR',
            product_json: JSON.stringify(product),
            source_image_data_url: sourceUrl,
            hero_image_data_url: heroUrl,
          };
          if (doc) {
            await doc.incrementalPatch(patchFields);
          } else {
            await db.drafts.insert({
              id: product.id,
              ...patchFields,
            });
          }
        } catch (err) {
          console.warn('[WorkspaceStore] RxDB draft persist skipped:', err);
        }
      };

      const buildEditorialOverlay = (product: CanonicalProduct) => {
        const dna = brandStore.dna();
        const headline = product.ad_headline?.trim()
          ? cleanWordTruncate(product.ad_headline, 44)
          : cleanWordTruncate(product.title.split(' - ')[0] || 'New Studio Release', 34);
        const subtext = product.ad_subtext?.trim()
          ? cleanWordTruncate(product.ad_subtext, 76)
          : product.brand && product.material
            ? `${product.brand} · ${product.material}`
            : dna.tagline;
        return {
          ...store.creativeOverlay(),
          headerText: headline,
          subtext,
          ctaText: product.ad_cta?.trim() || 'Shop the Collection',
          accentColor: dna.primary_color,
        };
      };

      const applyExtraction = (res: ExtractResponse, sourceUrl: string): void => {
        patchState(store, {
          activeProduct: res.product,
          validations: res.validations,
          lastExtractProvider: res.provider,
          extractWarnings: res.warnings,
          creativeOverlay: buildEditorialOverlay(res.product),
        });
        void persistDraft(res.product, sourceUrl);
      };

      return {
        async loadSavedDrafts(): Promise<void> {
          try {
            const db = await dbService.getDatabase();
            const query = db.drafts.find({ sort: [{ updated_at: 'desc' }] });
            const docs = await query.exec();
            patchState(store, { savedDrafts: docs.map((d) => d.toJSON()) });
            // Live reactive RxDB query stream
            query.$.subscribe((liveDocs) => {
              patchState(store, { savedDrafts: liveDocs.map((d) => d.toJSON()) });
            });
          } catch {
            // Ignore when IndexedDB unavailable
          }
        },

        async fetchHealth(): Promise<void> {
          try {
            const health = await api.fetchHealth();
            patchState(store, { health });
          } catch {
            patchState(store, { health: null });
          }
        },

        async loadInstagramPosts(): Promise<void> {
          try {
            const res = await api.fetchInstagramPosts();
            patchState(store, { demoPosts: res.posts ?? [] });
          } catch {
            patchState(store, { demoPosts: [] });
          }
        },

        setSourceImage(dataUrl: string, base64: string, mime: string): void {
          patchState(store, {
            sourceImageDataUrl: dataUrl,
            sourceImageBase64: base64,
            sourceImageMime: mime,
          });
        },

        setStyleReference(dataUrl: string, base64: string, mime: string): void {
          patchState(store, {
            styleRefDataUrl: dataUrl,
            styleRefBase64: base64,
            styleRefMime: mime,
          });
        },

        clearStyleReference(): void {
          patchState(store, { styleRefDataUrl: '', styleRefBase64: '', styleRefMime: 'image/webp' });
        },

        selectMarketplace(mp: MarketplaceId): void {
          patchState(store, { selectedMarketplace: mp });
        },

        selectStudioResult(item: StudioGenerateResponse): void {
          patchState(store, { studioResult: item });
        },

        updateOverlay<K extends keyof CreativeOverlayState>(
          key: K,
          value: CreativeOverlayState[K],
        ): void {
          patchState(store, {
            creativeOverlay: { ...store.creativeOverlay(), [key]: value },
          });
        },

        fixCreativeDesign(): void {
          const dna = brandStore.dna();
          patchState(store, {
            creativeOverlay: {
              ...store.creativeOverlay(),
              fontFamily: 'Playfair Display',
              accentColor: dna.primary_color,
              textColor: dna.light_color,
              position: 'bottom',
              showHeader: true,
              showCta: true,
              showLogo: true,
            },
          });
        },

        async extractFromDemo(post: DemoInstagramPost): Promise<ExtractResponse> {
          let dataUrl = store.sourceImageDataUrl();
          if (post.preview_data_url) {
            dataUrl = post.preview_data_url;
            patchState(store, {
              sourceImageDataUrl: dataUrl,
              sourceImageBase64: dataUrl.split(',')[1] ?? '',
              sourceImageMime: 'image/webp',
            });
          }
          const res = await api.extractListing({
            demo_fixture_id: post.id,
            caption: post.caption,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
            client_safety_verified: true,
          });
          applyExtraction(res, dataUrl);
          return res;
        },

        async extractFromUpload(caption: string, safetyVerified: boolean): Promise<ExtractResponse> {
          const res = await api.extractListing({
            caption,
            image_base64: store.sourceImageBase64() || null,
            image_mime_type: store.sourceImageMime(),
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
            client_safety_verified: safetyVerified,
          });
          applyExtraction(res, store.sourceImageDataUrl());
          return res;
        },

        async updateProductAndRevalidate(updated: CanonicalProduct): Promise<void> {
          patchState(store, { activeProduct: updated });
          const res = await api.validateMarketplaces({
            product: updated,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
          });
          patchState(store, { validations: res.validations });
          void persistDraft(updated, store.sourceImageDataUrl(), store.activeHeroImage());
        },

        async revalidateCurrent(): Promise<void> {
          const prod = store.activeProduct();
          if (!prod) return;
          const res = await api.validateMarketplaces({
            product: prod,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
          });
          patchState(store, { validations: res.validations });
        },

        async resumeDraft(draft: DraftListingDocType): Promise<void> {
          const product = JSON.parse(draft.product_json) as CanonicalProduct;
          const srcUrl = draft.source_image_data_url || '';
          const base64 = srcUrl.includes(',') ? (srcUrl.split(',')[1] ?? '') : '';
          patchState(store, {
            activeProduct: product,
            sourceImageDataUrl: srcUrl,
            sourceImageBase64: base64,
            sourceImageMime: srcUrl.startsWith('data:image/png')
              ? 'image/png'
              : srcUrl.startsWith('data:image/jpeg')
                ? 'image/jpeg'
                : 'image/webp',
            studioResult: null,
            creativeOverlay: buildEditorialOverlay(product),
          });
          const res = await api.validateMarketplaces({
            product,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
          });
          patchState(store, { validations: res.validations });
        },

        async deleteDraft(id: string): Promise<void> {
          try {
            const db = await dbService.getDatabase();
            const doc = await db.drafts.findOne(id).exec();
            if (doc) {
              await doc.remove();
            }
          } catch (err) {
            console.warn('[WorkspaceStore] RxDB draft delete skipped:', err);
          }
        },

        async generateStudioCreative(params: {
          mode: StudioWorkflowMode;
          engine: StudioEnginePreference;
          quality?: StudioQualityMode;
          autoQcRetry?: boolean;
          aspectRatio: '1:1' | '4:5' | '9:16';
          customPrompt: string;
          safetyVerified: boolean;
        }): Promise<StudioGenerateResponse> {
          const product = store.activeProduct();
          patchState(store, {
            studioProgress: {
              stage: 'routing',
              percent: 3,
              label: 'Connecting to hybrid studio router...',
              detail: 'Checking active GPU / cloud engine',
              engine: params.engine,
            },
          });

          try {
            const res = await api.generateStudioStream(
              {
                mode: params.mode,
                engine: params.engine,
                quality: params.quality ?? 'pristine',
                auto_qc_retry: params.autoQcRetry ?? true,
                product_image_base64: store.sourceImageBase64(),
                product_mime_type: store.sourceImageMime(),
                style_reference_base64: store.styleRefBase64() || null,
                style_reference_mime_type: store.styleRefBase64() ? store.styleRefMime() : null,
                product_title: product?.title || 'Artisan Product',
                product_scale: store.activeProductScale(),
                custom_prompt: params.customPrompt,
                aspect_ratio: params.aspectRatio,
                brand_dna: brandStore.dna(),
                client_safety_verified: params.safetyVerified,
              },
              (ev) => {
                patchState(store, { studioProgress: ev });
              },
            );

            const heroUrl = `data:${res.mime_type};base64,${res.image_base64}`;
            patchState(store, {
              studioResult: res,
              studioProgress: null,
              studioGallery: [res, ...store.studioGallery()].slice(0, 6),
            });
            if (product) {
              void persistDraft(product, store.sourceImageDataUrl(), heroUrl);
            }
            return res;
          } catch (err) {
            patchState(store, { studioProgress: null });
            throw err;
          }
        },
      };
    },
  ),
  withHooks({
    onInit(store) {
      void store.loadSavedDrafts();
      void store.fetchHealth();
      void store.loadInstagramPosts();
    },
  }),
);
