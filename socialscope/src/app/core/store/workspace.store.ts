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
  StudioEnginePreference,
  StudioGenerateResponse,
  StudioProgressEvent,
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
  },
};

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

      const applyExtraction = (res: ExtractResponse, sourceUrl: string): void => {
        const dna = brandStore.dna();
        patchState(store, {
          activeProduct: res.product,
          validations: res.validations,
          lastExtractProvider: res.provider,
          extractWarnings: res.warnings,
          creativeOverlay: {
            ...store.creativeOverlay(),
            headerText: res.product.title.split('-')[0].trim().slice(0, 42) || 'New Studio Release',
            subtext: res.product.material || dna.tagline,
            accentColor: dna.primary_color,
          },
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
                product_image_base64: store.sourceImageBase64(),
                product_mime_type: store.sourceImageMime(),
                style_reference_base64: store.styleRefBase64() || null,
                style_reference_mime_type: store.styleRefBase64() ? store.styleRefMime() : null,
                product_title: product?.title || 'Artisan Product',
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
