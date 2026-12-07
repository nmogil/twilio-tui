import { muLawEncodeSample } from "./mulaw";

const SAMPLE_RATE = 8000;
const FRAME_BYTES = 160; // 20ms frame
const DTMF_DURATION_FRAMES = 5; // 100ms = 5 frames

const DTMF_FREQS: Record<string, [number, number]> = {
  "1": [697, 1209],
  "2": [697, 1336],
  "3": [697, 1477],
  "4": [770, 1209],
  "5": [770, 1336],
  "6": [770, 1477],
  "7": [852, 1209],
  "8": [852, 1336],
  "9": [852, 1477],
  "*": [941, 1209],
  "0": [941, 1336],
  "#": [941, 1477],
};

export function generateDtmfFrames(digit: string): Uint8Array[] {
  const freqs = DTMF_FREQS[digit];
  if (!freqs) return [];

  const [f1, f2] = freqs;
  const frames: Uint8Array[] = [];

  for (let frameIdx = 0; frameIdx < DTMF_DURATION_FRAMES; frameIdx++) {
    const frame = new Uint8Array(FRAME_BYTES);
    for (let i = 0; i < FRAME_BYTES; i++) {
      const sampleNum = frameIdx * FRAME_BYTES + i;
      const t = sampleNum / SAMPLE_RATE;
      const sample = Math.round(
        8000 * (Math.sin(2 * Math.PI * f1 * t) + Math.sin(2 * Math.PI * f2 * t))
      );
      frame[i] = muLawEncodeSample(sample);
    }
    frames.push(frame);
  }

  return frames;
}

export function isDtmfDigit(key: string): boolean {
  return key in DTMF_FREQS;
}
