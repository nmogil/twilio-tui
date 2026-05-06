import { useCallback, useEffect, useState } from "react";
import {
  voiceServer,
  type VoiceServerState,
  type VoiceStatus,
  type RecordingState,
  type InboundSmsEvent,
} from "../voice/voice-server";
import type { AudioLevels } from "../voice/stream-bridge";
import type { CallSession } from "../voice/call-session";

export interface UseVoiceResult {
  status: VoiceStatus;
  publicUrl: string | null;
  outboundTwimlUrl: string | null;
  inboundTwimlUrl: string | null;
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
  start: () => Promise<void>;
  stop: () => Promise<void>;
  setMuted: (m: boolean) => void;
  toggleMute: () => void;
  volumeUp: () => void;
  volumeDown: () => void;
  toggleRecording: () => Promise<void>;
  toggleDnd: () => void;
  sendDtmf: (digit: string) => void;
  answerIncoming: () => void;
  rejectIncoming: () => Promise<void>;
  swapToParked: () => Promise<void>;
  dismissSms: () => void;
}

export function useVoice(): UseVoiceResult {
  const [state, setState] = useState<VoiceServerState>(() =>
    voiceServer.getState()
  );

  useEffect(() => {
    const unsub = voiceServer.subscribe(setState);
    return unsub;
  }, []);

  const start = useCallback(() => voiceServer.start(), []);
  const stop = useCallback(() => voiceServer.stop(), []);
  const setMuted = useCallback((m: boolean) => voiceServer.setMuted(m), []);
  const toggleMute = useCallback(
    () => voiceServer.setMuted(!voiceServer.getState().muted),
    []
  );
  const volumeUp = useCallback(() => voiceServer.adjustVolume(0.1), []);
  const volumeDown = useCallback(() => voiceServer.adjustVolume(-0.1), []);
  const toggleRecording = useCallback(() => voiceServer.toggleRecording(), []);
  const toggleDnd = useCallback(() => voiceServer.toggleDnd(), []);
  const sendDtmf = useCallback((digit: string) => voiceServer.sendDtmf(digit), []);
  const answerIncoming = useCallback(() => voiceServer.answerIncoming(), []);
  const rejectIncoming = useCallback(() => voiceServer.rejectIncoming(), []);
  const swapToParked = useCallback(() => voiceServer.swapToParked(), []);
  const dismissSms = useCallback(() => voiceServer.dismissSms(), []);

  return {
    status: state.status,
    publicUrl: state.publicUrl,
    outboundTwimlUrl: state.publicUrl
      ? `${state.publicUrl}/voice/outbound`
      : null,
    inboundTwimlUrl: state.publicUrl
      ? `${state.publicUrl}/voice/inbound`
      : null,
    sessions: state.sessions,
    activeCallSid: state.activeCallSid,
    parkedCallSid: state.parkedCallSid,
    incomingCallSid: state.incomingCallSid,
    incomingFrom: state.incomingFrom,
    incomingStartedAt: state.incomingStartedAt,
    inboundSms: state.inboundSms,
    muted: state.muted,
    outputVolume: state.outputVolume,
    audioLevels: state.audioLevels,
    recording: state.recording,
    dndEnabled: state.dndEnabled,
    error: state.error,
    start,
    stop,
    setMuted,
    toggleMute,
    volumeUp,
    volumeDown,
    toggleRecording,
    toggleDnd,
    sendDtmf,
    answerIncoming,
    rejectIncoming,
    swapToParked,
    dismissSms,
  };
}
