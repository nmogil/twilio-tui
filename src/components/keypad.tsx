import { useKeyboard } from "@opentui/react";
import { colors } from "../constants";
import { isDtmfDigit } from "../voice/dtmf";

interface KeypadProps {
  onDigit: (digit: string) => void;
  focused: boolean;
  disabled?: boolean;
}

const KEYPAD_DISPLAY = [
  "┌───┬───┬───┐",
  "│ 1 │ 2 │ 3 │",
  "├───┼───┼───┤",
  "│ 4 │ 5 │ 6 │",
  "├───┼───┼───┤",
  "│ 7 │ 8 │ 9 │",
  "├───┼───┼───┤",
  "│ * │ 0 │ # │",
  "└───┴───┴───┘",
];

export function Keypad({ onDigit, focused, disabled }: KeypadProps) {
  useKeyboard((key) => {
    if (!focused || disabled) return;
    if (key.name && isDtmfDigit(key.name)) {
      onDigit(key.name);
    } else if (key.name === "8" && key.shift) {
      onDigit("*");
    } else if (key.name === "3" && key.shift) {
      onDigit("#");
    }
  });

  const fg = disabled ? colors.fgDark : colors.cyan;

  return (
    <box style={{ flexDirection: "column" }}>
      {KEYPAD_DISPLAY.map((line, i) => (
        <text key={i} fg={fg}>{line}</text>
      ))}
    </box>
  );
}
