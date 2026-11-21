import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrandDNA, DEFAULT_BRAND_DNA } from '../../core/models/studio.models';
import { ImageSafetyService } from '../../core/services/image-safety.service';
import { StudioApiService } from '../../core/services/studio-api.service';

@Component({
  selector: 'app-brand-dna-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './brand-dna.page.html',
  styleUrl: './brand-dna.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandDnaPage {
  readonly api = inject(StudioApiService);
  readonly safety = inject(ImageSafetyService);

  readonly savedNotice = signal('');

  updateField<K extends keyof BrandDNA>(key: K, value: BrandDNA[K]): void {
    const next = { ...this.api.brandDNA(), [key]: value };
    this.api.brandDNA.set(next);
  }

  async saveDna(): Promise<void> {
    await this.api.updateBrandDNA(this.api.brandDNA());
    this.savedNotice.set('Brand DNA saved locally to IndexedDB (Dexie).');
    setTimeout(() => this.savedNotice.set(''), 3000);
  }

  async resetOfficialBrandBook(): Promise<void> {
    await this.api.updateBrandDNA({ ...DEFAULT_BRAND_DNA });
    this.savedNotice.set('Restored official Gallery Terracotta & Ink Brand Book defaults.');
    setTimeout(() => this.savedNotice.set(''), 3000);
  }

  refreshHealth(): void {
    void this.api.fetchHealth();
  }
}
