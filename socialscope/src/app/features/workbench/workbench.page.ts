import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CanonicalProduct,
  ListingField,
  MarketplaceId,
} from '../../core/models/studio.models';
import { WorkspaceStore } from '../../core/store/workspace.store';

@Component({
  selector: 'app-workbench-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './workbench.page.html',
  styleUrl: './workbench.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkbenchPage {
  readonly workspace = inject(WorkspaceStore);

  readonly marketplaces: { id: MarketplaceId; label: string }[] = [
    { id: 'amazon', label: 'Amazon SP-API' },
    { id: 'shopify', label: 'Shopify' },
    { id: 'ebay', label: 'eBay' },
    { id: 'etsy', label: 'Etsy' },
  ];

  readonly showPayload = signal(false);
  readonly fieldFilter = signal<'all' | 'gaps'>('all');
  readonly toastMsg = signal('');
  readonly saving = signal(false);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  readonly formattedPayload = computed(() => {
    const val = this.workspace.activeValidation();
    return val ? JSON.stringify(val.api_payload, null, 2) : '';
  });

  readonly visibleFields = computed(() => {
    const val = this.workspace.activeValidation();
    if (!val) return [];
    if (this.fieldFilter() === 'gaps') {
      return val.fields.filter((f) => f.status !== 'verified');
    }
    return val.fields;
  });

  readonly fillableGapCount = computed(() => {
    const val = this.workspace.activeValidation();
    if (!val) return 0;
    return val.fields.filter((f) => f.status !== 'verified' && f.suggestions.length > 0).length;
  });

  getMarketplaceScore(mp: MarketplaceId): number | null {
    return this.workspace.validations()[mp]?.ready_score_pct ?? null;
  }

  selectMarketplace(mp: MarketplaceId): void {
    this.workspace.selectMarketplace(mp);
  }

  getDisplayValue(field: ListingField): string {
    if (Array.isArray(field.value)) {
      return field.key === 'tags' ? field.value.join(', ') : field.value.join('\n');
    }
    if (field.value === null || field.value === undefined) {
      return '';
    }
    return String(field.value);
  }

  async applyFieldEdit(fieldKey: string, rawValue: string): Promise<void> {
    const cur = this.workspace.activeProduct();
    if (!cur) return;

    const updated: CanonicalProduct = {
      ...cur,
      field_confidence: { ...cur.field_confidence, [fieldKey]: rawValue.trim() ? 0.99 : 0.0 },
    };

    if (fieldKey === 'price') {
      const n = Number.parseFloat(rawValue);
      updated.price = Number.isFinite(n) && n >= 0 ? n : null;
    } else if (fieldKey === 'weight_grams') {
      const n = Number.parseFloat(rawValue);
      updated.weight_grams = Number.isFinite(n) && n >= 0 ? n : null;
    } else if (fieldKey === 'bullet_points') {
      updated.bullet_points = rawValue
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (fieldKey === 'tags') {
      updated.tags = rawValue
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (fieldKey in updated) {
      (updated as unknown as Record<string, unknown>)[fieldKey] = rawValue;
    }

    this.saving.set(true);
    try {
      await this.workspace.updateProductAndRevalidate(updated);
    } finally {
      this.saving.set(false);
    }
  }

  async applySuggestion(fieldKey: string, suggestedValue: string): Promise<void> {
    await this.applyFieldEdit(fieldKey, suggestedValue);
    this.flashToast(`Applied suggestion to ${fieldKey} and re-scored all 4 marketplaces.`);
  }

  async applyAllSuggestions(): Promise<void> {
    const cur = this.workspace.activeProduct();
    const val = this.workspace.activeValidation();
    if (!cur || !val) return;

    const updated: CanonicalProduct = {
      ...cur,
      field_confidence: { ...cur.field_confidence },
    };
    let applied = 0;

    for (const field of val.fields) {
      if (field.status === 'verified' || !field.suggestions.length) continue;
      const topValue = field.suggestions[0].value;
      if (field.key === 'price') {
        const n = Number.parseFloat(topValue);
        if (Number.isFinite(n) && n >= 0) {
          updated.price = n;
          updated.field_confidence['price'] = 0.92;
          applied++;
        }
      } else if (field.key === 'weight_grams') {
        const n = Number.parseFloat(topValue);
        if (Number.isFinite(n) && n >= 0) {
          updated.weight_grams = n;
          updated.field_confidence['weight_grams'] = 0.92;
          applied++;
        }
      } else if (field.key === 'bullet_points') {
        updated.bullet_points = topValue
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean);
        updated.field_confidence['bullet_points'] = 0.92;
        applied++;
      } else if (field.key === 'tags') {
        updated.tags = topValue
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        updated.field_confidence['tags'] = 0.92;
        applied++;
      } else if (field.key in updated) {
        (updated as unknown as Record<string, unknown>)[field.key] = topValue;
        updated.field_confidence[field.key] = 0.92;
        applied++;
      }
    }

    if (!applied) return;
    this.saving.set(true);
    try {
      await this.workspace.updateProductAndRevalidate(updated);
      this.flashToast(`Applied ${applied} suggested defaults and re-scored all 4 channels.`);
    } finally {
      this.saving.set(false);
    }
  }

  exportAllMarketplacesBundle(): void {
    const prod = this.workspace.activeProduct();
    const vals = this.workspace.validations();
    if (!prod) return;
    const bundle = {
      exported_at: new Date().toISOString(),
      product: prod,
      channels: {
        amazon: vals.amazon ? { ready_score_pct: vals.amazon.ready_score_pct, api_payload: vals.amazon.api_payload, csv_preview: vals.amazon.csv_preview } : null,
        shopify: vals.shopify ? { ready_score_pct: vals.shopify.ready_score_pct, api_payload: vals.shopify.api_payload, csv_preview: vals.shopify.csv_preview } : null,
        ebay: vals.ebay ? { ready_score_pct: vals.ebay.ready_score_pct, api_payload: vals.ebay.api_payload, csv_preview: vals.ebay.csv_preview } : null,
        etsy: vals.etsy ? { ready_score_pct: vals.etsy.ready_score_pct, api_payload: vals.etsy.api_payload, csv_preview: vals.etsy.csv_preview } : null,
      },
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `socialscope-4-channel-bundle-${(prod.sku || prod.id || 'draft').toLowerCase()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.flashToast('Exported complete 4-marketplace JSON + CSV bundle.');
  }

  async copyApiJson(): Promise<void> {
    const json = this.formattedPayload();
    if (!json) return;
    await navigator.clipboard.writeText(json).catch(() => undefined);
    this.flashToast(`Copied ${this.workspace.activeValidation()?.display_name} API payload JSON.`);
  }

  downloadCsv(): void {
    const val = this.workspace.activeValidation();
    if (!val?.csv_preview) return;
    const blob = new Blob([val.csv_preview], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `socialscope-${val.marketplace}-listing.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.flashToast(`Exported ${val.display_name} Seller CSV.`);
  }

  private flashToast(msg: string): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastMsg.set(msg);
    this.toastTimer = setTimeout(() => {
      if (this.toastMsg() === msg) {
        this.toastMsg.set('');
      }
      this.toastTimer = null;
    }, 3200);
  }
}
