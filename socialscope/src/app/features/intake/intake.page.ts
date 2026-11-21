import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DemoInstagramPost, SafetyScanResult } from '../../core/models/studio.models';
import { ImageNormalizerService } from '../../core/services/image-normalizer.service';
import { ImageSafetyService } from '../../core/services/image-safety.service';
import { StudioApiService } from '../../core/services/studio-api.service';

@Component({
  selector: 'app-intake-page',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './intake.page.html',
  styleUrl: './intake.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntakePage {
  readonly api = inject(StudioApiService);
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
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.errorBanner.set(null);

    // 1. Mandatory On-Device ONNX Pre-Flight Safety Gate BEFORE any network call
    const scan = await this.safety.screenBlob(file);
    this.productScan.set(scan);
    if (scan.blocked) {
      this.errorBanner.set(
        scan.reason || 'Image blocked locally by On-Device ONNX Safety Shield.',
      );
      this.api.sourceImageDataUrl.set('');
      this.api.sourceImageBase64.set('');
      return;
    }

    // 2. Client-side compression (<1.4 MB) for Vercel 4.5 MB serverless ceiling
    const norm = await this.normalizer.normalizeBlob(file, 1440);
    this.api.sourceImageDataUrl.set(norm.dataUrl);
    this.api.sourceImageBase64.set(norm.base64);
    this.api.sourceImageMime.set(norm.mimeType);
    this.productMeta.set(`${norm.width}x${norm.height} · ${(norm.bytes / 1024).toFixed(0)} KB`);
  }

  async onStyleSelected(event: Event): Promise<void> {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.errorBanner.set(null);

    const scan = await this.safety.screenBlob(file);
    this.styleScan.set(scan);
    if (scan.blocked) {
      this.errorBanner.set(
        scan.reason || 'Reference screenshot blocked locally by On-Device ONNX Safety Shield.',
      );
      this.api.styleRefDataUrl.set('');
      this.api.styleRefBase64.set('');
      return;
    }

    const norm = await this.normalizer.normalizeBlob(file, 1280);
    this.api.styleRefDataUrl.set(norm.dataUrl);
    this.api.styleRefBase64.set(norm.base64);
    this.api.styleRefMime.set(norm.mimeType);
    this.styleMeta.set(`${norm.width}x${norm.height} · ${(norm.bytes / 1024).toFixed(0)} KB`);
  }

  clearStyleRef(): void {
    this.api.styleRefDataUrl.set('');
    this.api.styleRefBase64.set('');
    this.styleScan.set(null);
    this.styleMeta.set('');
  }

  async launchFromUpload(targetRoute: '/listings' | '/studio'): Promise<void> {
    if (!this.api.sourceImageBase64() && !this.caption().trim()) {
      this.errorBanner.set('Upload a product photo, paste a caption, or pick an Instagram Business post.');
      return;
    }
    this.busy.set(true);
    this.errorBanner.set(null);
    try {
      await this.api.extractFromUpload(this.caption(), Boolean(this.productScan()?.safe));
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
      await this.api.extractFromDemo(post);
      await this.router.navigate([targetRoute]);
    } catch (err: unknown) {
      this.errorBanner.set(this.formatError(err));
    } finally {
      this.busy.set(false);
    }
  }

  private formatError(err: unknown): string {
    const e = err as { error?: { detail?: string }; message?: string };
    return e?.error?.detail || e?.message || 'Unable to reach Social Scope API. Ensure the FastAPI server is running.';
  }
}
