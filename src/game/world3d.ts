import * as THREE from 'three';
import { WORLD_SCALE } from './carMesh3d';
import { CompiledTrack } from './tracks';

export interface World3DHandle {
  group: THREE.Group;
  update: (timeSec: number, countdownState: number) => void; // countdownState: 0=off, 3/2/1=red lights, -1=green
  dispose: () => void;
}

function createF1RoadTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // High-grip F1 circuit asphalt base
  ctx.fillStyle = '#363C44';
  ctx.fillRect(0, 0, w, h);

  // Fine motorsport asphalt aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.038)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle rubbered-in F1 racing groove
  const groove = ctx.createLinearGradient(0, 0, w, 0);
  groove.addColorStop(0.0, 'rgba(20, 24, 30, 0.0)');
  groove.addColorStop(0.28, 'rgba(20, 24, 30, 0.16)');
  groove.addColorStop(0.5, 'rgba(20, 24, 30, 0.22)');
  groove.addColorStop(0.72, 'rgba(20, 24, 30, 0.16)');
  groove.addColorStop(1.0, 'rgba(20, 24, 30, 0.0)');
  ctx.fillStyle = groove;
  ctx.fillRect(0, 0, w, h);

  // Crisp FIA solid white track-limit lines (left & right edges)
  ctx.fillStyle = 'rgba(246, 249, 252, 0.92)';
  ctx.fillRect(14, 0, 12, h);
  ctx.fillRect(w - 26, 0, 12, h);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createRunoffTexture(baseHex: string): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  // Fine F1 gravel trap / tarmac runoff grain
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(72,64,52,0.09)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createGroundTexture(groundHex: string): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = groundHex;
  ctx.fillRect(0, 0, size, size);

  // Clean alternating circuit lawn mowing stripes
  const stripeCount = 8;
  const stripeW = size / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(255, 255, 245, 0.055)';
      ctx.fillRect(i * stripeW, 0, stripeW, size);
    } else {
      ctx.fillStyle = 'rgba(42, 78, 44, 0.055)';
      ctx.fillRect(i * stripeW, 0, stripeW, size);
    }
  }

  // Subtle organic turf variation
  for (let i = 0; i < 40; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 24 + Math.random() * 58;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(84, 128, 76, 0.05)' : 'rgba(255, 255, 242, 0.045)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(64, 64);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCurbTexture(primary: string, secondary: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = primary;
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = secondary;
  ctx.fillRect(0, 128, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChargePadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = 'rgba(0, 178, 165, 0.34)';
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = '#00F0DC';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 240, 240);

  ctx.strokeStyle = '#E0FFFC';
  ctx.lineWidth = 16;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 3; i++) {
    const cy = 62 + i * 74;
    ctx.beginPath();
    ctx.moveTo(56, cy + 28);
    ctx.lineTo(128, cy - 22);
    ctx.lineTo(200, cy + 28);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 576;
  const ctx = c.getContext('2d')!;
  const cols = 4;
  const rows = 18;
  const cw = c.width / cols;
  const ch = c.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#F8FAFC' : '#182026';
      ctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSignTexture(
  title: string,
  bgHex: string,
  fgHex = '#FFFFFF',
  subtitle?: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 140;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.roundRect(4, 4, 504, 132, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = fgHex;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (subtitle) {
    ctx.font = '800 40px "Outfit", "Noto Sans KR", sans-serif';
    ctx.fillText(title, 256, 52);
    ctx.font = '700 24px "Noto Sans KR", sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    ctx.fillText(subtitle, 256, 102);
  } else {
    ctx.font = '800 48px "Noto Sans KR", "Outfit", sans-serif';
    ctx.fillText(title, 256, 72);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture(dirRight: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1E293B';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#FACC15';
  ctx.lineWidth = 18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (dirRight) {
    ctx.moveTo(42, 24);
    ctx.lineTo(88, 64);
    ctx.lineTo(42, 104);
  } else {
    ctx.moveTo(86, 24);
    ctx.lineTo(40, 64);
    ctx.lineTo(86, 104);
  }
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Clamps inner-corner lateral offsets on ultra-tight F1 hairpins (e.g. Suzuka Hairpin)
 * so wide runoff/curb ribbons never fold over themselves.
 */
function clampRibbonOffset(offsetM: number, curvatureNorm: number, minKeepM = 0): number {
  const kappaM = curvatureNorm / (16 * WORLD_SCALE); // signed curvature in 1/meters
  // Inside of corner when offsetM and kappaM share the same sign
  if (offsetM * kappaM <= 0) return offsetM;
  const absK = Math.abs(kappaM);
  if (absK < 1e-4) return offsetM;
  const safeMax = Math.max(minKeepM, 0.82 / absK);
  if (Math.abs(offsetM) <= safeMax) return offsetM;
  return Math.sign(offsetM) * safeMax;
}

/**
 * Builds an elevation-aware 3D ribbon following the track spline between lateral offsets [offsetA, offsetB] (meters).
 * Optional segmentPredicate allows skipping ground runoff on elevated overpass bridge spans.
 */
function buildSplineRibbonGeometry(
  track: CompiledTrack,
  offsetA: number,
  offsetB: number,
  yOffsetMeters: number,
  vRepeatPerMeter: number,
  options?: {
    clampInner?: boolean;
    minKeepM?: number;
    faceDown?: boolean;
    segmentPredicate?: (elevA: number, elevB: number) => boolean;
  }
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const clampInner = options?.clampInner ?? false;
  const minKeepM = options?.minKeepM ?? 0;
  const faceDown = options?.faceDown ?? false;
  const pred = options?.segmentPredicate;

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const distM = i === n ? track.totalLength * WORLD_SCALE : s.dist * WORLD_SCALE;
    const v = distM * vRepeatPerMeter;

    const effA = clampInner ? clampRibbonOffset(offsetA, s.curvature, minKeepM) : offsetA;
    const effB = clampInner ? clampRibbonOffset(offsetB, s.curvature, minKeepM) : offsetB;

    const ax = (s.x + s.nx * (effA / WORLD_SCALE)) * WORLD_SCALE;
    const az = (s.y + s.ny * (effA / WORLD_SCALE)) * WORLD_SCALE;
    const bx = (s.x + s.nx * (effB / WORLD_SCALE)) * WORLD_SCALE;
    const bz = (s.y + s.ny * (effB / WORLD_SCALE)) * WORLD_SCALE;
    const y = s.elevation + yOffsetMeters;

    positions.push(ax, y, az);
    uvs.push(0, v);

    positions.push(bx, y, bz);
    uvs.push(1, v);
  }

  for (let i = 0; i < n; i++) {
    if (pred) {
      const e0 = samples[i].elevation;
      const e1 = samples[(i + 1) % n].elevation;
      if (!pred(e0, e1)) continue;
    }
    const row = i * 2;
    const nextRow = (i + 1) * 2;
    if (faceDown) {
      indices.push(row, nextRow, row + 1);
      indices.push(row + 1, nextRow, nextRow + 1);
    } else {
      indices.push(row, row + 1, nextRow);
      indices.push(row + 1, nextRow + 1, nextRow);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an elevation-aware vertical wall along a lateral offset from yBottom to yTop (relative to sample elevation).
 */
function buildElevatedWallGeometry(
  track: CompiledTrack,
  offsetM: number,
  yBottomOffset: number,
  yTopOffset: number,
  faceInward: boolean,
  segmentPredicate?: (elevA: number, elevB: number) => boolean
): THREE.BufferGeometry {
  const samples = track.samples;
  const n = samples.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= n; i++) {
    const s = samples[i % n];
    const distM = i === n ? track.totalLength * WORLD_SCALE : s.dist * WORLD_SCALE;
    const px = (s.x + s.nx * (offsetM / WORLD_SCALE)) * WORLD_SCALE;
    const pz = (s.y + s.ny * (offsetM / WORLD_SCALE)) * WORLD_SCALE;

    positions.push(px, s.elevation + yBottomOffset, pz);
    uvs.push(0, distM * 0.25);
    positions.push(px, s.elevation + yTopOffset, pz);
    uvs.push(1, distM * 0.25);
  }

  for (let i = 0; i < n; i++) {
    if (segmentPredicate) {
      const e0 = samples[i].elevation;
      const e1 = samples[(i + 1) % n].elevation;
      if (!segmentPredicate(e0, e1)) continue;
    }
    const a = i * 2;
    const b = a + 1;
    const c = (i + 1) * 2;
    const d = c + 1;
    if (faceInward) {
      indices.push(a, c, b);
      indices.push(b, c, d);
    } else {
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildWorld3D(track: CompiledTrack): World3DHandle {
  const group = new THREE.Group();
  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedTexs: THREE.Texture[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };
  const regTex = <T extends THREE.Texture>(t: T): T => {
    ownedTexs.push(t);
    return t;
  };

  // --- 1. CLEAN SKY DOME + SOFT FLOATING CLOUDS (No buildings or skyline clutter) ---
  const skyGeo = regGeo(new THREE.SphereGeometry(1100, 28, 16));
  const skyMat = regMat(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#5CA9E6') },
        midColor: { value: new THREE.Color('#A8D6F5') },
        horizonColor: { value: new THREE.Color('#EAF3F8') }
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 horizonColor;
        varying vec3 vWorldPos;
        void main() {
          float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
          vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
          col = mix(col, topColor, smoothstep(0.24, 0.85, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    })
  );
  group.add(new THREE.Mesh(skyGeo, skyMat));

  const cloudGroup = new THREE.Group();
  const cloudMat = regMat(
    new THREE.MeshBasicMaterial({
      color: '#FFFFFF',
      transparent: true,
      opacity: 0.72
    })
  );
  const cloudSphereGeo = regGeo(new THREE.SphereGeometry(1, 10, 8));
  for (let i = 0; i < 18; i++) {
    const cluster = new THREE.Group();
    const ang = (i / 18) * Math.PI * 2 + 0.15;
    const radius = 280 + (i % 3) * 85;
    cluster.position.set(Math.cos(ang) * radius, 88 + (i % 4) * 14, Math.sin(ang) * radius);
    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(cloudSphereGeo, cloudMat);
      puff.position.set((p - 1) * 10.5, p === 1 ? 2.2 : 0, (p % 2) * 3.2);
      puff.scale.set(13.5 - p * 1.4, 5.2, 8.2);
      cluster.add(puff);
    }
    cloudGroup.add(cluster);
  }
  group.add(cloudGroup);

  // --- 2. EXPANSIVE MOWED F1 CIRCUIT GRASS GROUND PLANE ---
  const groundTex = regTex(createGroundTexture(track.def.groundColor));
  const groundMesh = new THREE.Mesh(
    regGeo(new THREE.PlaneGeometry(2400, 2400)),
    regMat(new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0.0 }))
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.04;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // --- 3. F1 RACING ASPHALT, RED/WHITE APEX KERBS & CLEAN RUNOFF APRON ---
  const roadW = track.def.roadWidth * WORLD_SCALE;
  const halfRoad = roadW * 0.5;
  const curbW = 1.05;
  const runoffOuter = halfRoad + curbW + 3.6;

  // F1 Racing Asphalt
  const roadTex = regTex(createF1RoadTexture());
  const roadGeo = regGeo(
    buildSplineRibbonGeometry(track, -halfRoad, halfRoad, 0.025, 0.07)
  );
  const roadMesh = new THREE.Mesh(
    roadGeo,
    regMat(new THREE.MeshStandardMaterial({ map: roadTex, roughness: 0.84, metalness: 0.04 }))
  );
  roadMesh.receiveShadow = true;
  group.add(roadMesh);

  // Authentic F1 Red & White Apex Kerbs (low flat racing profile)
  const curbTex = regTex(createCurbTexture('#D92D20', '#F8FAFC'));
  const curbMat = regMat(new THREE.MeshStandardMaterial({ map: curbTex, roughness: 0.8 }));

  const leftCurbTop = new THREE.Mesh(
    regGeo(
      buildSplineRibbonGeometry(track, -halfRoad - curbW, -halfRoad, 0.065, 0.24, {
        clampInner: true,
        minKeepM: halfRoad + 0.15
      })
    ),
    curbMat
  );
  leftCurbTop.receiveShadow = true;
  group.add(leftCurbTop);

  const rightCurbTop = new THREE.Mesh(
    regGeo(
      buildSplineRibbonGeometry(track, halfRoad, halfRoad + curbW, 0.065, 0.24, {
        clampInner: true,
        minKeepM: halfRoad + 0.15
      })
    ),
    curbMat
  );
  rightCurbTop.receiveShadow = true;
  group.add(rightCurbTop);

  // Clean gravel / tarmac runoff shoulder on ground-level track sections only (skip elevated bridge!)
  const isGroundSegment = (e0: number, e1: number): boolean => Math.max(e0, e1) < 0.22;
  const runoffTex = regTex(createRunoffTexture(track.def.sidewalkColor));
  const runoffMat = regMat(
    new THREE.MeshStandardMaterial({ map: runoffTex, roughness: 0.94, metalness: 0.0 })
  );

  const leftRunoff = new THREE.Mesh(
    regGeo(
      buildSplineRibbonGeometry(track, -runoffOuter, -halfRoad - curbW, 0.005, 0.18, {
        clampInner: true,
        minKeepM: halfRoad + curbW + 0.1,
        segmentPredicate: isGroundSegment
      })
    ),
    runoffMat
  );
  leftRunoff.receiveShadow = true;
  group.add(leftRunoff);

  const rightRunoff = new THREE.Mesh(
    regGeo(
      buildSplineRibbonGeometry(track, halfRoad + curbW, runoffOuter, 0.005, 0.18, {
        clampInner: true,
        minKeepM: halfRoad + curbW + 0.1,
        segmentPredicate: isGroundSegment
      })
    ),
    runoffMat
  );
  rightRunoff.receiveShadow = true;
  group.add(rightRunoff);

  // --- 3B. SUZUKA FIGURE-8 OVERPASS BRIDGE DECK, PARAPET WALLS & SUPPORT PIERS ---
  if (track.def.overpass) {
    const isBridgeSegment = (e0: number, e1: number): boolean => Math.max(e0, e1) > 0.18;
    const bridgeConcreteMat = regMat(
      new THREE.MeshStandardMaterial({ color: '#CBD5E1', roughness: 0.82, metalness: 0.05 })
    );
    const bridgeUndersideMat = regMat(
      new THREE.MeshStandardMaterial({ color: '#64748B', roughness: 0.9, metalness: 0.05 })
    );
    const bridgeEdge = halfRoad + curbW + 0.35;

    // Bridge slab underside
    group.add(
      new THREE.Mesh(
        regGeo(
          buildSplineRibbonGeometry(track, -bridgeEdge, bridgeEdge, -0.65, 0.1, {
            faceDown: true,
            segmentPredicate: isBridgeSegment
          })
        ),
        bridgeUndersideMat
      )
    );

    // Bridge side girders & low white F1 safety parapets (left & right)
    for (const side of [-1, 1]) {
      const innerEdge = side * (halfRoad + curbW);
      const outerEdge = side * bridgeEdge;
      // Inner parapet face
      group.add(
        new THREE.Mesh(
          regGeo(buildElevatedWallGeometry(track, innerEdge, 0.02, 0.85, side > 0, isBridgeSegment)),
          bridgeConcreteMat
        )
      );
      // Outer fascia & girder face
      group.add(
        new THREE.Mesh(
          regGeo(buildElevatedWallGeometry(track, outerEdge, -0.65, 0.85, side < 0, isBridgeSegment)),
          bridgeConcreteMat
        )
      );
      // Parapet top cap
      group.add(
        new THREE.Mesh(
          regGeo(
            buildSplineRibbonGeometry(
              track,
              Math.min(innerEdge, outerEdge),
              Math.max(innerEdge, outerEdge),
              0.85,
              0.1,
              { segmentPredicate: isBridgeSegment }
            )
          ),
          bridgeConcreteMat
        )
      );
    }

    // Concrete bridge piers flanking the underpass span cleanly outside the lower track
    const pierMat = regMat(
      new THREE.MeshStandardMaterial({ color: '#94A3B8', roughness: 0.85, metalness: 0.06 })
    );
    const op = track.def.overpass;
    const pierTs = [op.peakStartT + 0.002, op.peakEndT - 0.002];
    for (const pt of pierTs) {
      const idx = Math.floor(pt * track.samples.length) % track.samples.length;
      const s = track.samples[idx];
      const ang = Math.atan2(s.ty, s.tx);
      const pierH = Math.max(1.0, s.elevation - 0.55);
      for (const side of [-1, 1]) {
        const px = (s.x + s.nx * (side * (halfRoad * 0.72) / WORLD_SCALE)) * WORLD_SCALE;
        const pz = (s.y + s.ny * (side * (halfRoad * 0.72) / WORLD_SCALE)) * WORLD_SCALE;
        const pier = new THREE.Mesh(regGeo(new THREE.BoxGeometry(1.3, pierH, 1.3)), pierMat);
        pier.position.set(px, pierH * 0.5, pz);
        pier.rotation.y = -ang;
        pier.castShadow = true;
        pier.receiveShadow = true;
        group.add(pier);
      }
    }
  }

  // --- 4. MINIMAL F1 START / FINISH LINE, GRID BOXES & STARTING LIGHTS GANTRY ---
  const st = track.samples[0];
  const stAng = Math.atan2(st.ty, st.tx);
  const gantryGroup = new THREE.Group();
  gantryGroup.position.set(st.x * WORLD_SCALE, st.elevation, st.y * WORLD_SCALE);
  gantryGroup.rotation.y = -stAng;

  // Checkered Start/Finish Strip on Asphalt
  const checkerTex = regTex(createCheckerTexture());
  const checkerMesh = new THREE.Mesh(
    regGeo(new THREE.PlaneGeometry(3.0, roadW - 0.8)),
    regMat(new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.78 }))
  );
  checkerMesh.rotation.x = -Math.PI / 2;
  checkerMesh.position.y = 0.04;
  checkerMesh.receiveShadow = true;
  gantryGroup.add(checkerMesh);

  // Subtle F1 Starting Grid Markings behind Start/Finish
  const gridLineMat = regMat(
    new THREE.MeshBasicMaterial({ color: '#F1F5F9', transparent: true, opacity: 0.72 })
  );
  const sampleCount = track.samples.length;
  for (let slot = 0; slot < 7; slot++) {
    const backSteps = 4 + Math.floor(slot / 2) * 3;
    const gi = (sampleCount - backSteps) % sampleCount;
    const gs = track.samples[gi];
    const gang = Math.atan2(gs.ty, gs.tx);
    const latSign = slot % 2 === 0 ? -1 : 1;
    const latOffset = slot === 6 ? 0 : latSign * (track.def.roadWidth * 0.22);
    const gx = (gs.x + gs.nx * latOffset) * WORLD_SCALE;
    const gz = (gs.y + gs.ny * latOffset) * WORLD_SCALE;

    const gridBracket = new THREE.Group();
    gridBracket.position.set(gx, gs.elevation + 0.036, gz);
    gridBracket.rotation.y = -gang;

    const frontBar = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(0.28, 2.3)), gridLineMat);
    frontBar.rotation.x = -Math.PI / 2;
    frontBar.position.x = 2.35;
    gridBracket.add(frontBar);

    for (const sSide of [-1, 1]) {
      const sideBar = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(1.4, 0.22)), gridLineMat);
      sideBar.rotation.x = -Math.PI / 2;
      sideBar.position.set(1.75, 0, sSide * 1.15);
      gridBracket.add(sideBar);
    }
    group.add(gridBracket);
  }

  // Sleek Minimal Overhead F1 Starting Lights Gantry
  const gantryPillarMat = regMat(
    new THREE.MeshStandardMaterial({ color: '#26313B', roughness: 0.4, metalness: 0.65 })
  );
  const evTealMat = regMat(
    new THREE.MeshStandardMaterial({
      color: '#00A896',
      emissive: new THREE.Color('#008F80'),
      emissiveIntensity: 0.45,
      roughness: 0.3
    })
  );
  const spanHalf = halfRoad + 1.5;
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.8, 7.6, 0.8)), gantryPillarMat);
    pillar.position.set(0, 3.8, side * spanHalf);
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  }

  const beam = new THREE.Mesh(
    regGeo(new THREE.BoxGeometry(1.1, 1.75, spanHalf * 2 + 1.0)),
    gantryPillarMat
  );
  beam.position.set(0, 7.6, 0);
  beam.castShadow = true;
  gantryGroup.add(beam);

  const bannerTex = regTex(createSignTexture('Smart Racing', '#162028', '#F8FAFC', track.def.nameKo));
  const bannerMat = regMat(new THREE.MeshBasicMaterial({ map: bannerTex }));
  for (const faceSign of [-1, 1]) {
    const banner = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(spanHalf * 1.4, 1.5)), bannerMat);
    banner.rotation.y = faceSign === -1 ? -Math.PI / 2 : Math.PI / 2;
    banner.position.set(faceSign * 0.57, 7.6, 0);
    gantryGroup.add(banner);
  }

  const lightMats: THREE.MeshStandardMaterial[] = [];
  for (let i = -1; i <= 1; i++) {
    const pod = new THREE.Mesh(regGeo(new THREE.BoxGeometry(0.42, 0.85, 0.85)), gantryPillarMat);
    pod.position.set(-0.62, 6.25, i * 1.65);
    gantryGroup.add(pod);

    const bulbMat = regMat(
      new THREE.MeshStandardMaterial({
        color: '#2A333D',
        emissive: new THREE.Color('#000000'),
        emissiveIntensity: 0
      })
    );
    lightMats.push(bulbMat);
    const bulb = new THREE.Mesh(regGeo(new THREE.CircleGeometry(0.3, 16)), bulbMat);
    bulb.rotation.y = -Math.PI / 2;
    bulb.position.set(-0.84, 6.25, i * 1.65);
    gantryGroup.add(bulb);
  }
  group.add(gantryGroup);

  // --- 5. EV FAST-CHARGE PADS ON MAIN STRAIGHTS ---
  const chargePadTex = regTex(createChargePadTexture());
  const chargePadMat = regMat(
    new THREE.MeshBasicMaterial({
      map: chargePadTex,
      transparent: true,
      opacity: 0.9,
      depthWrite: false
    })
  );

  for (const feat of track.features) {
    if (feat.kind !== 'chargepad') continue;
    const s = track.samples[feat.sampleIndex];
    const ang = Math.atan2(s.ty, s.tx);
    const latOffset = (feat.laneOffset ?? 0) * (track.def.roadWidth * 0.5);
    const px = (s.x + s.nx * latOffset) * WORLD_SCALE;
    const pz = (s.y + s.ny * latOffset) * WORLD_SCALE;
    const padGroup = new THREE.Group();
    padGroup.position.set(px, s.elevation + 0.044, pz);
    padGroup.rotation.y = -ang;

    const padPlane = new THREE.Mesh(regGeo(new THREE.PlaneGeometry(4.2, 6.6)), chargePadMat);
    padPlane.rotation.order = 'XYZ';
    padPlane.rotation.z = -Math.PI / 2;
    padPlane.rotation.x = -Math.PI / 2;
    padGroup.add(padPlane);

    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(regGeo(new THREE.BoxGeometry(6.6, 0.07, 0.14)), evTealMat);
      rail.position.set(0, 0.035, side * 2.15);
      padGroup.add(rail);
    }
    group.add(padGroup);
  }

  // --- 6. SUBTLE OUTER CORNER CHEVRON BOARDS AT HEAVY F1 BRAKING ZONES ---
  const chevLeftTex = regTex(createChevronTexture(false));
  const chevRightTex = regTex(createChevronTexture(true));
  const chevLeftMat = regMat(new THREE.MeshBasicMaterial({ map: chevLeftTex }));
  const chevRightMat = regMat(new THREE.MeshBasicMaterial({ map: chevRightTex }));
  const poleMat = regMat(new THREE.MeshStandardMaterial({ color: '#4B5563', roughness: 0.45, metalness: 0.6 }));

  for (let i = 0; i < sampleCount; i += 6) {
    const s = track.samples[i];
    // Skip bridge ramp/overpass zone
    if (s.elevation > 0.1) continue;
    const absC = Math.abs(s.curvature);
    if (absC > 0.068) {
      const ang = Math.atan2(s.ty, s.tx);
      const turnRight = s.curvature > 0;
      const outSide = turnRight ? -1 : 1;
      const cx = (s.x + s.nx * (outSide * (halfRoad + curbW + 1.4) / WORLD_SCALE)) * WORLD_SCALE;
      const cz = (s.y + s.ny * (outSide * (halfRoad + curbW + 1.4) / WORLD_SCALE)) * WORLD_SCALE;

      const boardGroup = new THREE.Group();
      boardGroup.position.set(cx, 0, cz);
      boardGroup.rotation.y = -ang + (turnRight ? -0.35 : 0.35);

      const post = new THREE.Mesh(regGeo(new THREE.CylinderGeometry(0.07, 0.07, 1.5, 6)), poleMat);
      post.position.y = 0.75;
      boardGroup.add(post);

      const sign = new THREE.Mesh(
        regGeo(new THREE.BoxGeometry(0.12, 1.05, 1.25)),
        turnRight ? chevRightMat : chevLeftMat
      );
      sign.position.y = 1.65;
      sign.castShadow = true;
      boardGroup.add(sign);
      group.add(boardGroup);
    }
  }

  // --- UPDATE & DISPOSE ---
  const update = (timeSec: number, countdownState: number): void => {
    chargePadTex.offset.y = -(timeSec * 1.45) % 1;
    cloudGroup.rotation.y = timeSec * 0.0035;

    for (let i = 0; i < lightMats.length; i++) {
      const m = lightMats[i];
      if (countdownState === -1) {
        m.color.set('#22C55E');
        m.emissive.set('#22C55E');
        m.emissiveIntensity = 2.6;
      } else if (countdownState >= 1) {
        const litCount = 4 - countdownState;
        const isLit = i < litCount;
        m.color.set(isLit ? '#EF4444' : '#2A333D');
        m.emissive.set(isLit ? '#FF3B30' : '#000000');
        m.emissiveIntensity = isLit ? 2.5 : 0;
      } else {
        m.color.set('#2A333D');
        m.emissive.set('#000000');
        m.emissiveIntensity = 0;
      }
    }
  };

  const dispose = (): void => {
    ownedGeos.forEach((g) => g.dispose());
    ownedMats.forEach((m) => m.dispose());
    ownedTexs.forEach((t) => t.dispose());
  };

  return { group, update, dispose };
}
