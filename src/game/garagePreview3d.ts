import { Ev3ColorSpec } from './colors';
import {
  CAR_VIEW_LIST,
  CarViewKey,
  getTintedCarCanvas,
  onCarSpritesReady,
  preloadCarSprites
} from './carSprites';

const DEFAULT_VIEW_INDEX = Math.max(0, CAR_VIEW_LIST.findIndex((v) => v.key === 'front34')); // 전측면 (front34)
const DEFAULT_ZOOM = 1.0;
const MIN_ZOOM = 0.80;
const MAX_ZOOM = 1.42;
const DRAG_PIXELS_PER_VIEW = 115;

// Normalize physical vehicle size across all 6 camera angles so narrow views (front/rear)
// share the same height and studio breathing room as 3/4 and side views.
const VIEW_SCALE_BIAS: Record<CarViewKey, number> = {
  front: 0.74,
  front34: 1.0,
  side: 1.0,
  rear34: 0.95,
  rear: 0.76,
  top: 0.96
};

export class GaragePreview3D {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private container: HTMLElement;
  private color: Ev3ColorSpec;

  private active = true;
  private rafId = 0;
  private lastTime = 0;
  private width = 1;
  private height = 1;
  private dpr = 1;

  // Smooth continuous view index [0..6) where 0=front, 1=front34, 2=side, 3=rear34, 4=rear, 5=top
  private viewPos = DEFAULT_VIEW_INDEX;
  private targetViewPos = DEFAULT_VIEW_INDEX;
  private zoom = DEFAULT_ZOOM;
  private targetZoom = DEFAULT_ZOOM;

  private isDragging = false;
  private hasInteracted = false;
  private activePointerId: number | null = null;
  private lastPointerX = 0;
  private onInteractCallback?: () => void;
  private onViewChangeCallback?: (view: CarViewKey) => void;
  private lastReportedView: CarViewKey = 'front34';

  private resizeObserver: ResizeObserver;
  private unsubSprites: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    container: HTMLElement,
    initialColor: Ev3ColorSpec,
    onInteract?: () => void,
    onViewChange?: (view: CarViewKey) => void
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.container = container;
    this.color = initialColor;
    this.onInteractCallback = onInteract;
    this.onViewChangeCallback = onViewChange;

    // Optional URL query override for automated visual QA (?previewView=front|front34|side|rear34|rear|top)
    const params = new URLSearchParams(window.location.search);
    const qView = params.get('previewView') as CarViewKey | null;
    if (qView) {
      const idx = CAR_VIEW_LIST.findIndex((v) => v.key === qView);
      if (idx >= 0) {
        this.viewPos = idx;
        this.targetViewPos = idx;
        this.hasInteracted = true;
        this.lastReportedView = qView;
      }
    }

    void preloadCarSprites();
    this.unsubSprites = onCarSpritesReady(() => {
      if (this.active) this.drawFrame();
    });

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.onViewChangeCallback?.(this.getActiveView());

