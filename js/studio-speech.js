// One isolated worker per clip. It loads the public model before receiving any
// sound, then exits on completion, source changes, cancellation or timeout.
export async function transcribe(samples16k, {signal, onProgress} = {}) {
  signal?.throwIfAborted();
  if (!(samples16k instanceof Float32Array) || !samples16k.length || samples16k.length > 181 * 16000) {
    throw new Error('Choose a recorded clip up to three minutes long with an audio track.');
  }
  if (!samples16k.some(x => Math.abs(x) > 0.0001)) return [];
  const unavailable = 'Could not load local speech recognition. Check your connection and browser support, or enter the transcript manually.';
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') throw new Error(unavailable);
  onProgress?.('Preparing local English transcription. First download about 65 MB.');
  signal?.throwIfAborted();
  let worker;
  try {
    worker = new Worker(new URL('./studio-asr-worker.js', import.meta.url), {type: 'module', name: 'BIL English transcription'});
  } catch {
    throw new Error(unavailable);
  }

  return new Promise((resolve, reject) => {
    let running = false, closed = false, timer;
    function finish(error, result) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      worker.terminate();
      if (error) reject(error);
      else resolve(result);
    }
    const cancel = () => finish(signal.reason || new DOMException('Cancelled', 'AbortError'));
    const failed = () => finish(new Error(running
      ? 'Local transcription stopped. Try a shorter clip or enter the words manually.'
      : unavailable));
    const timeLimit = ms => {
      clearTimeout(timer);
      timer = setTimeout(() => finish(new Error('Local transcription timed out. Try again with a shorter clip.')), ms);
    };
    signal?.addEventListener('abort', cancel, {once: true});
    worker.onerror = worker.onmessageerror = failed;
    worker.onmessage = ({data}) => {
      if (closed) return;
      try {
        if (data?.type === 'progress') {
          onProgress?.(data.message);
        } else if (data?.type === 'ready' && !running) {
          running = true;
          timeLimit(10 * 60_000);
          // Keep the original PCM available for playback, pitch and retry.
          const pcm = new Float32Array(samples16k);
          worker.postMessage({type: 'listen', pcm}, [pcm.buffer]);
          onProgress?.('Transcribing on this device. Longer clips may take a few minutes.');
        } else if (data?.type === 'done' && running && Array.isArray(data.words)) {
          finish(null, data.words);
        } else {
          failed();
        }
      } catch {
        failed();
      }
    };
    timeLimit(4 * 60_000);
    try { worker.postMessage({type: 'load'}); }
    catch { failed(); }
  });
}

// Consider nearby repeats only. Prefer a repeated phrase over its component
// words and a genuine threefold repeat over two overlapping occurrences.
const common = new Set(('a an the of it in as for to at by on so and or but with is am are was were be been being ' +
  'have has had do did does that this there they we she he you i me my his her our their us your them ' +
  'how why who which where what when can could should may would will shall might must about ' +
  'then just its um uh er ah hmm').split(' '));
export function repeatedPhrases(words) {
  const tokens = words.map(({text, start, end}) => ({
    key: String(text).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, ''),
    start, end
  }));
  const phrases = new Map(), candidates = [];
  for (let i = 0; i < tokens.length; i++) {
    let phrase = '';
    for (let j = i; j < Math.min(tokens.length, i + 4); j++) {
      const {key, start, end} = tokens[j];
      if (!key || !Number.isFinite(start) || !Number.isFinite(end) || end < start || start < 0 ||
        (j > i && (start < tokens[j - 1].start || start - tokens[j - 1].end > 1.5))) break;
      phrase += (j > i ? ' ' : '') + key;
      if (i === j && (key.length < 2 || common.has(key))) continue;
      if (j > i && key === tokens[j - 1].key) break;
      if (j > i && /^(?:a|an|the|of|at|into|for|with|in)$/.test(key)) continue;
      let group = phrases.get(phrase);
      // A lone word several sentences later is usually just the topic.
      const window = i === j ? 2.5 : 8;
      if (!group || tokens[i].start - group.end > window || start - group.start > 20) {
        group = {text: phrase, start: tokens[i].start, end, size: j - i + 1, indices: []};
        phrases.set(phrase, group);
        candidates.push(group);
      }
      if (group.indices.length && i < group.indices.at(-1) + group.size) continue;
      group.end = end;
      group.indices.push(i);
    }
  }
  const used = new Set(), results = [];
  const score = g => (g.indices.length - 1) * g.size;
  for (const item of candidates.filter(g => g.indices.length > 1)
    .sort((a,b) => score(b) - score(a) || b.indices.length - a.indices.length)) {
    const {text, size, indices} = item;
    const free = indices.filter(i => {
      for (let j = i; j < i + size; j++) if (used.has(j)) return false;
      return true;
    });
    if (free.length < 2) continue;
    for (const i of free) for (let j = i; j < i + size; j++) used.add(j);
    results.push({text, start: tokens[free[0]].start, end: tokens[free.at(-1) + size - 1].end, count: free.length});
  }
  return results.sort((a,b) => a.start - b.start);
}
