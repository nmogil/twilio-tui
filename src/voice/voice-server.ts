// voice-server.ts — composition root for the softphone.
//
// Owns:
//  - one Bun.serve instance (HTTP TwiML + WebSocket Media Stream)
//  - one AudioDevice (sox playback + capture subprocesses)
//  - one StreamBridge (per-call session)
//  - optionally a cloudflared Tunnel
//
// Exposes a module-singleton `voiceServer` consumed by use-voice.ts.

import { AudioDevice } from "./audio-device";
import { StreamBridge, type WsData, type AudioLevels } from "./stream-bridge";
import { vlog } from "./log";
import { createCloudflaredTunnel, type Tunnel } from "./tunnel";
import { createNgrokTunnel } from "./ngrok-tunnel";
import { autoBind, autoUnbind, type OriginalWebhooks } from "./auto-bind";
import {
  twimlConnectStream,
  twimlDnd,
  twimlParkConference,
  twimlReject,
  twimlRingWait,
  DEFAULT_HOLD_MUSIC_TWIML_URL,
} from "./twiml-server";
import { updateCall } from "../twilio/calls";
import { startRecording, stopRecording } from "../twilio/recordings";
import { VOICE_DEFAULT_PORT, VOICE_DEFAULT_AGENT_ID } from "../constants";
import {
  createCallSession,
  isTerminalState,
  type CallSession,
  type CallDirection,
  type CallState,
} from "./call-session";

export type VoiceStatus =
  | "stopped"
  | "starting"
  | "ready"
  | "in-call"
  | "error";

export interface RecordingState {
  active: boolean;
  sid: string | null;
  startedAt: number | null;
}

export interface StatusCallbackEvent {
  callSid: string;
  callStatus: string;
  direction: string;
  from: string;
  to: string;
  duration: string | null;
  timestamp: string | null;
}

export interface InboundSmsEvent {
  messageSid: string;
  from: string;
  to: string;
  body: string;
  numMedia: number;
  receivedAt: number;
}

export interface VoiceServerState {
  status: VoiceStatus;
  publicUrl: string | null; // https://...
  wsPublicHost: string | null; // host portion (no scheme)
  sessions: Map<string, CallSession>;
  activeCallSid: string | null;
  parkedCallSid: string | null;
  incomingCallSid: string | null;
  incomingFrom: string | null;
  incomingStartedAt: number | null;
  inboundSms: InboundSmsEvent | null;
  muted: boolean;
  outputVolume: number;
  audioLevels: AudioLevels | null;
  recording: RecordingState;
  dndEnabled: boolean;
  error: string | null;
}

export interface VoiceServer {
  start(): Promise<void>;
  stop(): Promise<void>;
  getState(): VoiceServerState;
  subscribe(cb: (state: VoiceServerState) => void): () => void;
  setMuted(m: boolean): void;
  setOutputVolume(v: number): void;
  adjustVolume(delta: number): void;
  toggleRecording(): Promise<void>;
  toggleDnd(): void;
  sendDtmf(digit: string): void;
  answerIncoming(): void;
  rejectIncoming(): Promise<void>;
  swapToParked(): Promise<void>;
  getOutboundTwimlUrl(): string | null;
  getInboundTwimlUrl(): string | null;
  getActiveSession(): CallSession | null;
  getParkedSession(): CallSession | null;
  getRingingSession(): CallSession | null;
  dismissSms(): void;
}

const RECORDING_IDLE: RecordingState = { active: false, sid: null, startedAt: null };

