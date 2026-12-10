import * as THREE from 'three';
import { normalizeAngle, RaceCar } from './car';
import {
  ChaseAngleKey,
  ChaseSpriteEntry,
  getTintedChaseTextures,
  getTintedTopDownTexture
} from './carSprites';

export const WORLD_SCALE = 0.1; // 10 2D units = 1 meter in 3D

let sharedShadowTex: THREE.CanvasTexture | null = null;
let sharedBeamTex: THREE.CanvasTexture | null = null;
let sharedGlowTex: THREE.CanvasTexture | null = null;
const tempCamDir = new THREE.Vector3();

// Balanced visual heights so SUV footprint stays uniform across all 8 billboard angles
const CHASE_FRAME_HEIGHTS: Record<ChaseAngleKey, number> = {
  rear: 2.15,
  front: 2.15,
  rear34: 1.94,
  rear34_l: 1.94,
  front34: 1.92,
  front34_l: 1.92,
  side: 1.78,
  side_r: 1.78
};

// Exact normalized (u in -0.5..+0.5, v in 0..1 from bottom) positions of rear Star Map taillights per angle
const CHASE_BRAKE_POSITIONS: Partial<Record<ChaseAngleKey, [[number, number], [number, number]]>> = {
  rear: [
    [-0.31, 0.52],
    [0.31, 0.52]
  ],
  rear34: [
    [-0.43, 0.56],
    [-0.04, 0.52]
  ],
  rear34_l: [
    [0.43, 0.56],
    [0.04, 0.52]
  ]
};

function getSharedShadowTex(): THREE.CanvasTexture {
  if (sharedShadowTex) return sharedShadowTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);

  const grad = ctx.createRadialGradient(128, 64, 18, 128, 64, 114);
  grad.addColorStop(0, 'rgba(10, 16, 24, 0.62)');
  grad.addColorStop(0.58, 'rgba(10, 16, 24, 0.34)');
  grad.addColorStop(1, 'rgba(10, 16, 24, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(128, 64, 112, 50, 0, 0, Math.PI * 2);
  ctx.fill();

  sharedShadowTex = new THREE.CanvasTexture(c);
  sharedShadowTex.colorSpace = THREE.SRGBColorSpace;
  return sharedShadowTex;
}

function getSharedBeamTex(): THREE.CanvasTexture {
  if (sharedBeamTex) return sharedBeamTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);

  const grad = ctx.createLinearGradient(0, 64, 256, 64);
  grad.addColorStop(0, 'rgba(245, 252, 255, 0.52)');
  grad.addColorStop(0.45, 'rgba(220, 244, 255, 0.18)');
  grad.addColorStop(1, 'rgba(220, 244, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(256, 6);
  ctx.lineTo(256, 122);
  ctx.lineTo(0, 84);
  ctx.closePath();
  ctx.fill();

  sharedBeamTex = new THREE.CanvasTexture(c);
  sharedBeamTex.colorSpace = THREE.SRGBColorSpace;
  return sharedBeamTex;
}

function getSharedGlowTex(): THREE.CanvasTexture {
  if (sharedGlowTex) return sharedGlowTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.4, 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  sharedGlowTex = new THREE.CanvasTexture(c);
  sharedGlowTex.colorSpace = THREE.SRGBColorSpace;
  return sharedGlowTex;
}

