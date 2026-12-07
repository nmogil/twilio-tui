// AudioDevice — wraps two long-lived ffmpeg/ffplay subprocesses for
// raw μ-law/8000Hz/mono audio I/O against the system default device.
//
//   playback: ffplay reads μ-law from stdin and plays to default output
//   capture:  ffmpeg avfoundation reads default mic, emits μ-law on stdout
//
// We use ffplay rather than sox for playback because sox dies after
// ~500 ms when fed via Bun's pipe (a sox/CoreAudio interaction with
// drip-fed input that does not happen via shell pipes). ffplay handles
// streaming pipe input gracefully.
//
// Requires `ffmpeg` (which provides both `ffmpeg` and `ffplay`) on
// the PATH: `brew install ffmpeg` on macOS.
//
// On macOS, the input device defaults to `:default` (system default
// mic). Override with TWILIO_TUI_AUDIO_INPUT (e.g. `:1` for built-in
// mic, `:6` for a USB headset — list devices with
// `ffmpeg -f avfoundation -list_devices true -i ""`).

import { vlog } from "./log";
import { loadConfig } from "../config";

type Listener<A extends unknown[]> = (...args: A) => void;

export type AudioProcessName = "playback" | "capture";

export interface AudioDeviceEvents {
  incoming: [frame: Uint8Array];
  error: [err: Error];
  exit: [which: AudioProcessName, code: number | null];
}

export interface AudioDeviceInfo {
  index: string;
  name: string;
  type: "audio" | "video";
}

export async function listAudioDevices(): Promise<AudioDeviceInfo[]> {
  try {
    const proc = Bun.spawn({
      cmd: ["ffmpeg", "-f", "avfoundation", "-list_devices", "true", "-i", ""],
      stdout: "pipe",
      stderr: "pipe",
    });
    const stderr = await new Response(proc.stderr).text();
    await proc.exited;

    const devices: AudioDeviceInfo[] = [];
    let inAudioSection = false;
    for (const line of stderr.split("\n")) {
      if (line.includes("AVFoundation audio devices:")) {
        inAudioSection = true;
        continue;
      }
      if (line.includes("AVFoundation video devices:")) {
        inAudioSection = false;
        continue;
      }
      if (!inAudioSection) continue;
      const match = line.match(/\[(\d+)\]\s+(.+)/);
      if (match) {
        devices.push({ index: match[1], name: match[2].trim(), type: "audio" });
      }
    }
    return devices;
  } catch {
    return [];
  }
}

const FRAME_BYTES = 160; // 20 ms @ 8000Hz μ-law mono
const PLAYBACK_FLUSH_EVERY = 1; // flush after every frame for low latency

type SubprocessWithPipes = ReturnType<typeof Bun.spawn>;

interface FileSinkLike {
  write(data: Uint8Array | string): number;
  flush(): void | Promise<number>;
  end(): void;
}

export class AudioDevice {
  private playback: SubprocessWithPipes | null = null;
  private capture: SubprocessWithPipes | null = null;
  private playbackSink: FileSinkLike | null = null;
  private writesSinceFlush = 0;
  private captureRemainder = new Uint8Array(0);
  private listeners: {
    [K in keyof AudioDeviceEvents]: Set<Listener<AudioDeviceEvents[K]>>;
  } = {
    incoming: new Set(),
    error: new Set(),
    exit: new Set(),
  };
  private starting: Promise<void> | null = null;

  on<K extends keyof AudioDeviceEvents>(
    ev: K,
    cb: Listener<AudioDeviceEvents[K]>
  ): void {
    this.listeners[ev].add(cb as Listener<AudioDeviceEvents[K]>);
  }

  off<K extends keyof AudioDeviceEvents>(
    ev: K,
    cb: Listener<AudioDeviceEvents[K]>
  ): void {
    this.listeners[ev].delete(cb as Listener<AudioDeviceEvents[K]>);
  }

  private emit<K extends keyof AudioDeviceEvents>(
    ev: K,
    ...args: AudioDeviceEvents[K]
  ): void {
    for (const cb of this.listeners[ev]) {
      try {
        (cb as (...a: AudioDeviceEvents[K]) => void)(...args);
      } catch (err) {
        vlog("audio", "listener error", String(err));
      }
    }
  }

  isRunning(): boolean {
    return this.playback !== null && this.capture !== null;
  }

  async start(): Promise<void> {
    if (this.isRunning()) {
      vlog("audio", "start: already running");
      return;
    }
    if (this.starting) return this.starting;
    this.starting = this.startInternal();
    try {
      await this.starting;
    } finally {
      this.starting = null;
    }
  }

