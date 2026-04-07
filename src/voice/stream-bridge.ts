// StreamBridge — owns Twilio Media Streams sessions and wires them
// to the AudioDevice via a JitterBuffer.
//
// Twilio frame protocol (text JSON over WebSocket):
//   { event: "connected", protocol, version }
//   { event: "start", sequenceNumber, start: { streamSid, callSid, ... }, streamSid }
//   { event: "media", sequenceNumber, media: { track, chunk, timestamp, payload(b64) }, streamSid }
//   { event: "stop", sequenceNumber, stop: { accountSid, callSid }, streamSid }
//
// Outgoing frames (us → Twilio):
//   { event: "media", streamSid, media: { payload(b64) } }

import type { ServerWebSocket } from "bun";
import { AudioDevice } from "./audio-device";
import { vlog, vlogReset } from "./log";

export type SessionEndReason = "stop" | "ws-close" | "audio-error" | "swap";

export interface BridgeSession {
  callSid: string;
  streamSid: string;
  startedAt: number;
}

interface ActiveSession extends BridgeSession {
  ws: ServerWebSocket<WsData>;
  incomingListener: (frame: Uint8Array) => void;
  rxFrameCount: number;
  txFrameCount: number;
}

export interface WsData {
  agentId: string;
}

type Listener<A extends unknown[]> = (...args: A) => void;

export interface StreamBridgeEvents {
  sessionStarted: [session: BridgeSession];
  sessionEnded: [session: BridgeSession, reason: SessionEndReason];
  parkRequested: [callSid: string]; // a second call needs parking
  rejectRequested: [callSid: string]; // a third+ call should be rejected
  error: [err: Error];
}

export class StreamBridge {
  private readonly audio: AudioDevice;
  private active: ActiveSession | null = null;
  private muted = false;
  private listeners: {
    [K in keyof StreamBridgeEvents]: Set<Listener<StreamBridgeEvents[K]>>;
  } = {
    sessionStarted: new Set(),
    sessionEnded: new Set(),
    parkRequested: new Set(),
    rejectRequested: new Set(),
    error: new Set(),
  };
  private parkedCallSids = new Set<string>();

  constructor(audio: AudioDevice) {
    this.audio = audio;
    this.audio.on("error", (err) => this.emit("error", err));
    this.audio.on("exit", (which, code) => {
      if (this.active) {
        this.emit(
          "error",
          new Error(`sox ${which} exited unexpectedly (code=${code})`)
        );
        this.endActive("audio-error");
      }
    });
  }

  on<K extends keyof StreamBridgeEvents>(
    ev: K,
    cb: Listener<StreamBridgeEvents[K]>
  ): void {
    this.listeners[ev].add(cb as Listener<StreamBridgeEvents[K]>);
  }

  off<K extends keyof StreamBridgeEvents>(
    ev: K,
    cb: Listener<StreamBridgeEvents[K]>
  ): void {
    this.listeners[ev].delete(cb as Listener<StreamBridgeEvents[K]>);
  }

  private emit<K extends keyof StreamBridgeEvents>(
    ev: K,
    ...args: StreamBridgeEvents[K]
  ): void {
    for (const cb of this.listeners[ev]) {
      try {
        (cb as (...a: StreamBridgeEvents[K]) => void)(...args);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error("[stream-bridge] listener error:", err);
      }
    }
  }

  hasActiveSession(): boolean {
    return this.active !== null;
  }

