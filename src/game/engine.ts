import { RacingAudio } from './audio';
import {
  computeAiInput,
  createRaceCar,
  DEFAULT_DIFFICULTY_ID,
  DEFAULT_LAPS,
  detectUpcomingTurn,
  DifficultyId,
  DifficultySpec,
  getDifficultyById,
  InputState,
  MAX_LAPS,
  MIN_LAPS,
  RaceCar,
  resolveCarCollisions,
  SkidMark,
  SparkParticle,
  stepCar
} from './car';
import { DEFAULT_COLOR_CODE, EV3_COLORS, Ev3ColorSpec, getColorByCode } from './colors';
import { CAMERA_MODE_LABELS, CameraMode, RaceRenderer, ToastCallout } from './renderer';
import { CompiledTrack, compileTrack, TRACK_DEFINITIONS, TrackDefinition } from './tracks';

export type GamePhase = 'menu' | 'countdown' | 'racing' | 'finished';

export interface HudSnapshot {
  phase: GamePhase;
  countdownText: string;
  cameraMode: CameraMode;
  cameraModeLabel: string;
  difficultyId: DifficultyId;
  difficultyNameKo: string;
  speedKmh: number;
  boostEnergy: number;
  boosting: boolean;
  drifting: boolean;
  lap: number;
  totalLaps: number;
  rank: number;
  totalCars: number;
  raceTimeMs: number;
  bestLapMs: number | null;
  recordBestMs: number | null;
  standings: {
    name: string;
    color: Ev3ColorSpec;
    isPlayer: boolean;
    rank: number;
    finishTimeMs: number;
    finished: boolean;
  }[];
}

export class SmartRacingEngine {
  private webglCanvas: HTMLCanvasElement;
  private hudCanvas: HTMLCanvasElement;
  private hudCtx: CanvasRenderingContext2D;
  private renderer: RaceRenderer;
  public audio = new RacingAudio();

  private selectedColor: Ev3ColorSpec = getColorByCode(DEFAULT_COLOR_CODE);
  private selectedTrackDef: TrackDefinition = TRACK_DEFINITIONS[0];
  private selectedDifficulty: DifficultySpec = getDifficultyById(DEFAULT_DIFFICULTY_ID);
  private selectedLaps = DEFAULT_LAPS;
  private track: CompiledTrack = compileTrack(TRACK_DEFINITIONS[0]);

  private phase: GamePhase = 'menu';
  private cars: RaceCar[] = [];
  private player!: RaceCar;
  private skidMarks: SkidMark[] = [];
  private particles: SparkParticle[] = [];
  private toasts: ToastCallout[] = [];

  private keys = new Set<string>();
  private touchInput: InputState = {
    throttle: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    boost: false
  };

  private rafId = 0;
  private lastTs = 0;
  private timeSec = 0;
  private countdownSec = 0;
  private lastCountdownInt = 4;
  private greenLightTimer = 0;
  private raceTimeMs = 0;

  private onHudUpdate: (snap: HudSnapshot) => void;
  private hudEmitAccum = 0;

