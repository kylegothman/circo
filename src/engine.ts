import * as Tone from 'tone';
import { COLS, ROWS, clipUrl, type Pack } from './pack';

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
  private filter!: Tone.Filter;
  private delay!: Tone.FeedbackDelay;
  private playing: (number | null)[] = ROWS.map(() => null);
  private t0: number | null = null;
  private busyUntil = 0;
  ready = false;
  /** How many of the pack's clips loaded. 0 means the audio files are not in the repo yet. */
  loaded = 0;

  constructor(readonly pack: Pack) {
    this.barDur = (60 / pack.bpm) * 4;
    this.loopDur = this.barDur * pack.bars;
  }

  /** Must be called from a tap: browsers only allow audio to start from a user gesture. */
  async start(): Promise<void> {
    if (this.ready) return;
    await Tone.start();
    this.delay = new Tone.FeedbackDelay({ delayTime: (60 / this.pack.bpm) * 0.75, feedback: 0.35, wet: 0 }).toDestination();
    this.filter = new Tone.Filter({ type: 'lowpass', frequency: 18000, Q: 1 }).connect(this.delay);
    this.channels = ROWS.map(() => new Tone.Channel({ volume: 0 }).connect(this.filter));
    this.players = await Promise.all(
      ROWS.map((_, r) =>
        Promise.all(
          Array.from({ length: COLS }, async (_, c) => {
            try {
              const buffer = await Tone.ToneAudioBuffer.fromUrl(clipUrl(this.pack, r, c));
              this.loaded += 1;
              return new Tone.Player({ url: buffer, loop: true }).connect(this.channels[r]);
            } catch {
              return null;
            }
          }),
        ),
      ),
    );
    this.ready = true;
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

  /** Switch a row to clip `col` (or silence it with null) at audio time `at`. */
  setRow(row: number, col: number | null, at: number): void {
    const prev = this.playing[row];
    if (prev !== null) this.players[row]?.[prev]?.stop(at);
    if (col !== null) {
      const player = this.players[row]?.[col];
      if (player) {
        const offset = (((at - (this.t0 ?? at)) % this.loopDur) + this.loopDur) % this.loopDur;
        player.start(at, offset % player.buffer.duration);
      }
    }
    if (col === null) this.busyUntil = Math.max(this.busyUntil, at);
    this.playing[row] = col;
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
