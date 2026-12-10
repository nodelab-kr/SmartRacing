import * as THREE from 'three';
import { normalizeAngle, RaceCar, SkidMark, SparkParticle } from './car';
import { createEv3CarRig, Ev3CarRig, syncEv3CarRig, WORLD_SCALE } from './carMesh3d';
import { CompiledTrack } from './tracks';
import { buildWorld3D, World3DHandle } from './world3d';

export interface ToastCallout {
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export type CameraMode = 'bird' | 'chase' | 'high';

export const CAMERA_MODE_LABELS: Record<CameraMode, string> = {
  bird: '세미 후방뷰',
  chase: '근접 후방뷰',
  high: '와이드 탑뷰'
};

interface CameraPreset {
  back: number;
  height: number;
  lookAhead: number;
  lookHeight: number;
  fov: number;
  angleFollow: number;
}

const CAMERA_PRESETS: Record<CameraMode, CameraPreset> = {
  bird: {
    back: 14.8,
    height: 22.0,
    lookAhead: 8.0,
    lookHeight: 0.4,
    fov: 44,
    angleFollow: 6.8
  },
  chase: {
    back: 12.6,
    height: 15.8,
    lookAhead: 7.4,
    lookHeight: 0.4,
    fov: 46,
    angleFollow: 7.8
  },
  high: {
    back: 12.5,
    height: 34.5,
    lookAhead: 6.8,
    lookHeight: 0.3,
    fov: 42,
    angleFollow: 5.5
  }
};

const MAX_SKIDS = 360;
const MAX_PARTICLES = 220;

function createAutomotiveEnvMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, '#4E98D8');
  grad.addColorStop(0.32, '#9AD0F5');
  grad.addColorStop(0.47, '#F5FAFD');
  grad.addColorStop(0.51, '#DCE5EB');
  grad.addColorStop(0.56, '#7E8D86');
  grad.addColorStop(1.0, '#3D464D');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const sunGrad = ctx.createRadialGradient(w * 0.25, h * 0.24, 4, w * 0.25, h * 0.24, 62);
  sunGrad.addColorStop(0, 'rgba(255, 252, 236, 1.0)');
  sunGrad.addColorStop(0.35, 'rgba(255, 248, 224, 0.55)');
  sunGrad.addColorStop(1, 'rgba(255, 248, 224, 0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.fillRect(w * 0.08, h * 0.14, w * 0.34, 16);
  ctx.fillRect(w * 0.56, h * 0.18, w * 0.32, 14);

  const equirectTex = new THREE.CanvasTexture(c);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  equirectTex.colorSpace = THREE.SRGBColorSpace;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromEquirectangular(equirectTex);
  equirectTex.dispose();
  pmrem.dispose();
  return envRT;
}

