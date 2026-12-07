import { useState, useEffect } from "react";
import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import { displayName } from "../contacts";

interface IncomingCallBannerProps {
  from: string;
  startedAt: number;
  onAnswer: () => void;
  onReject: () => void;
}

function formatElapsed(startedAt: number): string {
  const elapsed = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const s = String(elapsed % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function IncomingCallBanner({
  from,
  startedAt,
  onAnswer,
  onReject,
}: IncomingCallBannerProps) {
  const [elapsed, setElapsed] = useState(formatElapsed(startedAt));

  useEffect(() => {
    // Terminal bell on mount
    process.stdout.write("\x07");
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setElapsed(formatElapsed(startedAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  useKeyboard((key) => {
    if (key.name === "a") onAnswer();
    else if (key.name === "r") onReject();
  });

  const caller = displayName(from);

  return (
    <box
      style={{
        border: true,
        borderColor: colors.green,
        flexDirection: "column",
        padding: 1,
        flexShrink: 0,
        backgroundColor: colors.bgDark,
      }}
    >
      <text fg={colors.green}>☎ INCOMING CALL</text>
      <box style={{ flexDirection: "row", gap: 2 }}>
        <text fg={colors.fg}>From: {caller}</text>
        <text fg={colors.fgDark}>Ringing: {elapsed}</text>
      </box>
      <text fg={colors.fgDark}>
        [a] Answer    [r] Reject
      </text>
    </box>
  );
}
