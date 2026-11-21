import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CanonicalProduct,
  ListingField,
  MarketplaceId,
} from '../../core/models/studio.models';
import { StudioApiService } from '../../core/services/studio-api.service';

@Component({
  selector: 'app-workbench-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './workbench.page.html',
  styleUrl: './workbench.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkbenchPage {
  readonly api = inject(StudioApiService);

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
    const val = this.api.activeValidation();
    return val ? JSON.stringify(val.api_payload, null, 2) : '';
  });

  readonly heroPreviewSrc = computed(() => {
    const studio = this.api.studioResult();
    if (studio) {
      return `data:${studio.mime_type};base64,${studio.image_base64}`;
    }
    return this.api.sourceImageDataUrl();
  });

  getMarketplaceScore(mp: MarketplaceId): number | null {
    return this.api.validations()[mp]?.ready_score_pct ?? null;
  }

  selectMarketplace(mp: MarketplaceId): void {
    this.api.selectedMarketplace.set(mp);
  }

  getDisplayValue(field: ListingField): string {
    if (Array.isArray(field.value)) {
      return field.value.join('\n');
    }
    if (field.value === null || field.value === undefined) {
      return '';
    }
    return String(field.value);
  }

  async applyFieldEdit(fieldKey: string, rawValue: string): Promise<void> {
    const cur = this.api.activeProduct();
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

    this.api.activeProduct.set(updated);
    this.saving.set(true);
    try {
      await this.api.revalidateActiveProduct();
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
    this.flashToast(`Copied ${this.api.activeValidation()?.display_name} API payload JSON.`);
  }

  downloadCsv(): void {
    const val = this.api.activeValidation();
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