export class RaceRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private envRT: THREE.WebGLRenderTarget;

  private world: World3DHandle | null = null;
  private carRigs = new Map<string, Ev3CarRig>();

  // 3D Skid ribbon mesh (pooled vertex buffer)
  private skidPositions = new Float32Array(MAX_SKIDS * 6 * 3);
  private skidColors = new Float32Array(MAX_SKIDS * 6 * 3);
  private skidGeo: THREE.BufferGeometry;
  private skidMesh: THREE.Mesh;

  // 3D Particles (InstancedMesh)
  private particleMesh: THREE.InstancedMesh;
  private dummyObj = new THREE.Object3D();
  private tempColor = new THREE.Color();

  // Camera state (defaults to semi-rear view; optional ?cam=bird|chase|high)
  private cameraMode: CameraMode = 'bird';
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camAngle = 0;
  private currentFov = 44;
  private initializedCam = false;

  constructor(webglCanvas: HTMLCanvasElement) {
    const urlCam = new URLSearchParams(window.location.search).get('cam');
    if (urlCam === 'bird' || urlCam === 'chase' || urlCam === 'high') {
      this.cameraMode = urlCam;
    }

    this.renderer = new THREE.WebGLRenderer({
      canvas: webglCanvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.LinearToneMapping;
    this.renderer.toneMappingExposure = 1.0;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#BEE0F6');
    this.scene.fog = new THREE.Fog('#E3EFF7', 180, 560);

    this.envRT = createAutomotiveEnvMap(this.renderer);
    this.scene.environment = this.envRT.texture;

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.5, 1300);

    const hemi = new THREE.HemisphereLight('#F6FAFF', '#8FA4BC', 0.9);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#FFFDF6', 1.22);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 230;
    const shadowSpan = 72;
    this.sunLight.shadow.camera.left = -shadowSpan;
    this.sunLight.shadow.camera.right = shadowSpan;
    this.sunLight.shadow.camera.top = shadowSpan;
    this.sunLight.shadow.camera.bottom = -shadowSpan;
    this.sunLight.shadow.bias = -0.0004;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Pooled 3D skidmarks mesh
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));
    this.skidGeo.setAttribute('color', new THREE.BufferAttribute(this.skidColors, 3));
    this.skidGeo.setDrawRange(0, 0);
    const skidMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.skidMesh = new THREE.Mesh(this.skidGeo, skidMat);
    this.skidMesh.frustumCulled = false;
    this.scene.add(this.skidMesh);

    // Pooled 3D sparks / EV boost particles
    const pGeo = new THREE.OctahedronGeometry(0.28, 0);
    const pMat = new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public cycleCameraMode(): CameraMode {
    const order: CameraMode[] = ['bird', 'chase', 'high'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    return this.cameraMode;
  }

  public resize(width: number, height: number): void {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    this.renderer.setSize(safeW, safeH, false);
    this.camera.aspect = safeW / safeH;
    this.camera.updateProjectionMatrix();
  }

  public loadTrack(track: CompiledTrack): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }
    this.world = buildWorld3D(track);
    this.scene.add(this.world.group);
  }

  public syncCars(cars: RaceCar[]): void {
    for (const rig of this.carRigs.values()) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.carRigs.clear();

    for (const car of cars) {
      const rig = createEv3CarRig(car);
      this.scene.add(rig.root);
      this.carRigs.set(car.id, rig);
    }
  }

  public resetCamera(player: RaceCar): void {
    this.camAngle = player.angle;
    const preset = CAMERA_PRESETS[this.cameraMode];
    const fx = Math.cos(player.angle);
    const fz = Math.sin(player.angle);
    const px = player.x * WORLD_SCALE;
    const pz = player.y * WORLD_SCALE;
    const py = player.surfaceY;

    this.camPos.set(px - fx * preset.back, py + preset.height, pz - fz * preset.back);
    this.camLook.set(px + fx * preset.lookAhead, py + preset.lookHeight, pz + fz * preset.lookAhead);
    this.currentFov = preset.fov;
    this.camera.fov = preset.fov;
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.updateProjectionMatrix();
    this.initializedCam = true;
  }

  public render(
    hudCtx: CanvasRenderingContext2D,
    width: number,
    height: number,
    track: CompiledTrack,
    cars: RaceCar[],
    player: RaceCar,
    skidMarks: SkidMark[],
    particles: SparkParticle[],
    toasts: ToastCallout[],
    timeSec: number,
    dt: number,
    countdownState: number,
    upcomingTurn: { direction: -1 | 0 | 1; severity: number },
    isMenu: boolean
  ): void {
    if (this.world) {
      this.world.update(timeSec, countdownState);
    }

    this.updateCamera(player, dt, timeSec, isMenu);

    for (const car of cars) {
      const rig = this.carRigs.get(car.id);
      if (rig) {
        syncEv3CarRig(rig, car, timeSec, this.camera, false);
        if (rig.tagSprite) {
          rig.tagSprite.visible = !isMenu;
        }
      }
    }

    this.updateSkidMesh(skidMarks);
    this.updateParticleMesh(particles);

    const px = player.x * WORLD_SCALE;
    const pz = player.y * WORLD_SCALE;
    const py = player.surfaceY;
    this.sunLight.position.set(px + 42, py + 76, pz - 32);
    this.sunLight.target.position.set(px, py, pz);
    this.sunLight.target.updateMatrixWorld();

    this.renderer.render(this.scene, this.camera);

    hudCtx.clearRect(0, 0, width, height);
    if (!isMenu) {
      if (player.boostTimer > 0) {
        this.drawBoostSpeedLines(hudCtx, width, height, timeSec, Math.min(1, player.boostTimer * 1.35));
      }
      if (upcomingTurn.direction !== 0 && player.speedKmh > 62) {
        this.drawCornerAlert(hudCtx, width, upcomingTurn.direction, upcomingTurn.severity, timeSec);
      }
      this.drawToasts(hudCtx, width, height, toasts);
      this.drawMinimap(hudCtx, width, height, track, cars);
    }
  }

  private updateCamera(player: RaceCar, dt: number, timeSec: number, isMenu: boolean): void {
    const preset = CAMERA_PRESETS[this.cameraMode];
    const px = player.x * WORLD_SCALE;
    const pz = player.y * WORLD_SCALE;
    const py = player.surfaceY;

    if (!this.initializedCam) {
      this.resetCamera(player);
      return;
    }

    const boosting = player.boostTimer > 0;
    const speedNorm = Math.min(1.25, player.speedKmh / 120);

    const angleDiff = normalizeAngle(player.angle - this.camAngle);
    const followRate = isMenu ? 3.5 : preset.angleFollow;
    this.camAngle = normalizeAngle(this.camAngle + angleDiff * Math.min(1, dt * followRate));

    const fx = Math.cos(this.camAngle);
    const fz = Math.sin(this.camAngle);

    const dynamicBack = preset.back + speedNorm * 1.4 + (boosting ? 2.2 : 0) + (isMenu ? 4.5 : 0);
    const dynamicHeight = preset.height + speedNorm * 0.7 + (boosting ? 0.5 : 0) + (isMenu ? 2.5 : 0);
    const bumpShake =
      player.bumpTimer > 0 ? Math.sin(timeSec * 52) * (player.bumpTimer / 0.3) * 0.32 : 0;

    const menuOrbitSide = isMenu ? Math.sin(timeSec * 0.35) * 4.5 : 0;
    const rx = -fz;
    const rz = fx;

    const targetPosX = px - fx * dynamicBack + rx * menuOrbitSide;
    const targetPosY = py + dynamicHeight + bumpShake;
    const targetPosZ = pz - fz * dynamicBack + rz * menuOrbitSide;

    const lookAheadDist = preset.lookAhead + speedNorm * 2.2 + (boosting ? 2.0 : 0);
    const targetLookX = px + fx * lookAheadDist;
    const targetLookY = py + preset.lookHeight;
    const targetLookZ = pz + fz * lookAheadDist;

    const posLerp = Math.min(1, dt * 11.5);
    const lookLerp = Math.min(1, dt * 14.0);
    this.camPos.x += (targetPosX - this.camPos.x) * posLerp;
    this.camPos.y += (targetPosY - this.camPos.y) * posLerp;
    this.camPos.z += (targetPosZ - this.camPos.z) * posLerp;

    this.camLook.x += (targetLookX - this.camLook.x) * lookLerp;
    this.camLook.y += (targetLookY - this.camLook.y) * lookLerp;
    this.camLook.z += (targetLookZ - this.camLook.z) * lookLerp;

    const targetFov = preset.fov + speedNorm * 3.0 + (boosting ? 6.5 : 0);
    this.currentFov += (targetFov - this.currentFov) * Math.min(1, dt * 6.5);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.05) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  private updateSkidMesh(skidMarks: SkidMark[]): void {
    const count = Math.min(skidMarks.length, MAX_SKIDS);
    if (count === 0) {
      this.skidGeo.setDrawRange(0, 0);
      return;
    }

    const startOffset = skidMarks.length - count;
    const halfW = 0.21;
    let vIdx = 0;

    for (let i = 0; i < count; i++) {
      const s = skidMarks[startOffset + i];
      const y = s.elev + 0.026;
      const x1 = s.x1 * WORLD_SCALE;
      const z1 = s.y1 * WORLD_SCALE;
      const x2 = s.x2 * WORLD_SCALE;
      const z2 = s.y2 * WORLD_SCALE;

      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz) || 1;
      const nx = (-dz / len) * halfW;
      const nz = (dx / len) * halfW;

      const r = s.isElectric ? 0.0 : 0.1;
      const g = s.isElectric ? 0.88 : 0.12;
      const b = s.isElectric ? 0.85 : 0.14;

      const ax = x1 - nx,
        az = z1 - nz;
      const bx = x1 + nx,
        bz = z1 + nz;
      const cx = x2 - nx,
        cz = z2 - nz;
      const ddx = x2 + nx,
        ddz = z2 + nz;

      const pts = [
        ax,
        y,
        az,
        bx,
        y,
        bz,
        cx,
        y,
        cz,
        bx,
        y,
        bz,
        ddx,
        y,
        ddz,
        cx,
        y,
        cz
      ];
      for (let k = 0; k < 6; k++) {
        this.skidPositions[vIdx] = pts[k * 3];
        this.skidPositions[vIdx + 1] = pts[k * 3 + 1];
        this.skidPositions[vIdx + 2] = pts[k * 3 + 2];
        this.skidColors[vIdx] = r;
        this.skidColors[vIdx + 1] = g;
        this.skidColors[vIdx + 2] = b;
        vIdx += 3;
      }
    }

    this.skidGeo.setDrawRange(0, count * 6);
    (this.skidGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.skidGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateParticleMesh(particles: SparkParticle[]): void {
    const count = Math.min(particles.length, MAX_PARTICLES);
    this.particleMesh.count = count;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const p = particles[i];
      const lifeRatio = Math.max(0, p.life / p.maxLife);
      const scale = p.size * 0.22 * (0.35 + 0.65 * lifeRatio);

      this.dummyObj.position.set(p.x * WORLD_SCALE, p.z * WORLD_SCALE, p.y * WORLD_SCALE);
      this.dummyObj.rotation.set(lifeRatio * 5, lifeRatio * 7, 0);
      this.dummyObj.scale.setScalar(scale);
      this.dummyObj.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummyObj.matrix);

      this.tempColor.set(p.color);
      this.particleMesh.setColorAt(i, this.tempColor);
    }

    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private drawBoostSpeedLines(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    timeSec: number,
    intensity: number
  ): void {
    ctx.save();
    const cx = width * 0.5;
    const cy = height * 0.48;
    const maxR = Math.hypot(cx, cy);
    ctx.strokeStyle = `rgba(56, 189, 248, ${0.26 * intensity})`;
    ctx.lineWidth = 2.4;
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2 + Math.sin(timeSec * 3.2 + i) * 0.035;
      const r0 = maxR * (0.6 + ((timeSec * 2.4 + i * 0.17) % 0.28));
      const r1 = maxR * 1.06;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
      ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawCornerAlert(
    ctx: CanvasRenderingContext2D,
    width: number,
    direction: -1 | 1,
    severity: number,
    timeSec: number
  ): void {
    const pulse = 0.68 + 0.32 * Math.sin(timeSec * 12);
    const label = direction > 0 ? '우측 커브 ▶' : '◀ 좌측 커브';
    ctx.save();
    ctx.globalAlpha = Math.min(0.92, (0.48 + severity * 0.45) * pulse);
    const w = 132;
    const h = 34;
    const x = width * 0.5 - w * 0.5;
    const y = 78;
    ctx.fillStyle = 'rgba(20, 27, 33, 0.84)';
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FACC15';
    ctx.font = '800 13px "Noto Sans KR", "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, width * 0.5, y + h * 0.5 + 0.5);
    ctx.restore();
  }

  private drawToasts(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    toasts: ToastCallout[]
  ): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    toasts.forEach((t, idx) => {
      const progress = 1 - t.life / t.maxLife;
      const alpha = t.life < 0.25 ? t.life / 0.25 : 1;
      const y = height * 0.24 - progress * 26 - idx * 34;
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = '800 22px "Outfit", "Noto Sans KR", sans-serif';
      ctx.fillStyle = 'rgba(15, 22, 28, 0.78)';
      ctx.fillText(t.text, width * 0.5 + 1.5, y + 2.5);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, width * 0.5, y);
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    track: CompiledTrack,
    cars: RaceCar[]
  ): void {
    const mapSize = width < 640 ? 126 : 168;
    const pad = 16;
    const x0 = width - mapSize - pad;
    const y0 = height - mapSize - pad;

    ctx.save();
    ctx.fillStyle = 'rgba(20, 27, 33, 0.84)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x0, y0, mapSize, mapSize, 14);
    ctx.fill();
    ctx.stroke();

    const { minX, maxX, minY, maxY } = track.bounds;
    const scale = (mapSize - 26) / Math.max(maxX - minX, maxY - minY);
    const offsetX = x0 + mapSize * 0.5 - (minX + maxX) * 0.5 * scale;
    const offsetY = y0 + mapSize * 0.5 - (minY + maxY) * 0.5 * scale;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.samples.forEach((s, i) => {
      const mx = s.x * scale + offsetX;
      const my = s.y * scale + offsetY;
      if (i === 0) ctx.moveTo(mx, my);
      else ctx.lineTo(mx, my);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(232, 236, 240, 0.54)';
    ctx.lineWidth = 4.6;
    ctx.stroke();

    // Highlight Suzuka overpass bridge cleanly on top of the underpass in minimap
    if (track.def.overpass) {
      const n = track.samples.length;
      const i0 = Math.floor(track.def.overpass.startT * n);
      const i1 = Math.ceil(track.def.overpass.endT * n);
      ctx.beginPath();
      for (let i = i0; i <= i1; i++) {
        const s = track.samples[i % n];
        const mx = s.x * scale + offsetX;
        const my = s.y * scale + offsetY;
        if (i === i0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      }
      ctx.strokeStyle = 'rgba(15, 22, 28, 0.92)';
      ctx.lineWidth = 7.4;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
      ctx.lineWidth = 4.6;
      ctx.stroke();
    }

    const st = track.samples[0];
    ctx.fillStyle = '#F2C14E';
    ctx.beginPath();
    ctx.arc(st.x * scale + offsetX, st.y * scale + offsetY, 3.6, 0, Math.PI * 2);
    ctx.fill();

    for (const c of cars) {
      if (c.isPlayer) continue;
      const mx = c.x * scale + offsetX;
      const my = c.y * scale + offsetY;
      ctx.fillStyle = c.color.swatchHex;
      ctx.strokeStyle = '#0E1419';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const player = cars.find((c) => c.isPlayer);
    if (player) {
      const px = player.x * scale + offsetX;
      const py = player.y * scale + offsetY;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(player.angle);
      ctx.fillStyle = '#00E5D4';
      ctx.strokeStyle = '#0B1218';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(7.5, 0);
      ctx.lineTo(-5.2, -4.8);
      ctx.lineTo(-2.8, 0);
      ctx.lineTo(-5.2, 4.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  public dispose(): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
    }
    for (const rig of this.carRigs.values()) {
      rig.dispose();
    }
    this.envRT.dispose();
    this.skidGeo.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    this.particleMesh.geometry.dispose();
    (this.particleMesh.material as THREE.Material).dispose();
    this.renderer.dispose();
  }
}