class VoiceServerImpl implements VoiceServer {
  private state: VoiceServerState = {
    status: "stopped",
    publicUrl: null,
    wsPublicHost: null,
    sessions: new Map(),
    activeCallSid: null,
    parkedCallSid: null,
    incomingCallSid: null,
    incomingFrom: null,
    incomingStartedAt: null,
    inboundSms: null,
    muted: false,
    outputVolume: 1.0,
    audioLevels: null,
    recording: RECORDING_IDLE,
    dndEnabled: false,
    error: null,
  };
  private subscribers = new Set<(s: VoiceServerState) => void>();
  private server: Bun.Server<WsData> | null = null;
  private tunnel: Tunnel | null = null;
  private audio = new AudioDevice();
  private bridge = new StreamBridge(this.audio);
  private agentId = process.env.TWILIO_TUI_AGENT_ID ?? VOICE_DEFAULT_AGENT_ID;
  private port =
    Number(process.env.TWILIO_TUI_VOICE_PORT ?? "") || VOICE_DEFAULT_PORT;
  private signalHandlerInstalled = false;
  private originalWebhooks: OriginalWebhooks[] = [];
  private ringTimeout =
    Number(process.env.TWILIO_TUI_RING_TIMEOUT ?? "") || 25;
  private ringTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.bridge.on("sessionStarted", (s) => {
      this.updateSession(s.callSid, { state: "in-call", connectedAt: Date.now() });
      this.update({
        status: "in-call",
        activeCallSid: s.callSid,
        error: null,
      });
    });
    this.bridge.on("sessionEnded", (s, _reason) => {
      this.updateSession(s.callSid, { state: "completed", endedAt: Date.now() });
      this.scheduleSessionCleanup(s.callSid);
      this.update({
        status: "ready",
        activeCallSid: null,
        recording: RECORDING_IDLE,
      });
    });
    this.bridge.on("parkRequested", (callSid) => {
      void this.parkCall(callSid);
    });
    this.bridge.on("rejectRequested", (callSid) => {
      void updateCall(callSid, { twiml: twimlReject() });
    });
    this.bridge.on("audioLevels", (levels) => {
      this.update({ audioLevels: levels, outputVolume: levels.outputVolume });
    });
    this.bridge.on("error", (err) => {
      this.update({
        status: "error",
        error: err.message,
      });
    });
  }

  // ---- public API ----

  getState(): VoiceServerState {
    return { ...this.state, sessions: new Map(this.state.sessions) };
  }

  subscribe(cb: (state: VoiceServerState) => void): () => void {
    this.subscribers.add(cb);
    cb(this.getState());
    return () => {
      this.subscribers.delete(cb);
    };
  }

  setMuted(m: boolean): void {
    this.bridge.setMuted(m);
    this.update({ muted: m });
  }

  setOutputVolume(v: number): void {
    this.bridge.setOutputVolume(v);
    this.update({ outputVolume: this.bridge.getOutputVolume() });
  }

  adjustVolume(delta: number): void {
    const current = this.bridge.getOutputVolume();
    this.bridge.setOutputVolume(current + delta);
    this.update({ outputVolume: this.bridge.getOutputVolume() });
  }

  async toggleRecording(): Promise<void> {
    const callSid = this.state.activeCallSid;
    if (!callSid) return;

    if (this.state.recording.active && this.state.recording.sid) {
      const result = await stopRecording(callSid, this.state.recording.sid);
      if (result.ok) {
        this.update({ recording: RECORDING_IDLE });
      } else {
        this.update({ error: `stop recording failed: ${result.error}` });
      }
    } else {
      const result = await startRecording(callSid);
      if (result.ok) {
        const rec = Array.isArray(result.data) ? result.data[0] : result.data;
        this.update({
          recording: {
            active: true,
            sid: rec?.sid ?? null,
            startedAt: Date.now(),
          },
        });
      } else {
        this.update({ error: `start recording failed: ${result.error}` });
      }
    }
  }

  toggleDnd(): void {
    this.update({ dndEnabled: !this.state.dndEnabled });
  }

  sendDtmf(digit: string): void {
    if (this.state.status !== "in-call") return;
    this.bridge.sendDtmf(digit);
  }

  answerIncoming(): void {
    const sid = this.state.incomingCallSid;
    if (!sid) return;
    this.clearRingTimer();
    this.updateSession(sid, { state: "answering" });
    this.update({
      incomingCallSid: null,
      incomingFrom: null,
      incomingStartedAt: null,
    });
    const connectUrl = this.state.publicUrl
      ? `${this.state.publicUrl}/voice/connect`
      : null;
    if (connectUrl) {
      void updateCall(sid, { url: connectUrl }).catch(() => {});
    }
  }

  async rejectIncoming(): Promise<void> {
    const sid = this.state.incomingCallSid;
    if (!sid) return;
    this.clearRingTimer();
    this.updateSession(sid, { state: "rejected", endedAt: Date.now() });
    this.scheduleSessionCleanup(sid);
    this.update({
      incomingCallSid: null,
      incomingFrom: null,
      incomingStartedAt: null,
    });
    await updateCall(sid, { twiml: twimlReject() }).catch(() => {});
  }

  getOutboundTwimlUrl(): string | null {
    if (!this.state.publicUrl) return null;
    return `${this.state.publicUrl}/voice/outbound`;
  }

  getInboundTwimlUrl(): string | null {
    if (!this.state.publicUrl) return null;
    return `${this.state.publicUrl}/voice/inbound`;
  }

  getActiveSession(): CallSession | null {
    if (!this.state.activeCallSid) return null;
    return this.state.sessions.get(this.state.activeCallSid) ?? null;
  }

  getParkedSession(): CallSession | null {
    if (!this.state.parkedCallSid) return null;
    return this.state.sessions.get(this.state.parkedCallSid) ?? null;
  }

  getRingingSession(): CallSession | null {
    if (!this.state.incomingCallSid) return null;
    return this.state.sessions.get(this.state.incomingCallSid) ?? null;
  }

  dismissSms(): void {
    this.update({ inboundSms: null });
  }

  async start(): Promise<void> {
    if (
      this.state.status === "ready" ||
      this.state.status === "in-call" ||
      this.state.status === "starting"
    ) {
      return;
    }
    this.update({ status: "starting", error: null });

    try {
      // Resolve public URL.
      const override = process.env.TWILIO_TUI_PUBLIC_URL;
      const skipTunnel = process.env.TWILIO_TUI_SKIP_TUNNEL === "1";
      let publicUrl: string;
      if (override) {
        publicUrl = override.replace(/\/+$/, "");
      } else if (skipTunnel) {
        throw new Error(
          "TWILIO_TUI_SKIP_TUNNEL=1 but no TWILIO_TUI_PUBLIC_URL set"
        );
      } else {
        const provider = process.env.TWILIO_TUI_TUNNEL_PROVIDER ?? "ngrok";
        this.tunnel = provider === "cloudflared"
          ? createCloudflaredTunnel()
          : createNgrokTunnel();
        this.tunnel.on("urlChanged", (next) => {
          if (typeof next === "string") {
            this.update({
              publicUrl: next.replace(/\/+$/, ""),
              wsPublicHost: hostFromUrl(next),
            });
          }
        });
        this.tunnel.on("exit", () => {
          if (this.state.status !== "stopped") {
            this.update({
              status: "error",
              error: `${provider} exited unexpectedly`,
            });
          }
        });
        publicUrl = (await this.tunnel.start(this.port)).replace(/\/+$/, "");
      }

      const wsHost = hostFromUrl(publicUrl);

      // Start the local HTTP+WS server.
      this.server = Bun.serve<WsData>({
        port: this.port,
        fetch: (req, server) => this.handleFetch(req, server),
        websocket: {
          open: (ws) => this.bridge.handleOpen(ws),
          message: (ws, msg) => this.bridge.handleMessage(ws, msg),
          close: (ws) => this.bridge.handleClose(ws),
        },
      });

      this.installSignalHandler();

      this.update({
        status: "ready",
        publicUrl,
        wsPublicHost: wsHost,
        error: null,
      });

      if (process.env.TWILIO_TUI_SKIP_AUTOBIND !== "1") {
        const bindResult = await autoBind(publicUrl);
        this.originalWebhooks = bindResult.originals;
        if (bindResult.bound.length > 0) {
          vlog("bind", `auto-bound ${bindResult.bound.length} number(s)`);
        }
        if (bindResult.errors.length > 0) {
          vlog("bind", `bind errors: ${bindResult.errors.map((e) => e.error).join(", ")}`);
        }
      }
    } catch (err) {
      this.update({
        status: "error",
        error: (err as Error).message,
      });
      // Best-effort teardown of any partial start.
      try {
        await this.tunnel?.stop();
      } catch {
        /* ignore */
      }
      this.tunnel = null;
      try {
        this.server?.stop(true);
      } catch {
        /* ignore */
      }
      this.server = null;
      throw err;
    }
  }

  async stop(): Promise<void> {
    if (this.originalWebhooks.length > 0 && process.env.TWILIO_TUI_RESTORE_ON_EXIT !== "0") {
      try {
        await autoUnbind(this.originalWebhooks);
      } catch {
        /* ignore */
      }
      this.originalWebhooks = [];
    }

    try {
      this.server?.stop(true);
    } catch {
      /* ignore */
    }
    this.server = null;

    try {
      await this.tunnel?.stop();
    } catch {
      /* ignore */
    }
    this.tunnel = null;

    try {
      await this.audio.stop();
    } catch {
      /* ignore */
    }

    this.state.sessions.clear();
    this.update({
      status: "stopped",
      publicUrl: null,
      wsPublicHost: null,
      sessions: new Map(),
      activeCallSid: null,
      parkedCallSid: null,
      incomingCallSid: null,
      incomingFrom: null,
      incomingStartedAt: null,
      inboundSms: null,
      audioLevels: null,
      recording: RECORDING_IDLE,
      error: null,
    });
  }

  async swapToParked(): Promise<void> {
    const parked = this.state.parkedCallSid;
    if (!parked) return;
    const active = this.state.activeCallSid;
    if (active) {
      this.bridge.endActiveForSwap();
      this.updateSession(active, { state: "completed", endedAt: Date.now() });
      this.scheduleSessionCleanup(active);
      await updateCall(active, { status: "completed" }).catch(() => {});
    }
    const wsHost = this.state.wsPublicHost;
    if (!wsHost) return;
    const twiml = twimlConnectStream(wsHost, this.agentId);
    const result = await updateCall(parked, { twiml });
    if (!result.ok) {
      this.update({ error: `swap failed: ${result.error}` });
      return;
    }
    this.updateSession(parked, { state: "in-call", connectedAt: Date.now() });
    this.update({ parkedCallSid: null });
  }

  // ---- internals ----

  private async parkCall(callSid: string): Promise<void> {
    if (this.state.parkedCallSid && this.state.parkedCallSid !== callSid) {
      await updateCall(callSid, { twiml: twimlReject() }).catch(() => {});
      return;
    }
    const twiml = twimlParkConference(callSid, DEFAULT_HOLD_MUSIC_TWIML_URL);
    const result = await updateCall(callSid, { twiml });
    if (result.ok) {
      this.updateSession(callSid, { state: "on-hold" });
      this.update({ parkedCallSid: callSid });
    } else {
      this.update({ error: `park failed: ${result.error}` });
    }
  }

  private handleFetch(req: Request, server: Bun.Server<WsData>): Response | undefined {
    const url = new URL(req.url);
    const path = url.pathname;

    // WebSocket upgrade for /agent/<id>
    if (path.startsWith("/agent/")) {
      const agentId = decodeURIComponent(path.slice("/agent/".length));
      const ok = server.upgrade(req, { data: { agentId } });
      if (ok) return undefined;
      return new Response("upgrade failed", { status: 400 });
    }

    if (path === "/voice/inbound") {
      if (this.state.dndEnabled) {
        const xml = twimlDnd();
        return new Response(xml, {
          headers: { "content-type": "text/xml; charset=utf-8" },
        });
      }
      const xml = twimlRingWait(this.ringTimeout);
      return new Response(xml, {
        headers: { "content-type": "text/xml; charset=utf-8" },
      });
    }

    if (path === "/voice/outbound" || path === "/voice/connect") {
      const wsHost = this.state.wsPublicHost;
      if (!wsHost) {
        return new Response("voice not ready", { status: 503 });
      }
      const xml = twimlConnectStream(wsHost, this.agentId);
      return new Response(xml, {
        headers: { "content-type": "text/xml; charset=utf-8" },
      });
    }

    if (path === "/voice/status" && req.method === "POST") {
      void this.handleStatusPost(req);
      return new Response("", { status: 204 });
    }

    if (path === "/sms/inbound" && req.method === "POST") {
      void this.handleInboundSmsPost(req);
      return new Response(
        '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
        { headers: { "content-type": "text/xml; charset=utf-8" } }
      );
    }

    if (path === "/healthz") {
      return new Response("ok", { headers: { "content-type": "text/plain" } });
    }

    return new Response("not found", { status: 404 });
  }

  private async handleStatusPost(req: Request): Promise<void> {
    try {
      const body = await req.formData();
      const event: StatusCallbackEvent = {
        callSid: (body.get("CallSid") as string) ?? "",
        callStatus: (body.get("CallStatus") as string) ?? "",
        direction: (body.get("Direction") as string) ?? "",
        from: (body.get("From") as string) ?? "",
        to: (body.get("To") as string) ?? "",
        duration: body.get("CallDuration") as string | null,
        timestamp: body.get("Timestamp") as string | null,
      };
      this.handleStatusCallback(event);
    } catch {
      // Malformed request — ignore
    }
  }

  private async handleInboundSmsPost(req: Request): Promise<void> {
    try {
      const body = await req.formData();
      const smsEvent: InboundSmsEvent = {
        messageSid: (body.get("MessageSid") as string) ?? "",
        from: (body.get("From") as string) ?? "",
        to: (body.get("To") as string) ?? "",
        body: (body.get("Body") as string) ?? "",
        numMedia: parseInt((body.get("NumMedia") as string) || "0", 10),
        receivedAt: Date.now(),
      };
      vlog("sms", `inbound from ${smsEvent.from}: ${smsEvent.body.slice(0, 50)}`);
      this.update({ inboundSms: smsEvent });
    } catch {
      // Malformed request — ignore
    }
  }

  private handleStatusCallback(event: StatusCallbackEvent): void {
    vlog("status", `${event.callSid} → ${event.callStatus}`, event);

    switch (event.callStatus) {
      case "ringing": {
        const direction: CallDirection = event.direction === "inbound" ? "inbound" : "outbound";
        if (!this.state.sessions.has(event.callSid)) {
          const session = createCallSession({
            callSid: event.callSid,
            direction,
            from: event.from,
            to: event.to,
          });
          this.state.sessions.set(event.callSid, session);
        }
        if (direction === "inbound" && !this.state.dndEnabled) {
          this.update({
            incomingCallSid: event.callSid,
            incomingFrom: event.from,
            incomingStartedAt: Date.now(),
          });
          this.startRingTimer(event.callSid);
        }
        break;
      }
      case "in-progress":
        this.updateSession(event.callSid, { state: "in-call", connectedAt: Date.now() });
        if (event.callSid === this.state.incomingCallSid) {
          this.clearRingTimer();
          this.update({
            incomingCallSid: null,
            incomingFrom: null,
            incomingStartedAt: null,
          });
        }
        break;
      case "completed":
      case "busy":
      case "no-answer":
      case "canceled":
      case "failed": {
        const terminalState: CallState = event.callStatus === "completed" ? "completed" : "failed";
        this.updateSession(event.callSid, { state: terminalState, endedAt: Date.now() });
        this.scheduleSessionCleanup(event.callSid);
        if (event.callSid === this.state.incomingCallSid) {
          this.clearRingTimer();
          this.update({
            incomingCallSid: null,
            incomingFrom: null,
            incomingStartedAt: null,
          });
        }
        if (event.callSid === this.state.parkedCallSid) {
          this.update({ parkedCallSid: null });
        }
        break;
      }
    }
  }

  private clearRingTimer(): void {
    if (this.ringTimer) {
      clearTimeout(this.ringTimer);
      this.ringTimer = null;
    }
  }

  private startRingTimer(callSid: string): void {
    this.clearRingTimer();
    this.ringTimer = setTimeout(() => {
      this.ringTimer = null;
      if (this.state.incomingCallSid === callSid) {
        void this.rejectIncoming();
      }
    }, this.ringTimeout * 1000);
  }

  private updateSession(callSid: string, patch: Partial<CallSession>): void {
    const existing = this.state.sessions.get(callSid);
    if (existing) {
      this.state.sessions.set(callSid, { ...existing, ...patch });
    }
  }

  private scheduleSessionCleanup(callSid: string): void {
    setTimeout(() => {
      const session = this.state.sessions.get(callSid);
      if (session && isTerminalState(session.state)) {
        this.state.sessions.delete(callSid);
        this.notify();
      }
    }, 5000);
  }

  private update(patch: Partial<VoiceServerState>): void {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getState();
    for (const cb of this.subscribers) {
      try {
        cb(snapshot);
      } catch {
        /* ignore */
      }
    }
  }

  private installSignalHandler(): void {
    if (this.signalHandlerInstalled) return;
    this.signalHandlerInstalled = true;
    const cleanup = () => {
      void this.stop();
    };
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
  }
}

function hostFromUrl(u: string): string {
  try {
    return new URL(u).host;
  } catch {
    return u.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  }
}

export const voiceServer: VoiceServer = new VoiceServerImpl();