  private async startInternal(): Promise<void> {
    const config = loadConfig();
    const configuredInput = config.audio?.inputDevice;
    const audioInput = process.env.TWILIO_TUI_AUDIO_INPUT
      ?? (configuredInput ? `:${configuredInput}` : ":default");

    vlog("audio", "spawning ffplay playback");
    // Playback: ffplay reads raw μ-law from stdin and plays it to the
    // default output device. The low-latency flags are critical: by
    // default ffplay buffers seconds of audio (it's tuned for media
    // files, not real-time streaming).
    //   -fflags nobuffer    don't buffer the input format
    //   -flags low_delay    decoder low-delay mode
    //   -probesize 32       minimum probe size
    //   -analyzeduration 0  don't analyze, just play
    //   -sync audio         clock-sync to the audio stream itself
    try {
      this.playback = Bun.spawn({
        cmd: [
          "ffplay",
          "-loglevel",
          "warning",
          "-nodisp",
          "-autoexit",
          "-fflags",
          "nobuffer",
          "-flags",
          "low_delay",
          "-probesize",
          "32",
          "-analyzeduration",
          "0",
          "-sync",
          "audio",
          "-f",
          "mulaw",
          "-ar",
          "8000",
          "-i",
          "pipe:0",
        ],
        stdin: "pipe",
        stdout: "ignore",
        stderr: "ignore",
      });
      vlog("audio", `playback pid=${this.playback.pid}`);
    } catch (err) {
      const e = new Error(
        `failed to spawn ffplay (is ffmpeg installed? brew install ffmpeg): ${(err as Error).message}`
      );
      vlog("audio", "playback spawn failed", String(err));
      this.emit("error", e);
      throw e;
    }

    vlog("audio", `spawning ffmpeg capture (input=${audioInput})`);
    // Capture: ffmpeg avfoundation reads from the default mic and emits
    // raw μ-law @ 8000Hz mono on stdout.
    try {
      this.capture = Bun.spawn({
        cmd: [
          "ffmpeg",
          "-loglevel",
          "warning",
          "-f",
          "avfoundation",
          "-i",
          audioInput,
          "-ar",
          "8000",
          "-ac",
          "1",
          "-f",
          "mulaw",
          "-",
        ],
        stdin: "ignore",
        stdout: "pipe",
        stderr: "ignore",
      });
      vlog("audio", `capture pid=${this.capture.pid}`);
    } catch (err) {
      try {
        this.playback?.kill();
      } catch {
        /* ignore */
      }
      this.playback = null;
      const e = new Error(`failed to spawn ffmpeg capture: ${(err as Error).message}`);
      vlog("audio", "capture spawn failed", String(err));
      this.emit("error", e);
      throw e;
    }

    // The FileSink for playback is just `proc.stdin` directly when
    // we spawned with `stdin: "pipe"`.
    this.playbackSink = this.playback.stdin as unknown as FileSinkLike;
    this.writesSinceFlush = 0;

    // Drain capture stdout into 160-byte frames.
    void this.pumpCapture();

    // Watch for unexpected exits.
    void this.playback.exited.then((code) => {
      vlog("audio", `playback exited code=${code}`);
      this.playback = null;
      this.playbackSink = null;
      this.emit("exit", "playback", code);
    });
    void this.capture.exited.then((code) => {
      vlog("audio", `capture exited code=${code}`);
      this.capture = null;
      this.emit("exit", "capture", code);
    });

    vlog("audio", "audio device ready");
  }

  private async pumpCapture(): Promise<void> {
    const proc = this.capture;
    if (!proc || !proc.stdout) return;
    const stdout = proc.stdout as ReadableStream<Uint8Array>;
    const reader = stdout.getReader();
    vlog("audio", "capture pump started");
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.length === 0) continue;
        this.handleCaptureChunk(value);
      }
    } catch (err) {
      vlog("audio", "capture pump error", String(err));
      this.emit("error", new Error(`capture read failed: ${(err as Error).message}`));
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
      vlog("audio", "capture pump ended");
    }
  }

  private handleCaptureChunk(chunk: Uint8Array): void {
    let buf: Uint8Array;
    if (this.captureRemainder.length === 0) {
      buf = chunk;
    } else {
      buf = new Uint8Array(this.captureRemainder.length + chunk.length);
      buf.set(this.captureRemainder, 0);
      buf.set(chunk, this.captureRemainder.length);
    }

    let offset = 0;
    while (buf.length - offset >= FRAME_BYTES) {
      const frame = buf.slice(offset, offset + FRAME_BYTES);
      offset += FRAME_BYTES;
      this.emit("incoming", frame);
    }

    if (offset < buf.length) {
      this.captureRemainder = buf.slice(offset);
    } else {
      this.captureRemainder = new Uint8Array(0);
    }
  }

  writeOutgoing(frame: Uint8Array): void {
    const sink = this.playbackSink;
    if (!sink) return;
    try {
      sink.write(frame);
      this.writesSinceFlush++;
      if (this.writesSinceFlush >= PLAYBACK_FLUSH_EVERY) {
        this.writesSinceFlush = 0;
        const r = sink.flush();
        // FileSink.flush returns void or a Promise<number>; ignore either.
        if (r && typeof (r as Promise<unknown>).then === "function") {
          (r as Promise<unknown>).catch((err: unknown) => {
            vlog("audio", "flush failed", String(err));
          });
        }
      }
    } catch (err) {
      vlog("audio", "write failed", String(err));
      this.emit(
        "error",
        new Error(`playback write failed: ${(err as Error).message}`)
      );
    }
  }

  async stop(): Promise<void> {
    vlog("audio", "stop()");
    const playback = this.playback;
    const capture = this.capture;
    this.playback = null;
    this.capture = null;
    try {
      this.playbackSink?.end();
    } catch {
      /* ignore */
    }
    this.playbackSink = null;
    this.captureRemainder = new Uint8Array(0);
    try {
      playback?.kill();
    } catch {
      /* ignore */
    }
    try {
      capture?.kill();
    } catch {
      /* ignore */
    }
    await Promise.allSettled([
      playback?.exited ?? Promise.resolve(0),
      capture?.exited ?? Promise.resolve(0),
    ]);
    vlog("audio", "stop complete");
  }
}
