import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BrandDNA, StudioEnginePreference } from '../../core/models/studio.models';
import { BrandStore } from '../../core/store/brand.store';
import { WorkspaceStore } from '../../core/store/workspace.store';

@Component({
  selector: 'app-brand-dna-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './brand-dna.page.html',
  styleUrl: './brand-dna.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BrandDnaPage {
  readonly brand = inject(BrandStore);
  readonly workspace = inject(WorkspaceStore);

  readonly savedNotice = signal('');
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;

  updateField<K extends keyof BrandDNA>(key: K, value: BrandDNA[K]): void {
    this.brand.patchDnaField(key, value);
  }

  async saveDna(): Promise<void> {
    await this.brand.saveDna();
    await this.workspace.revalidateCurrent();
    this.flashNotice('Brand settings saved.');
  }

  async resetOfficialBrandBook(): Promise<void> {
    await this.brand.resetDefaults();
    await this.workspace.revalidateCurrent();
    this.flashNotice('Restored default brand settings.');
  }

  async onEngineChange(engine: StudioEnginePreference): Promise<void> {
    await this.brand.setStudioEngine(engine);
    this.flashNotice('Updated studio rendering preference.');
  }

  async onAutoQaToggle(enabled: boolean): Promise<void> {
    await this.brand.setAutoQa(enabled);
  }

  refreshHealth(): void {
    void this.workspace.fetchHealth();
  }

  private flashNotice(message: string): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
    }
    this.savedNotice.set(message);
    this.noticeTimer = setTimeout(() => {
      this.savedNotice.set('');
      this.noticeTimer = null;
    }, 3000);
  }
}