function createRivalTagTexture(label: string, swatchHex: string): THREE.CanvasTexture {
  const w = 384;
  const h = 68;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.font = '700 25px "Noto Sans KR", "Outfit", sans-serif';
  const measured = ctx.measureText(label).width;
  const pillW = Math.min(w - 12, Math.max(176, Math.ceil(measured + 76)));
  const pillX = Math.round((w - pillW) / 2);

  ctx.fillStyle = 'rgba(15, 23, 30, 0.86)';
  ctx.beginPath();
  ctx.roundRect(pillX, 10, pillW, 48, 24);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = swatchHex;
  ctx.beginPath();
  ctx.arc(pillX + 28, 34, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(label, pillX + 50, 35, pillW - 64);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function pickChaseAngle(relAngle: number): ChaseAngleKey {
  const a = normalizeAngle(relAngle);
  if (Math.abs(a) < 0.38) return 'rear';
  if (a >= 0.38 && a < 1.18) return 'rear34';
  if (a >= 1.18 && a < 1.96) return 'side_r';
  if (a >= 1.96 && a < 2.75) return 'front34_l';
  if (a <= -0.38 && a > -1.18) return 'rear34_l';
  if (a <= -1.18 && a > -1.96) return 'side';
  if (a <= -1.96 && a > -2.75) return 'front34';
  return 'front';
}

export interface Ev3CarRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  topGroup: THREE.Group;
  billboardPivot: THREE.Group;
  billboardTilt: THREE.Group;
  billboardMesh: THREE.Mesh;
  billboardMat: THREE.MeshBasicMaterial;
  chaseTextures: Record<ChaseAngleKey, ChaseSpriteEntry>;
  chaseBrakeGlows: [THREE.Mesh, THREE.Mesh];
  chaseBrakeMat: THREE.MeshBasicMaterial;
  lastChaseAngle: ChaseAngleKey;
  frontWheelPivots: THREE.Group[];
  wheelMeshes: THREE.Group[];
  headlightBeamMat: THREE.MeshBasicMaterial;
  brakeGlowMat: THREE.MeshBasicMaterial;
  boostGroup: THREE.Group;
  regenAura: THREE.Mesh;
  tagSprite: THREE.Sprite | null;
  dispose: () => void;
}

/**
 * Dual-mode illustrated EV car rig:
 * - In 'chase' (후방 체이스뷰): 8-direction screen-aligned 2.5D illustrated billboard showing
 *   ev_rear, ev_rear34 / ev_rear34_l, ev_side / ev_side_r, ev_front34 / ev_front34_l, ev_front
 *   with crisp forward-reading NODELAB license plates and live 7-color paint tinting.
 * - In 'bird' / 'high' (세미 후방뷰 / 와이드 탑뷰): horizontal top-down illustrated sprite
 *   with recessed matte-charcoal under-chassis plinth for grounded solidity.
 */
export function createEv3CarRig(car: Pick<RaceCar, 'color' | 'isPlayer' | 'name'>): Ev3CarRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const ownedGeometries: THREE.BufferGeometry[] = [];
  const ownedMaterials: THREE.Material[] = [];
  const ownedTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMaterials.push(m);
    return m;
  };

  // 1. Soft grounded contact shadow underneath the car
  const shadowPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(5.2, 2.74)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: getSharedShadowTex(),
        transparent: true,
        depthWrite: false
      })
    )
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(-0.12, 0.045, 0.04);
  root.add(shadowPlane);

  // 2. Subtle EV drift / boost neon underglow aura
  const regenAuraMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#00E0CC',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  const regenAura = new THREE.Mesh(trackGeo(new THREE.RingGeometry(1.48, 2.28, 32)), regenAuraMat);
  regenAura.rotation.x = -Math.PI / 2;
  regenAura.scale.set(1.28, 0.72, 1);
  regenAura.position.y = 0.062;
  root.add(regenAura);

  // 3. Forward headlight illumination beams (additive glow projecting ahead on the asphalt)
  const headlightBeamMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getSharedBeamTex(),
      color: '#F0FAFF',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  for (const side of [-0.66, 0.66]) {
    const beam = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(3.4, 1.38)), headlightBeamMat);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(3.45, 0.1, side);
    bodyPivot.add(beam);
  }

  // === MODE A: Top-Down / Semi-Rear Horizontal Car Group ===
  const topGroup = new THREE.Group();
  bodyPivot.add(topGroup);

  const plinthMat = trackMat(
    new THREE.MeshLambertMaterial({
      color: '#202933'
    })
  );
  const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.96, 0.34, 1.66)), plinthMat);
  plinth.position.set(-0.04, 0.25, 0);
  topGroup.add(plinth);

  const topTex = getTintedTopDownTexture(car.color);
  const carSpriteGeo = trackGeo(new THREE.PlaneGeometry(4.55, 4.55 * (329 / 652)));
  const carSpriteMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: topTex,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: true
    })
  );
  const carSprite = new THREE.Mesh(carSpriteGeo, carSpriteMat);
  carSprite.rotation.x = -Math.PI / 2;
  carSprite.position.y = 0.48;
  topGroup.add(carSprite);

  const brakeGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getSharedGlowTex(),
      color: '#FF2A1D',
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  for (const side of [-0.74, 0.74]) {
    const glow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.95, 0.78)), brakeGlowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(-2.12, 0.51, side);
    topGroup.add(glow);
  }

  // === MODE B: 2.5D 8-Direction Illustrated Chase Billboard Group ===
  const billboardPivot = new THREE.Group();
  billboardPivot.position.y = 0.04;
  root.add(billboardPivot);

  const billboardTilt = new THREE.Group();
  billboardPivot.add(billboardTilt);

  const chaseTextures = getTintedChaseTextures(car.color);
  const bbGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
  bbGeo.translate(0, 0.5, 0); // Origin locked to bottom center of tires

  const billboardMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: chaseTextures.rear.tex,
      transparent: true,
      alphaTest: 0.08,
      depthWrite: true,
      side: THREE.DoubleSide
    })
  );
  const billboardMesh = new THREE.Mesh(bbGeo, billboardMat);
  const initH = CHASE_FRAME_HEIGHTS.rear;
  billboardMesh.scale.set(initH * chaseTextures.rear.aspect, initH, 1);
  billboardTilt.add(billboardMesh);

  // Additive red Star Map taillight glow sprites locked to the billboard face (zero parallax)
  const chaseBrakeMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: getSharedGlowTex(),
      color: '#FF2B1F',
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  const glowQuadGeo = trackGeo(new THREE.PlaneGeometry(0.72, 0.85));
  const chaseBrakeL = new THREE.Mesh(glowQuadGeo, chaseBrakeMat);
  const chaseBrakeR = new THREE.Mesh(glowQuadGeo, chaseBrakeMat);
  chaseBrakeL.position.set(-0.74, 1.12, 0.05);
  chaseBrakeR.position.set(0.74, 1.12, 0.05);
  billboardTilt.add(chaseBrakeL, chaseBrakeR);

  // 6. EV Boost dual rear thruster cones (shared between both modes)
  const boostGroup = new THREE.Group();
  boostGroup.visible = false;
  const boostMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38BDF8',
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  const boostCoreMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#E0F7FF',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    })
  );
  for (const side of [-0.48, 0.48]) {
    const cone = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.22, 1.55, 12)), boostMat);
    cone.rotation.z = Math.PI / 2;
    cone.position.set(-2.65, 0.42, side);
    boostGroup.add(cone);

    const core = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.1, 0.95, 10)), boostCoreMat);
    core.rotation.z = Math.PI / 2;
    core.position.set(-2.35, 0.42, side);
    boostGroup.add(core);
  }
  bodyPivot.add(boostGroup);

  // 7. Clean floating color-name badge for AI rivals
  let tagSprite: THREE.Sprite | null = null;
  if (!car.isPlayer) {
    const tagTex = createRivalTagTexture(car.name, car.color.swatchHex);
    ownedTextures.push(tagTex);
    const tagMat = trackMat(
      new THREE.SpriteMaterial({
        map: tagTex,
        transparent: true,
        depthTest: false
      })
    );
    tagSprite = new THREE.Sprite(tagMat);
    tagSprite.scale.set(4.1, 0.73, 1);
    tagSprite.position.set(2.75, 0.95, 0);
    root.add(tagSprite);
  }

  return {
    root,
    bodyPivot,
    topGroup,
    billboardPivot,
    billboardTilt,
    billboardMesh,
    billboardMat,
    chaseTextures,
    chaseBrakeGlows: [chaseBrakeL, chaseBrakeR],
    chaseBrakeMat,
    lastChaseAngle: 'rear',
    frontWheelPivots: [],
    wheelMeshes: [],
    headlightBeamMat,
    brakeGlowMat,
    boostGroup,
    regenAura,
    tagSprite,
    dispose: () => {
      ownedGeometries.forEach((g) => g.dispose());
      ownedMaterials.forEach((m) => m.dispose());
      ownedTextures.forEach((t) => t.dispose());
    }
  };
}

