import { useState, useCallback, useMemo } from "react";
import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import { searchContacts, type Contact } from "../contacts";
import { Keypad } from "./keypad";
import type { TwilioPhoneNumber, FocusZone } from "../types";

interface DialerPanelProps {
  phoneNumbers: TwilioPhoneNumber[];
  zone: FocusZone;
  calling: boolean;
  callError: string | null;
  onCall: (from: string, to: string, url: string) => void;
  voiceReady?: boolean;
  outboundTwimlUrl?: string | null;
  inCall?: boolean;
  onDtmf?: (digit: string) => void;
}

export function DialerPanel({
  phoneNumbers,
  zone,
  calling,
  callError,
  onCall,
  voiceReady = false,
  outboundTwimlUrl = null,
  inCall = false,
  onDtmf,
}: DialerPanelProps) {
  const [fromIndex, setFromIndex] = useState(0);
  const [toValue, setToValue] = useState("");
  const [urlValue, setUrlValue] = useState("");
  const [suggestIndex, setSuggestIndex] = useState(0);

  const fromFocused = zone === "dialer-from";
  const toFocused = zone === "dialer-to";
  const urlFocused = zone === "dialer-url";
  const panelActive = fromFocused || toFocused || urlFocused;

  const effectiveUrl =
    voiceReady && outboundTwimlUrl ? outboundTwimlUrl : urlValue;

  const suggestions = useMemo((): Contact[] => {
    if (!toValue || /^[+\d]/.test(toValue)) return [];
    return searchContacts(toValue).slice(0, 5);
  }, [toValue]);

  const [lastDtmf, setLastDtmf] = useState<string | null>(null);

  const handleDigit = useCallback(
    (digit: string) => {
      if (inCall && onDtmf) {
        onDtmf(digit);
        setLastDtmf(digit);
        setTimeout(() => setLastDtmf(null), 500);
      } else {
        setToValue((prev) => prev + digit);
      }
    },
    [inCall, onDtmf]
  );

  const handleCall = useCallback(() => {
    if (calling) return;
    const from = phoneNumbers[fromIndex]?.phoneNumber ?? "";
    onCall(from, toValue, effectiveUrl);
  }, [calling, phoneNumbers, fromIndex, toValue, effectiveUrl, onCall]);

  useKeyboard((key) => {
    if (key.name === "return" && key.ctrl) {
      handleCall();
    }
    if (toFocused && suggestions.length > 0) {
      if (key.name === "down") {
        setSuggestIndex((i) => Math.min(suggestions.length - 1, i + 1));
      } else if (key.name === "up") {
        setSuggestIndex((i) => Math.max(0, i - 1));
      } else if (key.name === "tab") {
        const s = suggestions[suggestIndex];
        if (s) setToValue(s.phone);
        setSuggestIndex(0);
      }
    }
  });

  const borderColor = panelActive ? colors.borderFocused : colors.border;

  const selectOptions = phoneNumbers.map((n) => ({
    name: n.phoneNumber,
    description: n.friendlyName,
  }));

  return (
    <box
      title="Dialer"
      style={{
        border: true,
        borderColor,
        width: "55%",
        flexDirection: "column",
        gap: 1,
        padding: 1,
      }}
    >
      {/* From number */}
      <box style={{ flexDirection: "column" }}>
        <text fg={colors.fgDark}>From:</text>
        {selectOptions.length > 0 ? (
          <select
            options={selectOptions}
            focused={fromFocused}
            height={3}
            backgroundColor={colors.bgDark}
            textColor={colors.fg}
            selectedBackgroundColor={colors.bgHighlight}
            selectedTextColor={colors.blue}
            showDescription={false}
            onChange={(index) => setFromIndex(index)}
          />
        ) : (
          <text fg={colors.fgDark}>No phone numbers available</text>
        )}
      </box>

      {/* To number */}
      <box style={{ flexDirection: "column" }}>
        <text fg={colors.fgDark}>To:</text>
        <input
          placeholder="+1234567890 or contact name"
          value={toValue}
          focused={toFocused}
          onInput={(v) => { setToValue(v); setSuggestIndex(0); }}
          backgroundColor={colors.bgDark}
          textColor={colors.fg}
          focusedBackgroundColor={colors.bgHighlight}
        />
        {toFocused && suggestions.length > 0 && (
          <box style={{ flexDirection: "column" }}>
            {suggestions.map((s, i) => (
              <text
                key={s.phone}
                fg={i === suggestIndex ? colors.blue : colors.fg}
              >
                {i === suggestIndex ? "▸ " : "  "}{s.name} ({s.phone})
              </text>
            ))}
            <text fg={colors.fgDark}>↑/↓ Tab to select</text>
          </box>
        )}
      </box>

      {/* TwiML URL — hidden when voice bridge is active */}
      {voiceReady && outboundTwimlUrl ? (
        <box style={{ flexDirection: "column" }}>
          <text fg={colors.fgDark}>Voice:</text>
          <text fg={colors.green}>
            {"\u25CF"} bridged via local headset
          </text>
        </box>
      ) : (
        <box style={{ flexDirection: "column" }}>
          <text fg={colors.fgDark}>TwiML URL:</text>
          <input
            placeholder="https://example.com/twiml"
            value={urlValue}
            focused={urlFocused}
            onInput={setUrlValue}
            backgroundColor={colors.bgDark}
            textColor={colors.fg}
            focusedBackgroundColor={colors.bgHighlight}
          />
        </box>
      )}

      {/* Keypad */}
      <Keypad onDigit={handleDigit} focused={toFocused} disabled={false} />
      {lastDtmf && (
        <text fg={colors.cyan}>DTMF: {lastDtmf}</text>
      )}

      {/* Status line */}
      <box style={{ flexDirection: "row", gap: 1 }}>
        {calling && <text fg={colors.yellow}>Calling...</text>}
        {callError && <text fg={colors.red}>Error: {callError}</text>}
        {!calling && !callError && (
          <text fg={colors.fgDark}>
            {inCall ? "0-9 *# send DTMF" : "Ctrl+Enter to call"}
          </text>
        )}
      </box>
    </box>
  );
}
