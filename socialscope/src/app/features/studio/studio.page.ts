import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CreativeOverlayState,
  StudioEnginePreference,
  StudioWorkflowMode,
} from '../../core/models/studio.models';
import { StudioApiService } from '../../core/services/studio-api.service';

@Component({
  selector: 'app-studio-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './studio.page.html',
  styleUrl: './studio.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudioPage {
  readonly api = inject(StudioApiService);

  readonly mode = signal<StudioWorkflowMode>('amazon_white_hero');
  readonly engine = signal<StudioEnginePreference>('auto');
  readonly aspectRatio = signal<'1:1' | '4:5' | '9:16'>('1:1');
  readonly customPrompt = signal('');
  readonly generating = signal(false);
  readonly errorText = signal<string | null>(null);
  readonly exportStatus = signal<string>('');

  readonly workflows: { id: StudioWorkflowMode; label: string; hint: string }[] = [
    { id: 'amazon_white_hero', label: 'Amazon White Hero', hint: '#FFFFFF + >=85% fill check' },
    { id: 'ad_style_transfer', label: 'Ad-Style Transfer', hint: 'Match reference ad lighting & mood' },
    { id: 'lifestyle_studio', label: 'Brand DNA Scene', hint: 'Editorial storefront campaign look' },
  ];

  readonly brandSwatches = computed(() => {
    const dna = this.api.brandDNA();
    return [
      { hex: dna.primary_color, name: 'Terracotta' },
      { hex: dna.secondary_color, name: 'Sandstone' },
      { hex: dna.canvas_color, name: 'Obsidian' },
      { hex: '#1B1917', name: 'Basalt' },
      { hex: dna.light_color, name: 'Gallery Paper' },
    ];
  });

  readonly activeCanvasImage = computed(() => {
    const res = this.api.studioResult();
    if (res) {
      return `data:${res.mime_type};base64,${res.image_base64}`;
    }
    return this.api.sourceImageDataUrl();
  });

  readonly showCreativeLayers = computed(() => this.mode() !== 'amazon_white_hero');

  updateOverlay<K extends keyof CreativeOverlayState>(key: K, value: CreativeOverlayState[K]): void {
    this.api.creativeOverlay.update((cur) => ({ ...cur, [key]: value }));
  }

  /** Pomelli-inspired one-click layout polish matching Brand Book contrast & hierarchy. */
  fixDesign(): void {
    const dna = this.api.brandDNA();
    this.api.creativeOverlay.update((cur) => ({
      ...cur,
      fontFamily: 'Playfair Display',
      accentColor: dna.primary_color,
      textColor: dna.light_color,
      position: 'bottom',
      showHeader: true,
      showCta: true,
      showLogo: true,
    }));
    this.exportStatus.set('Aligned layers to Social Scope Brand Book guidelines.');
  }

  async generate(): Promise<void> {
    if (!this.api.sourceImageBase64()) {
      this.errorText.set('Load a product photo or demo post from Intake first.');
      return;
    }
    this.generating.set(true);
    this.errorText.set(null);
    this.exportStatus.set('');
    try {
      await this.api.generateStudioCreative({
        mode: this.mode(),
        engine: this.engine(),
        aspectRatio: this.aspectRatio(),
        customPrompt: this.customPrompt(),
        safetyVerified: true,
      });
    } catch (err: unknown) {
      const e = err as { error?: { detail?: string }; message?: string };
      this.errorText.set(e?.error?.detail || e?.message || 'Generation failed.');
    } finally {
      this.generating.set(false);
    }
  }

  async downloadComposite(): Promise<void> {
    const src = this.activeCanvasImage();
    if (!src) return;

    const img = new Image();
    img.src = src;
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Image load error'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || 1080;
    canvas.height = img.naturalHeight || 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    // Bake editable ad creative layers when not in pure-white Amazon Hero mode
    if (this.showCreativeLayers()) {
      const ov = this.api.creativeOverlay();
      const pad = Math.round(canvas.width * 0.065);
      const isTop = ov.position === 'top';
      const grad = ctx.createLinearGradient(
        0,
        isTop ? 0 : canvas.height * 0.45,
        0,
        isTop ? canvas.height * 0.55 : canvas.height,
      );
      grad.addColorStop(0, isTop ? 'rgba(15,14,13,0.78)' : 'rgba(15,14,13,0)');
      grad.addColorStop(1, isTop ? 'rgba(15,14,13,0)' : 'rgba(15,14,13,0.84)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      let y = isTop ? pad + 56 : canvas.height - pad - (ov.showCta ? 110 : 40);
      if (ov.showHeader && ov.headerText.trim()) {
        ctx.fillStyle = ov.textColor;
        ctx.font = `600 ${Math.round(canvas.width * 0.058)}px "${ov.fontFamily}", Georgia, serif`;
        ctx.fillText(ov.headerText.trim(), pad, y);
        y += Math.round(canvas.width * 0.045);
      }
      if (ov.showSubtext && ov.subtext.trim()) {
        ctx.fillStyle = '#D8C3A5';
        ctx.font = `500 ${Math.round(canvas.width * 0.026)}px "DM Sans", sans-serif`;
        ctx.fillText(ov.subtext.trim(), pad, y);
        y += Math.round(canvas.width * 0.048);
      }
      if (ov.showCta && ov.ctaText.trim()) {
        const label = ov.ctaText.trim();
        ctx.font = `600 ${Math.round(canvas.width * 0.024)}px "DM Sans", sans-serif`;
        const tw = ctx.measureText(label).width;
        const bw = tw + 56;
        const bh = Math.round(canvas.width * 0.058);
        ctx.fillStyle = ov.accentColor;
        ctx.beginPath();
        ctx.roundRect(pad, y - 16, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = '#FAF7F2';
        ctx.fillText(label, pad + 28, y + bh * 0.42);
      }
    }

    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `socialscope-${this.mode()}-${Date.now()}.png`;
    link.click();
    this.exportStatus.set('Exported high-resolution studio PNG.');
  }
}
