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
import { BrandDNA, DEFAULT_BRAND_DNA } from '../models/studio.models';

interface BrandState {
  theme: 'dark' | 'light';
  dna: BrandDNA;
  rxdbReady: boolean;
}

const initialState: BrandState = {
  theme: 'dark',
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
        { hex: dna.primary_color, name: 'Terracotta' },
        { hex: dna.secondary_color, name: 'Sandstone' },
        { hex: dna.canvas_color, name: 'Obsidian' },
        { hex: '#1B1917', name: 'Warm Basalt' },
        { hex: dna.light_color, name: 'Gallery Paper' },
      ];
    }),
  })),
  withMethods((store, dbService = inject(DatabaseService)) => {
    const syncDomTheme = (theme: 'dark' | 'light'): void => {
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', theme);
      }
    };

    const persistToRxDb = async (theme: 'dark' | 'light', dna: BrandDNA): Promise<void> => {
      try {
        const db = await dbService.getDatabase();
        const doc = await db.settings.findOne('brand_preferences').exec();
        const patchFields = {
          theme,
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
        console.warn('[BrandStore] RxDB persist skipped:', err);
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
            patchState(store, { theme, dna, rxdbReady: true });
          };

          const doc = await query.exec();
          applyDoc(doc);
          // Live multi-tab reactive RxDB subscription
          query.$.subscribe((liveDoc) => applyDoc(liveDoc));
          return;
        } catch (err) {
          console.warn('[BrandStore] RxDB hydrate fallback:', err);
        }
        syncDomTheme(store.theme());
        patchState(store, { rxdbReady: false });
      },

      async setTheme(theme: 'dark' | 'light'): Promise<void> {
        syncDomTheme(theme);
        patchState(store, { theme });
        await persistToRxDb(theme, store.dna());
      },

      async toggleTheme(): Promise<void> {
        const next: 'dark' | 'light' = store.theme() === 'dark' ? 'light' : 'dark';
        syncDomTheme(next);
        patchState(store, { theme: next });
        await persistToRxDb(next, store.dna());
      },

      patchDnaField<K extends keyof BrandDNA>(key: K, value: BrandDNA[K]): void {
        patchState(store, { dna: { ...store.dna(), [key]: value } });
      },

      async saveDna(dna?: BrandDNA): Promise<void> {
        const target = dna ? { ...dna } : store.dna();
        patchState(store, { dna: target });
        await persistToRxDb(store.theme(), target);
      },

      async resetDefaults(): Promise<void> {
        const defaults = { ...DEFAULT_BRAND_DNA };
        patchState(store, { dna: defaults });
        await persistToRxDb(store.theme(), defaults);
      },
    };
  }),
  withHooks({
    onInit(store) {
      void store.hydrate();
    },
  }),
);
