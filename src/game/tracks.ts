import { MONZA_COORDS, SUZUKA_COORDS, YEONGAM_COORDS } from './f1CircuitData';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TrackSample {
  x: number;
  y: number;
  elevation: number; // height in 3D meters (0 = flat ground, >0 = overpass bridge)
  tx: number; // unit tangent x
  ty: number; // unit tangent y
  nx: number; // unit right-hand normal x
  ny: number; // unit right-hand normal y
  dist: number; // cumulative arc length from start
  curvature: number; // signed turn sharpness normalized to 16-unit step
}

export interface BuildingProp {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  roofColor: string;
  wallColor: string;
  accentColor: string;
  label?: string;
  kind: 'apartment' | 'shop' | 'cafe' | 'epit' | 'bakery' | 'studio';
}

export interface TreeProp {
  x: number;
  y: number;
  r: number;
  tone: 'green' | 'cherry' | 'ginkgo';
}

export interface PondProp {
  x: number;
  y: number;
  rx: number;
  ry: number;
  angle: number;
}

export interface RoadFeature {
  sampleIndex: number;
  kind: 'speedbump' | 'chargepad' | 'crosswalk';
  laneOffset?: number; // -0.45..0.45 of halfWidth
}

export interface OverpassSpec {
  startT: number;
  peakStartT: number;
  peakEndT: number;
  endT: number;
  heightMeters: number;
}

export interface TrackDefinition {
  id: 'yeongam' | 'monza' | 'suzuka';
  nameKo: string;
  subtitleKo: string;
  difficultyKo: string;
  laps: number;
  roadWidth: number;
  groundColor: string;
  sidewalkColor: string;
  controlPoints: Vec2[];
  overpass?: OverpassSpec;
  features: { t: number; kind: RoadFeature['kind']; laneOffset?: number }[];
  buildings: BuildingProp[];
  trees: TreeProp[];
  ponds: PondProp[];
}

export interface CompiledTrack {
  def: TrackDefinition;
  samples: TrackSample[];
  totalLength: number;
  features: RoadFeature[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

function toVec2List(coords: readonly [number, number][]): Vec2[] {
  return coords.map(([x, y]) => ({ x, y }));
}

function catmullRom(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2, t: number): Vec2 {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
  };
}

function evaluateOverpassElevation(t: number, op?: OverpassSpec): number {
  if (!op) return 0;
  if (t <= op.startT || t >= op.endT) return 0;
  if (t >= op.peakStartT && t <= op.peakEndT) return op.heightMeters;
  if (t < op.peakStartT) {
    const u = (t - op.startT) / Math.max(1e-5, op.peakStartT - op.startT);
    return op.heightMeters * (0.5 - 0.5 * Math.cos(Math.PI * u));
  }
  const u = (t - op.peakEndT) / Math.max(1e-5, op.endT - op.peakEndT);
  return op.heightMeters * (0.5 + 0.5 * Math.cos(Math.PI * u));
}

export function compileTrack(def: TrackDefinition): CompiledTrack {
  const pts = def.controlPoints;
  const n = pts.length;
  const subsPerSegment = 8;
  const dense: Vec2[] = [];

  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let s = 0; s < subsPerSegment; s++) {
      dense.push(catmullRom(p0, p1, p2, p3, s / subsPerSegment));
    }
  }

  // Uniform arc-length resampling so every F1 corner, grid slot & AI lookahead is super smooth
  const cum: number[] = [0];
  for (let i = 0; i < dense.length; i++) {
    const a = dense[i];
    const b = dense[(i + 1) % dense.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const denseTotal = cum[cum.length - 1];
  const sampleCount = 640;
  const raw: Vec2[] = [];
  let segIdx = 0;
  for (let k = 0; k < sampleCount; k++) {
    const targetDist = (k / sampleCount) * denseTotal;
    while (segIdx < dense.length - 1 && cum[segIdx + 1] < targetDist) {
      segIdx++;
    }
    const segLen = cum[segIdx + 1] - cum[segIdx];
    const u = segLen > 1e-6 ? (targetDist - cum[segIdx]) / segLen : 0;
    const a = dense[segIdx];
    const b = dense[(segIdx + 1) % dense.length];
    raw.push({
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u
    });
  }

  const samples: TrackSample[] = [];
  let totalLength = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < raw.length; i++) {
    const prev = raw[(i - 1 + raw.length) % raw.length];
    const curr = raw[i];
    const next = raw[(i + 1) % raw.length];

    if (i > 0) {
      totalLength += Math.hypot(curr.x - prev.x, curr.y - prev.y);
    }

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const l1 = Math.hypot(dx1, dy1) || 1;
    const l2 = Math.hypot(dx2, dy2) || 1;

    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    const nx = -ty;
    const ny = tx;

    // Signed turning angle normalized to 16-unit reference step
    const cross = (dx1 * dy2 - dy1 * dx2) / (l1 * l2);
    const dot = Math.max(-1, Math.min(1, (dx1 * dx2 + dy1 * dy2) / (l1 * l2)));
    const signedAngle = Math.atan2(cross, dot);
    const avgStep = 0.5 * (l1 + l2);
    const curvature = signedAngle * (16 / Math.max(1, avgStep));

    const tFrac = i / raw.length;
    const elevation = evaluateOverpassElevation(tFrac, def.overpass);

    samples.push({
      x: curr.x,
      y: curr.y,
      elevation,
      tx,
      ty,
      nx,
      ny,
      dist: totalLength,
      curvature
    });

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.y < minY) minY = curr.y;
    if (curr.y > maxY) maxY = curr.y;
  }

  const last = raw[raw.length - 1];
  const first = raw[0];
  totalLength += Math.hypot(first.x - last.x, first.y - last.y);

  const features: RoadFeature[] = def.features.map((f) => ({
    sampleIndex: Math.floor((((f.t % 1) + 1) % 1) * samples.length) % samples.length,
    kind: f.kind,
    laneOffset: f.laneOffset ?? 0
  }));

  const pad = def.roadWidth + 240;
  return {
    def,
    samples,
    totalLength,
    features,
    bounds: {
      minX: minX - pad,
      maxX: maxX + pad,
      minY: minY - pad,
      maxY: maxY + pad
    }
  };
}

