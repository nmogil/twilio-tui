// File-based logger for the voice subsystem.
//
// We can't use console.log because the TUI owns stdout/stderr and any
// writes there will corrupt the display. Instead we append timestamped
// lines to /tmp/twilio-tui-voice.log so a developer can `tail -f` it
// in another terminal.

import { appendFileSync } from "node:fs";

const LOG_PATH =
  process.env.TWILIO_TUI_VOICE_LOG ?? "/tmp/twilio-tui-voice.log";

let frameCounter = 0;

function ts(): string {
  const d = new Date();
  return d.toISOString().slice(11, 23); // HH:MM:SS.mmm
}

export function vlog(scope: string, msg: string, extra?: unknown): void {
  try {
    let line = `${ts()} [${scope}] ${msg}`;
    if (extra !== undefined) {
      line += " " + (typeof extra === "string" ? extra : JSON.stringify(extra));
    }
    appendFileSync(LOG_PATH, line + "\n");
  } catch {
    // Logging must never break audio.
  }
}

// Log every Nth frame to avoid filling the disk.
export function vlogFrame(scope: string, direction: "rx" | "tx"): void {
  frameCounter++;
  if (frameCounter % 100 !== 1) return;
  vlog(scope, `${direction} frame #${frameCounter}`);
}

export function vlogReset(): void {
  frameCounter = 0;
}
