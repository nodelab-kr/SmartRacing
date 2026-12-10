import { Ev3ColorSpec } from './colors';
import { CompiledTrack, findNearestSample } from './tracks';

const KMH_PER_UNIT = 0.285;

export type DifficultyId = 'beginner' | 'intermediate' | 'advanced';

export interface DifficultySpec {
  id: DifficultyId;
  nameKo: string;
  speedRangeLabel: string;
  maxNormalKmh: number;
  maxBoostKmh: number;
  accelNormal: number;
  accelBoost: number;
  brakeRate: number;
  aiSpeedRatio: number;
  aiSkillShift: number;
}

export const DIFFICULTY_SPECS: readonly DifficultySpec[] = [
  {
    id: 'beginner',
    nameKo: '초급',
    speedRangeLabel: '100~120 km/h',
    maxNormalKmh: 100,
    maxBoostKmh: 120,
    accelNormal: 360,
    accelBoost: 540,
    brakeRate: 440,
    aiSpeedRatio: 0.9,
    aiSkillShift: -0.05
  },
  {
    id: 'intermediate',
    nameKo: '중급',
    speedRangeLabel: '120~150 km/h',
    maxNormalKmh: 120,
    maxBoostKmh: 150,
    accelNormal: 410,
    accelBoost: 640,
    brakeRate: 490,
    aiSpeedRatio: 0.94,
    aiSkillShift: 0.0
  },
  {
    id: 'advanced',
    nameKo: '고급',
    speedRangeLabel: '150~200 km/h',
    maxNormalKmh: 150,
    maxBoostKmh: 200,
    accelNormal: 520,
    accelBoost: 840,
    brakeRate: 620,
    aiSpeedRatio: 0.97,
    aiSkillShift: 0.03
  }
];

export const DEFAULT_DIFFICULTY_ID: DifficultyId = 'beginner';
export const MIN_LAPS = 1;
export const MAX_LAPS = 10;
export const DEFAULT_LAPS = 1;

export function getDifficultyById(id: DifficultyId): DifficultySpec {
  return DIFFICULTY_SPECS.find((d) => d.id === id) ?? DIFFICULTY_SPECS[0];
}

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  boost: boolean;
}

export interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  elev: number; // height in 3D meters for Suzuka overpass support
  alpha: number;
  isElectric: boolean;
  age: number;
}

export interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface RaceCar {
  id: string;
  name: string;
  color: Ev3ColorSpec;
  isPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angularVel: number;
  steerAngle: number;
  speed: number; // signed forward speed (px/s)
  speedKmh: number;
  isDrifting: boolean;
  driftIntensity: number;
  braking: boolean;
  boostEnergy: number; // 0..100
  boostTimer: number; // remaining seconds of active boost
  bumpTimer: number; // suspension bounce visual timer
  chargeCooldown: number;
  bumpCooldown: number;

  // 3D visual animation states
  wheelSpin: number;
  bodyRoll: number;
  bodyPitch: number;
  hopY: number;
  surfaceY: number; // smooth elevation in 3D meters (track + overpass bridge)
  visualDriftYaw: number;

  // Track progress
  sampleIndex: number;
  lap: number; // 1-based
  maxProgressSample: number;
  totalProgress: number;
  lapStartTime: number;
  bestLapMs: number | null;
  finished: boolean;
  finishTimeMs: number;
  rank: number;

  // AI parameters
  aiLaneOffset: number;
  aiSkill: number;
  aiLookahead: number;
  prevRearLeftX: number;
  prevRearLeftY: number;
  prevRearRightX: number;
  prevRearRightY: number;
}

export interface StepCallbacks {
  onBoost: () => void;
  onChargePad: () => void;
  onBump: () => void;
  onLapComplete: (car: RaceCar, lapMs: number) => void;
  onFinish: (car: RaceCar) => void;
}

