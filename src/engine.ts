import * as Tone from 'tone';
import { COLS, ROWS, clipUrl, isShot, type Pack } from './pack';

/** Number of spectrum bands handed to the pad visualizer. */
export const BANDS = 12;

/**
 * Loop playback. Every clip is the same number of bars at the same tempo, so
 * rows stay in sync as long as each one starts on a bar line with the right
 * offset into its loop. `t0` is the audio-clock time of bar 1.
 */
export class Engine {
  readonly barDur: number;
  readonly loopDur: number;
  private players: (Tone.Player | null)[][] = [];
  private channels: Tone.Channel[] = [];
  private analysers: Tone.Analyser[] = [];
  private bins = new Float32Array(BANDS);
  private filter!: Tone.Filter;
  private delay!: Tone.FeedbackDelay;
  /** What each row is meant to play once every queued change has landed. */
  private playing: (number | null)[] = ROWS.map(() => null);
  /** What each row's players have actually been told to play. */
  private sounding: (number | null)[] = ROWS.map(() => null);
  private commitTimers: (number | undefined)[] = [];
  private t0: number | null = null;
  private busyUntil = 0;
  private starting: Promise<void> | null = null;
  ready = false;
  /** How many of the pack's clips loaded. 0 means the audio files are not in the repo yet. */
  loaded = 0;

  constructor(readonly pack: Pack) {
    this.barDur = (60 / pack.bpm) * 4;
    this.loopDur = this.barDur * pack.bars;
  }

  /** Must be called from a tap: browsers only allow audio to start from a user gesture. */
  start(): Promise<void> {
    this.starting ??= this.load();
    return this.starting;
  }

  private async load(): Promise<void> {
    await Tone.start();
    this.delay = new Tone.FeedbackDelay({ delayTime: (60 / this.pack.bpm) * 0.75, feedback: 0.35, wet: 0 }).toDestination();
    this.filter = new Tone.Filter({ type: 'lowpass', frequency: 18000, Q: 1 }).connect(this.delay);
    this.channels = ROWS.map(() => new Tone.Channel({ volume: 0 }).connect(this.filter));
    this.analysers = this.channels.map((ch) => {
      const a = new Tone.Analyser({ type: 'fft', size: 64, smoothing: 0.75 });
      ch.connect(a);
      return a;
    });
    this.players = await Promise.all(
      ROWS.map((_, r) =>
        Promise.all(
          Array.from({ length: COLS }, async (_, c) => {
            try {
              const buffer = await Tone.ToneAudioBuffer.fromUrl(clipUrl(this.pack, r, c));
              this.loaded += 1;
              if (isShot(r)) return new Tone.Player({ url: buffer, loop: false }).connect(this.channels[r]);
              const player = new Tone.Player({ url: buffer, loop: true }).connect(this.channels[r]);
              // Loop on an exact number of bars so encoder padding at the end of a file never adds a gap.
              const bars = Math.max(1, Math.round(buffer.duration / this.barDur));
              player.loopEnd = Math.min(buffer.duration, bars * this.barDur);
              return player;
            } catch {
              return null;
            }
          }),
        ),
      ),
    );
    this.ready = true;
  }

  /** Silence everything and free the audio nodes. The engine cannot be used afterwards. */
  dispose(): void {
    this.ready = false;
    this.commitTimers.forEach((id) => window.clearTimeout(id));
    this.players.flat().forEach((p) => p?.dispose());
    [...this.channels, ...this.analysers].forEach((n) => n.dispose());
    this.filter?.dispose();
    this.delay?.dispose();
    this.players = [];
    this.channels = [];
    this.analysers = [];
  }

  /** Audio-clock time of the next bar line (or "now" if nothing is playing yet). */
  nextBar(): number {
    const now = Tone.now();
    if (this.t0 === null || (now >= this.busyUntil && this.playing.every((c) => c === null))) {
      this.t0 = now + 0.06;
      return this.t0;
    }
    const bars = Math.ceil((now + 0.03 - this.t0) / this.barDur);
    return this.t0 + bars * this.barDur;
  }

  now(): number {
    return Tone.now() + 0.02;
  }

  /** Seconds from now until `time` on the audio clock. */
  until(time: number): number {
    return Math.max(0, time - Tone.now());
  }

