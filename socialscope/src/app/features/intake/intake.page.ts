import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DraftListingDocType } from '../../core/database/schemas/draft-listing.schema';
import { DemoInstagramPost, SafetyScanResult } from '../../core/models/studio.models';
import { ImageNormalizerService } from '../../core/services/image-normalizer.service';
import { ImageSafetyService } from '../../core/services/image-safety.service';
import { WorkspaceStore } from '../../core/store/workspace.store';

@Component({
  selector: 'app-intake-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './intake.page.html',
  styleUrl: './intake.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntakePage {
  readonly workspace = inject(WorkspaceStore);
  readonly safety = inject(ImageSafetyService);
  private readonly normalizer = inject(ImageNormalizerService);
  private readonly router = inject(Router);

  readonly caption = signal('');
  readonly busy = signal(false);
  readonly errorBanner = signal<string | null>(null);
  readonly productScan = signal<SafetyScanResult | null>(null);
  readonly styleScan = signal<SafetyScanResult | null>(null);
  readonly productMeta = signal<string>('');
  readonly styleMeta = signal<string>('');

  async onProductSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.errorBanner.set(null);

    const scan = await this.safety.screenBlob(file);
    this.productScan.set(scan);
    if (scan.blocked) {
      this.errorBanner.set(
        scan.reason || 'Image blocked locally by On-Device ONNX Safety Shield.',
      );
      this.workspace.setSourceImage('', '', 'image/webp');
      return;
    }

    const norm = await this.normalizer.normalizeBlob(file, 1440);
    this.workspace.setSourceImage(norm.dataUrl, norm.base64, norm.mimeType);
    this.productMeta.set(`${norm.width}x${norm.height} · ${(norm.bytes / 1024).toFixed(0)} KB`);
  }

  async onStyleSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.errorBanner.set(null);

    const scan = await this.safety.screenBlob(file);
    this.styleScan.set(scan);
    if (scan.blocked) {
      this.errorBanner.set(
        scan.reason || 'Reference screenshot blocked locally by On-Device ONNX Safety Shield.',
      );
      this.workspace.clearStyleReference();
      return;
    }

    const norm = await this.normalizer.normalizeBlob(file, 1280);
    this.workspace.setStyleReference(norm.dataUrl, norm.base64, norm.mimeType);
    this.styleMeta.set(`${norm.width}x${norm.height} · ${(norm.bytes / 1024).toFixed(0)} KB`);
  }

  clearStyleRef(): void {
    this.workspace.clearStyleReference();
    this.styleScan.set(null);
    this.styleMeta.set('');
  }

  async launchFromUpload(targetRoute: '/listings' | '/studio'): Promise<void> {
    if (!this.workspace.sourceImageBase64() && !this.caption().trim()) {
      this.errorBanner.set(
        'Upload a product photo, paste a caption, or pick an Instagram Business post.',
      );
      return;
    }
    this.busy.set(true);
    this.errorBanner.set(null);
    try {
      await this.workspace.extractFromUpload(this.caption(), Boolean(this.productScan()?.safe));
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.busy.set(false);
    }
  }

  async loadDemoPost(post: DemoInstagramPost, targetRoute: '/listings' | '/studio'): Promise<void> {
    this.busy.set(true);
    this.errorBanner.set(null);
    try {
      await this.workspace.extractFromDemo(post);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.busy.set(false);
    }
  }

  async openSavedDraft(draft: DraftListingDocType, targetRoute: '/listings' | '/studio'): Promise<void> {
    this.busy.set(true);
    this.errorBanner.set(null);
    try {
      await this.workspace.resumeDraft(draft);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.busy.set(false);
    }
  }

  async removeSavedDraft(id: string): Promise<void> {
    await this.workspace.deleteDraft(id);
  }

  private formatError(err: unknown): string {
    const e = err as { error?: { detail?: string }; message?: string };
    return (
      e?.error?.detail ||
      e?.message ||
      'Unable to reach Social Scope API. Ensure the FastAPI server is running.'
    );
  }
}
