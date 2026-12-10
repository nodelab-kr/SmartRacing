import * as THREE from 'three';
import { Ev3ColorSpec } from './colors';

export type CarViewKey = 'front' | 'front34' | 'side' | 'rear34' | 'rear' | 'top';

export type ChaseAngleKey =
  | 'rear'
  | 'rear34'
  | 'side_r'
  | 'front34_l'
  | 'front'
  | 'front34'
  | 'side'
  | 'rear34_l';

export const CAR_VIEW_LIST: { key: CarViewKey; labelKo: string }[] = [
  { key: 'front', labelKo: '전면' },
  { key: 'front34', labelKo: '전측면' },
  { key: 'side', labelKo: '측면' },
  { key: 'rear34', labelKo: '후측면' },
  { key: 'rear', labelKo: '후면' },
  { key: 'top', labelKo: '탑뷰' }
];

const CHASE_ANGLE_KEYS: ChaseAngleKey[] = [
  'rear',
  'rear34',
  'side_r',
  'front34_l',
  'front',
  'front34',
  'side',
  'rear34_l'
];

// Default pixel dimensions for each angle so Three.js CanvasTextures initialize at exact aspect ratios
const CHASE_DEFAULT_DIMS: Record<ChaseAngleKey, [number, number]> = {
  rear: [374, 340],
  rear34: [591, 334],
  side_r: [652, 276],
  front34_l: [600, 316],
  front: [411, 340],
  front34: [600, 316],
  side: [652, 276],
  rear34_l: [591, 334]
};

const SPRITE_ASSET_VERSION = 'wheel2';

export interface ChaseSpriteEntry {
  tex: THREE.CanvasTexture;
  aspect: number;
}

type AnySpriteKey = CarViewKey | ChaseAngleKey;

interface RawSpriteData {
  width: number;
  height: number;
  basePixels: Uint8ClampedArray;
  maskAlpha: Uint8ClampedArray;
}

const rawStore: Partial<Record<AnySpriteKey, RawSpriteData>> = {};
const tintedCanvasCache = new Map<string, HTMLCanvasElement>();
const topTextureCache = new Map<string, THREE.CanvasTexture>();
const chaseTextureCache = new Map<string, Record<ChaseAngleKey, ChaseSpriteEntry>>();
const pendingTextureSpecs = new Map<string, Ev3ColorSpec>();
const readyListeners = new Set<() => void>();

let loadPromise: Promise<void> | null = null;
let ready = false;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function extractPixels(img: HTMLImageElement): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}

function extractMaskAlpha(img: HTMLImageElement): Uint8ClampedArray {
  const rgba = extractPixels(img);
  const count = img.naturalWidth * img.naturalHeight;
  const maskAlpha = new Uint8ClampedArray(count);
  for (let i = 0; i < count; i++) {
    maskAlpha[i] = rgba[i * 4];
  }
  return maskAlpha;
}

function flipMaskHoriz(mask: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      out[row + x] = mask[row + (w - 1 - x)];
    }
  }
  return out;
}

