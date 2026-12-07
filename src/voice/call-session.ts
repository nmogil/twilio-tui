export type CallDirection = "inbound" | "outbound";

export type CallState =
  | "ringing"
  | "answering"
  | "in-call"
  | "on-hold"
  | "ending"
  | "completed"
  | "rejected"
  | "failed";

export interface CallSession {
  callSid: string;
  direction: CallDirection;
  from: string;
  to: string;
  state: CallState;
  startedAt: number;
  connectedAt: number | null;
  endedAt: number | null;
  muted: boolean;
}

export function createCallSession(params: {
  callSid: string;
  direction: CallDirection;
  from: string;
  to: string;
}): CallSession {
  return {
    ...params,
    state: "ringing",
    startedAt: Date.now(),
    connectedAt: null,
    endedAt: null,
    muted: false,
  };
}

export function callDuration(session: CallSession): number {
  if (!session.connectedAt) return 0;
  const end = session.endedAt ?? Date.now();
  return Math.max(0, Math.floor((end - session.connectedAt) / 1000));
}

export function ringDuration(session: CallSession): number {
  if (session.state !== "ringing" && session.state !== "answering") return 0;
  return Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000));
}

export function isTerminalState(state: CallState): boolean {
  return state === "completed" || state === "rejected" || state === "failed";
}
