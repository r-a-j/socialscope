import { computed, inject } from '@angular/core';
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { RxDocument } from 'rxdb';
import { DatabaseService } from '../database/database.service';
import { SettingsDocType } from '../database/schemas/settings.schema';
import { BrandDNA, DEFAULT_BRAND_DNA, StudioEnginePreference } from '../models/studio.models';

interface BrandState {
  theme: 'dark' | 'light';
  studioEngine: StudioEnginePreference;
  autoQa: boolean;
  dna: BrandDNA;
  rxdbReady: boolean;
}

const initialState: BrandState = {
  theme: 'dark',
  studioEngine: 'auto',
  autoQa: true,
  dna: { ...DEFAULT_BRAND_DNA },
  rxdbReady: false,
};

export const BrandStore = signalStore(
  { providedIn: 'root' },
  withState(initialState),
  withComputed((store) => ({
    swatches: computed(() => {
      const dna = store.dna();
      return [
        { hex: dna.primary_color, name: 'Primary Accent' },
        { hex: dna.secondary_color, name: 'Secondary Accent' },
        { hex: dna.canvas_color, name: 'Dark Canvas' },
        { hex: '#1B1917', name: 'Charcoal Surface' },
        { hex: dna.light_color, name: 'Light Ink' },
      ];
    }),
  })),
  withMethods((store, dbService = inject(DatabaseService)) => {
    const syncDomTheme = (theme: 'dark' | 'light'): void => {
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', theme);
      }
    };

    const persistToDb = async (
      theme: 'dark' | 'light',
      dna: BrandDNA,
      studioEngine: StudioEnginePreference,
      autoQa: boolean,
    ): Promise<void> => {
      try {
        const db = await dbService.getDatabase();
        const doc = await db.settings.findOne('brand_preferences').exec();
        const patchFields = {
          theme,
          studio_engine: studioEngine,
          auto_qa: autoQa,
          ...dna,
          tone_of_voice: [...dna.tone_of_voice],
          updated_at: Date.now(),
        };
        if (doc) {
          await doc.incrementalPatch(patchFields);
        } else {
          await db.settings.insert({
            id: 'brand_preferences',
            ...patchFields,
          });
        }
      } catch (err) {
        console.warn('[BrandStore] Persist skipped:', err);
      }
    };

    return {
      async hydrate(): Promise<void> {
        try {
          const db = await dbService.getDatabase();
          const query = db.settings.findOne('brand_preferences');
          const applyDoc = (rawDoc: RxDocument<SettingsDocType> | null): void => {
            if (!rawDoc) return;
            const raw = rawDoc.toJSON();
            const theme: 'dark' | 'light' = raw.theme === 'light' ? 'light' : 'dark';
            const dna: BrandDNA = {
              brand_name: raw.brand_name,
              tagline: raw.tagline,
              primary_color: raw.primary_color,
              secondary_color: raw.secondary_color,
              canvas_color: raw.canvas_color,
              light_color: raw.light_color,
              display_font: raw.display_font,
              body_font: raw.body_font,
              tone_of_voice: [...raw.tone_of_voice],
              lighting_style: raw.lighting_style,
              default_currency: raw.default_currency,
              gpsr_responsible_party: raw.gpsr_responsible_party,
            };
            syncDomTheme(theme);
            patchState(store, {
              theme,
              studioEngine: raw.studio_engine ?? 'auto',
              autoQa: raw.auto_qa ?? true,
              dna,
              rxdbReady: true,
            });
          };

          const doc = await query.exec();
          applyDoc(doc);
          query.$.subscribe((liveDoc) => applyDoc(liveDoc));
          return;
        } catch (err) {
          console.warn('[BrandStore] Hydrate fallback:', err);
        }
        syncDomTheme(store.theme());
        patchState(store, { rxdbReady: false });
      },

      async setTheme(theme: 'dark' | 'light'): Promise<void> {
        syncDomTheme(theme);
        patchState(store, { theme });
        await persistToDb(theme, store.dna(), store.studioEngine(), store.autoQa());
      },

      async toggleTheme(): Promise<void> {
        const next: 'dark' | 'light' = store.theme() === 'dark' ? 'light' : 'dark';
        syncDomTheme(next);
        patchState(store, { theme: next });
        await persistToDb(next, store.dna(), store.studioEngine(), store.autoQa());
      },

      async setStudioEngine(engine: StudioEnginePreference): Promise<void> {
        patchState(store, { studioEngine: engine });
        await persistToDb(store.theme(), store.dna(), engine, store.autoQa());
      },

      async setAutoQa(enabled: boolean): Promise<void> {
        patchState(store, { autoQa: enabled });
        await persistToDb(store.theme(), store.dna(), store.studioEngine(), enabled);
      },

      patchDnaField<K extends keyof BrandDNA>(key: K, value: BrandDNA[K]): void {
        patchState(store, { dna: { ...store.dna(), [key]: value } });
      },

      async saveDna(dna?: BrandDNA): Promise<void> {
        const target = dna ? { ...dna } : store.dna();
        patchState(store, { dna: target });
        await persistToDb(store.theme(), target, store.studioEngine(), store.autoQa());
      },

      async resetDefaults(): Promise<void> {
        const defaults = { ...DEFAULT_BRAND_DNA };
        patchState(store, { dna: defaults, studioEngine: 'auto', autoQa: true });
        await persistToDb(store.theme(), defaults, 'auto', true);
      },
    };
  }),
  withHooks({
    onInit(store) {
      void store.hydrate();
    },
  }),
);
