// Estimate periodicity in one short mono PCM frame. Background music, overlapping
// voices and other periodic sounds can also produce a reading. No speaker ID.
const MIN_HZ = 60, MAX_HZ = 500, RATE = 16000, STEP = RATE / 20;

export function pitchFrame(samples, sampleRate) {
  if (!Number.isFinite(sampleRate) || sampleRate < 4000 || !samples?.length) return null;
  // Use the latest 50 ms for live analysers. Average before decimating so the
  // inner difference loop has roughly the same cost at 16, 44.1 and 48 kHz.
  const stride = Math.max(1, Math.floor(sampleRate / 8000));
  const rate = sampleRate / stride;
  const size = Math.floor(Math.min(samples.length / stride, rate * 0.05));
  if (size < rate * 0.02) return null; // a short final fragment has too little context
  const frame = new Float32Array(size);
  let sum = 0, power = 0;
  for (let i = 0, at = samples.length - size * stride; i < size; i++) {
    let x = 0;
    for (let j = 0; j < stride; j++) x += samples[at++];
    x /= stride;
    frame[i] = x;
    sum += x;
    power += x * x;
  }
  // Reject non-finite input, silence and near-constant/DC frames.
  const variance = power / size - (sum / size) ** 2;
  if (!(variance >= 0.002 ** 2) || !Number.isFinite(variance)) return null;

  // YIN cumulative mean normalised difference. The window length is fixed
  // across lags and at least as long as the period being tested.
  const limit = Math.min(Math.floor(size / 2), Math.ceil(rate / MIN_HZ) + 1);
  const window = size - limit;
  let total = 0, left = 0, centre = 0, candidate = null;
  for (let lag = 1; lag <= limit; lag++) {
    let right = 0;
    for (let i = 0; i < window; i++) {
      const d = frame[i] - frame[i + lag];
      right += d * d;
    }
    if (lag > 2 && centre < left && centre <= right && centre * (lag - 1) < 0.18 * total) {
      // Refine the minimum to a fraction of a sample.
      const period = lag - 1 + 0.5 * (left - right) / (left - 2 * centre + right);
      const hz = rate / period;
      if (hz < MIN_HZ - 0.1 || hz > MAX_HZ + 0.1) return candidate?.hz ?? null;
      const value = Math.max(MIN_HZ, Math.min(MAX_HZ, hz));
      // A strong second harmonic can create a premature dip. Prefer twice
      // the period only if it explains substantially more of the signal.
      if (!candidate) {
        if (centre * (lag - 1) < 0.03 * total || period * 2 >= limit) return value;
        candidate = {period, hz:value, error:centre};
      } else if (Math.abs(period - 2 * candidate.period) < 1.5 && centre < 0.3 * candidate.error) {
        return value;
      }
    }
    if (candidate && lag > 2 * candidate.period + 2) break;
    total += right;
    left = centre;
    centre = right;
  }
  return candidate?.hz ?? null;
}

function check(signal) {
  if (signal?.aborted) throw new DOMException('Pitch analysis cancelled.', 'AbortError');
}

// Input is 16 kHz mono. Keep quiet and unvoiced frames on the same clock as
// video, but exclude them from the overall voiced-frame median.
export async function analysePitch(samples16k, {signal, onProgress} = {}) {
  check(signal);
  const points = [], voiced = [];
  let lastYield = performance.now();
  for (let i = 0; i < samples16k.length; i += STEP) {
    const block = samples16k.subarray(i, i + STEP);
    let level = 0;
    for (let j = 0; j < block.length; j++) {
      if (Number.isFinite(block[j])) level = Math.max(level, Math.abs(block[j]));
    }
    const hz = pitchFrame(block, RATE);
    points.push({time: i / RATE, hz, level: Math.min(1, level)});
    if (hz !== null) voiced.push(hz);
    if ((points.length % 200 === 0 || performance.now() - lastYield >= 10) && i + STEP < samples16k.length) {
      onProgress?.((i + STEP) / samples16k.length);
      await new Promise(resolve => setTimeout(resolve, 0));
      check(signal);
      lastYield = performance.now();
    }
  }
  voiced.sort((a, b) => a - b);
  const mid = Math.floor(voiced.length / 2);
  const median = !voiced.length ? null : voiced.length % 2 ? voiced[mid] : (voiced[mid - 1] + voiced[mid]) / 2;
  onProgress?.(1);
  check(signal);
  return {points, median};
}
