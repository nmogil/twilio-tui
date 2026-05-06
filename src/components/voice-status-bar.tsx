import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import type { VoiceStatus, RecordingState } from "../voice/voice-server";
import type { AudioLevels } from "../voice/stream-bridge";

interface VoiceStatusBarProps {
  status: VoiceStatus;
  publicUrl: string | null;
  activeCallSid: string | null;
  parkedCallSid: string | null;
  muted: boolean;
  outputVolume: number;
  audioLevels: AudioLevels | null;
  recording: RecordingState;
  dndEnabled: boolean;
  error: string | null;
  focused: boolean;
  onStart: () => void;
  onStop: () => void;
  onToggleMute: () => void;
  onVolumeUp: () => void;
  onVolumeDown: () => void;
  onToggleRecording: () => void;
  onToggleDnd: () => void;
  onSwap: () => void;
}

const STATUS_COLORS: Record<VoiceStatus, string> = {
  stopped: colors.fgDark,
  starting: colors.yellow,
  ready: colors.green,
  "in-call": colors.blue,
  error: colors.red,
};

const STATUS_LABELS: Record<VoiceStatus, string> = {
  stopped: "STOPPED",
  starting: "STARTING",
  ready: "READY",
  "in-call": "IN-CALL",
  error: "ERROR",
};

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n - 1) + "…";
}

function vuBar(peak: number, width: number): string {
  const filled = Math.round(peak * width);
  return "█".repeat(filled) + "░".repeat(width - filled);
}

export function VoiceStatusBar({
  status,
  publicUrl,
  activeCallSid,
  parkedCallSid,
  muted,
  outputVolume,
  audioLevels,
  recording,
  dndEnabled,
  error,
  focused,
  onStart,
  onStop,
  onToggleMute,
  onVolumeUp,
  onVolumeDown,
  onToggleRecording,
  onToggleDnd,
  onSwap,
}: VoiceStatusBarProps) {
  useKeyboard((key) => {
    if (!focused) return;
    if (key.name === "s") {
      if (status === "stopped" || status === "error") onStart();
    } else if (key.name === "x") {
      if (status !== "stopped") onStop();
    } else if (key.name === "m") {
      if (status === "in-call") onToggleMute();
    } else if (key.name === "r") {
      if (status === "in-call") onToggleRecording();
    } else if (key.name === "d") {
      if (status !== "stopped") onToggleDnd();
    } else if (key.name === "w") {
      if (parkedCallSid) onSwap();
    } else if (key.name === "=" || key.name === "+") {
      if (status === "in-call") onVolumeUp();
    } else if (key.name === "-") {
      if (status === "in-call") onVolumeDown();
    }
  });

  const borderColor = focused ? colors.borderFocused : colors.border;

  const hints: string[] = [];
  if (status === "stopped" || status === "error") hints.push("s:start");
  if (status !== "stopped") hints.push("x:stop");
  if (status !== "stopped") hints.push("d:dnd");
  if (status === "in-call") hints.push("m:mute");
  if (status === "in-call") hints.push("r:rec");
  if (status === "in-call") hints.push("+/-:vol");
  if (parkedCallSid) hints.push("w:swap");
  const hintText = hints.length
    ? hints.join(" | ")
    : "Voice server controls (Tab to focus)";

  // Compose the status line as a single text.
  const parts: string[] = [];
  if (dndEnabled) parts.push("\u25D0 DND");
  if (recording.active) parts.push("\u25CF REC");
  parts.push(`${"\u25CF"} ${STATUS_LABELS[status]}`);
  if (publicUrl) parts.push(truncate(publicUrl, 48));
  if (status === "in-call" && activeCallSid) {
    parts.push(`active: ${activeCallSid.slice(-6)}${muted ? " [MUTED]" : ""}`);
  }
  if (parkedCallSid) parts.push(`1 waiting: ${parkedCallSid.slice(-6)}`);
  if (error) parts.push(truncate(error, 60));
  const statusLine = parts.join("  ");
  const statusColor = recording.active ? colors.red : dndEnabled ? colors.yellow : STATUS_COLORS[status];

  const volPct = Math.round(outputVolume * 100);
  const vuWidth = 10;
  const micBar = audioLevels ? vuBar(audioLevels.inputPeak, vuWidth) : "\u2591".repeat(vuWidth);
  const spkBar = audioLevels ? vuBar(audioLevels.outputPeak, vuWidth) : "\u2591".repeat(vuWidth);
  const levelLine = status === "in-call"
    ? `MIC [${micBar}]  SPK [${spkBar}]  VOL ${volPct}%`
    : null;

  return (
    <box
      title="Voice"
      height={levelLine ? 5 : 4}
      style={{
        border: true,
        borderColor,
        flexDirection: "column",
        flexShrink: 0,
        paddingLeft: 1,
        paddingRight: 1,
      }}
    >
      <text fg={statusColor}>{statusLine}</text>
      {levelLine && <text fg={colors.cyan}>{levelLine}</text>}
      <text fg={colors.fgDark}>{hintText}</text>
    </box>
  );
}