  current(): BridgeSession | null {
    if (!this.active) return null;
    const { callSid, streamSid, startedAt } = this.active;
    return { callSid, streamSid, startedAt };
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  // Mark a SID as "this one is currently parked", so when its
  // start frame arrives later (after we updateCall it back to
  // <Connect><Stream>) we know to claim it as the active session.
  markSidAsRecoverable(callSid: string): void {
    this.parkedCallSids.delete(callSid);
  }

  endActiveForSwap(): void {
    if (!this.active) return;
    this.endActive("swap");
  }

  // ---- WebSocket lifecycle (called by Bun.serve) ----

  handleOpen(_ws: ServerWebSocket<WsData>): void {
    vlog("bridge", "ws opened");
    // Nothing to do until the "start" frame.
  }

  handleMessage(ws: ServerWebSocket<WsData>, raw: string | Buffer): void {
    let msg: TwilioFrame;
    try {
      const text = typeof raw === "string" ? raw : raw.toString("utf8");
      msg = JSON.parse(text) as TwilioFrame;
    } catch (err) {
      this.emit("error", new Error(`bad ws frame: ${(err as Error).message}`));
      return;
    }

    switch (msg.event) {
      case "connected":
        vlog("bridge", "frame: connected");
        return;

      case "start": {
        const startInfo = msg.start;
        if (!startInfo) return;
        const callSid = startInfo.callSid;
        const streamSid = msg.streamSid ?? startInfo.streamSid;
        if (!callSid || !streamSid) return;
        vlog(
          "bridge",
          `frame: start callSid=${callSid} streamSid=${streamSid}`
        );

        if (this.active) {
          // Second concurrent call. Ask voice-server to park it via
          // the REST API; close this WS so Twilio re-fetches TwiML.
          vlog(
            "bridge",
            `second call ${callSid} during active ${this.active.callSid} — parking`
          );
          this.parkedCallSids.add(callSid);
          this.emit("parkRequested", callSid);
          try {
            ws.close(1013, "park");
          } catch {
            /* ignore */
          }
          return;
        }

        void this.startActive(ws, callSid, streamSid);
        return;
      }

      case "media": {
        if (!this.active) return;
        if (!msg.media || !msg.media.payload) return;
        try {
          const bytes = base64ToBytes(msg.media.payload);
          // Write directly to the audio device. Twilio sends frames at
          // 50 Hz already-paced; ffplay's audio device clock handles
          // playback timing. A jitter buffer + setInterval tick adds
          // ~240 ms of latency for no real benefit.
          this.audio.writeOutgoing(bytes);
          this.active.rxFrameCount++;
          if (this.active.rxFrameCount === 1) {
            vlog("bridge", "first rx media frame");
          } else if (this.active.rxFrameCount % 250 === 0) {
            vlog("bridge", `rx ${this.active.rxFrameCount} frames`);
          }
        } catch (err) {
          vlog("bridge", "media decode failed", String(err));
          this.emit(
            "error",
            new Error(`media decode failed: ${(err as Error).message}`)
          );
        }
        return;
      }

      case "stop":
        vlog("bridge", "frame: stop");
        if (this.active && this.active.ws === ws) {
          this.endActive("stop");
        }
        return;

      case "mark":
        return;
    }
  }

  handleClose(ws: ServerWebSocket<WsData>): void {
    vlog("bridge", "ws closed");
    if (this.active && this.active.ws === ws) {
      this.endActive("ws-close");
    }
  }

  // ---- Internals ----

  private async startActive(
    ws: ServerWebSocket<WsData>,
    callSid: string,
    streamSid: string
  ): Promise<void> {
    vlogReset();
    vlog("bridge", `startActive callSid=${callSid}`);
    try {
      if (!this.audio.isRunning()) {
        await this.audio.start();
      }
    } catch (err) {
      vlog("bridge", "audio start failed", String(err));
      this.emit(
        "error",
        new Error(`audio device start failed: ${(err as Error).message}`)
      );
      try {
        ws.close(1011, "audio");
      } catch {
        /* ignore */
      }
      return;
    }

    const session: ActiveSession = {
      callSid,
      streamSid,
      startedAt: Date.now(),
      ws,
      incomingListener: () => {},
      rxFrameCount: 0,
      txFrameCount: 0,
    };

    const incomingListener = (frame: Uint8Array) => {
      if (!this.active || this.active.ws !== ws) return;
      if (this.muted) return;
      const payload = bytesToBase64(frame);
      try {
        ws.send(
          JSON.stringify({
            event: "media",
            streamSid,
            media: { payload },
          })
        );
        session.txFrameCount++;
        if (session.txFrameCount === 1) {
          vlog("bridge", "first tx media frame");
        } else if (session.txFrameCount % 250 === 0) {
          vlog("bridge", `tx ${session.txFrameCount} frames`);
        }
      } catch (err) {
        vlog("bridge", "ws.send failed", String(err));
      }
    };
    session.incomingListener = incomingListener;
    this.audio.on("incoming", incomingListener);

    this.active = session;
    vlog("bridge", "session active, awaiting frames");
    this.emit("sessionStarted", {
      callSid,
      streamSid,
      startedAt: session.startedAt,
    });
  }

  private endActive(reason: SessionEndReason): void {
    const s = this.active;
    if (!s) return;
    this.active = null;

    vlog(
      "bridge",
      `endActive reason=${reason} rx=${s.rxFrameCount} tx=${s.txFrameCount} duration=${Math.round((Date.now() - s.startedAt) / 1000)}s`
    );

    this.audio.off("incoming", s.incomingListener);
    try {
      s.ws.close(1000, "session end");
    } catch {
      /* ignore */
    }

    this.emit(
      "sessionEnded",
      { callSid: s.callSid, streamSid: s.streamSid, startedAt: s.startedAt },
      reason
    );
  }
}

// ---- Twilio frame typing ----

interface TwilioStartInfo {
  streamSid: string;
  callSid: string;
  accountSid?: string;
  tracks?: string[];
  mediaFormat?: {
    encoding?: string;
    sampleRate?: number;
    channels?: number;
  };
}

interface TwilioMediaInfo {
  track?: string;
  chunk?: string;
  timestamp?: string;
  payload: string;
}

interface TwilioFrame {
  event: "connected" | "start" | "media" | "stop" | "mark";
  sequenceNumber?: string;
  streamSid?: string;
  start?: TwilioStartInfo;
  media?: TwilioMediaInfo;
  stop?: { accountSid?: string; callSid?: string };
}

// ---- base64 helpers ----

function base64ToBytes(b64: string): Uint8Array {
  // Bun supports atob; for binary safety we use Buffer.
  return new Uint8Array(Buffer.from(b64, "base64"));
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
