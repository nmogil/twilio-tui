import { useCallback, useEffect, useState } from "react";
import {
  voiceServer,
  type VoiceServerState,
  type VoiceStatus,
} from "../voice/voice-server";

export interface UseVoiceResult {
  status: VoiceStatus;
  publicUrl: string | null;
  outboundTwimlUrl: string | null;
  inboundTwimlUrl: string | null;
  activeCallSid: string | null;
  parkedCallSid: string | null;
  muted: boolean;
  error: string | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  setMuted: (m: boolean) => void;
  toggleMute: () => void;
  swapToParked: () => Promise<void>;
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
  const swapToParked = useCallback(() => voiceServer.swapToParked(), []);

  return {
    status: state.status,
    publicUrl: state.publicUrl,
    outboundTwimlUrl: state.publicUrl
      ? `${state.publicUrl}/voice/outbound`
      : null,
    inboundTwimlUrl: state.publicUrl
      ? `${state.publicUrl}/voice/inbound`
      : null,
    activeCallSid: state.activeCallSid,
    parkedCallSid: state.parkedCallSid,
    muted: state.muted,
    error: state.error,
    start,
    stop,
    setMuted,
    toggleMute,
    swapToParked,
  };
}
