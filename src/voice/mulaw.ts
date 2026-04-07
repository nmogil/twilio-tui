// G.711 μ-law (PCMU) encode/decode helpers.
// Reference: ITU-T G.711, sign-magnitude with bias 0x84.
// μ-law is the telephony codec Twilio Media Streams uses
// (8 kHz, 8 bits/sample, mono, 160 bytes per 20 ms frame).

const BIAS = 0x84;
const CLIP = 32635;

export function muLawEncodeSample(sample: number): number {
  let s = sample;
  // Clamp to Int16 range.
  if (s > 32767) s = 32767;
  if (s < -32768) s = -32768;

  // Get sign and magnitude.
  let sign = 0;
  if (s < 0) {
    s = -s;
    sign = 0x80;
  }
  if (s > CLIP) s = CLIP;
  s = s + BIAS;

  // Find segment by locating the highest set bit (>=7).
  let segment = 7;
  for (let mask = 0x4000; (s & mask) === 0 && segment > 0; mask >>= 1) {
    segment--;
  }

  const mantissa = (s >> (segment + 3)) & 0x0f;
  const u = ~(sign | (segment << 4) | mantissa) & 0xff;
  return u;
}

export function muLawDecodeSample(u: number): number {
  const inv = ~u & 0xff;
  const sign = inv & 0x80;
  const segment = (inv >> 4) & 0x07;
  const mantissa = inv & 0x0f;
  let sample = ((mantissa << 3) + BIAS) << segment;
  sample -= BIAS;
  return sign ? -sample : sample;
}

export function muLawEncode(pcm: Int16Array): Uint8Array {
  const out = new Uint8Array(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = muLawEncodeSample(pcm[i]!);
  }
  return out;
}

export function muLawDecode(buf: Uint8Array): Int16Array {
  const out = new Int16Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    out[i] = muLawDecodeSample(buf[i]!);
  }
  return out;
}

// μ-law digital silence is 0xFF.
export const MU_LAW_SILENCE_BYTE = 0xff;

export function muLawSilenceFrame(bytes: number): Uint8Array {
  const f = new Uint8Array(bytes);
  f.fill(MU_LAW_SILENCE_BYTE);
  return f;
}
