import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ProductDocType } from '../../core/database/schemas/product.schema';
import { DemoInstagramPost } from '../../core/models/studio.models';
import { ImageNormalizerService } from '../../core/services/image-normalizer.service';
import { ImageSafetyService } from '../../core/services/image-safety.service';
import { WorkspaceStore } from '../../core/store/workspace.store';

interface PendingImage {
  dataUrl: string;
  base64: string;
  mime: string;
  meta: string;
}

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
  private readonly safety = inject(ImageSafetyService);
  private readonly normalizer = inject(ImageNormalizerService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly createTab = signal<'upload' | 'instagram'>('upload');
  readonly showCreator = signal(true);
  readonly pendingProduct = signal<PendingImage | null>(null);
  readonly pendingStyle = signal<PendingImage | null>(null);
  readonly productSafetyVerified = signal(false);
  readonly caption = signal('');
  readonly busy = signal(false);
  readonly busyStage = signal('');
  readonly busyElapsed = signal(0);
  readonly errorBanner = signal<string | null>(null);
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

  startFreshProduct(): void {
    this.showCreator.set(true);
    this.createTab.set('upload');
    this.pendingProduct.set(null);
    this.pendingStyle.set(null);
    this.caption.set('');
    this.errorBanner.set(null);
    const el = document.getElementById('new-product-card');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      this.errorBanner.set('Please upload a JPEG, PNG, or WebP image.');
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
    if (scan.blocked) {
      this.errorBanner.set('This image could not be accepted. Please choose a different product photo.');
      this.pendingProduct.set(null);
      return;
    }
    this.productSafetyVerified.set(Boolean(scan.safe));
    const norm = await this.normalizer.normalizeBlob(file, 1440);
    this.pendingProduct.set({
      dataUrl: norm.dataUrl,
      base64: norm.base64,
      mime: norm.mimeType,
      meta: `${norm.width} × ${norm.height}`,
    });
  }

  private async processStyleFile(file: File): Promise<void> {
    this.errorBanner.set(null);
    const scan = await this.safety.screenBlob(file);
    if (scan.blocked) {
      this.errorBanner.set('This style reference image could not be accepted.');
      this.pendingStyle.set(null);
      return;
    }
    const norm = await this.normalizer.normalizeBlob(file, 1280);
    this.pendingStyle.set({
      dataUrl: norm.dataUrl,
      base64: norm.base64,
      mime: norm.mimeType,
      meta: `${norm.width} × ${norm.height}`,
    });
  }

  clearPendingProduct(): void {
    this.pendingProduct.set(null);
  }

  clearPendingStyle(): void {
    this.pendingStyle.set(null);
  }

  async createFromUpload(targetRoute: '/studio' | '/listings'): Promise<void> {
    const prod = this.pendingProduct();
    if (!prod && !this.caption().trim()) {
      this.errorBanner.set('Add a product photo or short product description to continue.');
      return;
    }
    this.startBusy('Reading product details and setting up your workspace...');
    this.errorBanner.set(null);
    try {
      const style = this.pendingStyle();
      await this.workspace.createProductFromUpload(
        this.caption(),
        this.productSafetyVerified(),
        prod ? { dataUrl: prod.dataUrl, base64: prod.base64, mime: prod.mime } : { dataUrl: '', base64: '', mime: 'image/webp' },
        style ? { dataUrl: style.dataUrl, base64: style.base64, mime: style.mime } : null,
      );
      this.pendingProduct.set(null);
      this.pendingStyle.set(null);
      this.caption.set('');
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
    }
  }

  async importInstagramPost(post: DemoInstagramPost, targetRoute: '/studio' | '/listings'): Promise<void> {
    this.startBusy('Importing product and preparing channel listings...');
    this.errorBanner.set(null);
    try {
      await this.workspace.createProductFromDemo(post);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
    }
  }

  async openSavedProduct(product: ProductDocType, targetRoute: '/studio' | '/listings'): Promise<void> {
    this.startBusy(`Opening ${product.title}...`);
    this.errorBanner.set(null);
    try {
      await this.workspace.openProduct(product);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.finishBusy();
    }
  }

  async removeSavedProduct(id: string): Promise<void> {
    await this.workspace.deleteProduct(id);
  }

  formatCategory(cat: string): string {
    return cat
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }

  private formatError(err: unknown): string {
    const e = err as { error?: { detail?: string }; message?: string };
    return e?.error?.detail || e?.message || 'Could not reach the studio service. Please try again.';
  }
}
