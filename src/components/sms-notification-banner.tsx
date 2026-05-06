import { useEffect } from "react";
import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import { displayName } from "../contacts";
import type { InboundSmsEvent } from "../voice/voice-server";

interface SmsNotificationBannerProps {
  sms: InboundSmsEvent;
  onDismiss: () => void;
  onReply: () => void;
}

export function SmsNotificationBanner({
  sms,
  onDismiss,
  onReply,
}: SmsNotificationBannerProps) {
  useEffect(() => {
    process.stdout.write("\x07");
  }, []);

  useEffect(() => {
    const timer = setTimeout(onDismiss, 5000);
    return () => clearTimeout(timer);
  }, [onDismiss]);

  useKeyboard((key) => {
    if (key.name === "r") onReply();
    else if (key.name === "d" || key.name === "escape") onDismiss();
  });

  const sender = displayName(sms.from);
  const preview = sms.body.length > 60 ? sms.body.slice(0, 57) + "..." : sms.body;

  return (
    <box
      style={{
        border: true,
        borderColor: colors.cyan,
        flexDirection: "column",
        padding: 1,
        flexShrink: 0,
        backgroundColor: colors.bgDark,
      }}
    >
      <text fg={colors.cyan}>✉ SMS from {sender}</text>
      <text fg={colors.fg}>"{preview}"</text>
      <text fg={colors.fgDark}>
        [r] Reply    [d] Dismiss
      </text>
    </box>
  );
}
