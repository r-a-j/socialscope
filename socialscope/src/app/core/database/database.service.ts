import { Injectable, isDevMode } from '@angular/core';
import { sha256 } from 'js-sha256';
import {
  addRxPlugin,
  createRxDatabase,
  HashFunction,
  RxCollection,
  RxDatabase,
  RxStorage,
} from 'rxdb';
import { RxDBLeaderElectionPlugin } from 'rxdb/plugins/leader-election';
import { RxDBMigrationSchemaPlugin } from 'rxdb/plugins/migration-schema';
import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';
import { RxDBUpdatePlugin } from 'rxdb/plugins/update';
import { DEFAULT_BRAND_DNA } from '../models/studio.models';
import {
  DraftListingDocType,
  draftListingSchema,
} from './schemas/draft-listing.schema';
import { SettingsDocType, settingsSchema } from './schemas/settings.schema';

addRxPlugin(RxDBLeaderElectionPlugin);
addRxPlugin(RxDBUpdatePlugin);
addRxPlugin(RxDBMigrationSchemaPlugin);

export interface SocialScopeCollections {
  settings: RxCollection<SettingsDocType>;
  drafts: RxCollection<DraftListingDocType>;
}

export type SocialScopeDatabase = RxDatabase<SocialScopeCollections>;

@Injectable({ providedIn: 'root' })
export class DatabaseService {
  private dbInstance: SocialScopeDatabase | null = null;
  private initPromise: Promise<SocialScopeDatabase> | null = null;

  async getDatabase(): Promise<SocialScopeDatabase> {
    if (this.dbInstance) {
      return this.dbInstance;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async (): Promise<SocialScopeDatabase> => {
      const baseStorage = getRxStorageDexie();
      let storage: RxStorage<unknown, unknown> = baseStorage as RxStorage<unknown, unknown>;
      if (isDevMode()) {
        const [{ RxDBDevModePlugin }, { wrappedValidateAjvStorage }] = await Promise.all([
          import('rxdb/plugins/dev-mode'),
          import('rxdb/plugins/validate-ajv'),
        ]);
        addRxPlugin(RxDBDevModePlugin);
        storage = wrappedValidateAjvStorage({ storage: baseStorage }) as RxStorage<unknown, unknown>;
      }

      // Pure-JS SHA-256 fallback for Capacitor Wi-Fi Live Reload where WebCrypto is unavailable
      let hashFunction: HashFunction | undefined;
      if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.subtle === 'undefined') {
        hashFunction = async (input: string | ArrayBuffer | Blob): Promise<string> => {
          if (typeof input === 'string') {
            return sha256(input);
          }
          if (input instanceof ArrayBuffer) {
            return sha256(new Uint8Array(input));
          }
          const buffer = await input.arrayBuffer();
          return sha256(new Uint8Array(buffer));
        };
      }

      const db = await createRxDatabase<SocialScopeCollections>({
        name: 'socialscopedb_v2',
        storage,
        multiInstance: true,
        ...(hashFunction ? { hashFunction } : {}),
      });

      await db.addCollections({
        settings: { schema: settingsSchema },
        drafts: { schema: draftListingSchema },
      });

      const existing = await db.settings.findOne('brand_preferences').exec();
      if (!existing) {
        await db.settings.insert({
          id: 'brand_preferences',
          theme: 'dark',
          ...DEFAULT_BRAND_DNA,
          updated_at: Date.now(),
        });
      }

      this.dbInstance = db;
      return db;
    })();

    return this.initPromise;
  }
}
