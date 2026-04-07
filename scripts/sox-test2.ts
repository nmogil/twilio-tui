// Variant: write frames synchronously before yielding to the event loop,
// also remove -q so we see sox output, also try ref() on the sink.

const proc = Bun.spawn({
  cmd: [
    "sox",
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

// Try ref()
try {
  sink.ref?.();
  console.log("sink.ref() ok");
} catch (e) {
  console.log("sink.ref() error:", e);
}

// μ-law silence is 0xFF
const silence = new Uint8Array(160).fill(0xff);

// Write 100 frames synchronously (= 2 seconds of silence) BEFORE
// any event loop tick. If sox stays alive, the issue was that we
// weren't writing fast enough on the first tick.
for (let i = 0; i < 100; i++) {
  sink.write(silence);
}
const flushResult = sink.flush();
console.log("synchronous write done, flush result:", flushResult);

// Now wait 3 seconds and see if sox is still alive.
const start = Date.now();
let exited = false;
void proc.exited.then((code) => {
  exited = true;
  console.log(`sox exited code=${code} after ${Date.now() - start}ms`);
});

await new Promise((r) => setTimeout(r, 3000));
console.log(`after 3s: exited=${exited}, exitCode=${proc.exitCode}`);

if (!exited) {
  console.log("killing sox");
  proc.kill();
}
await proc.exited;
console.log("test complete");
