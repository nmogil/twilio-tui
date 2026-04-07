// Variant: write continuously for 5 seconds at 20ms cadence.
// If sox stays alive the whole time, the issue in audio-device.ts
// is just that we weren't writing fast enough or there were gaps.

const proc = Bun.spawn({
  cmd: [
    "sox",
    "-q",
    "-t",
    "raw",
    "-r",
    "8000",
    "-e",
    "mu-law",
    "-b",
    "8",
    "-c",
    "1",
    "-",
    "-d",
  ],
  stdin: "pipe",
  stdout: "ignore",
  stderr: "inherit",
});

console.log("spawned sox pid", proc.pid);
const sink = proc.stdin;
sink.ref?.();

const silence = new Uint8Array(160).fill(0xff);

// Pre-buffer 200ms before starting the tick.
for (let i = 0; i < 10; i++) sink.write(silence);
sink.flush();
console.log("pre-buffered 10 frames");

let written = 10;
const start = Date.now();
let exited = false;

void proc.exited.then((code) => {
  exited = true;
  console.log(`sox exited code=${code} after ${Date.now() - start}ms (${written} frames written)`);
});

const interval = setInterval(() => {
  if (exited) {
    clearInterval(interval);
    return;
  }
  try {
    sink.write(silence);
    sink.flush();
    written++;
    if (written % 50 === 0) {
      console.log(`wrote ${written} frames @ ${Date.now() - start}ms`);
    }
  } catch (err) {
    console.log("write err:", err);
    clearInterval(interval);
  }
}, 20);

// Run for 4 seconds
await new Promise((r) => setTimeout(r, 4000));
clearInterval(interval);
console.log(`stopping after ${written} frames, exited=${exited}`);

if (!exited) {
  proc.kill();
  await proc.exited;
}
console.log("test complete");
