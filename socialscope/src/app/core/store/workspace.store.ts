import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { Subscription } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { ProductDocType } from '../database/schemas/product.schema';
import { StudioAssetDocType } from '../database/schemas/studio-asset.schema';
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

const ACTIVE_PRODUCT_STORAGE_KEY = 'socialscope_active_product_id';

interface WorkspaceState {
  health: HealthResponse | null;
  demoPosts: DemoInstagramPost[];
  savedProducts: ProductDocType[];
  activeProductId: string | null;
  productAssets: StudioAssetDocType[];
  activeAssetId: string | null;
  sourceImageDataUrl: string;
  sourceImageBase64: string;
  sourceImageMime: string;
  styleRefDataUrl: string;
  styleRefBase64: string;
  styleRefMime: string;
  activeProduct: CanonicalProduct | null;
  validations: Partial<Record<MarketplaceId, MarketplaceValidationResult>>;
  selectedMarketplace: MarketplaceId;
  studioProgress: StudioProgressEvent | null;
  creativeOverlay: CreativeOverlayState;
}

const DEFAULT_OVERLAY: CreativeOverlayState = {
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
};

const initialState: WorkspaceState = {
  health: null,
  demoPosts: [],
  savedProducts: [],
  activeProductId: null,
  productAssets: [],
  activeAssetId: null,
  sourceImageDataUrl: '',
  sourceImageBase64: '',
  sourceImageMime: 'image/webp',
  styleRefDataUrl: '',
  styleRefBase64: '',
  styleRefMime: 'image/webp',
  activeProduct: null,
  validations: {},
  selectedMarketplace: 'amazon',
  studioProgress: null,
  creativeOverlay: { ...DEFAULT_OVERLAY },
};

function cleanWordTruncate(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  const cut = clean.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 12 ? cut.slice(0, lastSpace) : cut).replace(/[\s\-–,:;]+$/, '');
}

function parseMimeFromDataUrl(dataUrl: string): string {
  if (dataUrl.startsWith('data:image/png')) return 'image/png';
  if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'image/jpeg';
  return 'image/webp';
}

function extractBase64FromDataUrl(dataUrl: string): string {
  return dataUrl.includes(',') ? (dataUrl.split(',')[1] ?? '') : '';
}