export function createRaceCar(
  id: string,
  name: string,
  color: Ev3ColorSpec,
  isPlayer: boolean,
  track: CompiledTrack,
  gridSlot: number,
  aiSkill = 0.94
): RaceCar {
  const samples = track.samples;
  const count = samples.length;
  const backSteps = 4 + Math.floor(gridSlot / 2) * 3;
  const idx = (count - backSteps) % count;
  const s = samples[idx];
  const lateralSign = gridSlot % 2 === 0 ? -1 : 1;
  const lateralOffset =
    isPlayer && gridSlot % 2 === 0 ? 0 : lateralSign * (track.def.roadWidth * 0.22);
  const x = s.x + s.nx * lateralOffset;
  const y = s.y + s.ny * lateralOffset;
  const angle = Math.atan2(s.ty, s.tx);

  const aiLaneSlots = [-0.22, 0.22, -0.13, 0.13, -0.05, 0.05];
  const aiLaneOffset = (aiLaneSlots[gridSlot % aiLaneSlots.length] ?? 0) * track.def.roadWidth;

  return {
    id,
    name,
    color,
    isPlayer,
    x,
    y,
    vx: 0,
    vy: 0,
    angle,
    angularVel: 0,
    steerAngle: 0,
    speed: 0,
    speedKmh: 0,
    isDrifting: false,
    driftIntensity: 0,
    braking: false,
    boostEnergy: 45,
    boostTimer: 0,
    bumpTimer: 0,
    chargeCooldown: 0,
    bumpCooldown: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    hopY: 0,
    surfaceY: s.elevation + 0.025,
    visualDriftYaw: 0,
    sampleIndex: idx,
    lap: 1,
    maxProgressSample: 0,
    totalProgress: -backSteps / count,
    lapStartTime: 0,
    bestLapMs: null,
    finished: false,
    finishTimeMs: 0,
    rank: gridSlot + 1,
    aiLaneOffset,
    aiSkill,
    aiLookahead: 8 + (gridSlot % 3) * 2,
    prevRearLeftX: x,
    prevRearLeftY: y,
    prevRearRightX: x,
    prevRearRightY: y
  };
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function detectUpcomingTurn(
  car: RaceCar,
  track: CompiledTrack
): { direction: -1 | 0 | 1; severity: number } {
  const samples = track.samples;
  const count = samples.length;
  const extraSteps = car.speedKmh > 135 ? 4 : 0;
  let signedSum = 0;
  let peakAbs = 0;
  for (let step = 7; step <= 22 + extraSteps; step += 2) {
    const s = samples[(car.sampleIndex + step) % count];
    signedSum += s.curvature;
    const absC = Math.abs(s.curvature);
    if (absC > peakAbs) peakAbs = absC;
  }
  if (peakAbs < 0.052 || Math.abs(signedSum) < 0.22) {
    return { direction: 0, severity: 0 };
  }
  const severity = Math.min(1, (peakAbs - 0.048) / 0.14);
  return {
    direction: signedSum > 0 ? 1 : -1,
    severity
  };
}

export function computeAiInput(
  car: RaceCar,
  track: CompiledTrack,
  playerProgress: number,
  difficulty: DifficultySpec
): InputState {
  const samples = track.samples;
  const count = samples.length;
  const scanLimit = difficulty.maxNormalKmh >= 150 ? 22 : 18;

  let maxCurv = 0;
  for (let step = 3; step <= scanLimit; step += 2) {
    const s = samples[(car.sampleIndex + step) % count];
    const c = Math.abs(s.curvature);
    if (c > maxCurv) maxCurv = c;
  }

  // Dynamically shorten lookahead in tight F1 chicanes & hairpins so AI hits apexes cleanly
  const dynamicLookahead = maxCurv > 0.11 ? Math.max(5, car.aiLookahead - 3) : car.aiLookahead;
  const lookIdx = (car.sampleIndex + dynamicLookahead) % count;
  const targetSample = samples[lookIdx];
  const tx = targetSample.x + targetSample.nx * car.aiLaneOffset;
  const ty = targetSample.y + targetSample.ny * car.aiLaneOffset;

  const desiredAngle = Math.atan2(ty - car.y, tx - car.x);
  const diff = normalizeAngle(desiredAngle - car.angle);

  const deltaProg = playerProgress - car.totalProgress;
  const rubber = Math.max(-0.07, Math.min(0.08, deltaProg * 0.45));
  const minCornerKmh = Math.max(42, difficulty.maxNormalKmh * 0.36);
  const baseCruiseKmh =
    difficulty.maxNormalKmh *
    difficulty.aiSpeedRatio *
    Math.max(0.75, car.aiSkill + difficulty.aiSkillShift + rubber);
  const targetSpeedKmh = Math.max(
    minCornerKmh,
    Math.min(difficulty.maxNormalKmh, baseCruiseKmh - maxCurv * (difficulty.maxNormalKmh * 2.75))
  );

  const sharpTurn = Math.abs(diff) > 0.34 && car.speedKmh > difficulty.maxNormalKmh * 0.44;
  const shouldBoost =
    car.boostEnergy >= 65 &&
    Math.abs(diff) < 0.14 &&
    maxCurv < 0.032 &&
    car.boostTimer <= 0 &&
    !car.finished;

  return {
    throttle: car.speedKmh < targetSpeedKmh || car.boostTimer > 0,
    brake: car.speedKmh > targetSpeedKmh + 14 && maxCurv > 0.062,
    left: diff < -0.05,
    right: diff > 0.05,
    drift: sharpTurn,
    boost: shouldBoost
  };
}

export function stepCar(
  car: RaceCar,
  input: InputState,
  track: CompiledTrack,
  dt: number,
  raceTimeMs: number,
  skidMarks: SkidMark[],
  particles: SparkParticle[],
  callbacks: StepCallbacks,
  difficulty: DifficultySpec,
  totalLaps: number
): void {
  const cos = Math.cos(car.angle);
  const sin = Math.sin(car.angle);

  let forwardVel = car.vx * cos + car.vy * sin;
  let lateralVel = -car.vx * sin + car.vy * cos;
  const prevForwardVel = forwardVel;

  car.chargeCooldown = Math.max(0, car.chargeCooldown - dt);
  car.bumpCooldown = Math.max(0, car.bumpCooldown - dt);
  car.bumpTimer = Math.max(0, car.bumpTimer - dt);

  if (input.boost && car.boostEnergy >= 25 && car.boostTimer <= 0 && !car.finished) {
    car.boostTimer = 1.5;
    car.boostEnergy = Math.max(0, car.boostEnergy - 32);
    if (car.isPlayer) callbacks.onBoost();
  }

  const boosting = car.boostTimer > 0;
  if (boosting) {
    car.boostTimer = Math.max(0, car.boostTimer - dt);
  }

  const nearest = findNearestSample(track, car.x, car.y, car.sampleIndex);
  const halfRoad = track.def.roadWidth * 0.5;
  const absLat = Math.abs(nearest.lateral);
  const offRoad = absLat > halfRoad + 4;

  // Difficulty-based speed caps:
  // Beginner: 100 / 120 km/h, Intermediate: 120 / 150 km/h, Advanced: 150 / 200 km/h
  const maxNormalFwd = difficulty.maxNormalKmh / KMH_PER_UNIT;
  const maxBoostFwd = difficulty.maxBoostKmh / KMH_PER_UNIT;
  const maxFwdSpeed = (boosting ? maxBoostFwd : maxNormalFwd) * (offRoad ? 0.65 : 1.0);
  const accelRate = (boosting ? difficulty.accelBoost : difficulty.accelNormal) * (offRoad ? 0.78 : 1.0);
  const reverseMax = -132;

  car.braking = false;
  if (input.throttle) {
    const torqueBoost = forwardVel < maxNormalFwd * 0.36 ? 1.35 : 1.0;
    forwardVel += accelRate * torqueBoost * dt;
  }
  if (input.brake) {
    if (forwardVel > 20) {
      forwardVel -= difficulty.brakeRate * dt;
      car.braking = true;
    } else {
      forwardVel -= 208 * dt;
    }
  }

  const drag = offRoad
    ? input.throttle
      ? 0.92
      : 1.75
    : input.throttle
      ? 0.42
      : 1.02;
  forwardVel -= forwardVel * drag * dt;
  forwardVel = Math.max(reverseMax, Math.min(maxFwdSpeed, forwardVel));

  const steerInput = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const targetSteer = steerInput * 0.56;
  car.steerAngle += (targetSteer - car.steerAngle) * Math.min(1, dt * 13);

  const rawSpeedFactor = Math.min(1, Math.abs(forwardVel) / 108);
  const speedFactor =
    input.throttle || input.brake ? Math.max(0.45, rawSpeedFactor) : rawSpeedFactor;
  const wantsDrift = input.drift && Math.abs(steerInput) > 0 && forwardVel > 118;
  car.isDrifting = wantsDrift || Math.abs(lateralVel) > 74;

  const turnRate = (wantsDrift ? 3.2 : 2.45) * (forwardVel >= -8 ? 1 : -1);
  const prevAngle = car.angle;
  car.angle = normalizeAngle(car.angle + steerInput * turnRate * speedFactor * dt);
  car.angularVel = normalizeAngle(car.angle - prevAngle) / Math.max(0.001, dt);

  const highSpeedDownforce = Math.max(0, (difficulty.maxNormalKmh - 120) * 0.04);
  const lateralGrip = wantsDrift ? 2.75 : offRoad ? 6.0 : 9.0 + highSpeedDownforce;
  lateralVel -= lateralVel * Math.min(1, lateralGrip * dt);

  if (wantsDrift) {
    car.driftIntensity = Math.min(1, car.driftIntensity + dt * 3.0);
    car.boostEnergy = Math.min(100, car.boostEnergy + dt * 27);
  } else {
    car.driftIntensity = Math.max(0, car.driftIntensity - dt * 4.5);
    if (car.braking && forwardVel > 88) {
      car.boostEnergy = Math.min(100, car.boostEnergy + dt * 10);
    }
  }

  const newCos = Math.cos(car.angle);
  const newSin = Math.sin(car.angle);
  car.vx = newCos * forwardVel - newSin * lateralVel;
  car.vy = newSin * forwardVel + newCos * lateralVel;

  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = forwardVel;
  const currentMaxKmh = boosting ? difficulty.maxBoostKmh : difficulty.maxNormalKmh;
  car.speedKmh = Math.min(currentMaxKmh, Math.abs(forwardVel) * KMH_PER_UNIT);

  // Update 3D animation states
  car.wheelSpin += (forwardVel * 0.1 * dt) / 0.42;
  const accelDelta = (forwardVel - prevForwardVel) / Math.max(0.001, dt);
  const targetPitch = Math.max(-0.075, Math.min(0.075, accelDelta * 0.00011 + (boosting ? 0.026 : 0)));
  car.bodyPitch += (targetPitch - car.bodyPitch) * Math.min(1, dt * 10);

  const targetRoll = Math.max(
    -0.12,
    Math.min(0.12, steerInput * rawSpeedFactor * (wantsDrift ? 0.105 : 0.068))
  );
  car.bodyRoll += (targetRoll - car.bodyRoll) * Math.min(1, dt * 10);

  const targetDriftYaw = wantsDrift ? steerInput * 0.22 * car.driftIntensity : 0;
  car.visualDriftYaw += (targetDriftYaw - car.visualDriftYaw) * Math.min(1, dt * 8);

  car.hopY = car.bumpTimer > 0 ? Math.sin((car.bumpTimer / 0.3) * Math.PI) * 0.55 : 0;

  // F1 Track runoff / bridge parapet containment
  const afterNearest = findNearestSample(track, car.x, car.y, nearest.index);
  const afterSample = track.samples[afterNearest.index];
  const afterAbsLat = Math.abs(afterNearest.lateral);

  // Smooth elevation following track asphalt (including Suzuka Figure-8 overpass bridge!)
  const surfaceOffset = afterAbsLat > halfRoad + 11 ? 0.0 : afterAbsLat > halfRoad ? 0.06 : 0.025;
  const targetSurfaceY = afterSample.elevation + surfaceOffset;
  car.surfaceY += (targetSurfaceY - car.surfaceY) * Math.min(1, dt * 18);

  const onBridge = afterSample.elevation > 0.35;
  const maxLateral = onBridge ? halfRoad + 7 : halfRoad + 48;
  if (afterAbsLat > maxLateral) {
    const s = afterSample;
    const sign = Math.sign(afterNearest.lateral);
    car.x = s.x + s.nx * (sign * maxLateral);
    car.y = s.y + s.ny * (sign * maxLateral);

    const vn = car.vx * s.nx + car.vy * s.ny;
    if (vn * sign > 0) {
      car.vx -= s.nx * vn;
      car.vy -= s.ny * vn;
    }

    if (input.throttle) {
      const tangentAngle = Math.atan2(s.ty, s.tx);
      const angleErr = normalizeAngle(tangentAngle - car.angle);
      car.angle = normalizeAngle(car.angle + Math.sign(angleErr) * Math.min(Math.abs(angleErr), 2.6 * dt));
      const vt = car.vx * s.tx + car.vy * s.ty;
      if (vt < 120) {
        car.vx += s.tx * 240 * dt;
        car.vy += s.ty * 240 * dt;
      }
    }
  }

  // EV fast-charge pads on F1 straights
  const sampleCount = track.samples.length;
  for (const feat of track.features) {
    const idxDist = Math.min(
      Math.abs(afterNearest.index - feat.sampleIndex),
      sampleCount - Math.abs(afterNearest.index - feat.sampleIndex)
    );
    if (idxDist <= 2 && Math.abs(afterNearest.lateral) < halfRoad) {
      if (feat.kind === 'chargepad' && car.chargeCooldown <= 0) {
        const padOffset = (feat.laneOffset ?? 0) * halfRoad;
        if (Math.abs(afterNearest.lateral - padOffset) < 46) {
          car.boostEnergy = Math.min(100, car.boostEnergy + 30);
          car.vx += newCos * 72;
          car.vy += newSin * 72;
          const capSpeed = boosting ? maxBoostFwd : maxNormalFwd;
          const totalSpd = Math.hypot(car.vx, car.vy);
          if (totalSpd > capSpeed) {
            const scale = capSpeed / totalSpd;
            car.vx *= scale;
            car.vy *= scale;
          }
          car.chargeCooldown = 1.6;
          if (car.isPlayer) callbacks.onChargePad();
          const baseZ = car.surfaceY * 10;
          for (let i = 0; i < 14; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 45 + Math.random() * 120;
            particles.push({
              x: car.x,
              y: car.y,
              z: baseZ + 4 + Math.random() * 6,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              vz: 30 + Math.random() * 55,
              life: 0.5,
              maxLife: 0.5,
              color: '#00E5D4',
              size: 3.5 + Math.random() * 3
            });
          }
        }
      }
    }
  }

  // Lap & progress tracking
  const prevIdx = car.sampleIndex;
  const currIdx = afterNearest.index;
  car.sampleIndex = currIdx;

  const deltaIdx = (currIdx - prevIdx + sampleCount) % sampleCount;
  if (deltaIdx > 0 && deltaIdx < sampleCount * 0.25) {
    if (currIdx < prevIdx && car.maxProgressSample > sampleCount * 0.72) {
      const lapMs = raceTimeMs - car.lapStartTime;
      if (car.lap >= 1 && car.totalProgress > 0.5) {
        if (car.bestLapMs === null || lapMs < car.bestLapMs) {
          car.bestLapMs = lapMs;
        }
        callbacks.onLapComplete(car, lapMs);
        car.lap += 1;
        car.lapStartTime = raceTimeMs;
        car.maxProgressSample = currIdx;
        if (car.lap > totalLaps && !car.finished) {
          car.finished = true;
          car.finishTimeMs = raceTimeMs;
          callbacks.onFinish(car);
        }
      }
    } else if (currIdx > car.maxProgressSample && currIdx - car.maxProgressSample < sampleCount * 0.35) {
      car.maxProgressSample = currIdx;
    }
  }

  const normalizedIdx =
    car.lap === 1 && currIdx > sampleCount * 0.82 && car.maxProgressSample < sampleCount * 0.2
      ? (currIdx - sampleCount) / sampleCount
      : currIdx / sampleCount;
  car.totalProgress = car.lap - 1 + normalizedIdx;

  // Rear wheel positions for skidmarks & cyan regen sparks
  const rearDist = -17;
  const wheelHalf = 10;
  const rlx = car.x + newCos * rearDist - newSin * wheelHalf;
  const rly = car.y + newSin * rearDist + newCos * wheelHalf;
  const rrx = car.x + newCos * rearDist + newSin * wheelHalf;
  const rry = car.y + newSin * rearDist - newCos * wheelHalf;

  if ((car.isDrifting || boosting) && Math.abs(forwardVel) > 108) {
    if (Math.hypot(rlx - car.prevRearLeftX, rly - car.prevRearLeftY) < 64) {
      skidMarks.push({
        x1: car.prevRearLeftX,
        y1: car.prevRearLeftY,
        x2: rlx,
        y2: rly,
        elev: car.surfaceY,
        alpha: boosting ? 0.65 : 0.42,
        isElectric: boosting || wantsDrift,
        age: 0
      });
      skidMarks.push({
        x1: car.prevRearRightX,
        y1: car.prevRearRightY,
        x2: rrx,
        y2: rry,
        elev: car.surfaceY,
        alpha: boosting ? 0.65 : 0.42,
        isElectric: boosting || wantsDrift,
        age: 0
      });
      if (skidMarks.length > 320) {
        skidMarks.splice(0, skidMarks.length - 320);
      }
    }

    if (wantsDrift || boosting) {
      const sparkColor = boosting ? '#38BDF8' : '#00E5D4';
      const emitCount = boosting ? 2 : 1;
      const baseZ = car.surfaceY * 10;
      for (let i = 0; i < emitCount; i++) {
        const useLeft = Math.random() < 0.5;
        particles.push({
          x: useLeft ? rlx : rrx,
          y: useLeft ? rly : rry,
          z: baseZ + 2.5 + Math.random() * 2.5,
          vx: -car.vx * 0.25 + (Math.random() - 0.5) * 65,
          vy: -car.vy * 0.25 + (Math.random() - 0.5) * 65,
          vz: 14 + Math.random() * 32,
          life: 0.38,
          maxLife: 0.38,
          color: sparkColor,
          size: boosting ? 4.4 : 3.2
        });
      }
    }
  }

  car.prevRearLeftX = rlx;
  car.prevRearLeftY = rly;
  car.prevRearRightX = rrx;
  car.prevRearRightY = rry;
}

export function resolveCarCollisions(cars: RaceCar[]): void {
  const minDist = 36;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      // Do not collide cars on different bridge decks (Suzuka Figure-8 overpass vs underpass!)
      if (Math.abs(a.surfaceY - b.surfaceY) > 2.2) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.01 && dist < minDist) {
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.52;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const sep = rvx * nx + rvy * ny;
        if (sep < 0) {
          const impulse = -sep * 0.65;
          a.vx -= nx * impulse;
          a.vy -= ny * impulse;
          b.vx += nx * impulse;
          b.vy += ny * impulse;
        }
      }
    }
  }
}