function flipRgbaHoriz(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const srcIdx = (y * w + (w - 1 - x)) * 4;
      const dstIdx = (y * w + x) * 4;
      out[dstIdx] = rgba[srcIdx];
      out[dstIdx + 1] = rgba[srcIdx + 1];
      out[dstIdx + 2] = rgba[srcIdx + 2];
      out[dstIdx + 3] = rgba[srcIdx + 3];
    }
  }
  return out;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function renderTintedCanvas(raw: RawSpriteData, color: Ev3ColorSpec): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = raw.width;
  c.height = raw.height;
  const ctx = c.getContext('2d')!;
  const out = ctx.createImageData(raw.width, raw.height);
  const dst = out.data;
  const src = raw.basePixels;
  const mask = raw.maskAlpha;

  const [tr, tg, tb] = parseHexRgb(color.bodyHex);
  const targetLum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
  const isMatte = color.finish === 'matte';
  const hiBoost = isMatte ? 0 : targetLum < 0.25 ? 0.26 : color.finish === 'pearl' ? 0.18 : 0.14;

  const pixelCount = raw.width * raw.height;
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const a = src[idx + 3];
    if (a === 0) {
      dst[idx + 3] = 0;
      continue;
    }

    const m = mask[i] / 255;
    if (m <= 0.001) {
      dst[idx] = src[idx];
      dst[idx + 1] = src[idx + 1];
      dst[idx + 2] = src[idx + 2];
      dst[idx + 3] = a;
      continue;
    }

    const r = src[idx] / 255;
    const g = src[idx + 1] / 255;
    const b = src[idx + 2] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    const shade = Math.max(0.32, Math.min(1.16, lum / 0.88));
    let nr = tr * shade;
    let ng = tg * shade;
    let nb = tb * shade;

    if (hiBoost > 0) {
      const hi = Math.max(0, Math.min(1, (lum - 0.89) / 0.11)) * hiBoost;
      nr += hi;
      ng += hi;
      nb += hi;
    }

    nr = Math.max(0, Math.min(1, nr));
    ng = Math.max(0, Math.min(1, ng));
    nb = Math.max(0, Math.min(1, nb));

    const invM = 1 - m;
    dst[idx] = Math.round((r * invM + nr * m) * 255);
    dst[idx + 1] = Math.round((g * invM + ng * m) * 255);
    dst[idx + 2] = Math.round((b * invM + nb * m) * 255);
    dst[idx + 3] = a;
  }

  ctx.putImageData(out, 0, 0);
  return c;
}

function getTintedCanvasByKey(key: AnySpriteKey, color: Ev3ColorSpec): HTMLCanvasElement | null {
  if (!ready) {
    void preloadCarSprites();
    return null;
  }
  const cacheKey = `${key}:${color.code}`;
  const cached = tintedCanvasCache.get(cacheKey);
  if (cached) return cached;

  const raw = rawStore[key];
  if (!raw) return null;

  const canvas = renderTintedCanvas(raw, color);
  tintedCanvasCache.set(cacheKey, canvas);
  return canvas;
}

function updateTextureFromKey(tex: THREE.CanvasTexture, key: AnySpriteKey, color: Ev3ColorSpec): void {
  const tinted = getTintedCanvasByKey(key, color);
  if (!tinted) return;
  const c = tex.image as HTMLCanvasElement;
  if (c.width !== tinted.width || c.height !== tinted.height) {
    c.width = tinted.width;
    c.height = tinted.height;
  }
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(tinted, 0, 0);
  tex.needsUpdate = true;
}

