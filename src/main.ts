import './style.css';
import { EV3_COLORS } from './game/colors';
import { HudSnapshot, SmartRacingEngine } from './game/engine';
import { DIFFICULTY_SPECS, DifficultyId, InputState, MAX_LAPS, MIN_LAPS } from './game/car';
import { TRACK_DEFINITIONS, TrackDefinition } from './game/tracks';
import { GaragePreview3D } from './game/garagePreview3d';
import { CarViewKey } from './game/carSprites';

function formatTime(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function buildTrackThumbSvg(track: TrackDefinition): string {
  const pts = track.controlPoints;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const span = Math.max(maxX - minX, maxY - minY) || 1;
  const size = 44;
  const pad = 5;
  const scale = (size - pad * 2) / span;
  const ox = size * 0.5 - (minX + maxX) * 0.5 * scale;
  const oy = size * 0.5 - (minY + maxY) * 0.5 * scale;
  const d =
    pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * scale + ox).toFixed(1)} ${(p.y * scale + oy).toFixed(1)}`)
      .join(' ') + ' Z';
  const sx = (pts[0].x * scale + ox).toFixed(1);
  const sy = (pts[0].y * scale + oy).toFixed(1);
  return `<svg class="track-thumb" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <path d="${d}" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${sx}" cy="${sy}" r="2.6" fill="#00a896" />
  </svg>`;
}

const raceCanvas = document.getElementById('race-canvas') as HTMLCanvasElement;
const hudCanvas = document.getElementById('hud-canvas') as HTMLCanvasElement;
const menuOverlay = document.getElementById('menu-overlay') as HTMLElement;
const countdownOverlay = document.getElementById('countdown-overlay') as HTMLElement;
const countdownValue = document.getElementById('countdown-value') as HTMLElement;
const raceHud = document.getElementById('race-hud') as HTMLElement;
const finishOverlay = document.getElementById('finish-overlay') as HTMLElement;

const carStage = document.getElementById('car-stage') as HTMLElement;
const garagePreviewCanvas = document.getElementById('garage-preview-canvas') as HTMLCanvasElement;
const previewHint = document.getElementById('preview-hint') as HTMLElement;
const previewViewTabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.preview-view-tab'));
const colorGrid = document.getElementById('color-grid') as HTMLElement;
const trackList = document.getElementById('track-list') as HTMLElement;
const difficultyGrid = document.getElementById('difficulty-grid') as HTMLElement;
const btnLapDec = document.getElementById('btn-lap-dec') as HTMLButtonElement;
const btnLapInc = document.getElementById('btn-lap-inc') as HTMLButtonElement;
const lapCountValue = document.getElementById('lap-count-value') as HTMLElement;

const hudRank = document.getElementById('hud-rank') as HTMLElement;
const hudTotalCars = document.getElementById('hud-total-cars') as HTMLElement;
const hudLap = document.getElementById('hud-lap') as HTMLElement;
const hudTotalLaps = document.getElementById('hud-total-laps') as HTMLElement;
const hudTime = document.getElementById('hud-time') as HTMLElement;
const hudSpeed = document.getElementById('hud-speed') as HTMLElement;
const hudBoostPct = document.getElementById('hud-boost-pct') as HTMLElement;
const hudBoostFill = document.getElementById('hud-boost-fill') as HTMLElement;
const hudBoostHint = document.getElementById('hud-boost-hint') as HTMLElement;
const hudCameraLabel = document.getElementById('hud-camera-label') as HTMLElement;

const finishRankTitle = document.getElementById('finish-rank-title') as HTMLElement;
const finishTrackSub = document.getElementById('finish-track-sub') as HTMLElement;
const finishTotalTime = document.getElementById('finish-total-time') as HTMLElement;
const finishBestLap = document.getElementById('finish-best-lap') as HTMLElement;
const finishRecord = document.getElementById('finish-record') as HTMLElement;
const standingsList = document.getElementById('standings-list') as HTMLElement;

const btnStart = document.getElementById('btn-start') as HTMLButtonElement;
const btnCameraHud = document.getElementById('btn-camera-hud') as HTMLButtonElement;
const btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
const iconSoundOn = document.getElementById('icon-sound-on') as unknown as SVGElement;
const iconSoundOff = document.getElementById('icon-sound-off') as unknown as SVGElement;
const btnRestartHud = document.getElementById('btn-restart-hud') as HTMLButtonElement;
const btnMenuHud = document.getElementById('btn-menu-hud') as HTMLButtonElement;
const btnRaceAgain = document.getElementById('btn-race-again') as HTMLButtonElement;
const btnBackGarage = document.getElementById('btn-back-garage') as HTMLButtonElement;

let lastCountdown = '';
let lastPhase = '';

const engine = new SmartRacingEngine(raceCanvas, hudCanvas, handleHudUpdate);

// Optional URL presets for QA (?previewColor=EBB&track=suzuka&difficulty=advanced&laps=3)
const urlParams = new URLSearchParams(window.location.search);
const urlColor = urlParams.get('previewColor');
if (urlColor && EV3_COLORS.some((c) => c.code === urlColor)) {
  engine.setColor(urlColor as (typeof EV3_COLORS)[number]['code']);
}
const urlTrack = urlParams.get('track');
if (urlTrack && TRACK_DEFINITIONS.some((t) => t.id === urlTrack)) {
  engine.setTrack(urlTrack as TrackDefinition['id']);
}
const urlDifficulty = urlParams.get('difficulty');
if (urlDifficulty && DIFFICULTY_SPECS.some((d) => d.id === urlDifficulty)) {
  engine.setDifficulty(urlDifficulty as DifficultyId);
}
const urlLaps = Number(urlParams.get('laps'));
if (Number.isFinite(urlLaps) && urlLaps >= MIN_LAPS && urlLaps <= MAX_LAPS) {
  engine.setLaps(urlLaps);
}

function syncViewTabs(activeView: CarViewKey): void {
  for (const tab of previewViewTabs) {
    const active = tab.dataset.view === activeView;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
  }
}

const garagePreview = new GaragePreview3D(
  garagePreviewCanvas,
  carStage,
  engine.getColor(),
  () => previewHint.classList.add('faded'),
  (view) => syncViewTabs(view)
);
for (const tab of previewViewTabs) {
  tab.addEventListener('click', () => {
    const view = tab.dataset.view as CarViewKey | undefined;
    if (view) garagePreview.setView(view);
  });
}

function renderColorGrid(): void {
  const active = engine.getColor().code;
  colorGrid.innerHTML = '';

  for (const c of EV3_COLORS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `color-option${c.code === active ? ' active' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(c.code === active));
    btn.innerHTML = `
      <span class="swatch${c.finish === 'matte' ? ' matte' : ''}" style="background:${c.swatchHex}"></span>
      <span class="color-meta">
        <span class="color-name">${c.nameKo}</span>
        <span class="color-sub">${c.code} · ${c.finishLabelKo}</span>
      </span>
    `;
    btn.addEventListener('click', () => {
      engine.setColor(c.code);
      updateHeroPreview();
      renderColorGrid();
    });
    colorGrid.appendChild(btn);
  }
}

