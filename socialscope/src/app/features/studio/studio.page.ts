import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  CreativeOverlayState,
  StudioEnginePreference,
  StudioWorkflowMode,
} from '../../core/models/studio.models';
import { BrandStore } from '../../core/store/brand.store';
import { WorkspaceStore } from '../../core/store/workspace.store';

@Component({
  selector: 'app-studio-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './studio.page.html',
  styleUrl: './studio.page.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudioPage {
  readonly brand = inject(BrandStore);
  readonly workspace = inject(WorkspaceStore);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = signal<StudioWorkflowMode>('amazon_white_hero');
  readonly engine = signal<StudioEnginePreference>('auto');
  readonly aspectRatio = signal<'1:1' | '4:5' | '9:16'>('1:1');
  readonly customPrompt = signal('');
  readonly generating = signal(false);
  readonly elapsedSeconds = signal(0);
  readonly comparingOriginal = signal(false);
  readonly errorText = signal<string | null>(null);
  readonly exportStatus = signal<string>('');
  private elapsedTimer: ReturnType<typeof setInterval> | null = null;

  readonly artPresets: { label: string; mode: StudioWorkflowMode; prompt: string }[] = [
    {
      label: 'Travertine Plinth',
      mode: 'lifestyle_studio',
      prompt:
        'Set on a honed warm travertine stone plinth with crisp morning architectural side-lighting, soft long shadow, shallow medium-format depth of field, warm basalt backdrop',
    },
    {
      label: 'Gallery Daylight',
      mode: 'lifestyle_studio',
      prompt:
        'Natural golden-hour sunlight casting soft window shadows across pale sandstone steps, airy warm gallery paper backdrop, generous upper negative space',
    },
    {
      label: 'Obsidian Mirror',
      mode: 'lifestyle_studio',
      prompt:
        'Dark obsidian matte acrylic podium with subtle surface reflection, precision overhead softbox lighting, crisp rim highlights, luxury lookbook campaign feel',
    },
    {
      label: 'Brushed Concrete',
      mode: 'lifestyle_studio',
      prompt:
        'Shot on a raw brushed concrete pedestal with dramatic directional rim light, moody warm charcoal studio backdrop, sharp commercial campaign aesthetic',
    },
    {
      label: 'Botanical Sandstone',
      mode: 'lifestyle_studio',
      prompt:
        'Warm sandstone surface with subtle eucalyptus leaf shadows cast across a plaster wall, soft afternoon Mediterranean sunbeam, organic editorial craft mood',
    },
  ];

  readonly displayedImage = computed(() => {
    if (this.comparingOriginal() && this.workspace.sourceImageDataUrl()) {
      return this.workspace.sourceImageDataUrl();
    }
    return this.workspace.activeHeroImage();
  });

  readonly canCompareOriginal = computed(
    () => Boolean(this.workspace.studioResult() && this.workspace.sourceImageDataUrl()),
  );

  readonly workflows: { id: StudioWorkflowMode; label: string; hint: string }[] = [
    { id: 'amazon_white_hero', label: 'Amazon White Hero', hint: '#FFFFFF + >=85% fill check' },
    { id: 'ad_style_transfer', label: 'Ad-Style Transfer', hint: 'Match reference ad lighting & mood' },
    { id: 'lifestyle_studio', label: 'Brand DNA Scene', hint: 'Editorial storefront campaign look' },
  ];

  readonly pipelineSteps = [
    { key: 'routing', label: '1. Route' },
    { key: 'cutout', label: '2. Cutout' },
    { key: 'sampling', label: '3. Render' },
    { key: 'compliance', label: '4. Verify' },
  ] as const;

  readonly showCreativeLayers = computed(() => this.mode() !== 'amazon_white_hero');

  readonly activeRouteBadge = computed(() => {
    const h = this.workspace.health()?.engines;
    const pref = this.engine();
    if (pref === 'local_fallback') {
      return { tone: 'neutral', text: 'Local Processor' };
    }
    if (pref === 'comfyui' || (pref === 'auto' && h?.studio_auto_priority !== 'gemini_first' && h?.comfyui_online)) {
      return {
        tone: h?.comfyui_online ? 'verified' : 'review',
        text: h?.comfyui_online ? 'Local GPU · RTX Ready' : 'Local GPU · Offline (Will Failover)',
      };
    }
    if (h?.gemini_configured) {
      return { tone: 'accent', text: `Cloud · ${h.gemini_image_model}` };
    }
    return { tone: 'neutral', text: 'Local Studio Fallback' };
  });

  readonly activeEngineTag = computed(() => {
    const eng = this.workspace.studioProgress()?.engine;
    if (eng === 'comfyui') return 'LOCAL RTX GPU';
    if (eng === 'gemini') return 'CLOUD GEMINI';
    if (eng === 'local_fallback') return 'LOCAL PROCESSOR';
    return 'HYBRID ROUTER';
  });

  readonly stageIndex = computed(() => {
    const st = this.workspace.studioProgress()?.stage;
    if (st === 'routing') return 0;
    if (st === 'cutout' || st === 'staging') return 1;
    if (st === 'sampling') return 2;
    if (st === 'compliance' || st === 'done') return 3;
    return 0;
  });

  constructor() {
    void this.workspace.fetchHealth();
    this.destroyRef.onDestroy(() => this.stopTimer());
  }

  private startTimer(): void {
    this.stopTimer();
    const startMs = Date.now();
    this.elapsedSeconds.set(0);
    this.elapsedTimer = setInterval(() => {
      this.elapsedSeconds.set((Date.now() - startMs) / 1000);
    }, 100);
  }

  private stopTimer(): void {
    if (this.elapsedTimer) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = null;
    }
  }

  updateOverlay<K extends keyof CreativeOverlayState>(key: K, value: CreativeOverlayState[K]): void {
    this.workspace.updateOverlay(key, value);
  }

  applyPreset(preset: { label: string; mode: StudioWorkflowMode; prompt: string }): void {
    if (this.mode() === 'amazon_white_hero') {
      this.mode.set(preset.mode);
    }
    this.customPrompt.set(preset.prompt);
    this.exportStatus.set(`Applied "${preset.label}" art direction preset.`);
  }

  toggleCompareOriginal(): void {
    this.comparingOriginal.set(!this.comparingOriginal());
  }

  selectGalleryShot(item: import('../../core/models/studio.models').StudioGenerateResponse): void {
    this.comparingOriginal.set(false);
    this.workspace.selectStudioResult(item);
  }

  fixDesign(): void {
    this.workspace.fixCreativeDesign();
    this.exportStatus.set('Aligned layers to Social Scope Brand Book guidelines.');
  }

  async generate(): Promise<void> {
    if (!this.workspace.sourceImageBase64()) {
      this.errorText.set('Load a product photo or demo post from Intake first.');
      return;
    }
    this.comparingOriginal.set(false);
    this.generating.set(true);
    this.errorText.set(null);
    this.exportStatus.set('');
    this.startTimer();
    try {
      const res = await this.workspace.generateStudioCreative({
        mode: this.mode(),
        engine: this.engine(),
        aspectRatio: this.aspectRatio(),
        customPrompt: this.customPrompt(),
        safetyVerified: true,
      });
      this.exportStatus.set(
        `Rendered via ${res.engine_used} in ${this.elapsedSeconds().toFixed(1)}s.`,
      );
    } catch (err: unknown) {
      const e = err as { error?: { detail?: string }; message?: string };
      this.errorText.set(e?.error?.detail || e?.message || 'Generation failed.');
    } finally {
      this.stopTimer();
      this.generating.set(false);
    }
  }

  async downloadComposite(): Promise<void> {
    const src = this.workspace.activeHeroImage();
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

    if (this.showCreativeLayers()) {
      const ov = this.workspace.creativeOverlay();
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

      if (ov.showLogo) {
        const brandLabel = this.brand.dna().brand_name || 'Social Scope Studio';
        const iconSize = Math.round(canvas.width * 0.044);
        const fontSize = Math.round(canvas.width * 0.022);
        ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
        const labelW = ctx.measureText(brandLabel).width;
        const pillH = iconSize + Math.round(canvas.width * 0.018);
        const pillW = iconSize + labelW + Math.round(canvas.width * 0.048);
        const pillX = pad;
        const pillY = isTop ? canvas.height - pad - pillH : pad;

        ctx.fillStyle = 'rgba(15, 14, 13, 0.72)';
        ctx.strokeStyle = 'rgba(216, 195, 165, 0.38)';
        ctx.lineWidth = Math.max(1, Math.round(canvas.width * 0.0018));
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
        ctx.fill();
        ctx.stroke();

        try {
          const logoImg = new Image();
          logoImg.src = 'assets/icon/icon.png';
          await new Promise<void>((res, rej) => {
            logoImg.onload = () => res();
            logoImg.onerror = () => rej(new Error('Logo load failed'));
          });
          const ix = pillX + Math.round((pillH - iconSize) / 2);
          const iy = pillY + Math.round((pillH - iconSize) / 2);
          ctx.save();
          ctx.beginPath();
          ctx.roundRect(ix, iy, iconSize, iconSize, Math.round(iconSize * 0.26));
          ctx.clip();
          ctx.drawImage(logoImg, ix, iy, iconSize, iconSize);
          ctx.restore();
        } catch {
          // Proceed with brand text pill even if icon image is unavailable
        }

        ctx.fillStyle = '#FAF7F2';
        ctx.fillText(
          brandLabel,
          pillX + iconSize + Math.round(canvas.width * 0.024),
          pillY + pillH * 0.62,
        );
      }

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