    this.lastTime = performance.now();
    this.startLoop();
  }

  public getActiveView(): CarViewKey {
    const n = CAR_VIEW_LIST.length;
    const idx = ((Math.round(this.targetViewPos) % n) + n) % n;
    return CAR_VIEW_LIST[idx].key;
  }

  public setView(view: CarViewKey): void {
    const idx = CAR_VIEW_LIST.findIndex((v) => v.key === view);
    if (idx < 0) return;
    const n = CAR_VIEW_LIST.length;
    // Choose shortest modular distance for smooth crossfade
    const currentMod = ((this.targetViewPos % n) + n) % n;
    let delta = idx - currentMod;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    this.targetViewPos += delta;
    this.hasInteracted = true;
    this.onInteractCallback?.();
    this.reportViewIfChanged();
  }

  public setColor(color: Ev3ColorSpec): void {
    this.color = color;
    if (this.active) {
      this.drawFrame();
    }
  }

  public resetView(): void {
    const n = CAR_VIEW_LIST.length;
    const currentMod = ((this.targetViewPos % n) + n) % n;
    let delta = DEFAULT_VIEW_INDEX - currentMod;
    if (delta > n / 2) delta -= n;
    if (delta < -n / 2) delta += n;
    this.targetViewPos += delta;
    this.targetZoom = DEFAULT_ZOOM;
    this.reportViewIfChanged();
  }

  public setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      this.resize();
      this.lastTime = performance.now();
      this.startLoop();
    } else if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private reportViewIfChanged(): void {
    const activeView = this.getActiveView();
    if (activeView !== this.lastReportedView) {
      this.lastReportedView = activeView;
      this.onViewChangeCallback?.(activeView);
    }
  }

  private resize(): void {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(1, Math.floor(rect.width));
    this.height = Math.max(1, Math.floor(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.drawFrame();
  }

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.isDragging = true;
      this.activePointerId = e.pointerId;
      this.lastPointerX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
      this.container.classList.add('dragging');
      if (!this.hasInteracted) {
        this.hasInteracted = true;
        this.onInteractCallback?.();
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.isDragging || e.pointerId !== this.activePointerId) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.targetViewPos += dx / DRAG_PIXELS_PER_VIEW;
      this.reportViewIfChanged();
    });

    const endDrag = (e: PointerEvent) => {
      if (e.pointerId !== this.activePointerId) return;
      this.isDragging = false;
      this.activePointerId = null;
      this.container.classList.remove('dragging');
      // Snap cleanly to the nearest discrete view so the illustration always rests razor-sharp
      this.targetViewPos = Math.round(this.targetViewPos);
      this.reportViewIfChanged();
      if (this.canvas.hasPointerCapture(e.pointerId)) {
        this.canvas.releasePointerCapture(e.pointerId);
      }
    };

    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, this.targetZoom - e.deltaY * 0.0008));
        if (!this.hasInteracted) {
          this.hasInteracted = true;
          this.onInteractCallback?.();
        }
      },
      { passive: false }
    );

    this.canvas.addEventListener('dblclick', () => {
      this.resetView();
    });
  }

  private drawTurntableAndShadow(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scaleW: number,
    scaleH: number,
    view: CarViewKey
  ): void {
    ctx.save();
    if (view === 'top') {
      // Soft ambient drop shadow directly beneath the top-down car
      const shadowGrad = ctx.createRadialGradient(cx + 4, cy + 8, scaleW * 0.12, cx + 4, cy + 8, scaleW * 0.52);
      shadowGrad.addColorStop(0, 'rgba(20, 30, 42, 0.20)');
      shadowGrad.addColorStop(0.65, 'rgba(20, 30, 42, 0.08)');
      shadowGrad.addColorStop(1, 'rgba(20, 30, 42, 0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.ellipse(cx + 4, cy + 8, scaleW * 0.50, scaleW * 0.27, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    const isNarrow = view === 'front' || view === 'rear';
    const floorY = isNarrow ? cy + scaleH * 0.455 : cy + scaleW * 0.205;
    const rx = isNarrow ? scaleW * 0.78 : scaleW * 0.54;
    const ry = isNarrow ? scaleW * 0.18 : scaleW * 0.135;

    // Subtle paper-tinted turntable podium ellipse
    const padGrad = ctx.createRadialGradient(cx, floorY, rx * 0.1, cx, floorY, rx);
    padGrad.addColorStop(0, 'rgba(255, 255, 255, 0.45)');
    padGrad.addColorStop(0.72, 'rgba(220, 232, 242, 0.20)');
    padGrad.addColorStop(1, 'rgba(220, 232, 242, 0)');
    ctx.fillStyle = padGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp editorial architectural turntable ring
    ctx.strokeStyle = 'rgba(27, 37, 49, 0.15)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx * 0.96, ry * 0.96, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(27, 37, 49, 0.09)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.ellipse(cx, floorY, rx * 0.87, ry * 0.87, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Grounded soft contact shadow under tires & chassis
    const shGrad = ctx.createRadialGradient(cx, floorY - 2, rx * 0.06, cx, floorY - 2, rx * 0.78);
    shGrad.addColorStop(0, 'rgba(18, 26, 36, 0.26)');
    shGrad.addColorStop(0.58, 'rgba(18, 26, 36, 0.12)');
    shGrad.addColorStop(1, 'rgba(18, 26, 36, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(cx, floorY - 2, rx * 0.78, ry * 0.50, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawCarSprite(
    ctx: CanvasRenderingContext2D,
    view: CarViewKey,
    alpha: number,
    offsetX: number
  ): void {
    if (alpha <= 0.005) return;
    const sprite = getTintedCarCanvas(view, this.color);
    if (!sprite) return;

    const padX = this.width * 0.08;
    const padTop = 36;
    const padBot = 50;
    const availW = Math.max(60, this.width - padX * 2);
    const availH = Math.max(60, this.height - padTop - padBot);

    const viewBias = VIEW_SCALE_BIAS[view] ?? 1.0;
    const fitScale = Math.min(availW / sprite.width, availH / sprite.height) * viewBias * this.zoom;
    const drawW = sprite.width * fitScale;
    const drawH = sprite.height * fitScale;

    const cx = this.width * 0.5 + offsetX;
    const cy = padTop + availH * 0.5;

    ctx.save();
    ctx.globalAlpha = alpha;
    this.drawTurntableAndShadow(ctx, cx, cy, drawW, drawH, view);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(sprite, cx - drawW * 0.5, cy - drawH * 0.5, drawW, drawH);
    ctx.restore();
  }

  private drawFrame(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const n = CAR_VIEW_LIST.length;
    const normPos = ((this.viewPos % n) + n) % n;
    const idxA = Math.floor(normPos) % n;
    const idxB = (idxA + 1) % n;
    const frac = normPos - Math.floor(normPos);

    if (frac < 0.008) {
      this.drawCarSprite(ctx, CAR_VIEW_LIST[idxA].key, 1, 0);
    } else if (frac > 0.992) {
      this.drawCarSprite(ctx, CAR_VIEW_LIST[idxB].key, 1, 0);
    } else {
      // Silky editorial crossfade with gentle directional slide
      const ease = frac * frac * (3 - 2 * frac);
      const slide = 22;
      this.drawCarSprite(ctx, CAR_VIEW_LIST[idxA].key, 1 - ease, -ease * slide);
      this.drawCarSprite(ctx, CAR_VIEW_LIST[idxB].key, ease, (1 - ease) * slide);
    }

    ctx.restore();
  }

  private startLoop(): void {
    if (this.rafId) return;
    const tick = (now: number) => {
      if (!this.active) {
        this.rafId = 0;
        return;
      }
      const dt = Math.min(0.05, (now - this.lastTime) / 1000);
      this.lastTime = now;

      const damp = Math.min(1, dt * 13);
      this.viewPos += (this.targetViewPos - this.viewPos) * damp;
      this.zoom += (this.targetZoom - this.zoom) * damp;

      this.drawFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public dispose(): void {
    this.setActive(false);
    this.resizeObserver.disconnect();
    this.unsubSprites();
  }
}