export function findNearestSample(
  track: CompiledTrack,
  x: number,
  y: number,
  hintIndex?: number
): { index: number; distSq: number; lateral: number } {
  const samples = track.samples;
  const count = samples.length;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  // Local window search stays cleanly locked to the car's bridge level on Figure-8 circuits (Suzuka!)
  if (hintIndex !== undefined && hintIndex >= 0) {
    const window = 44;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + count) % count;
      const s = samples[idx];
      const dx = x - s.x;
      const dy = y - s.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    if (bestDistSq < 520 * 520) {
      const s = samples[bestIdx];
      const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
      return { index: bestIdx, distSq: bestDistSq, lateral };
    }
  }

  for (let i = 0; i < count; i++) {
    const s = samples[i];
    const dx = x - s.x;
    const dy = y - s.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestIdx = i;
    }
  }
  const s = samples[bestIdx];
  const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
  return { index: bestIdx, distSq: bestDistSq, lateral };
}

export const TRACK_DEFINITIONS: readonly TrackDefinition[] = [
  {
    id: 'yeongam',
    nameKo: '코리아인터내셔널서킷',
    subtitleKo: '전남 영암 · 5.615 km · 18코너 반시계',
    difficultyKo: '테크니컬 · 장직선',
    laps: 2,
    roadWidth: 124,
    groundColor: '#C5D8B6',
    sidewalkColor: '#D6D0C4',
    controlPoints: toVec2List(YEONGAM_COORDS),
    features: [
      { t: 0.14, kind: 'chargepad', laneOffset: 0 },
      { t: 0.34, kind: 'chargepad', laneOffset: 0 },
      { t: 0.96, kind: 'chargepad', laneOffset: 0 }
    ],
    ponds: [],
    buildings: [],
    trees: []
  },
  {
    id: 'monza',
    nameKo: '몬차 서킷',
    subtitleKo: '이탈리아 · 5.793 km · 초고속 시케인',
    difficultyKo: '초고속 · 브레이킹',
    laps: 2,
    roadWidth: 128,
    groundColor: '#BCD3AC',
    sidewalkColor: '#D8D2C6',
    controlPoints: toVec2List(MONZA_COORDS),
    features: [
      { t: 0.045, kind: 'chargepad', laneOffset: 0 },
      { t: 0.57, kind: 'chargepad', laneOffset: 0 },
      { t: 0.75, kind: 'chargepad', laneOffset: 0 }
    ],
    ponds: [],
    buildings: [],
    trees: []
  },
  {
    id: 'suzuka',
    nameKo: '스즈카 서킷',
    subtitleKo: '일본 · 5.807 km · 8자 입체교차 · S커브',
    difficultyKo: '마스터 · 8자 코스',
    laps: 2,
    roadWidth: 120,
    groundColor: '#BDD2B2',
    sidewalkColor: '#D5CFC3',
    controlPoints: toVec2List(SUZUKA_COORDS),
    overpass: {
      startT: 0.752,
      peakStartT: 0.788,
      peakEndT: 0.824,
      endT: 0.860,
      heightMeters: 5.4
    },
    features: [
      { t: 0.035, kind: 'chargepad', laneOffset: 0 },
      { t: 0.735, kind: 'chargepad', laneOffset: 0 }
    ],
    ponds: [],
    buildings: [],
    trees: []
  }
];