export function preloadCarSprites(): Promise<void> {
  if (loadPromise) return loadPromise;

  const metaEnv = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  const base = (metaEnv?.BASE_URL || './').replace(/\/?$/, '/');
  const q = `?v=${SPRITE_ASSET_VERSION}`;

  const maskedKeys: AnySpriteKey[] = ['front34', 'side', 'rear34', 'top', 'rear', 'front'];

  loadPromise = Promise.all([
    ...maskedKeys.map(async (key) => {
      const [baseImg, maskImg] = await Promise.all([
        loadImage(`${base}assets/car/ev_${key}.png${q}`),
        loadImage(`${base}assets/car/ev_${key}_mask.png${q}`)
      ]);
      rawStore[key] = {
        width: baseImg.naturalWidth,
        height: baseImg.naturalHeight,
        basePixels: extractPixels(baseImg),
        maskAlpha: extractMaskAlpha(maskImg)
      };
    }),
    loadImage(`${base}assets/car/ev_rear34_l.png${q}`).then((img) => {
      rawStore.rear34_l = {
        width: img.naturalWidth,
        height: img.naturalHeight,
        basePixels: extractPixels(img),
        maskAlpha: new Uint8ClampedArray(0)
      };
    }),
    loadImage(`${base}assets/car/ev_front34_l.png${q}`).then((img) => {
      rawStore.front34_l = {
        width: img.naturalWidth,
        height: img.naturalHeight,
        basePixels: extractPixels(img),
        maskAlpha: new Uint8ClampedArray(0)
      };
    })
  ]).then(() => {
    if (rawStore.rear34 && rawStore.rear34_l) {
      rawStore.rear34_l.maskAlpha = flipMaskHoriz(
        rawStore.rear34.maskAlpha,
        rawStore.rear34.width,
        rawStore.rear34.height
      );
    }
    if (rawStore.front34 && rawStore.front34_l) {
      rawStore.front34_l.maskAlpha = flipMaskHoriz(
        rawStore.front34.maskAlpha,
        rawStore.front34.width,
        rawStore.front34.height
      );
    }
    if (rawStore.side) {
      rawStore.side_r = {
        width: rawStore.side.width,
        height: rawStore.side.height,
        basePixels: flipRgbaHoriz(rawStore.side.basePixels, rawStore.side.width, rawStore.side.height),
        maskAlpha: flipMaskHoriz(rawStore.side.maskAlpha, rawStore.side.width, rawStore.side.height)
      };
    }

    ready = true;

    for (const [cacheKey, tex] of topTextureCache.entries()) {
      const spec = pendingTextureSpecs.get(cacheKey);
      if (spec) {
        updateTextureFromKey(tex, 'top', spec);
      }
    }

    for (const [cacheKey, angleMap] of chaseTextureCache.entries()) {
      const spec = pendingTextureSpecs.get(cacheKey);
      if (spec) {
        for (const angleKey of CHASE_ANGLE_KEYS) {
          updateTextureFromKey(angleMap[angleKey].tex, angleKey, spec);
        }
      }
    }

    for (const cb of readyListeners) {
      cb();
    }
  });

  return loadPromise;
}

export function isCarSpritesReady(): boolean {
  return ready;
}

export function onCarSpritesReady(cb: () => void): () => void {
  if (ready) {
    cb();
    return () => {};
  }
  readyListeners.add(cb);
  void preloadCarSprites();
  return () => {
    readyListeners.delete(cb);
  };
}

export function getTintedCarCanvas(view: CarViewKey, color: Ev3ColorSpec): HTMLCanvasElement | null {
  return getTintedCanvasByKey(view, color);
}

/**
 * Returns a cached high-res Three.js CanvasTexture of the recolored top-down illustrated car.
 */
export function getTintedTopDownTexture(color: Ev3ColorSpec): THREE.CanvasTexture {
  const key = color.code;
  const existing = topTextureCache.get(key);
  if (existing) return existing;

  const c = document.createElement('canvas');
  c.width = 652;
  c.height = 329;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;

  topTextureCache.set(key, tex);
  pendingTextureSpecs.set(key, color);

  if (ready) {
    updateTextureFromKey(tex, 'top', color);
  } else {
    void preloadCarSprites();
  }

  return tex;
}

/**
 * Returns the full 8-direction cached Three.js CanvasTextures for 2.5D chase-view billboard cars.
 * Safe to call before PNGs finish loading — textures populate automatically once ready.
 */
export function getTintedChaseTextures(color: Ev3ColorSpec): Record<ChaseAngleKey, ChaseSpriteEntry> {
  const key = color.code;
  const existing = chaseTextureCache.get(key);
  if (existing) return existing;

  const map = {} as Record<ChaseAngleKey, ChaseSpriteEntry>;
  for (const angleKey of CHASE_ANGLE_KEYS) {
    const [w, h] = CHASE_DEFAULT_DIMS[angleKey];
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    map[angleKey] = { tex, aspect: w / h };
  }

  chaseTextureCache.set(key, map);
  pendingTextureSpecs.set(key, color);

  if (ready) {
    for (const angleKey of CHASE_ANGLE_KEYS) {
      updateTextureFromKey(map[angleKey].tex, angleKey, color);
    }
  } else {
    void preloadCarSprites();
  }

  return map;
}
