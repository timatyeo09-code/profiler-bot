// Measurements describe sound levels only. A quiet gap may be editing, background
// noise or a change of speaker. It is not a measured question-to-answer interval.
function check(signal) {
  if (signal?.aborted) throw new DOMException('Audio analysis cancelled.', 'AbortError');
}

export async function analyseAudio(file, { signal, includeSamples = false } = {}) {
  check(signal);
  const Decoder = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Decoder) throw new Error('Audio analysis is unavailable in this browser. Mark times manually.');
  let audio;
  try {
    const data = await file.arrayBuffer();
    check(signal);
    // Decode off the playback path, at a lower sample rate to limit memory use.
    audio = await new Decoder(1, 1, 16000).decodeAudioData(data);
  } catch {
    check(signal);
    throw new Error('No readable audio track. You can still play the clip and mark times manually.');
  }
  check(signal);
  if (!audio?.numberOfChannels || !audio.length || !(audio.duration > 0)) {
    throw new Error('No audio samples found. Mark times manually.');
  }
  if (includeSamples && (audio.sampleRate !== 16000 || audio.duration > 181)) {
    throw new Error('This audio track could not be prepared for local analysis. Try another short clip.');
  }

  // RMS energy in 20 ms windows. Combine power, so channels cannot cancel out.
  const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
  const step = Math.max(1, Math.round(audio.sampleRate * 0.02));
  const levels = [];
  for (let i = 0; i < audio.length; i += step) {
    const end = Math.min(i + step, audio.length);
    let sum = 0;
    for (const channel of channels) {
      for (let j = i; j < end; j++) sum += channel[j] * channel[j];
    }
    levels.push(Math.sqrt(sum / ((end - i) * channels.length)) || 0);
  }
  const ordered = [...levels].sort((a, b) => a - b);
  const peak = ordered.at(-1);
  if (!(peak > 0.0001)) throw new Error('The audio track is silent or too quiet. Mark times manually.');
  const typical = Math.max(peak * 0.06, ordered[Math.floor(levels.length * 0.9)]);
  const floor = ordered[Math.floor(levels.length * 0.1)];
  const threshold = Math.max(typical * 0.08, Math.min(floor * 1.7, typical * 0.22));

  // Only keep gaps of at least 400 ms bounded by sound on both sides.
  // Ignore isolated transients under 80 ms and omit leading/trailing quiet.
  const blocks = [];
  for (let i = 0; i < levels.length; i++) {
    if (levels[i] <= threshold) continue;
    const last = blocks.at(-1);
    if (!last || (i - last.end) * step >= audio.sampleRate * 0.4) {
      blocks.push({ start: i, end: i + 1, count: 1 });
    } else {
      last.end = i + 1;
      last.count++;
    }
  }
  const sustained = blocks.filter(block => block.count >= 4);
  const seconds = i => i * step / audio.sampleRate;
  const pauses = sustained.slice(1)
    .map((block, i) => ({ start: seconds(sustained[i].end), end: seconds(block.start) }))
    .sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, 12)
    .sort((a, b) => a.start - b.start);

  const wave = Array(Math.min(240, levels.length)).fill(0);
  levels.forEach((value, i) => {
    const bin = Math.floor(i * wave.length / levels.length);
    wave[bin] = Math.max(wave[bin], Math.sqrt(value / peak));
  });
  const result = { wave, pauses, duration: audio.duration };
  // Pitch and transcription use this same decode. Keep raw samples out of
  // the normal review data, export, and remote stills-review request.
  if (includeSamples) {
    const mono = new Float32Array(audio.length);
    let loudestPower = 0, loudestChannel = channels[0];
    for (const channel of channels) {
      let power = 0;
      for (let j = 0; j < channel.length; j++) {
        mono[j] += channel[j] / channels.length;
        power += channel[j] * channel[j];
      }
      if (power > loudestPower) { loudestPower = power; loudestChannel = channel; }
    }
    // Opposite stereo polarity can cancel an otherwise clear voice.
    let monoPower = 0;
    for (let j = 0; j < mono.length; j++) monoPower += mono[j] * mono[j];
    if (monoPower < loudestPower * 0.01) mono.set(loudestChannel);
    result.samples = mono;
  }
  return result;
}

// Non-overlapping groups, bounded from their first event to avoid long chains.
export function clusters(events, windowSeconds = 4) {
  if (!Number.isFinite(windowSeconds) || windowSeconds < 0) return [];
  const sorted = events.filter(e => Number.isFinite(e?.time) && e.time >= 0 &&
    typeof e.kind === 'string' && e.kind.trim()).sort((a, b) => a.time - b.time);
  const groups = [];
  for (let start = 0, end = 0; start < sorted.length;) {
    const first = sorted[start];
    while (end < sorted.length && sorted[end].time <= first.time + windowSeconds) end++;
    const group = sorted.slice(start, end);
    if (group.some(e => e.kind !== first.kind)) {
      groups.push(group);
      start = end;
    } else start++;
  }
  return groups;
}

// Reserve the opening frame, then prioritise markers. Fill the remaining slots
// from a uniform grid, always choosing the point furthest from existing samples.
export function sampleTimes(duration, markers = [], limit = 10) {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(limit) || limit < 1) return [];
  const count = Math.min(12, Math.floor(limit));
  if (count === 1) return [0];
  const last = duration - Math.min(0.05, duration / 10);
  const separation = Math.min(0.04, last / (count * 2));
  const tagged = [];
  for (const t of markers.filter(n => Number.isFinite(n) && n >= 0 && n <= duration).sort((a,b) => a - b)) {
    const time = Math.min(t, last);
    if (time - (tagged.at(-1) ?? 0) >= separation) tagged.push(time);
  }
  const slots = count - 1;
  const chosen = [0, ...(tagged.length <= slots ? tagged : Array.from({ length: slots },
    (_, i) => tagged[Math.round(i * (tagged.length - 1) / Math.max(1, slots - 1))]))];
  const grid = Array.from({ length: slots }, (_, i) => last * (i + 1) / slots);
  const distance = t => Math.min(...chosen.map(other => Math.abs(other - t)));
  while (chosen.length < count) {
    const next = grid.reduce((best, t) => distance(t) > distance(best) ? t : best);
    if (distance(next) < separation) break;
    chosen.push(next);
  }
  return chosen.sort((a, b) => a - b);
}