export function syncEv3CarRig(
  rig: Ev3CarRig,
  car: RaceCar,
  timeSec: number,
  camera: THREE.Camera,
  useChaseBillboard: boolean
): void {
  const rx = car.x * WORLD_SCALE;
  const rz = car.y * WORLD_SCALE;
  const heading = car.angle + car.visualDriftYaw;

  rig.root.position.set(rx, car.surfaceY, rz);
  rig.root.rotation.y = -heading;

  rig.topGroup.visible = !useChaseBillboard;
  rig.billboardPivot.visible = useChaseBillboard;

  const brakeActive = car.braking || car.isDrifting;
  const boosting = car.boostTimer > 0;

  if (useChaseBillboard) {
    // Align vertical billboard parallel to the camera screen plane (classic 2.5D arcade look;
    // keeps side-by-side cars cleanly parallel without wide-angle edge distortion)
    camera.getWorldDirection(tempCamDir);
    const worldFaceYaw = Math.atan2(-tempCamDir.x, -tempCamDir.z);
    rig.billboardPivot.position.y = 0.04 + car.hopY;
    rig.billboardPivot.rotation.y = worldFaceYaw - rig.root.rotation.y;

    // Subtle backward tilt to match elevated rear chase pitch + lively cornering roll lean
    rig.billboardTilt.rotation.x = -0.14 + car.bodyPitch * 0.28;
    rig.billboardTilt.rotation.z = -car.bodyRoll * 0.75;

    // Pick exact 8-direction illustrated frame primarily relative to camera forward direction
    // (blended 15% with camera-to-car perspective ray for natural depth on far curves)
    const camFwdAngle = Math.atan2(tempCamDir.z, tempCamDir.x);
    const camToCarAngle = Math.atan2(rz - camera.position.z, rx - camera.position.x);
    const viewRefAngle = normalizeAngle(camFwdAngle + normalizeAngle(camToCarAngle - camFwdAngle) * 0.15);
    const steerVisualBias = car.isPlayer ? car.steerAngle * 0.65 : 0;
    const rel = normalizeAngle(heading + steerVisualBias - viewRefAngle);
    const angleKey = pickChaseAngle(rel);

    if (angleKey !== rig.lastChaseAngle) {
      rig.lastChaseAngle = angleKey;
      const entry = rig.chaseTextures[angleKey];
      rig.billboardMat.map = entry.tex;
      rig.billboardMat.needsUpdate = true;
      const h = CHASE_FRAME_HEIGHTS[angleKey];
      rig.billboardMesh.scale.set(h * entry.aspect, h, 1);
    }

    // Lock red Star Map brake glows directly onto taillights when rear is visible
    const brakePositions = CHASE_BRAKE_POSITIONS[angleKey];
    if (brakePositions) {
      const h = CHASE_FRAME_HEIGHTS[angleKey];
      const w = h * rig.chaseTextures[angleKey].aspect;
      rig.chaseBrakeGlows[0].visible = true;
      rig.chaseBrakeGlows[1].visible = true;
      rig.chaseBrakeGlows[0].position.set(brakePositions[0][0] * w, brakePositions[0][1] * h, 0.05);
      rig.chaseBrakeGlows[1].position.set(brakePositions[1][0] * w, brakePositions[1][1] * h, 0.05);
      rig.chaseBrakeMat.opacity = brakeActive ? 0.92 : 0.14;
    } else {
      rig.chaseBrakeGlows[0].visible = false;
      rig.chaseBrakeGlows[1].visible = false;
    }

    // Position rival badge neatly above the car's roof in chase perspective
    if (rig.tagSprite) {
      rig.tagSprite.position.set(0, 2.68, 0);
      rig.tagSprite.scale.set(3.8, 0.67, 1);
    }

    rig.bodyPivot.position.y = car.hopY;
    rig.bodyPivot.rotation.set(0, 0, 0);
    rig.bodyPivot.scale.set(1, 1, 1);
  } else {
    // Semi-rear / Top-down horizontal mode
    rig.bodyPivot.position.y = car.hopY;
    rig.bodyPivot.rotation.x = -car.bodyRoll * 0.45;
    rig.bodyPivot.rotation.z = car.bodyPitch * 0.45;
    const hopScale = 1 + car.hopY * 0.16;
    rig.bodyPivot.scale.set(hopScale, 1, hopScale);
    rig.brakeGlowMat.opacity = brakeActive ? 0.88 : 0.22;

    if (rig.tagSprite) {
      rig.tagSprite.position.set(2.75, 0.95, 0);
      rig.tagSprite.scale.set(4.1, 0.73, 1);
    }
  }

  rig.headlightBeamMat.color.set(boosting ? '#7DD3FC' : '#F0FAFF');
  rig.headlightBeamMat.opacity = boosting ? 0.56 : 0.26;

  rig.boostGroup.visible = boosting;
  if (boosting) {
    const flicker = 0.86 + Math.sin(timeSec * 48) * 0.18;
    rig.boostGroup.scale.set(flicker, 1, 1);
  }

  const auraMat = rig.regenAura.material as THREE.MeshBasicMaterial;
  if (boosting) {
    auraMat.color.set('#38BDF8');
    auraMat.opacity = 0.38 + Math.sin(timeSec * 22) * 0.08;
  } else if (car.isDrifting && car.driftIntensity > 0.1) {
    auraMat.color.set('#00E5D4');
    auraMat.opacity = 0.28 * car.driftIntensity;
  } else {
    auraMat.opacity = 0;
  }
}
