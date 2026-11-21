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
  readonly toastMsg = signal('');
  readonly saving = signal(false);

  readonly formattedPayload = computed(() => {
    const val = this.workspace.activeValidation();
    return val ? JSON.stringify(val.api_payload, null, 2) : '';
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
    this.toastMsg.set(msg);
    setTimeout(() => {
      if (this.toastMsg() === msg) {
        this.toastMsg.set('');
      }
    }, 3200);
  }
}
