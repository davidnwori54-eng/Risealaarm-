import type { AlarmTone } from '../types/riseup';
import type { AlarmRingOptions } from './types';

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

/**
 * High-output Web Audio synthesizer for 10 distinct alarm tones (including crying-baby style).
 * Routes audio through a DynamicsCompressorNode into a master GainNode so max volume
 * stays punchy and loud without harsh digital clipping.
 */
export class AlarmAudioController {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private loopTimer: number | null = null;
  private vibrateTimer: number | null = null;
  private wakeLock: WakeLockSentinelLike | null = null;
  private isPlaying = false;
  private activeTone: AlarmTone = 'pulse';
  private volume = 100; // 10..100 (defaults to max volume)
  private vibrateEnabled = true;

  private ensureGraph(): { ctx: AudioContext; out: GainNode } | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(12, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.15, this.ctx.currentTime);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.computeGain(this.volume), this.ctx.currentTime);

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    return { ctx: this.ctx, out: this.compressor as unknown as GainNode };
  }

  private computeGain(volumePct: number): number {
    const clamped = Math.max(10, Math.min(100, volumePct));
    // Strong curve capped safely at 1.0 after compressor limiting
    return Math.min(1.0, (clamped / 100) * 1.0);
  }

  public setVolume(volumePct: number): void {
    this.volume = Math.max(10, Math.min(100, Math.round(volumePct)));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.computeGain(this.volume),
        this.ctx.currentTime,
        0.04
      );
    }
  }

  public async unlock(): Promise<void> {
    const graph = this.ensureGraph();
    if (!graph) return;
    if (graph.ctx.state === 'suspended') {
      try {
        await graph.ctx.resume();
      } catch {
        // Autoplay restriction may persist until a direct user gesture.
      }
    }
  }

  private scheduleNote(
    ctx: AudioContext,
    dest: AudioNode,
    freqStart: number,
    freqEnd: number,
    startTime: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, startTime + duration);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.025);
  }

  private scheduleBabyWail(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    duration: number,
    peakGain: number,
    basePitch: number
  ): void {
    // Formant-shaped harmonic pair with rapid vibrato to mimic an infant cry contour
    const oscMain = ctx.createOscillator();
    const oscHarm = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const formant1 = ctx.createBiquadFilter();
    const formant2 = ctx.createBiquadFilter();
    const env = ctx.createGain();

    oscMain.type = 'sawtooth';
    oscHarm.type = 'triangle';

    // Cry pitch contour: sharp inhale rise -> strained high plateau -> dropping whimper tail
    oscMain.frequency.setValueAtTime(basePitch * 0.85, startTime);
    oscMain.frequency.exponentialRampToValueAtTime(basePitch * 1.48, startTime + duration * 0.22);
    oscMain.frequency.setValueAtTime(basePitch * 1.42, startTime + duration * 0.58);
    oscMain.frequency.exponentialRampToValueAtTime(basePitch * 0.92, startTime + duration);

    oscHarm.frequency.setValueAtTime(basePitch * 1.7, startTime);
    oscHarm.frequency.exponentialRampToValueAtTime(basePitch * 2.9, startTime + duration * 0.22);
    oscHarm.frequency.exponentialRampToValueAtTime(basePitch * 1.85, startTime + duration);

    // Expressive vibrato wobble (~6.5 Hz)
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(6.8, startTime);
    lfoGain.gain.setValueAtTime(22, startTime);
    lfo.connect(lfoGain);
    lfoGain.connect(oscMain.frequency);
    lfoGain.connect(oscHarm.frequency);

    // Nasal/vocal formant shaping around ~1.25kHz and ~2.4kHz
    formant1.type = 'bandpass';
    formant1.frequency.setValueAtTime(1250, startTime);
    formant1.frequency.linearRampToValueAtTime(1650, startTime + duration * 0.35);
    formant1.frequency.linearRampToValueAtTime(1050, startTime + duration);
    formant1.Q.setValueAtTime(2.6, startTime);

    formant2.type = 'peaking';
    formant2.frequency.setValueAtTime(2500, startTime);
    formant2.gain.setValueAtTime(8, startTime);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(peakGain, startTime + duration * 0.14);
    env.gain.setValueAtTime(peakGain * 0.92, startTime + duration * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    oscMain.connect(formant1);
    oscHarm.connect(formant1);
    formant1.connect(formant2);
    formant2.connect(env);
    env.connect(dest);

    lfo.start(startTime);
    oscMain.start(startTime);
    oscHarm.start(startTime);

    const stopAt = startTime + duration + 0.04;
    lfo.stop(stopAt);
    oscMain.stop(stopAt);
    oscHarm.stop(stopAt);
  }

  private playPattern(tone: AlarmTone, intensityScale = 1.0): number {
    const graph = this.ensureGraph();
    if (!graph || graph.ctx.state !== 'running') return 1100;
    const { ctx, out } = graph;
    const now = ctx.currentTime;
    const vol = Math.min(0.95, 0.78 * intensityScale);

    switch (tone) {
      case 'baby_cry':
        // Double distressed infant cry + breath pause
        this.scheduleBabyWail(ctx, out, now, 0.72, vol, 470);
        this.scheduleBabyWail(ctx, out, now + 0.9, 0.85, vol * 1.05, 510);
        return 2150;

      case 'siren':
        this.scheduleNote(ctx, out, 680, 1420, now, 0.36, vol, 'sawtooth');
        this.scheduleNote(ctx, out, 1420, 680, now + 0.36, 0.36, vol, 'sawtooth');
        this.scheduleNote(ctx, out, 740, 1520, now + 0.72, 0.36, vol, 'sawtooth');
        return 1120;

      case 'klaxon':
        // Heavy dual-detuned submarine horn blast
        this.scheduleNote(ctx, out, 220, 220, now, 0.44, vol * 0.75, 'sawtooth');
        this.scheduleNote(ctx, out, 277, 277, now, 0.44, vol * 0.65, 'square');
        this.scheduleNote(ctx, out, 220, 220, now + 0.54, 0.44, vol * 0.75, 'sawtooth');
        this.scheduleNote(ctx, out, 277, 277, now + 0.54, 0.44, vol * 0.65, 'square');
        return 1320;

      case 'buzzer':
        for (let i = 0; i < 4; i++) {
          this.scheduleNote(ctx, out, 980, 980, now + i * 0.14, 0.09, vol * 0.8, 'square');
        }
        return 960;

      case 'rooster':
        // Stylized rising morning rooster crow
        this.scheduleNote(ctx, out, 520, 760, now, 0.16, vol * 0.85, 'sawtooth');
        this.scheduleNote(ctx, out, 780, 1180, now + 0.18, 0.22, vol * 0.9, 'sawtooth');
        this.scheduleNote(ctx, out, 1220, 1020, now + 0.42, 0.24, vol * 0.92, 'triangle');
        this.scheduleNote(ctx, out, 1080, 620, now + 0.68, 0.55, vol * 0.85, 'sawtooth');
        return 1650;

      case 'radar':
        this.scheduleNote(ctx, out, 1760, 1760, now, 0.08, vol * 0.9, 'sine');
        this.scheduleNote(ctx, out, 1760, 1760, now + 0.14, 0.08, vol * 0.9, 'sine');
        this.scheduleNote(ctx, out, 2093, 2093, now + 0.28, 0.12, vol, 'sine');
        return 920;

      case 'foghorn':
        this.scheduleNote(ctx, out, 110, 104, now, 0.92, vol * 0.95, 'sawtooth');
        this.scheduleNote(ctx, out, 165, 156, now, 0.92, vol * 0.6, 'triangle');
        return 1400;

      case 'pulse':
        this.scheduleNote(ctx, out, 980, 980, now, 0.14, vol, 'square');
        this.scheduleNote(ctx, out, 980, 980, now + 0.19, 0.14, vol, 'square');
        this.scheduleNote(ctx, out, 1320, 1320, now + 0.42, 0.22, vol * 0.95, 'triangle');
        return 960;

      case 'chime':
        this.scheduleNote(ctx, out, 1175, 1175, now, 0.34, vol * 0.9, 'triangle');
        this.scheduleNote(ctx, out, 1568, 1568, now + 0.2, 0.38, vol * 0.9, 'triangle');
        this.scheduleNote(ctx, out, 2093, 2093, now + 0.42, 0.46, vol * 0.85, 'sine');
        return 1250;

      case 'horizon':
        this.scheduleNote(ctx, out, 440, 740, now, 0.42, vol * 0.9, 'sawtooth');
        this.scheduleNote(ctx, out, 660, 1046, now + 0.4, 0.44, vol * 0.95, 'triangle');
        return 1180;
    }
  }

  public async preview(tone: AlarmTone, volume?: number): Promise<void> {
    if (typeof volume === 'number') {
      this.setVolume(volume);
    }
    await this.unlock();
    this.playPattern(tone, 0.95);
  }

  public async startLoop(tone: AlarmTone, options?: AlarmRingOptions): Promise<void> {
    this.stopLoop();
    this.isPlaying = true;
    this.activeTone = tone;
    this.setVolume(options?.volume ?? 100);
    this.vibrateEnabled = options?.vibrateEnabled ?? true;

    await this.unlock();
    await this.acquireWakeLock();

    const tick = () => {
      if (!this.isPlaying) return;
      const nextMs = this.playPattern(this.activeTone, 1.0);
      this.loopTimer = window.setTimeout(tick, nextMs);
    };

    tick();

    if (
      this.vibrateEnabled &&
      typeof navigator !== 'undefined' &&
      typeof navigator.vibrate === 'function'
    ) {
      const vibrate = () => {
        if (!this.isPlaying) return;
        try {
          navigator.vibrate([500, 180, 500, 180, 300]);
        } catch {
          // Vibration not supported or blocked.
        }
      };
      vibrate();
      this.vibrateTimer = window.setInterval(vibrate, 1900);
    }
  }

  public stopLoop(): void {
    this.isPlaying = false;
    if (this.loopTimer !== null) {
      window.clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    if (this.vibrateTimer !== null) {
      window.clearInterval(this.vibrateTimer);
      this.vibrateTimer = null;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore.
      }
    }
    this.releaseWakeLock();
  }

  private async acquireWakeLock(): Promise<void> {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && !this.wakeLock) {
        this.wakeLock = await nav.wakeLock.request('screen');
      }
    } catch {
      // Wake lock unavailable or denied in background tab.
    }
  }

  private releaseWakeLock(): void {
    if (this.wakeLock) {
      this.wakeLock.release().catch(() => undefined);
      this.wakeLock = null;
    }
  }
}
