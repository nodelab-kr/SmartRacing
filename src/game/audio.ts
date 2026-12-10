export interface EngineAudioState {
  speedRatio: number; // 0.0 (0 km/h) -> 1.0 (120 km/h) -> 1.25 (150 km/h boost)
  isDrifting: boolean;
  isBoosting: boolean;
  active: boolean;
  isAccelerating?: boolean;
  isRegen?: boolean;
}

export class RacingAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  // Layer 1: Warm e-ASD electric motor harmonic voices
  private motorSubOsc: OscillatorNode | null = null;
  private motorFifthOsc: OscillatorNode | null = null;
  private motorSheenOsc: OscillatorNode | null = null;
  private motorSheenGain: GainNode | null = null;
  private motorFilter: BiquadFilterNode | null = null;
  private motorGain: GainNode | null = null;

  // Layer 2: Subtle i-Pedal regenerative deceleration hum
  private regenOsc: OscillatorNode | null = null;
  private regenGain: GainNode | null = null;

  // Layer 3: Grounded asphalt tire roll (seamless brown/pink noise)
  private roadFilter: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;

  // Layer 4: Smooth high-speed aerodynamic wind rush
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Layer 5: Soft rubber-on-asphalt drift scrub
  private driftFilter: BiquadFilterNode | null = null;
  private driftGain: GainNode | null = null;

  // Shared seamless noise buffers for SFX too
  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;

  private muted = false;
  private initialized = false;
  private smoothedLoad = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
      this.initialized = true;
    } catch {
      // Audio unavailable
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.92, now, 0.04);
    }
    if (mute) {
      this.silenceLoops(now, 0.04);
    }
  }

  private createSeamlessNoiseBuffer(seconds: number, mode: 'pink' | 'brown'): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const out = buffer.getChannelData(0);

    // Extra tail samples for seamless crossfade at loop boundary (zero click!)
    const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.18), Math.floor(length / 4));
    const total = length + fadeSamples;
    const raw = new Float32Array(total);

    if (mode === 'pink') {
      // Paul Kellet's refined pink noise filter (-3 dB/octave, warm & natural)
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < total; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      }
    } else {
      // Smooth brown noise (-6 dB/octave) for deep tire-on-asphalt cabin roll
      let last = 0;
      for (let i = 0; i < total; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.032 * white) / 1.032;
        raw[i] = last * 2.8;
      }
    }

    // Equal-power crossfade tail onto head for completely seamless looping
    for (let i = 0; i < length; i++) {
      out[i] = raw[i];
    }
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const headWeight = Math.sin(t * Math.PI * 0.5);
      const tailWeight = Math.cos(t * Math.PI * 0.5);
      out[i] = raw[i] * headWeight + raw[length + i] * tailWeight;
    }

    return buffer;
  }

  private setupGraph(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Master chain: warm lowpass -> soft compressor -> master gain
    const masterLowpass = ctx.createBiquadFilter();
    masterLowpass.type = 'lowpass';
    masterLowpass.frequency.setValueAtTime(3800, now);
    masterLowpass.Q.setValueAtTime(0.55, now);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-16, now);
    compressor.knee.setValueAtTime(20, now);
    compressor.ratio.setValueAtTime(3.2, now);
    compressor.attack.setValueAtTime(0.012, now);
    compressor.release.setValueAtTime(0.16, now);

    this.masterGain = ctx.createGain();
    this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.92, now);

    masterLowpass.connect(compressor);
    compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.sfxGain = ctx.createGain();
    this.sfxGain.gain.setValueAtTime(1.0, now);
    this.sfxGain.connect(masterLowpass);

    // Pre-generate seamless noise buffers
    this.pinkBuffer = this.createSeamlessNoiseBuffer(3.0, 'pink');
    this.brownBuffer = this.createSeamlessNoiseBuffer(3.2, 'brown');

    // =========================================================================
    // LAYER 1: Modern EV e-ASD (Electric Active Sound Design)
    // Warm musical sub-body + perfect fifth chorus + whisper-soft turbine sheen
    // =========================================================================
    this.motorSubOsc = ctx.createOscillator();
    this.motorFifthOsc = ctx.createOscillator();
    this.motorSheenOsc = ctx.createOscillator();

    this.motorSubOsc.type = 'sine';
    this.motorFifthOsc.type = 'sine';
    this.motorSheenOsc.type = 'sine';

    this.motorSubOsc.frequency.setValueAtTime(56, now);
    this.motorFifthOsc.frequency.setValueAtTime(84.4, now);
    this.motorSheenOsc.frequency.setValueAtTime(168, now);

    const subMix = ctx.createGain();
    subMix.gain.setValueAtTime(0.62, now);

    const fifthMix = ctx.createGain();
    fifthMix.gain.setValueAtTime(0.32, now);

    this.motorSheenGain = ctx.createGain();
    this.motorSheenGain.gain.setValueAtTime(0.06, now);

    this.motorFilter = ctx.createBiquadFilter();
    this.motorFilter.type = 'lowpass';
    this.motorFilter.frequency.setValueAtTime(220, now);
    this.motorFilter.Q.setValueAtTime(0.85, now);

    this.motorGain = ctx.createGain();
    this.motorGain.gain.setValueAtTime(0, now);

    this.motorSubOsc.connect(subMix);
    this.motorFifthOsc.connect(fifthMix);
    this.motorSheenOsc.connect(this.motorSheenGain);

    subMix.connect(this.motorFilter);
    fifthMix.connect(this.motorFilter);
    this.motorSheenGain.connect(this.motorFilter);

    this.motorFilter.connect(this.motorGain);
    this.motorGain.connect(masterLowpass);

    this.motorSubOsc.start();
    this.motorFifthOsc.start();
    this.motorSheenOsc.start();

    // =========================================================================
    // LAYER 2: Gentle i-Pedal Regenerative Braking Whine (subtle pure shimmer)
    // =========================================================================
    this.regenOsc = ctx.createOscillator();
    this.regenOsc.type = 'sine';
    this.regenOsc.frequency.setValueAtTime(280, now);

    const regenFilter = ctx.createBiquadFilter();
    regenFilter.type = 'bandpass';
    regenFilter.frequency.setValueAtTime(420, now);
    regenFilter.Q.setValueAtTime(1.1, now);

    this.regenGain = ctx.createGain();
    this.regenGain.gain.setValueAtTime(0, now);

    this.regenOsc.connect(regenFilter);
    regenFilter.connect(this.regenGain);
    this.regenGain.connect(masterLowpass);
    this.regenOsc.start();

    // =========================================================================
    // LAYER 3: Grounded Tire-on-Asphalt Road Roll (warm brown noise)
    // =========================================================================
    const roadSrc = ctx.createBufferSource();
    roadSrc.buffer = this.brownBuffer;
    roadSrc.loop = true;

    const roadHighpass = ctx.createBiquadFilter();
    roadHighpass.type = 'highpass';
    roadHighpass.frequency.setValueAtTime(48, now);

    this.roadFilter = ctx.createBiquadFilter();
    this.roadFilter.type = 'lowpass';
    this.roadFilter.frequency.setValueAtTime(140, now);
    this.roadFilter.Q.setValueAtTime(0.7, now);

    this.roadGain = ctx.createGain();
    this.roadGain.gain.setValueAtTime(0, now);

    roadSrc.connect(roadHighpass);
    roadHighpass.connect(this.roadFilter);
    this.roadFilter.connect(this.roadGain);
    this.roadGain.connect(masterLowpass);
    roadSrc.start();

    // =========================================================================
    // LAYER 4: Smooth Aerodynamic Wind Rush (soft filtered pink noise)
    // =========================================================================
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.pinkBuffer;
    windSrc.loop = true;

    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.setValueAtTime(340, now);
    this.windFilter.Q.setValueAtTime(0.75, now);

    this.windGain = ctx.createGain();
    this.windGain.gain.setValueAtTime(0, now);

    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(masterLowpass);
    windSrc.start();

    // =========================================================================
    // LAYER 5: Natural Rubber Tire Scrub on Drift (shaped pink noise, not hiss)
    // =========================================================================
    const driftSrc = ctx.createBufferSource();
    driftSrc.buffer = this.pinkBuffer;
    driftSrc.loop = true;

    this.driftFilter = ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.setValueAtTime(760, now);
    this.driftFilter.Q.setValueAtTime(2.5, now);

    const driftSoftener = ctx.createBiquadFilter();
    driftSoftener.type = 'lowpass';
    driftSoftener.frequency.setValueAtTime(1650, now);

    this.driftGain = ctx.createGain();
    this.driftGain.gain.setValueAtTime(0, now);

    driftSrc.connect(this.driftFilter);
    this.driftFilter.connect(driftSoftener);
    driftSoftener.connect(this.driftGain);
    this.driftGain.connect(masterLowpass);
    driftSrc.start();
  }

  private silenceLoops(now: number, tau = 0.08): void {
    this.motorGain?.gain.setTargetAtTime(0, now, tau);
    this.regenGain?.gain.setTargetAtTime(0, now, tau);
    this.roadGain?.gain.setTargetAtTime(0, now, tau);
    this.windGain?.gain.setTargetAtTime(0, now, tau);
    this.driftGain?.gain.setTargetAtTime(0, now, tau);
  }

  public updateEngine(
    speedRatio: number,
    isDrifting: boolean,
    isBoosting: boolean,
    active: boolean,
    isAccelerating = true,
    isRegen = false
  ): void {
    if (
      !this.ctx ||
      !this.motorSubOsc ||
      !this.motorFifthOsc ||
      !this.motorSheenOsc ||
      !this.motorSheenGain ||
      !this.motorFilter ||
      !this.motorGain ||
      !this.regenOsc ||
      !this.regenGain ||
      !this.roadFilter ||
      !this.roadGain ||
      !this.windFilter ||
      !this.windGain ||
      !this.driftFilter ||
      !this.driftGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.smoothedLoad *= 0.85;
      this.silenceLoops(now, 0.07);
      return;
    }

    // Clamp normalized speed: 0.0 = 0 km/h, 1.0 = 120 km/h, 1.25 = 150 km/h boost
    const v = Math.max(0, Math.min(1.3, speedRatio));
    const vNorm = Math.min(1, v);

    // Smooth throttle load response so acceleration surges feel velvety, not abrupt
    const targetLoad = isBoosting ? 1.0 : isAccelerating ? 0.82 : 0.18;
    this.smoothedLoad += (targetLoad - this.smoothedLoad) * 0.12;

    // -------------------------------------------------------------------------
    // 1. Warm e-ASD Electric Motor Glide (silent at 0 km/h!)
    // -------------------------------------------------------------------------
    const speedCurve = Math.pow(vNorm, 0.82);
    const boostPitchLift = isBoosting ? 18 : 0;
    const baseFreq = 54 + speedCurve * 72 + Math.max(0, v - 1) * 42 + boostPitchLift;

    this.motorSubOsc.frequency.setTargetAtTime(baseFreq, now, 0.065);
    // Perfect fifth (+0.45 Hz gentle organic beating like real acoustic resonance)
    this.motorFifthOsc.frequency.setTargetAtTime(baseFreq * 1.5 + 0.45, now, 0.065);
    // Soft electric turbine overtone (2.5x — stays velvety below ~380 Hz even at 150 km/h)
    this.motorSheenOsc.frequency.setTargetAtTime(baseFreq * 2.5, now, 0.065);

    // Sheen rises only under throttle or boost, disappears when coasting
    const sheenMix = v < 0.03 ? 0 : (0.04 + this.smoothedLoad * 0.08 + (isBoosting ? 0.08 : 0));
    this.motorSheenGain.gain.setTargetAtTime(sheenMix, now, 0.09);

    // Dynamic filter opens smoothly with speed + throttle torque
    const filterCutoff =
      175 + speedCurve * 210 + this.smoothedLoad * 155 + (isBoosting ? 170 : 0);
    this.motorFilter.frequency.setTargetAtTime(filterCutoff, now, 0.08);

    // Silent when stopped; gentle VESS shimmer at low speed; warm body at cruise
    const movingFade = Math.min(1, v / 0.08);
    const motorVol =
      movingFade * (0.018 + speedCurve * 0.028) * (0.58 + this.smoothedLoad * 0.56) +
      (isBoosting ? 0.016 : 0);
    this.motorGain.gain.setTargetAtTime(motorVol, now, 0.075);

    // -------------------------------------------------------------------------
    // 2. Subtle i-Pedal Regenerative Braking Hum (only while slowing down)
    // -------------------------------------------------------------------------
    const regenActive = isRegen && !isBoosting && v > 0.14;
    const regenFreq = 215 + vNorm * 225;
    this.regenOsc.frequency.setTargetAtTime(regenFreq, now, 0.08);
    const regenVol = regenActive ? Math.min(0.015, (v - 0.12) * 0.016) : 0;
    this.regenGain.gain.setTargetAtTime(regenVol, now, 0.1);

    // -------------------------------------------------------------------------
    // 3. Tire-on-Asphalt Road Roll (gives genuine weight & motion feel)
    // -------------------------------------------------------------------------
    const roadCutoff = 115 + speedCurve * 215 + (isBoosting ? 75 : 0);
    this.roadFilter.frequency.setTargetAtTime(roadCutoff, now, 0.08);
    const roadVol = movingFade * (0.012 + Math.pow(v, 1.15) * 0.072);
    this.roadGain.gain.setTargetAtTime(roadVol, now, 0.08);

    // -------------------------------------------------------------------------
    // 4. Aerodynamic Wind Rush (fades in smoothly above ~45 km/h & Boost)
    // -------------------------------------------------------------------------
    const windFactor = Math.max(0, (v - 0.34) / 0.9);
    const windCutoff = 320 + windFactor * 380 + (isBoosting ? 160 : 0);
    this.windFilter.frequency.setTargetAtTime(windCutoff, now, 0.1);
    const windVol = Math.pow(windFactor, 1.55) * 0.048 + (isBoosting ? 0.022 : 0);
    this.windGain.gain.setTargetAtTime(windVol, now, 0.1);

    // -------------------------------------------------------------------------
    // 5. Rubber Tire Scrub on Drift (warm mid-band scrub, zero white-noise hiss)
    // -------------------------------------------------------------------------
    const driftFreq = 690 + vNorm * 230;
    this.driftFilter.frequency.setTargetAtTime(driftFreq, now, 0.06);
    const driftVol = isDrifting && v > 0.22 ? Math.min(0.055, (v - 0.18) * 0.058) : 0;
    this.driftGain.gain.setTargetAtTime(driftVol, now, 0.055);
  }

  public playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.07,
    slideTo?: number
  ): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (slideTo && slideTo > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    // Soft 8 ms attack eliminates harsh speaker clicks
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, volume), now + Math.min(0.01, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.025);
  }

  public playCountdown(go: boolean): void {
    if (go) {
      // Clean uplifting EV start chord (G5 -> C6)
      this.playTone(784, 0.26, 'sine', 0.085, 1046.5);
      this.playTone(523.25, 0.28, 'sine', 0.055);
    } else {
      this.playTone(523.25, 0.13, 'sine', 0.065);
    }
  }

  public playBoost(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Warm futuristic rising harmonic fifth (silky EV warp, zero sawtooth buzz)
    this.playTone(196, 0.36, 'sine', 0.055, 392);
    this.playTone(293.66, 0.32, 'sine', 0.042, 587.33);

    // 2. Smooth filtered air-whoosh swell
    if (this.pinkBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.pinkBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.2, now);
      filter.frequency.setValueAtTime(280, now);
      filter.frequency.exponentialRampToValueAtTime(1050, now + 0.34);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0005, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.09);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.42);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.45);
    }
  }

  public playChargePad(): void {
    this.playTone(587.33, 0.14, 'sine', 0.065, 880);
    setTimeout(() => this.playTone(880, 0.18, 'sine', 0.06, 1174.66), 65);
  }

  public playBump(): void {
    if (this.muted || !this.ctx || !this.sfxGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // Cushioned SUV suspension thud (low sine pitch drop + short lowpass brown-noise tap)
    this.playTone(112, 0.12, 'sine', 0.095, 44);

    if (this.brownBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.brownBuffer;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(210, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.13);

      src.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain);
      src.start(now);
      src.stop(now + 0.15);
    }
  }

  public playLap(finalLap: boolean): void {
    this.playTone(659.25, 0.13, 'sine', 0.07);
    setTimeout(
      () => this.playTone(finalLap ? 1046.5 : 880, 0.24, 'sine', 0.08),
      95
    );
  }

  public playFinish(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      setTimeout(() => this.playTone(n, 0.28, 'sine', 0.075), idx * 95);
    });
  }
}
