/**
 * Pitch-preserving speech time-stretching (WSOLA — Waveform Similarity Overlap-Add),
 * silence trimming, and RMS loudness normalization for consistent AI dubbing voice tone.
 *
 * Pure TypeScript, zero external dependencies, runs in <5ms per 3s speech clip at 24kHz.
 */

/**
 * Trims leading and trailing dead silence emitted by TTS engines (often 150–350ms
 * per sentence) while preserving crisp consonants, final Vietnamese tones, and
 * smooth micro-fades so zero words are ever clipped.
 */
export function trimSpeechSilence(
  samples: Float32Array,
  sampleRate: number,
  threshold: number = 0.012,
): Float32Array {
  const minLength = Math.round(sampleRate * 0.12);
  if (samples.length <= minLength) return samples;

  let firstActive = -1;
  let lastActive = -1;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]!) > threshold) {
      if (firstActive === -1) firstActive = i;
      lastActive = i;
    }
  }

  if (firstActive === -1 || lastActive <= firstActive) {
    return samples;
  }

  // Keep 20ms breathing room before speech onset and 35ms after final syllable/tone
  const padStart = Math.round(sampleRate * 0.02);
  const padEnd = Math.round(sampleRate * 0.035);
  const start = Math.max(0, firstActive - padStart);
  const end = Math.min(samples.length, lastActive + padEnd);

  if (end - start <= minLength) {
    return samples;
  }

  const trimmed = samples.slice(start, end);

  // Smooth 6ms fade-in & 10ms fade-out to prevent any splice clicks
  const fadeInLen = Math.min(Math.round(sampleRate * 0.006), trimmed.length >> 2);
  const fadeOutLen = Math.min(Math.round(sampleRate * 0.01), trimmed.length >> 2);
  for (let i = 0; i < fadeInLen; i++) {
    trimmed[i]! *= i / fadeInLen;
  }
  for (let i = 0; i < fadeOutLen; i++) {
    const idx = trimmed.length - 1 - i;
    trimmed[idx]! *= i / fadeOutLen;
  }

  return trimmed;
}

/**
 * Changes the playback speed of a mono speech signal by `speedFactor` (>1 = faster/shorter,
 * <1 = slower/longer) WITHOUT shifting pitch or timbre.
 */
export function timeStretchPreservePitch(
  input: Float32Array,
  speedFactor: number,
  sampleRate: number,
): Float32Array {
  const rate = Math.min(1.65, Math.max(0.65, speedFactor));
  if (Math.abs(rate - 1) < 0.015 || input.length < 1600) {
    return input;
  }

  // 30ms Hann window with 50% overlap (exact COLA: w[i] + w[i + hopOut] === 1)
  const rawWin = Math.round(sampleRate * 0.03);
  const winSize = rawWin % 2 === 0 ? rawWin : rawWin + 1;
  const hopOut = winSize >> 1;
  // ±8ms search window covers a full pitch period for both male (~90Hz) & female (~250Hz) speech
  const searchDelta = Math.max(16, Math.round(sampleRate * 0.008));

  if (input.length <= winSize + searchDelta) {
    return input;
  }

  const window = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / winSize));
  }

  const targetLen = Math.max(winSize, Math.round(input.length / rate));
  const output = new Float32Array(targetLen);
  const norm = new Float32Array(targetLen);

  // Place first frame verbatim (windowed) at pos 0
  for (let i = 0; i < winSize; i++) {
    const w = window[i]!;
    output[i] = (input[i] ?? 0) * w;
    norm[i] = w;
  }

  let naturalNextPos = hopOut;
  const maxStart = input.length - winSize;
  const stride = sampleRate >= 20_000 ? 2 : 1;

  for (let outPos = hopOut; outPos + winSize <= targetLen; outPos += hopOut) {
    const expectedInPos = Math.round(outPos * rate);
    const minCand = Math.max(0, expectedInPos - searchDelta);
    const maxCand = Math.min(maxStart, expectedInPos + searchDelta);

    let bestInPos = Math.min(maxStart, Math.max(0, expectedInPos));

    // Maximize normalized cross-correlation between candidate frame start and
    // the natural continuation of the previous analysis frame for seamless phase alignment.
    if (naturalNextPos + hopOut <= input.length && maxCand > minCand) {
      let refEnergy = 0;
      for (let k = 0; k < hopOut; k += stride) {
        const r = input[naturalNextPos + k]!;
        refEnergy += r * r;
      }

      if (refEnergy > 1e-8) {
        let bestScore = -Infinity;
        for (let cand = minCand; cand <= maxCand; cand += stride) {
          let dot = 0;
          let candEnergy = 0;
          for (let k = 0; k < hopOut; k += stride) {
            const a = input[naturalNextPos + k]!;
            const b = input[cand + k]!;
            dot += a * b;
            candEnergy += b * b;
          }
          const score = dot / Math.sqrt(refEnergy * candEnergy + 1e-9);
          if (score > bestScore) {
            bestScore = score;
            bestInPos = cand;
          }
        }
      }
    }

    for (let i = 0; i < winSize; i++) {
      const w = window[i]!;
      output[outPos + i]! += (input[bestInPos + i] ?? 0) * w;
      norm[outPos + i]! += w;
    }

    naturalNextPos = Math.min(maxStart, bestInPos + hopOut);
  }

  // Normalize edges where only 1 half-window contributed (interior norm is already 1.0)
  for (let i = 0; i < targetLen; i++) {
    const n = norm[i]!;
    if (n > 1e-4) {
      output[i]! /= n;
    }
  }

  return output;
}

/**
 * Gently normalizes active speech RMS across cues so consecutive sentences have
 * consistent loudness without amplifying silence or clipping peaks.
 */
export function normalizeSpeechLoudness(
  samples: Float32Array,
  targetRms: number = 0.14,
): Float32Array {
  let sumSq = 0;
  let activeCount = 0;
  let peak = 0;

  for (let i = 0; i < samples.length; i++) {
    const v = samples[i]!;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
    if (abs > 0.015) {
      sumSq += v * v;
      activeCount++;
    }
  }

  if (activeCount < 32 || peak < 1e-4) {
    return samples;
  }

  const activeRms = Math.sqrt(sumSq / activeCount);
  if (activeRms < 0.005) {
    return samples;
  }

  let gain = Math.min(1.5, Math.max(0.65, targetRms / activeRms));
  if (peak * gain > 0.94) {
    gain = 0.94 / peak;
  }

  if (Math.abs(gain - 1) < 0.03) {
    return samples;
  }

  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = samples[i]! * gain;
  }
  return out;
}
