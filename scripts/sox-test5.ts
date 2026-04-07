// Variant: feed sox via a ReadableStream instead of FileSink.

let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
const stream = new ReadableStream<Uint8Array>({
  start(c) {
    controller = c;
  },
});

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
  stdin: stream,
  stdout: "ignore",
  stderr: "inherit",
});

console.log("spawned sox pid", proc.pid);

const silence = new Uint8Array(160).fill(0xff);

let written = 0;
const start = Date.now();
let exited = false;
void proc.exited.then((code) => {
  exited = true;
  console.log(`sox exited code=${code} after ${Date.now() - start}ms (${written} frames)`);
});

const interval = setInterval(() => {
  if (exited || !controller) {
    clearInterval(interval);
    return;
  }
  try {
    controller.enqueue(silence);
    written++;
    if (written % 50 === 0) {
      console.log(`enqueued ${written} frames @ ${Date.now() - start}ms`);
    }
  } catch (err) {
    console.log("enqueue err:", err);
    clearInterval(interval);
  }
}, 20);

await new Promise((r) => setTimeout(r, 4000));
clearInterval(interval);
console.log(`stopping after ${written} frames, exited=${exited}`);

if (!exited) {
  controller?.close();
  await proc.exited;
}
console.log("test complete");
