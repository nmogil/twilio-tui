// Variant: use node:child_process instead of Bun.spawn.
import { spawn } from "node:child_process";

const proc = spawn(
  "sox",
  [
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
  { stdio: ["pipe", "ignore", "inherit"] }
);

console.log("spawned sox pid", proc.pid);

let exited = false;
proc.on("exit", (code) => {
  exited = true;
  console.log(`sox exited code=${code} after ${Date.now() - start}ms (${written} frames)`);
});

const silence = new Uint8Array(160).fill(0xff);
let written = 0;
const start = Date.now();

const interval = setInterval(() => {
  if (exited) {
    clearInterval(interval);
    return;
  }
  if (proc.stdin?.writable) {
    proc.stdin.write(silence);
    written++;
    if (written % 50 === 0) {
      console.log(`wrote ${written} frames @ ${Date.now() - start}ms`);
    }
  } else {
    console.log("stdin not writable");
    clearInterval(interval);
  }
}, 20);

await new Promise((r) => setTimeout(r, 4000));
clearInterval(interval);
console.log(`stopping after ${written} frames, exited=${exited}`);

if (!exited) {
  proc.kill();
  await new Promise((r) => proc.on("exit", r));
}
console.log("test complete");
