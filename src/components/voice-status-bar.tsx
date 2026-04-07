import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import type { VoiceStatus } from "../voice/voice-server";

interface VoiceStatusBarProps {
  status: VoiceStatus;
  publicUrl: string | null;
  activeCallSid: string | null;
  parkedCallSid: string | null;
  muted: boolean;
  error: string | null;
  focused: boolean;
  onStart: () => void;
  onStop: () => void;
  onToggleMute: () => void;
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

export function VoiceStatusBar({
  status,
  publicUrl,
  activeCallSid,
  parkedCallSid,
  muted,
  error,
  focused,
  onStart,
  onStop,
  onToggleMute,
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
    } else if (key.name === "w") {
      if (parkedCallSid) onSwap();
    }
  });

  const borderColor = focused ? colors.borderFocused : colors.border;

  const hints: string[] = [];
  if (status === "stopped" || status === "error") hints.push("s:start");
  if (status !== "stopped") hints.push("x:stop");
  if (status === "in-call") hints.push("m:mute");
  if (parkedCallSid) hints.push("w:swap");
  const hintText = hints.length
    ? hints.join(" | ")
    : "Voice server controls (Tab to focus)";

  // Compose the status line as a single text. The row-flexbox approach
  // collapses to a single line in some terminal sizes; one wide line is
  // more reliable.
  const parts: string[] = [`${"\u25CF"} ${STATUS_LABELS[status]}`];
  if (publicUrl) parts.push(truncate(publicUrl, 48));
  if (status === "in-call" && activeCallSid) {
    parts.push(`active: ${activeCallSid.slice(-6)}${muted ? " [MUTED]" : ""}`);
  }
  if (parkedCallSid) parts.push(`1 waiting: ${parkedCallSid.slice(-6)}`);
  if (error) parts.push(truncate(error, 60));
  const statusLine = parts.join("  ");

  return (
    <box
      title="Voice"
      height={4}
      style={{
        border: true,
        borderColor,
        flexDirection: "column",
        flexShrink: 0,
        paddingLeft: 1,
        paddingRight: 1,
      }}
    >
      <text fg={STATUS_COLORS[status]}>{statusLine}</text>
      <text fg={colors.fgDark}>{hintText}</text>
    </box>
  );
}
