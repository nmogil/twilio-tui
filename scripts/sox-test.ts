// Standalone test: spawn sox playback the same way audio-device.ts does
// and write μ-law silence frames at 20ms cadence. If sox exits before
// we tell it to, the bug is in Bun's FileSink + sox interaction. If
// it stays alive, the bug is in audio-device.ts.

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
  stderr: "inherit", // let us see sox errors
});

console.log("spawned sox playback pid", proc.pid);

let exited = false;
void proc.exited.then((code) => {
  exited = true;
  console.log(`sox exited code=${code}`);
});

const sink = proc.stdin;
console.log("sink type:", typeof sink, sink?.constructor?.name);
console.log("sink keys:", Object.getOwnPropertyNames(Object.getPrototypeOf(sink)));

// Write a 1 kHz tone at 8 kHz μ-law for 5 seconds.
// 5 seconds = 250 frames @ 20ms each.
// μ-law-encoded sine: pre-compute one cycle.
function muLawEncodeSample(s: number): number {
  const BIAS = 0x84;
  const CLIP = 32635;
  let sign = 0;
  if (s < 0) {
    s = -s;
    sign = 0x80;
  }
  if (s > CLIP) s = CLIP;
  s = s + BIAS;
  let segment = 7;
  for (let mask = 0x4000; (s & mask) === 0 && segment > 0; mask >>= 1) {
    segment--;
  }
  const mantissa = (s >> (segment + 3)) & 0x0f;
  return ~(sign | (segment << 4) | mantissa) & 0xff;
}

// Frame of a 440Hz tone (160 samples = 20ms @ 8kHz)
const frame = new Uint8Array(160);
let phase = 0;
function fillToneFrame() {
  for (let i = 0; i < 160; i++) {
    const sample = Math.sin(phase) * 16000;
    frame[i] = muLawEncodeSample(Math.round(sample));
    phase += (2 * Math.PI * 440) / 8000;
    if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
  }
}

let written = 0;
const total = 250; // 5 seconds

const start = Date.now();
const interval = setInterval(() => {
  if (exited) {
    clearInterval(interval);
    return;
  }
  fillToneFrame();
  try {
    sink.write(frame);
    const r = sink.flush();
    if (r && typeof (r as Promise<unknown>).then === "function") {
      (r as Promise<unknown>).catch((err) => console.log("flush err:", err));
    }
  } catch (err) {
    console.log("write err:", err);
    clearInterval(interval);
    return;
  }
  written++;
  if (written % 50 === 0) {
    console.log(`wrote ${written} frames (${written * 20}ms), elapsed=${Date.now() - start}ms`);
  }
  if (written >= total) {
    clearInterval(interval);
    console.log("done writing, calling end()");
    sink.end();
  }
}, 20);

await proc.exited;
console.log("test complete");
