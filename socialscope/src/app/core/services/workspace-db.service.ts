import { Injectable } from '@angular/core';
import Dexie, { Table } from 'dexie';
import { BrandDNA, CanonicalProduct, DEFAULT_BRAND_DNA } from '../models/studio.models';

export interface StoredDraft {
  id: string;
  updatedAt: number;
  product: CanonicalProduct;
  sourceImageDataUrl: string;
  heroImageDataUrl?: string;
}

export interface StoredSetting {
  key: string;
  value: unknown;
}

class SocialScopeDexie extends Dexie {
  drafts!: Table<StoredDraft, string>;
  settings!: Table<StoredSetting, string>;

  constructor() {
    super('SocialScopeStudioDB');
    this.version(1).stores({
      drafts: 'id, updatedAt',
      settings: 'key',
    });
  }
}

@Injectable({ providedIn: 'root' })
export class WorkspaceDbService {
  private readonly db = new SocialScopeDexie();

  async loadBrandDNA(): Promise<BrandDNA> {
    const rec = await this.db.settings.get('brand_dna');
    if (rec?.value && typeof rec.value === 'object') {
      return { ...DEFAULT_BRAND_DNA, ...(rec.value as Partial<BrandDNA>) };
    }
    return { ...DEFAULT_BRAND_DNA };
  }

  async saveBrandDNA(dna: BrandDNA): Promise<void> {
    await this.db.settings.put({ key: 'brand_dna', value: dna });
  }

  async loadTheme(): Promise<'dark' | 'light'> {
    const rec = await this.db.settings.get('theme');
    return rec?.value === 'light' ? 'light' : 'dark';
  }

  async saveTheme(theme: 'dark' | 'light'): Promise<void> {
    await this.db.settings.put({ key: 'theme', value: theme });
  }

  async saveDraft(draft: StoredDraft): Promise<void> {
    await this.db.drafts.put(draft);
  }

  async listDrafts(): Promise<StoredDraft[]> {
    return this.db.drafts.orderBy('updatedAt').reverse().toArray();
  }
}
