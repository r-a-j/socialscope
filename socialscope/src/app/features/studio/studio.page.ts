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
  OverlayLayoutMode,
  ScenePreset,
  StudioEnginePreference,
  StudioQualityMode,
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
  readonly quality = signal<StudioQualityMode>('pristine');
  readonly autoQcRetry = signal(true);
  readonly aspectRatio = signal<'1:1' | '4:5' | '9:16'>('1:1');
  readonly customPrompt = signal('');
  readonly generating = signal(false);
  readonly elapsedSeconds = signal(0);
  readonly comparingOriginal = signal(false);
  readonly errorText = signal<string | null>(null);
  readonly exportStatus = signal<string>('');
  private elapsedTimer: ReturnType<typeof setInterval> | null = null;

  readonly layoutModes: { id: OverlayLayoutMode; label: string }[] = [
    { id: 'card', label: 'Split Card' },
    { id: 'clean', label: 'Clean Photo' },
    { id: 'top', label: 'Top Band' },
    { id: 'bottom', label: 'Bottom Scrim' },
  ];

  readonly scaleBadgeLabel = computed(() => {
    const s = this.workspace.activeProductScale();
    if (s === 'large_floor') return 'Scale: Full-Size Floor';
    if (s === 'apparel') return 'Scale: Apparel';
    if (s === 'tabletop_small') return 'Scale: Macro Tabletop';
    return 'Scale: Studio Tabletop';
  });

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
    { key: 'cutout', label: '2. Prep' },
    { key: 'sampling', label: '3. Relight' },
    { key: 'compliance', label: '4. Verify' },
  ] as const;

  readonly showCreativeLayers = computed(
    () => this.mode() !== 'amazon_white_hero' && this.workspace.creativeOverlay().layout !== 'clean',
  );

  readonly activeRouteBadge = computed(() => {
    const h = this.workspace.health()?.engines;
    const pref = this.engine();
    if (pref === 'local_fallback') {
      return { tone: 'neutral', text: 'Local Processor' };
    }
    if (pref === 'comfyui' || (pref === 'auto' && h?.studio_auto_priority !== 'gemini_first' && h?.comfyui_online)) {
      return {
        tone: h?.comfyui_online ? 'verified' : 'review',
        text: h?.comfyui_online
          ? h?.comfyui_kontext_ready
            ? 'Local GPU · FLUX.1 Kontext'
            : 'Local GPU · RTX Ready'
          : 'Local GPU · Offline (Will Failover)',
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

  applyPreset(preset: ScenePreset): void {
    if (this.mode() === 'amazon_white_hero') {
      this.mode.set('lifestyle_studio');
    }
    this.customPrompt.set(preset.prompt);
    this.exportStatus.set(`Applied "${preset.label}" scene direction.`);
  }

  setLayout(layout: OverlayLayoutMode): void {
    this.workspace.updateOverlay('layout', layout);
    if (layout === 'top' || layout === 'bottom') {
      this.workspace.updateOverlay('position', layout);
    }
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
        quality: this.quality(),
        autoQcRetry: this.autoQcRetry(),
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

    const ov = this.workspace.creativeOverlay();
    const isSplitCard = this.showCreativeLayers() && ov.layout === 'card';
    const imgW = img.naturalWidth || 1080;
    const imgH = img.naturalHeight || 1080;
    const cardFooterH = isSplitCard ? Math.round(imgW * 0.28) : 0;

    const canvas = document.createElement('canvas');
    canvas.width = imgW;
    canvas.height = imgH + cardFooterH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0, imgW, imgH);

    if (this.showCreativeLayers()) {
      const pad = Math.round(imgW * 0.055);
      const isTop = ov.layout === 'top';

      if (isSplitCard) {
        ctx.fillStyle = this.brand.dna().canvas_color || '#0F0E0D';
        ctx.fillRect(0, imgH, imgW, cardFooterH);
        ctx.fillStyle = ov.accentColor;
        ctx.fillRect(0, imgH, imgW, Math.max(3, Math.round(imgW * 0.004)));
      } else {
        const grad = ctx.createLinearGradient(
          0,
          isTop ? 0 : imgH * 0.52,
          0,
          isTop ? imgH * 0.45 : imgH,
        );
        grad.addColorStop(0, isTop ? 'rgba(15,14,13,0.82)' : 'rgba(15,14,13,0)');
        grad.addColorStop(1, isTop ? 'rgba(15,14,13,0)' : 'rgba(15,14,13,0.88)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, imgW, imgH);
      }

      if (ov.showLogo) {
        const brandLabel = this.brand.dna().brand_name || 'Social Scope Studio';
        const iconSize = Math.round(imgW * 0.042);
        const fontSize = Math.round(imgW * 0.021);
        ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
        const labelW = ctx.measureText(brandLabel).width;
        const pillH = iconSize + Math.round(imgW * 0.016);
        const pillW = iconSize + labelW + Math.round(imgW * 0.046);
        const pillX = pad;
        const pillY = isTop ? imgH - pad - pillH : pad;

        ctx.fillStyle = 'rgba(15, 14, 13, 0.72)';
        ctx.strokeStyle = 'rgba(216, 195, 165, 0.38)';
        ctx.lineWidth = Math.max(1, Math.round(imgW * 0.0018));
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
          pillX + iconSize + Math.round(imgW * 0.022),
          pillY + pillH * 0.62,
        );
      }

      let y = isSplitCard
        ? imgH + Math.round(cardFooterH * 0.36)
        : isTop
          ? pad + 56
          : imgH - pad - (ov.showCta ? 104 : 36);

      if (ov.showHeader && ov.headerText.trim()) {
        ctx.fillStyle = ov.textColor;
        ctx.font = `600 ${Math.round(imgW * (isSplitCard ? 0.046 : 0.052))}px "${ov.fontFamily}", Georgia, serif`;
        ctx.fillText(ov.headerText.trim(), pad, y);
        y += Math.round(imgW * 0.042);
      }
      if (ov.showSubtext && ov.subtext.trim()) {
        ctx.fillStyle = '#D8C3A5';
        ctx.font = `500 ${Math.round(imgW * 0.024)}px "DM Sans", sans-serif`;
        ctx.fillText(ov.subtext.trim(), pad, y);
        y += Math.round(imgW * 0.042);
      }
      if (ov.showCta && ov.ctaText.trim()) {
        const label = ov.ctaText.trim();
        ctx.font = `600 ${Math.round(imgW * 0.022)}px "DM Sans", sans-serif`;
        const tw = ctx.measureText(label).width;
        const bw = tw + 52;
        const bh = Math.round(imgW * 0.054);
        const ctaX = isSplitCard ? imgW - pad - bw : pad;
        const ctaY = isSplitCard ? imgH + Math.round((cardFooterH - bh) / 2) : y - 14;
        ctx.fillStyle = ov.accentColor;
        ctx.beginPath();
        ctx.roundRect(ctaX, ctaY, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = '#FAF7F2';
        ctx.fillText(label, ctaX + 26, ctaY + bh * 0.62);
      }
    }

    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = `socialscope-${this.mode()}-${Date.now()}.png`;
    link.click();
    this.exportStatus.set('Exported high-resolution studio PNG.');
  }
}
