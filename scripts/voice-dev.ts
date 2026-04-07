// Phase-1 dev harness. Starts the voice server with no TUI so you can
// curl /voice/outbound and place a test call from the twilio CLI.
//
// Usage:
//   bun run scripts/voice-dev.ts
//
// Optional env:
//   TWILIO_TUI_PUBLIC_URL=https://x.ngrok.app  (skip cloudflared)
//   TWILIO_TUI_VOICE_PORT=8787
//   TWILIO_TUI_AGENT_ID=default

import { voiceServer } from "../src/voice/voice-server";

voiceServer.subscribe((s) => {
  // eslint-disable-next-line no-console
  console.log(
    `[voice] status=${s.status} url=${s.publicUrl ?? "-"} active=${s.activeCallSid ?? "-"} parked=${s.parkedCallSid ?? "-"} muted=${s.muted}${s.error ? ` error=${s.error}` : ""}`
  );
});

try {
  await voiceServer.start();
  const out = voiceServer.getOutboundTwimlUrl();
  const inb = voiceServer.getInboundTwimlUrl();
  console.log("\nVoice server ready.");
  console.log(`  outbound TwiML: ${out}`);
  console.log(`  inbound TwiML:  ${inb}`);
  console.log("\nQuick tests:");
  console.log(`  curl ${out}`);
  console.log(
    `  twilio api core calls create --from <YourTwilio#> --to <YourCell#> --url ${out}`
  );
  console.log("\nPress Ctrl+C to exit.\n");
} catch (err) {
  console.error("voice server failed to start:", err);
  process.exit(1);
}
