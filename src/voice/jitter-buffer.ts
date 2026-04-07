// Small jitter buffer for inbound 20ms μ-law frames.
//
// Twilio delivers 160-byte frames in order over WebSocket. The buffer
// absorbs network jitter so the 20ms playback tick can pop frames at a
// steady cadence. On overflow we drop the oldest frame (catch-up). On
// underflow we return a silence frame and increment a counter so the
// TUI can surface "audio is starving".

import { muLawSilenceFrame, MU_LAW_SILENCE_BYTE } from "./mulaw";

export interface JitterBufferOptions {
  frameBytes?: number;
  targetFrames?: number;
  maxFrames?: number;
}

export interface JitterBufferStats {
  pushed: number;
  popped: number;
  underruns: number;
  overruns: number;
  size: number;
}

export class JitterBuffer {
  private readonly frameBytes: number;
  private readonly targetFrames: number;
  private readonly maxFrames: number;
  private queue: Uint8Array[] = [];
  private silence: Uint8Array;
  private _pushed = 0;
  private _popped = 0;
  private _underruns = 0;
  private _overruns = 0;

  constructor(opts: JitterBufferOptions = {}) {
    this.frameBytes = opts.frameBytes ?? 160;
    this.targetFrames = opts.targetFrames ?? 4;
    this.maxFrames = opts.maxFrames ?? 12;
    this.silence = muLawSilenceFrame(this.frameBytes);
  }

  push(frame: Uint8Array): void {
    // If the frame size is wrong, slice/pad to expected size so we
    // never write a misaligned chunk to the playback path.
    let f = frame;
    if (f.length !== this.frameBytes) {
      const fixed = new Uint8Array(this.frameBytes);
      fixed.fill(MU_LAW_SILENCE_BYTE);
      fixed.set(f.subarray(0, Math.min(f.length, this.frameBytes)));
      f = fixed;
    }
    this.queue.push(f);
    this._pushed++;
    while (this.queue.length > this.maxFrames) {
      this.queue.shift();
      this._overruns++;
    }
  }

  pop(): Uint8Array {
    const f = this.queue.shift();
    if (!f) {
      this._underruns++;
      return this.silence;
    }
    this._popped++;
    return f;
  }

  size(): number {
    return this.queue.length;
  }

  isPrimed(): boolean {
    return this.queue.length >= this.targetFrames;
  }

  reset(): void {
    this.queue = [];
  }

  stats(): JitterBufferStats {
    return {
      pushed: this._pushed,
      popped: this._popped,
      underruns: this._underruns,
      overruns: this._overruns,
      size: this.queue.length,
    };
  }
}