  constructor(
    webglCanvas: HTMLCanvasElement,
    hudCanvas: HTMLCanvasElement,
    onHudUpdate: (snap: HudSnapshot) => void
  ) {
    this.webglCanvas = webglCanvas;
    this.hudCanvas = hudCanvas;
    const ctx = hudCanvas.getContext('2d');
    if (!ctx) throw new Error('HUD Canvas 2D context unavailable');
    this.hudCtx = ctx;
    this.onHudUpdate = onHudUpdate;

    this.renderer = new RaceRenderer(webglCanvas);
    this.renderer.loadTrack(this.track);

    this.setupRaceEntities();
    this.bindEvents();
    this.handleResize();
    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  public destroy(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.renderer.dispose();
  }

  public setColor(code: Ev3ColorSpec['code']): void {
    this.selectedColor = getColorByCode(code);
    if (this.phase === 'menu') {
      this.setupRaceEntities();
    }
  }

  public getColor(): Ev3ColorSpec {
    return this.selectedColor;
  }

  public setTrack(id: TrackDefinition['id']): void {
    const found = TRACK_DEFINITIONS.find((t) => t.id === id);
    if (!found) return;
    this.selectedTrackDef = found;
    this.track = compileTrack(found);
    this.renderer.loadTrack(this.track);
    if (this.phase === 'menu') {
      this.setupRaceEntities();
    }
  }

  public getTrack(): TrackDefinition {
    return this.selectedTrackDef;
  }

  public setDifficulty(id: DifficultyId): void {
    this.selectedDifficulty = getDifficultyById(id);
  }

  public getDifficulty(): DifficultySpec {
    return this.selectedDifficulty;
  }

  public setLaps(laps: number): void {
    const clamped = Math.max(MIN_LAPS, Math.min(MAX_LAPS, Math.round(laps)));
    this.selectedLaps = clamped;
  }

  public getLaps(): number {
    return this.selectedLaps;
  }

  public cycleCameraMode(): CameraMode {
    const mode = this.renderer.cycleCameraMode();
    this.pushToast(`시점: ${CAMERA_MODE_LABELS[mode]}`, '#E2F8F5');
    this.emitHud();
    return mode;
  }

  public setTouchControl(key: keyof InputState, active: boolean): void {
    this.audio.unlock();
    this.touchInput[key] = active;
  }

  public startRace(): void {
    this.audio.unlock();
    this.audio.updateEngine(0, false, false, false);
    this.setupRaceEntities();
    this.phase = 'countdown';
    this.countdownSec = 3.1;
    this.lastCountdownInt = 4;
    this.greenLightTimer = 0;
    this.raceTimeMs = 0;
    this.emitHud();
  }

  public returnToMenu(): void {
    this.phase = 'menu';
    this.greenLightTimer = 0;
    this.audio.updateEngine(0, false, false, false);
    this.setupRaceEntities();
    this.emitHud();
  }

  private getRecordKey(
    trackId: string,
    difficultyId: DifficultyId = this.selectedDifficulty.id,
    laps: number = this.selectedLaps
  ): string {
    return `smart_racing_best_${trackId}_${difficultyId}_${laps}L`;
  }

  public getTrackRecordMs(
    trackId: string,
    difficultyId: DifficultyId = this.selectedDifficulty.id,
    laps: number = this.selectedLaps
  ): number | null {
    try {
      const raw = localStorage.getItem(this.getRecordKey(trackId, difficultyId, laps));
      if (!raw) return null;
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : null;
    } catch {
      return null;
    }
  }

  private saveTrackRecord(trackId: string, timeMs: number): void {
    try {
      const prev = this.getTrackRecordMs(trackId, this.selectedDifficulty.id, this.selectedLaps);
      if (prev === null || timeMs < prev) {
        localStorage.setItem(
          this.getRecordKey(trackId, this.selectedDifficulty.id, this.selectedLaps),
          String(Math.round(timeMs))
        );
      }
    } catch {
      // Storage unavailable
    }
  }

  private setupRaceEntities(): void {
    this.skidMarks = [];
    this.particles = [];
    this.toasts = [];

    const rivals = EV3_COLORS.filter((c) => c.code !== this.selectedColor.code);
    const skills = [0.99, 0.96, 0.93, 0.90, 0.87, 0.84];

    this.player = createRaceCar(
      'player',
      `${this.selectedColor.nameKo} (나)`,
      this.selectedColor,
      true,
      this.track,
      rivals.length,
      1.0
    );

    const aiCars = rivals.map((col, idx) =>
      createRaceCar(`ai-${col.code}`, col.nameKo, col, false, this.track, idx, skills[idx] ?? 0.88)
    );

    this.cars = [...aiCars, this.player];
    this.renderer.syncCars(this.cars);
    this.renderer.resetCamera(this.player);
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
  }

  private handleResize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.webglCanvas.clientWidth || window.innerWidth;
    const h = this.webglCanvas.clientHeight || window.innerHeight;

    this.renderer.resize(w, h);

    this.hudCanvas.width = Math.round(w * dpr);
    this.hudCanvas.height = Math.round(h * dpr);
    this.hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (this.phase === 'racing' || this.phase === 'countdown') {
        e.preventDefault();
      }
    }
    this.keys.add(e.code);
    if (this.phase === 'racing') {
      this.audio.unlock();
    }
    if (e.code === 'KeyR' && (this.phase === 'racing' || this.phase === 'finished')) {
      this.startRace();
    }
    if (e.code === 'KeyC' && !e.repeat && (this.phase === 'racing' || this.phase === 'countdown')) {
      this.cycleCameraMode();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readPlayerInput(): InputState {
    return {
      throttle: this.keys.has('ArrowUp') || this.keys.has('KeyW') || this.touchInput.throttle,
      brake: this.keys.has('ArrowDown') || this.keys.has('KeyS') || this.touchInput.brake,
      left: this.keys.has('ArrowLeft') || this.keys.has('KeyA') || this.touchInput.left,
      right: this.keys.has('ArrowRight') || this.keys.has('KeyD') || this.touchInput.right,
      drift:
        this.keys.has('ShiftLeft') ||
        this.keys.has('ShiftRight') ||
        this.keys.has('KeyZ') ||
        this.touchInput.drift,
      boost:
        this.keys.has('Space') ||
        this.keys.has('KeyX') ||
        this.keys.has('KeyE') ||
        this.touchInput.boost
    };
  }

  private pushToast(text: string, color: string): void {
    this.toasts.push({ text, color, life: 1.15, maxLife: 1.15 });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  private loop = (ts: number): void => {
    const rawDt = (ts - this.lastTs) / 1000;
    this.lastTs = ts;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.timeSec += dt;

    this.update(dt);
    this.draw(dt);

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.05) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private update(dt: number): void {
    if (this.greenLightTimer > 0) {
      this.greenLightTimer = Math.max(0, this.greenLightTimer - dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z = Math.max(0.5, p.z + p.vz * dt);
      p.vz -= 95 * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }

    if (this.phase === 'menu') {
      for (const car of this.cars) {
        const aiIn = computeAiInput(car, this.track, car.totalProgress, this.selectedDifficulty);
        stepCar(
          car,
          aiIn,
          this.track,
          dt,
          0,
          this.skidMarks,
          this.particles,
          {
            onBoost: () => {},
            onChargePad: () => {},
            onBump: () => {},
            onLapComplete: () => {},
            onFinish: () => {}
          },
          this.selectedDifficulty,
          this.selectedLaps
        );
      }
      resolveCarCollisions(this.cars);
      return;
    }

    if (this.phase === 'countdown') {
      this.countdownSec -= dt;
      const ceilVal = Math.ceil(this.countdownSec);
      if (ceilVal < this.lastCountdownInt && ceilVal >= 1 && ceilVal <= 3) {
        this.lastCountdownInt = ceilVal;
        this.audio.playCountdown(false);
        this.emitHud();
      }
      if (this.countdownSec <= 0) {
        this.phase = 'racing';
        this.greenLightTimer = 2.0;
        this.audio.playCountdown(true);
        this.pushToast('START!', '#00E0CC');
        this.emitHud();
      }
      return;
    }

    if (this.phase === 'racing' || this.phase === 'finished') {
      if (this.phase === 'racing') {
        this.raceTimeMs += dt * 1000;
      }

      const playerInput =
        this.phase === 'racing' && !this.player.finished
          ? this.readPlayerInput()
          : computeAiInput(this.player, this.track, this.player.totalProgress, this.selectedDifficulty);

      const callbacks = {
        onBoost: () => {
          this.audio.playBoost();
          this.pushToast('EV BOOST!', '#38BDF8');
        },
        onChargePad: () => {
          this.audio.playChargePad();
          this.pushToast('E-CHARGE +30%', '#00E0CC');
        },
        onBump: () => {
          this.audio.playBump();
          this.pushToast('과속방지턱!', '#F2C14E');
        },
        onLapComplete: (car: RaceCar) => {
          if (car.isPlayer && car.lap < this.selectedLaps) {
            const nextLap = car.lap + 1;
            const isFinal = nextLap === this.selectedLaps;
            this.audio.playLap(isFinal);
            this.pushToast(isFinal ? 'FINAL LAP!' : `LAP ${nextLap}/${this.selectedLaps}`, '#F8FAFC');
          }
        },
        onFinish: (car: RaceCar) => {
          if (car.isPlayer) {
            this.phase = 'finished';
            this.audio.playFinish();
            this.saveTrackRecord(this.track.def.id, car.finishTimeMs);
            this.emitHud();
          }
        }
      };

      for (const car of this.cars) {
        const input = car.isPlayer
          ? playerInput
          : computeAiInput(car, this.track, this.player.totalProgress, this.selectedDifficulty);
        stepCar(
          car,
          input,
          this.track,
          dt,
          this.raceTimeMs,
          this.skidMarks,
          this.particles,
          callbacks,
          this.selectedDifficulty,
          this.selectedLaps
        );
      }

      resolveCarCollisions(this.cars);

      const ordered = [...this.cars].sort((a, b) => {
        if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.totalProgress - a.totalProgress;
      });
      ordered.forEach((c, idx) => {
        c.rank = idx + 1;
      });

      const isRegen = playerInput.brake || (this.player.speedKmh > 18 && !playerInput.throttle);
      this.audio.updateEngine(
        this.player.speedKmh / this.selectedDifficulty.maxNormalKmh,
        this.player.isDrifting,
        this.player.boostTimer > 0,
        this.phase === 'racing',
        playerInput.throttle,
        isRegen
      );
    }
  }

  private draw(dt: number): void {
    const w = this.webglCanvas.clientWidth || window.innerWidth;
    const h = this.webglCanvas.clientHeight || window.innerHeight;

    let countdownState = 0;
    if (this.phase === 'countdown') {
      countdownState = this.countdownSec > 0.25 ? Math.max(1, Math.min(3, Math.ceil(this.countdownSec))) : -1;
    } else if (this.greenLightTimer > 0) {
      countdownState = -1;
    }

    const upcomingTurn =
      this.phase === 'racing'
        ? detectUpcomingTurn(this.player, this.track)
        : { direction: 0 as const, severity: 0 };

    this.renderer.render(
      this.hudCtx,
      w,
      h,
      this.track,
      this.cars,
      this.player,
      this.skidMarks,
      this.particles,
      this.toasts,
      this.timeSec,
      dt,
      countdownState,
      upcomingTurn,
      this.phase === 'menu'
    );
  }

  private emitHud(): void {
    const countdownText =
      this.phase === 'countdown'
        ? this.countdownSec > 0.25
          ? String(Math.max(1, Math.ceil(this.countdownSec)))
          : 'GO!'
        : '';

    const standings = [...this.cars]
      .sort((a, b) => a.rank - b.rank)
      .map((c) => ({
        name: c.name,
        color: c.color,
        isPlayer: c.isPlayer,
        rank: c.rank,
        finishTimeMs: c.finishTimeMs,
        finished: c.finished
      }));

    const camMode = this.renderer.getCameraMode();

    this.onHudUpdate({
      phase: this.phase,
      countdownText,
      cameraMode: camMode,
      cameraModeLabel: CAMERA_MODE_LABELS[camMode],
      difficultyId: this.selectedDifficulty.id,
      difficultyNameKo: this.selectedDifficulty.nameKo,
      speedKmh: Math.round(this.player.speedKmh),
      boostEnergy: Math.round(this.player.boostEnergy),
      boosting: this.player.boostTimer > 0,
      drifting: this.player.isDrifting,
      lap: Math.min(this.player.lap, this.selectedLaps),
      totalLaps: this.selectedLaps,
      rank: this.player.rank,
      totalCars: this.cars.length,
      raceTimeMs: this.raceTimeMs,
      bestLapMs: this.player.bestLapMs,
      recordBestMs: this.getTrackRecordMs(this.track.def.id),
      standings
    });
  }
}