  /** Seconds into the 4-bar loop right now, for drawing the pad hands in step with the audio. */
  loopPosition(): number {
    if (this.t0 === null) return 0;
    const pos = (Tone.now() - this.t0) % this.loopDur;
    return pos < 0 ? 0 : pos;
  }

  /**
   * Switch a row to clip `col` (or silence it with null) at audio time `at`.
   *
   * The change is only handed to the audio clock just before `at`. Until then a later call for the
   * same row simply replaces it, so tapping several pads in one bar can never leave a player with a
   * start and a stop scheduled for the same instant.
   */
  setRow(row: number, col: number | null, at: number): void {
    window.clearTimeout(this.commitTimers[row]);
    if (col === null) this.busyUntil = Math.max(this.busyUntil, at);
    this.playing[row] = col;
    const commit = () => {
      if (!this.ready) return;
      const current = this.sounding[row];
      if (current === col) return;
      const when = Math.max(at, Tone.now() + 0.005);
      if (current !== null) this.players[row]?.[current]?.stop(when);
      if (col !== null) {
        const player = this.players[row]?.[col];
        if (player) {
          const offset = (((when - (this.t0 ?? when)) % this.loopDur) + this.loopDur) % this.loopDur;
          player.start(when, offset % (Number(player.loopEnd) || player.buffer.duration));
        }
      }
      this.sounding[row] = col;
    };
    const wait = (at - Tone.now() - 0.08) * 1000;
    if (wait <= 0) commit();
    else this.commitTimers[row] = window.setTimeout(commit, wait);
  }

  /**
   * Spectrum of one row as BANDS values from 0 to 1, low frequencies first.
   * With no audio loaded it returns a soft pulse on the beat so the pads still move.
   * The returned array is reused between calls.
   */
  levels(row: number): Float32Array {
    const out = this.bins;
    if (this.loaded === 0 || !this.analysers[row]) {
      const beat = (60 / this.pack.bpm);
      const t = ((this.loopPosition() + row * 0.031) % beat) / beat;
      const kick = Math.exp(-5 * t);
      for (let i = 0; i < BANDS; i++) out[i] = kick * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.7 + row * 2.3)));
      return out;
    }
    const fft = this.analysers[row].getValue() as Float32Array;
    // Log-spaced bands across the 32 FFT bins, mapped from roughly -85 dB..-20 dB to 0..1.
    for (let i = 0; i < BANDS; i++) {
      const lo = Math.floor(Math.pow(fft.length, i / BANDS));
      const hi = Math.max(lo + 1, Math.floor(Math.pow(fft.length, (i + 1) / BANDS)));
      let peak = -Infinity;
      for (let b = lo; b < hi && b < fft.length; b++) peak = Math.max(peak, fft[b]);
      out[i] = Math.min(1, Math.max(0, (peak + 85) / 65));
    }
    return out;
  }

  /**
   * Play a one-shot once, snapped forward to the next 16th note when a groove is running.
   * Returns how long it will sound, in seconds from now, or 0 if that sound is not loaded.
   */
  fire(row: number, col: number): number {
    const player = this.players[row]?.[col];
    if (!player) return 0;
    const now = Tone.now() + 0.01;
    let at = now;
    if (this.t0 !== null && this.playing.some((c) => c !== null)) {
      const step = this.barDur / 16;
      at = this.t0 + Math.ceil((now - this.t0) / step) * step;
    }
    player.stop(at);
    player.start(at);
    return at - Tone.now() + player.buffer.duration;
  }

  /** Cut off every one-shot that is still ringing. */
  stopShots(): void {
    this.players.forEach((row, r) => {
      if (isShot(r)) row.forEach((p) => p?.stop());
    });
  }

  setVolume(row: number, db: number): void {
    this.channels[row]?.volume.rampTo(db, 0.05);
  }

  setMute(row: number, mute: boolean): void {
    if (this.channels[row]) this.channels[row].mute = mute;
  }

  /** x and y are 0 to 1. x opens the filter left to right, y adds echo bottom to top. */
  setXY(x: number, y: number): void {
    if (!this.ready) return;
    this.filter.frequency.rampTo(200 * Math.pow(90, x), 0.05);
    this.delay.wet.rampTo(y * 0.6, 0.05);
  }
}