function computeAvgReadiness(
  validations: Partial<Record<MarketplaceId, MarketplaceValidationResult>>,
): number {
  const scores = Object.values(validations)
    .map((v) => v?.ready_score_pct)
    .filter((n): n is number => typeof n === 'number');
  if (!scores.length) return 0;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

function makeUniqueId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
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
    activeAsset: computed<StudioAssetDocType | null>(() => {
      const id = store.activeAssetId();
      if (!id) return null;
      return store.productAssets().find((a) => a.id === id) ?? null;
    }),
    activeHeroImage: computed<string>(() => {
      const id = store.activeAssetId();
      if (id) {
        const asset = store.productAssets().find((a) => a.id === id);
        if (asset?.image_data_url) {
          return asset.image_data_url;
        }
      }
      return store.sourceImageDataUrl();
    }),
    overallReadinessPct: computed<number>(() => computeAvgReadiness(store.validations())),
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
      let assetsSub: Subscription | null = null;
      let productsSub: Subscription | null = null;

      const rememberActiveId = (id: string | null): void => {
        try {
          if (id) {
            localStorage.setItem(ACTIVE_PRODUCT_STORAGE_KEY, id);
          } else {
            localStorage.removeItem(ACTIVE_PRODUCT_STORAGE_KEY);
          }
        } catch {
          // Ignore storage errors in private contexts
        }
      };

      const readRememberedActiveId = (): string | null => {
        try {
          return localStorage.getItem(ACTIVE_PRODUCT_STORAGE_KEY);
        } catch {
          return null;
        }
      };

      const buildEditorialOverlay = (product: CanonicalProduct): CreativeOverlayState => {
        const dna = brandStore.dna();
        const headline = product.ad_headline?.trim()
          ? cleanWordTruncate(product.ad_headline, 44)
          : cleanWordTruncate(product.title.split(' - ')[0] || 'New Release', 34);
        const subtext = product.ad_subtext?.trim()
          ? cleanWordTruncate(product.ad_subtext, 76)
          : product.brand && product.material
            ? `${product.brand} · ${product.material}`
            : dna.tagline;
        return {
          ...DEFAULT_OVERLAY,
          headerText: headline,
          subtext,
          ctaText: product.ad_cta?.trim() || 'Shop Now',
          accentColor: dna.primary_color,
          textColor: dna.light_color,
        };
      };

      const subscribeToProductAssets = async (productId: string): Promise<StudioAssetDocType[]> => {
        assetsSub?.unsubscribe();
        assetsSub = null;
        try {
          const db = await dbService.getDatabase();
          const query = db.studio_assets.find({
            selector: { product_id: productId },
            sort: [{ created_at: 'desc' }],
          });
          const docs = await query.exec();
          const list = docs.map((d) => d.toJSON());
          patchState(store, { productAssets: list });
          assetsSub = query.$.subscribe((liveDocs) => {
            if (store.activeProductId() === productId) {
              patchState(store, { productAssets: liveDocs.map((d) => d.toJSON()) });
            }
          });
          return list;
        } catch (err) {
          console.warn('[WorkspaceStore] Asset query skipped:', err);
          patchState(store, { productAssets: [] });
          return [];
        }
      };

      const persistProductRecord = async (params: {
        product: CanonicalProduct;
        sourceUrl: string;
        sourceMime: string;
        styleUrl?: string;
        styleMime?: string;
        activeAssetId: string | null;
        heroUrl: string;
        assetCount: number;
        overlay: CreativeOverlayState;
        validations: Partial<Record<MarketplaceId, MarketplaceValidationResult>>;
      }): Promise<void> => {
        try {
          const db = await dbService.getDatabase();
          const now = Date.now();
          const avgReadiness = computeAvgReadiness(params.validations);
          const doc = await db.products.findOne(params.product.id).exec();
          const fields = {
            updated_at: now,
            status: (avgReadiness >= 90 ? 'ready' : 'draft') as 'draft' | 'ready',
            title: params.product.title || 'Untitled Product',
            category: params.product.category || 'GENERAL',
            brand: params.product.brand || brandStore.dna().brand_name,
            price: typeof params.product.price === 'number' ? params.product.price : 0,
            currency: params.product.currency || brandStore.dna().default_currency,
            source_image_data_url: params.sourceUrl,
            source_image_mime: params.sourceMime || 'image/webp',
            style_ref_data_url: params.styleUrl ?? store.styleRefDataUrl(),
            style_ref_mime: params.styleMime ?? store.styleRefMime(),
            active_asset_id: params.activeAssetId ?? '',
            hero_image_data_url: params.heroUrl || params.sourceUrl,
            asset_count: params.assetCount,
            readiness_avg_pct: avgReadiness,
            product_json: JSON.stringify(params.product),
            overlay_json: JSON.stringify(params.overlay),
          };
          if (doc) {
            await doc.incrementalPatch(fields);
          } else {
            await db.products.insert({
              id: params.product.id,
              created_at: now,
              ...fields,
            });
          }
        } catch (err) {
          console.warn('[WorkspaceStore] Product persist skipped:', err);
        }
      };

      const persistActiveOverlay = async (overlay: CreativeOverlayState): Promise<void> => {
        const productId = store.activeProductId();
        if (!productId) return;
        try {
          const db = await dbService.getDatabase();
          const doc = await db.products.findOne(productId).exec();
          if (doc) {
            await doc.incrementalPatch({
              overlay_json: JSON.stringify(overlay),
              updated_at: Date.now(),
            });
          }
        } catch {
          // Non-blocking overlay save
        }
      };

      const openProductRecord = async (doc: ProductDocType): Promise<void> => {
        let product: CanonicalProduct;
        try {
          product = JSON.parse(doc.product_json) as CanonicalProduct;
        } catch {
          return;
        }
        let overlay = buildEditorialOverlay(product);
        if (doc.overlay_json) {
          try {
            overlay = { ...overlay, ...(JSON.parse(doc.overlay_json) as Partial<CreativeOverlayState>) };
          } catch {
            // Keep default overlay
          }
        }

        const srcUrl = doc.source_image_data_url || '';
        const srcMime = doc.source_image_mime || parseMimeFromDataUrl(srcUrl);
        const styleUrl = doc.style_ref_data_url || '';
        const styleMime = doc.style_ref_mime || parseMimeFromDataUrl(styleUrl);

        // Atomically reset previous product state BEFORE loading assets & validations
        patchState(store, {
          activeProductId: doc.id,
          activeProduct: product,
          sourceImageDataUrl: srcUrl,
          sourceImageBase64: extractBase64FromDataUrl(srcUrl),
          sourceImageMime: srcMime,
          styleRefDataUrl: styleUrl,
          styleRefBase64: extractBase64FromDataUrl(styleUrl),
          styleRefMime: styleMime,
          productAssets: [],
          activeAssetId: null,
          validations: {},
          studioProgress: null,
          creativeOverlay: overlay,
        });
        rememberActiveId(doc.id);

        const assets = await subscribeToProductAssets(doc.id);
        const validActiveAssetId =
          doc.active_asset_id && assets.some((a) => a.id === doc.active_asset_id)
            ? doc.active_asset_id
            : assets[0]?.id ?? null;

        patchState(store, { activeAssetId: validActiveAssetId });

        try {
          const res = await api.validateMarketplaces({
            product,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
          });
          if (store.activeProductId() === doc.id) {
            patchState(store, { validations: res.validations });
          }
        } catch {
          // Offline or API momentarily unreachable
        }
      };

      return {
        async loadSavedProducts(): Promise<void> {
          try {
            const db = await dbService.getDatabase();
            const query = db.products.find({ sort: [{ updated_at: 'desc' }] });
            const docs = await query.exec();
            const list = docs.map((d) => d.toJSON());
            patchState(store, { savedProducts: list });

            productsSub?.unsubscribe();
            productsSub = query.$.subscribe((liveDocs) => {
              patchState(store, { savedProducts: liveDocs.map((d) => d.toJSON()) });
            });

            // Restore the last active product cleanly on page reload
            if (!store.activeProductId() && list.length > 0) {
              const lastId = readRememberedActiveId();
              const target = (lastId && list.find((p) => p.id === lastId)) || list[0];
              if (target) {
                await openProductRecord(target);
              }
            }
          } catch (err) {
            console.warn('[WorkspaceStore] Product library load skipped:', err);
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

        startNewProductDraft(): void {
          assetsSub?.unsubscribe();
          assetsSub = null;
          rememberActiveId(null);
          patchState(store, {
            activeProductId: null,
            activeProduct: null,
            productAssets: [],
            activeAssetId: null,
            sourceImageDataUrl: '',
            sourceImageBase64: '',
            sourceImageMime: 'image/webp',
            styleRefDataUrl: '',
            styleRefBase64: '',
            styleRefMime: 'image/webp',
            validations: {},
            studioProgress: null,
            creativeOverlay: {
              ...DEFAULT_OVERLAY,
              accentColor: brandStore.dna().primary_color,
              textColor: brandStore.dna().light_color,
            },
          });
        },

        setSourceImage(dataUrl: string, base64: string, mime: string): void {
          // Selecting a new photo clears any previous studio shot immediately
          patchState(store, {
            sourceImageDataUrl: dataUrl,
            sourceImageBase64: base64,
            sourceImageMime: mime,
            activeAssetId: null,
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

        async selectAsset(assetId: string | null): Promise<void> {
          patchState(store, { activeAssetId: assetId });
          const productId = store.activeProductId();
          if (!productId) return;
          const chosen = assetId ? store.productAssets().find((a) => a.id === assetId) : null;
          const heroUrl = chosen?.image_data_url || store.sourceImageDataUrl();
          try {
            const db = await dbService.getDatabase();
            const doc = await db.products.findOne(productId).exec();
            if (doc) {
              await doc.incrementalPatch({
                active_asset_id: assetId ?? '',
                hero_image_data_url: heroUrl,
                updated_at: Date.now(),
              });
            }
          } catch {
            // Non-blocking save
          }
        },

        async deleteAsset(assetId: string): Promise<void> {
          const productId = store.activeProductId();
          try {
            const db = await dbService.getDatabase();
            const assetDoc = await db.studio_assets.findOne(assetId).exec();
            if (assetDoc) {
              await assetDoc.remove();
            }
            const remaining = store.productAssets().filter((a) => a.id !== assetId);
            const nextActiveId =
              store.activeAssetId() === assetId ? (remaining[0]?.id ?? null) : store.activeAssetId();
            patchState(store, {
              productAssets: remaining,
              activeAssetId: nextActiveId,
            });
            if (productId) {
              const prodDoc = await db.products.findOne(productId).exec();
              if (prodDoc) {
                const nextHero =
                  remaining.find((a) => a.id === nextActiveId)?.image_data_url ||
                  store.sourceImageDataUrl();
                await prodDoc.incrementalPatch({
                  active_asset_id: nextActiveId ?? '',
                  hero_image_data_url: nextHero,
                  asset_count: remaining.length,
                  updated_at: Date.now(),
                });
              }
            }
          } catch (err) {
            console.warn('[WorkspaceStore] Asset delete skipped:', err);
          }
        },

        updateOverlay<K extends keyof CreativeOverlayState>(
          key: K,
          value: CreativeOverlayState[K],
        ): void {
          const next = { ...store.creativeOverlay(), [key]: value };
          patchState(store, { creativeOverlay: next });
          void persistActiveOverlay(next);
        },

        fixCreativeDesign(): void {
          const dna = brandStore.dna();
          const next: CreativeOverlayState = {
            ...store.creativeOverlay(),
            fontFamily: 'Playfair Display',
            accentColor: dna.primary_color,
            textColor: dna.light_color,
            position: 'bottom',
            layout: 'card',
            showHeader: true,
            showCta: true,
            showLogo: true,
          };
          patchState(store, { creativeOverlay: next });
          void persistActiveOverlay(next);
        },

        async createProductFromDemo(post: DemoInstagramPost): Promise<ExtractResponse> {
          // If this demo product already exists in our library, open it cleanly with its saved shots!
          const existing = store
            .savedProducts()
            .find((p) => {
              try {
                const parsed = JSON.parse(p.product_json) as CanonicalProduct;
                return parsed.source_post_id === post.id || p.id === post.id;
              } catch {
                return false;
              }
            });

          const dataUrl = post.preview_data_url || '';
          const res = await api.extractListing({
            demo_fixture_id: post.id,
            caption: post.caption,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
            client_safety_verified: true,
          });

          const product: CanonicalProduct = {
            ...res.product,
            id: existing?.id || res.product.id || makeUniqueId('prod'),
            source_post_id: post.id,
          };
          const overlay = buildEditorialOverlay(product);
          const srcMime = parseMimeFromDataUrl(dataUrl);

          // Atomically reset state for this product
          patchState(store, {
            activeProductId: product.id,
            activeProduct: product,
            sourceImageDataUrl: dataUrl,
            sourceImageBase64: extractBase64FromDataUrl(dataUrl),
            sourceImageMime: srcMime,
            styleRefDataUrl: '',
            styleRefBase64: '',
            styleRefMime: 'image/webp',
            productAssets: [],
            activeAssetId: null,
            validations: res.validations,
            studioProgress: null,
            creativeOverlay: overlay,
          });
          rememberActiveId(product.id);

          const existingAssets = await subscribeToProductAssets(product.id);
          const chosenAssetId =
            existing?.active_asset_id && existingAssets.some((a) => a.id === existing.active_asset_id)
              ? existing.active_asset_id
              : existingAssets[0]?.id ?? null;
          const heroUrl =
            existingAssets.find((a) => a.id === chosenAssetId)?.image_data_url || dataUrl;

          patchState(store, { activeAssetId: chosenAssetId });
          await persistProductRecord({
            product,
            sourceUrl: dataUrl,
            sourceMime: srcMime,
            styleUrl: '',
            styleMime: 'image/webp',
            activeAssetId: chosenAssetId,
            heroUrl,
            assetCount: existingAssets.length,
            overlay,
            validations: res.validations,
          });
          return res;
        },

        async createProductFromUpload(
          caption: string,
          safetyVerified: boolean,
          sourceOverride?: { dataUrl: string; base64: string; mime: string },
          styleOverride?: { dataUrl: string; base64: string; mime: string } | null,
        ): Promise<ExtractResponse> {
          const srcDataUrl = sourceOverride?.dataUrl ?? store.sourceImageDataUrl();
          const srcBase64 = sourceOverride?.base64 ?? store.sourceImageBase64();
          const srcMime = sourceOverride?.mime ?? store.sourceImageMime();
          const stDataUrl = styleOverride !== undefined ? (styleOverride?.dataUrl ?? '') : store.styleRefDataUrl();
          const stBase64 = styleOverride !== undefined ? (styleOverride?.base64 ?? '') : store.styleRefBase64();
          const stMime = styleOverride !== undefined ? (styleOverride?.mime ?? 'image/webp') : store.styleRefMime();

          const res = await api.extractListing({
            caption,
            image_base64: srcBase64 || null,
            image_mime_type: srcMime,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
            client_safety_verified: safetyVerified,
          });

          // Always assign a fresh unique ID so every new upload becomes its own saved product
          const product: CanonicalProduct = {
            ...res.product,
            id: makeUniqueId('prod'),
          };
          const overlay = buildEditorialOverlay(product);

          // Atomically switch workspace to the brand-new product (zero stale shots!)
          patchState(store, {
            activeProductId: product.id,
            activeProduct: product,
            sourceImageDataUrl: srcDataUrl,
            sourceImageBase64: srcBase64,
            sourceImageMime: srcMime,
            styleRefDataUrl: stDataUrl,
            styleRefBase64: stBase64,
            styleRefMime: stMime,
            productAssets: [],
            activeAssetId: null,
            validations: res.validations,
            studioProgress: null,
            creativeOverlay: overlay,
          });
          rememberActiveId(product.id);

          await subscribeToProductAssets(product.id);
          await persistProductRecord({
            product,
            sourceUrl: srcDataUrl,
            sourceMime: srcMime,
            styleUrl: stDataUrl,
            styleMime: stMime,
            activeAssetId: null,
            heroUrl: srcDataUrl,
            assetCount: 0,
            overlay,
            validations: res.validations,
          });
          return res;
        },

        async openProduct(doc: ProductDocType): Promise<void> {
          await openProductRecord(doc);
        },

        async openProductById(productId: string): Promise<void> {
          const found = store.savedProducts().find((p) => p.id === productId);
          if (found) {
            await openProductRecord(found);
          }
        },

        async deleteProduct(productId: string): Promise<void> {
          try {
            const db = await dbService.getDatabase();
            const linkedAssets = await db.studio_assets.find({ selector: { product_id: productId } }).exec();
            for (const asset of linkedAssets) {
              await asset.remove();
            }
            const doc = await db.products.findOne(productId).exec();
            if (doc) {
              await doc.remove();
            }
            if (store.activeProductId() === productId) {
              assetsSub?.unsubscribe();
              assetsSub = null;
              rememberActiveId(null);
              patchState(store, {
                activeProductId: null,
                activeProduct: null,
                productAssets: [],
                activeAssetId: null,
                sourceImageDataUrl: '',
                sourceImageBase64: '',
                validations: {},
                studioProgress: null,
              });
            }
          } catch (err) {
            console.warn('[WorkspaceStore] Product delete skipped:', err);
          }
        },

        async updateProductAndRevalidate(updated: CanonicalProduct): Promise<void> {
          patchState(store, { activeProduct: updated });
          const res = await api.validateMarketplaces({
            product: updated,
            brand_dna: brandStore.dna(),
            marketplaces: ['amazon', 'shopify', 'ebay', 'etsy'],
          });
          patchState(store, { validations: res.validations });
          await persistProductRecord({
            product: updated,
            sourceUrl: store.sourceImageDataUrl(),
            sourceMime: store.sourceImageMime(),
            activeAssetId: store.activeAssetId(),
            heroUrl: store.activeHeroImage(),
            assetCount: store.productAssets().length,
            overlay: store.creativeOverlay(),
            validations: res.validations,
          });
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

        async generateStudioCreative(params: {
          mode: StudioWorkflowMode;
          engine?: StudioEnginePreference;
          quality?: StudioQualityMode;
          autoQcRetry?: boolean;
          aspectRatio: '1:1' | '4:5' | '9:16';
          customPrompt: string;
          safetyVerified: boolean;
        }): Promise<StudioGenerateResponse> {
          const product = store.activeProduct();
          const targetProductId = store.activeProductId() || product?.id || makeUniqueId('prod');
          const engine = params.engine ?? brandStore.studioEngine();
          const autoQc = params.autoQcRetry ?? brandStore.autoQa();

          patchState(store, {
            studioProgress: {
              stage: 'routing',
              percent: 4,
              label: 'Preparing your photo...',
              detail: 'Checking framing and lighting setup',
              engine,
            },
          });

          try {
            const res = await api.generateStudioStream(
              {
                mode: params.mode,
                engine,
                quality: params.quality ?? 'pristine',
                auto_qc_retry: autoQc,
                product_image_base64: store.sourceImageBase64(),
                product_mime_type: store.sourceImageMime(),
                style_reference_base64: store.styleRefBase64() || null,
                style_reference_mime_type: store.styleRefBase64() ? store.styleRefMime() : null,
                product_title: product?.title || 'Product',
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

            const imageDataUrl = `data:${res.mime_type};base64,${res.image_base64}`;
            const assetRecord: StudioAssetDocType = {
              id: makeUniqueId('shot'),
              product_id: targetProductId,
              created_at: Date.now(),
              mode: params.mode,
              aspect_ratio: params.aspectRatio,
              prompt: params.customPrompt.trim(),
              image_data_url: imageDataUrl,
              mime_type: res.mime_type,
              width: res.compliance.width,
              height: res.compliance.height,
              white_bg_pass: res.compliance.white_background_pass,
              subject_fill_ratio: res.compliance.subject_fill_ratio,
              overall_pass: res.compliance.overall_pass,
              quality_score: res.quality_audit?.score ?? 0,
              quality_passed: res.quality_audit?.passed ?? true,
              auto_retried: res.quality_audit?.auto_retried ?? false,
              engine_used: res.engine_used,
            };

            // Save generated photo permanently to RxDB studio_assets & update product hero
            try {
              const db = await dbService.getDatabase();
              await db.studio_assets.insert(assetRecord);
            } catch (err) {
              console.warn('[WorkspaceStore] Asset persist skipped:', err);
            }

            // Only update active view if the user hasn't switched to another product mid-render
            if (store.activeProductId() === targetProductId || !store.activeProductId()) {
              const nextAssets = [
                assetRecord,
                ...store.productAssets().filter((a) => a.id !== assetRecord.id),
              ];
              patchState(store, {
                activeProductId: targetProductId,
                productAssets: nextAssets,
                activeAssetId: assetRecord.id,
                studioProgress: null,
              });
              if (product) {
                await persistProductRecord({
                  product,
                  sourceUrl: store.sourceImageDataUrl(),
                  sourceMime: store.sourceImageMime(),
                  activeAssetId: assetRecord.id,
                  heroUrl: imageDataUrl,
                  assetCount: nextAssets.length,
                  overlay: store.creativeOverlay(),
                  validations: store.validations(),
                });
              }
            } else {
              patchState(store, { studioProgress: null });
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
      void store.loadSavedProducts();
      void store.fetchHealth();
      void store.loadInstagramPosts();
    },
  }),
);