function updateHeroPreview(): void {
  const c = engine.getColor();
  garagePreview.setColor(c);
}

function renderTrackList(): void {
  const activeId = engine.getTrack().id;
  const selectedLaps = engine.getLaps();
  trackList.innerHTML = '';

  for (const t of TRACK_DEFINITIONS) {
    const recordMs = engine.getTrackRecordMs(t.id);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `track-option${t.id === activeId ? ' active' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(t.id === activeId));
    btn.innerHTML = `
      <div class="track-main">
        ${buildTrackThumbSvg(t)}
        <div class="track-copy">
          <div class="track-name">${t.nameKo}</div>
          <div class="track-sub">${t.subtitleKo}</div>
        </div>
      </div>
      <div class="track-meta">
        <span class="track-badge">${t.difficultyKo}</span>
        <div class="track-record">${recordMs ? `최고 ${formatTime(recordMs)}` : `${selectedLaps} LAPS`}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      engine.setTrack(t.id);
      renderTrackList();
    });
    trackList.appendChild(btn);
  }
}

function renderDifficultyGrid(): void {
  const activeId = engine.getDifficulty().id;
  difficultyGrid.innerHTML = '';

  for (const d of DIFFICULTY_SPECS) {
    const active = d.id === activeId;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `difficulty-option${active ? ' active' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(active));
    btn.innerHTML = `
      <span class="diff-name">${d.nameKo}</span>
      <span class="diff-speed">${d.speedRangeLabel}</span>
    `;
    btn.addEventListener('click', () => {
      engine.setDifficulty(d.id);
      renderDifficultyGrid();
      renderTrackList();
    });
    difficultyGrid.appendChild(btn);
  }
}

function renderLapControl(): void {
  const laps = engine.getLaps();
  lapCountValue.textContent = `${laps}랩`;
  btnLapDec.disabled = laps <= MIN_LAPS;
  btnLapInc.disabled = laps >= MAX_LAPS;
}

btnLapDec.addEventListener('click', () => {
  engine.setLaps(engine.getLaps() - 1);
  renderLapControl();
  renderTrackList();
});

btnLapInc.addEventListener('click', () => {
  engine.setLaps(engine.getLaps() + 1);
  renderLapControl();
  renderTrackList();
});

function handleHudUpdate(snap: HudSnapshot): void {
  if (snap.phase !== lastPhase) {
    lastPhase = snap.phase;
    menuOverlay.classList.toggle('hidden', snap.phase !== 'menu');
    raceHud.classList.toggle('hidden', snap.phase === 'menu');
    finishOverlay.classList.toggle('hidden', snap.phase !== 'finished');
    garagePreview.setActive(snap.phase === 'menu');
    if (snap.phase === 'menu') {
      renderTrackList();
      renderDifficultyGrid();
      renderLapControl();
    }
    if (snap.phase === 'finished') {
      renderFinishCard(snap);
    }
  }

  // Countdown
  if (snap.phase === 'countdown' && snap.countdownText) {
    countdownOverlay.classList.remove('hidden');
    if (snap.countdownText !== lastCountdown) {
      lastCountdown = snap.countdownText;
      countdownValue.textContent = snap.countdownText;
      countdownValue.style.animation = 'none';
      void countdownValue.offsetWidth;
      countdownValue.style.animation = '';
    }
  } else {
    countdownOverlay.classList.add('hidden');
    lastCountdown = '';
  }

  // Telemetry HUD
  hudRank.textContent = String(snap.rank);
  hudTotalCars.textContent = `/${snap.totalCars}`;
  hudLap.textContent = String(snap.lap);
  hudTotalLaps.textContent = `/${snap.totalLaps}`;
  hudTime.textContent = formatTime(snap.raceTimeMs);
  hudSpeed.textContent = String(snap.speedKmh);
  hudBoostPct.textContent = `${snap.boostEnergy}%`;
  hudBoostFill.style.width = `${snap.boostEnergy}%`;
  hudCameraLabel.textContent = snap.cameraModeLabel;

  const boostReady = snap.boostEnergy >= 25;
  hudBoostFill.classList.toggle('ready', boostReady || snap.boosting);
  hudBoostHint.classList.toggle('ready', boostReady || snap.boosting);
  hudBoostHint.textContent = snap.boosting
    ? 'EV BOOST 가속 중'
    : boostReady
      ? 'Space 키로 EV 부스트 사용 가능'
      : 'Shift 드리프트로 회생제동 충전';
}

function renderFinishCard(snap: HudSnapshot): void {
  const track = engine.getTrack();
  finishRankTitle.textContent = `${snap.rank}위 완주`;
  finishTrackSub.textContent = `${track.nameKo} · ${snap.difficultyNameKo} · ${snap.totalLaps}랩 완료`;
  finishTotalTime.textContent = formatTime(snap.raceTimeMs);
  finishBestLap.textContent = formatTime(snap.bestLapMs);
  finishRecord.textContent = formatTime(snap.recordBestMs);

  standingsList.innerHTML = '';
  for (const row of snap.standings) {
    const li = document.createElement('li');
    li.className = `standing-row${row.isPlayer ? ' is-player' : ''}`;
    li.innerHTML = `
      <span class="standing-left">
        <span class="standing-rank">${row.rank}</span>
        <span class="standing-dot" style="background:${row.color.swatchHex}"></span>
        <span>${row.name}</span>
      </span>
      <span class="standing-time">${row.finished ? formatTime(row.finishTimeMs) : '주행 중'}</span>
    `;
    standingsList.appendChild(li);
  }
}

// Buttons
btnStart.addEventListener('click', () => engine.startRace());
btnCameraHud.addEventListener('click', () => engine.cycleCameraMode());
btnRestartHud.addEventListener('click', () => engine.startRace());
btnRaceAgain.addEventListener('click', () => engine.startRace());
btnMenuHud.addEventListener('click', () => engine.returnToMenu());
btnBackGarage.addEventListener('click', () => engine.returnToMenu());

btnMute.addEventListener('click', () => {
  const nextMuted = !engine.audio.isMuted();
  engine.audio.setMuted(nextMuted);
  iconSoundOn.classList.toggle('hidden', nextMuted);
  iconSoundOff.classList.toggle('hidden', !nextMuted);
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && lastPhase !== 'menu') {
    engine.returnToMenu();
  }
});

// Touch controls binding
const touchButtons = document.querySelectorAll<HTMLButtonElement>('[data-control]');
touchButtons.forEach((btn) => {
  const ctrl = btn.dataset.control as keyof InputState;
  const setOn = (e: Event) => {
    e.preventDefault();
    engine.setTouchControl(ctrl, true);
  };
  const setOff = (e: Event) => {
    e.preventDefault();
    engine.setTouchControl(ctrl, false);
  };
  btn.addEventListener('pointerdown', setOn);
  btn.addEventListener('pointerup', setOff);
  btn.addEventListener('pointercancel', setOff);
  btn.addEventListener('pointerleave', setOff);
});

renderColorGrid();
renderTrackList();
renderDifficultyGrid();
renderLapControl();
updateHeroPreview();

if (urlParams.get('autoStart') === '1') {
  engine.startRace();
}
