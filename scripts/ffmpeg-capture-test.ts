// Test ffmpeg avfoundation capture → μ-law on stdout.
// Reads from the default mic (index 1 = MacBook Pro Microphone).

const proc = Bun.spawn({
  cmd: [
    "ffmpeg",
    "-loglevel", "warning",
    "-f", "avfoundation",
    "-i", ":1",          // :<audio_index> for audio-only input
    "-ar", "8000",       // resample to 8 kHz
    "-ac", "1",          // mono
    "-f", "mulaw",       // raw μ-law output
    "-",                 // to stdout
  ],
  stdin: "ignore",
  stdout: "pipe",
  stderr: "inherit",
});

console.log("spawned ffmpeg pid", proc.pid);

const stdout = proc.stdout as ReadableStream<Uint8Array>;
const reader = stdout.getReader();

let bytesRead = 0;
let frames = 0;
const start = Date.now();

void (async () => {
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    bytesRead += value.length;
    frames = Math.floor(bytesRead / 160);
    if (frames % 50 === 0 && frames > 0) {
      console.log(`captured ${frames} frames (${bytesRead} bytes) @ ${Date.now() - start}ms`);
    }
  }
})();

await new Promise((r) => setTimeout(r, 4000));
console.log(`final: ${frames} frames, ${bytesRead} bytes`);
proc.kill();
await proc.exited;
console.log("test complete");
