// Test ffplay as the playback subprocess instead of sox.
// ffplay is part of ffmpeg and is designed for streaming media playback,
// so it should handle drip-fed pipe input gracefully.

const proc = Bun.spawn({
  cmd: [
    "ffplay",
    "-loglevel", "warning",
    "-nodisp",
    "-autoexit",
    "-f", "mulaw",
    "-ar", "8000",
    "-i", "pipe:0",
  ],
  stdin: "pipe",
  stdout: "ignore",
  stderr: "inherit",
});

console.log("spawned ffplay pid", proc.pid);
const sink = proc.stdin;

// Generate a 440Hz tone in μ-law
function muLawEncodeSample(s: number): number {
  const BIAS = 0x84;
  const CLIP = 32635;
  let sign = 0;
  if (s < 0) { s = -s; sign = 0x80; }
  if (s > CLIP) s = CLIP;
  s = s + BIAS;
  let segment = 7;
  for (let mask = 0x4000; (s & mask) === 0 && segment > 0; mask >>= 1) segment--;
  const mantissa = (s >> (segment + 3)) & 0x0f;
  return ~(sign | (segment << 4) | mantissa) & 0xff;
}

const frame = new Uint8Array(160);
let phase = 0;
function fillTone() {
  for (let i = 0; i < 160; i++) {
    frame[i] = muLawEncodeSample(Math.round(Math.sin(phase) * 12000));
    phase += (2 * Math.PI * 440) / 8000;
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
  }
}

let written = 0;
const start = Date.now();
let exited = false;
void proc.exited.then((code) => {
  exited = true;
  console.log(`ffplay exited code=${code} after ${Date.now() - start}ms (${written} frames)`);
});

const interval = setInterval(() => {
  if (exited) {
    clearInterval(interval);
    return;
  }
  try {
    fillTone();
    sink.write(frame);
    written++;
    if (written % 50 === 0) {
      console.log(`wrote ${written} frames @ ${Date.now() - start}ms`);
    }
  } catch (err) {
    console.log("write err:", err);
    clearInterval(interval);
  }
}, 20);

await new Promise((r) => setTimeout(r, 4000));
clearInterval(interval);
console.log(`stopping after ${written} frames, exited=${exited}`);

if (!exited) {
  proc.kill();
  await proc.exited;
}
console.log("test complete");
