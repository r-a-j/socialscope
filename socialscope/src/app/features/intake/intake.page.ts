import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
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
  private readonly destroyRef = inject(DestroyRef);

  readonly caption = signal('');
  readonly busy = signal(false);
  readonly busyStage = signal('');
  readonly busyElapsed = signal(0);
  readonly errorBanner = signal<string | null>(null);
  readonly productScan = signal<SafetyScanResult | null>(null);
  readonly styleScan = signal<SafetyScanResult | null>(null);
  readonly productMeta = signal<string>('');
  readonly styleMeta = signal<string>('');
  readonly dragTarget = signal<'product' | 'style' | null>(null);
  private busyTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopBusyTimer());
  }

  private startBusy(stage: string): void {
    this.stopBusyTimer();
    this.busy.set(true);
    this.busyStage.set(stage);
    this.busyElapsed.set(0);
    const t0 = Date.now();
    this.busyTimer = setInterval(() => {
      this.busyElapsed.set((Date.now() - t0) / 1000);
    }, 100);
  }

  private stopBusyTimer(): void {
    if (this.busyTimer) {
      clearInterval(this.busyTimer);
      this.busyTimer = null;
    }
  }

  private finishBusy(): void {
    this.stopBusyTimer();
    this.busy.set(false);
    this.busyStage.set('');
  }

  async onProductSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.processProductFile(file);
  }

  async onStyleSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.processStyleFile(file);
  }

  onDragOver(event: DragEvent, target: 'product' | 'style'): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.dragTarget() !== target) {
      this.dragTarget.set(target);
    }
  }

  onDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.dragTarget.set(null);
  }

  async onFileDrop(event: DragEvent, target: 'product' | 'style'): Promise<void> {
    event.preventDefault();
    event.stopPropagation();
    this.dragTarget.set(null);
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.errorBanner.set('Please drop a JPEG, PNG, or WebP image file.');
      return;
    }
    if (target === 'product') {
      await this.processProductFile(file);
    } else {
      await this.processStyleFile(file);
    }
  }

  private async processProductFile(file: File): Promise<void> {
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

  private async processStyleFile(file: File): Promise<void> {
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
    const textModel = this.workspace.health()?.engines?.gemini_configured
      ? `Extracting product schema via ${this.workspace.health()?.engines?.gemini_text_model} (Cloud)...`
      : 'Extracting product schema via local deterministic extractor...';
    this.startBusy(textModel);
    this.errorBanner.set(null);
    try {
      await this.workspace.extractFromUpload(this.caption(), Boolean(this.productScan()?.safe));
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
    }
  }

  async loadDemoPost(post: DemoInstagramPost, targetRoute: '/listings' | '/studio'): Promise<void> {
    this.startBusy('Scoring 4 marketplace schemas (Amazon, Shopify, eBay, Etsy)...');
    this.errorBanner.set(null);
    try {
      await this.workspace.extractFromDemo(post);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
    }
  }

  async openSavedDraft(draft: DraftListingDocType, targetRoute: '/listings' | '/studio'): Promise<void> {
    this.startBusy('Restoring RxDB draft & re-scoring 4 marketplaces...');
    this.errorBanner.set(null);
    try {
      await this.workspace.resumeDraft(draft);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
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
