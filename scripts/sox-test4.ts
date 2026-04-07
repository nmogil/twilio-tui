// Variant: do NOT call flush() manually. Let Bun's internal buffer
// auto-flush when it fills. Also try writing in larger chunks.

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

// 1 second of silence (50 frames * 160 bytes = 8000 bytes)
const oneSecOfSilence = new Uint8Array(8000).fill(0xff);

// Write 1 second of silence to start. NO flush.
sink.write(oneSecOfSilence);
console.log("wrote 1s of silence (no flush)");

let written = 1;
const start = Date.now();
let exited = false;

void proc.exited.then((code) => {
  exited = true;
  console.log(`sox exited code=${code} after ${Date.now() - start}ms (${written} chunks written)`);
});

// Every 500ms, write another second of silence. No flush.
const interval = setInterval(() => {
  if (exited) {
    clearInterval(interval);
    return;
  }
  try {
    sink.write(oneSecOfSilence);
    written++;
    console.log(`wrote chunk ${written} @ ${Date.now() - start}ms`);
  } catch (err) {
    console.log("write err:", err);
    clearInterval(interval);
  }
}, 500);

await new Promise((r) => setTimeout(r, 4000));
clearInterval(interval);
console.log(`stopping after ${written} chunks, exited=${exited}`);

if (!exited) {
  proc.kill();
  await proc.exited;
}
console.log("test complete");
