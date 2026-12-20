// This dedicated worker never accepts a URL from the page. Public assets are
// requested only while preparing the model, before the PCM is transferred.
const RUNTIME = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/';
const MODEL = 'Xenova/whisper-tiny.en';
const REVISION = '79fb389fc764e7c395bd330e9531d9d32ada7049';
const HUB = 'https://huggingface.co/' + MODEL + '/resolve/' + REVISION + '/';
// Digests of the published npm distribution, plus the exact model revision.
const hashes = new Map([
  ['transformers.min.js', 'sha256-SJrp+j3q5O7Sj4O5+UoyNCxjz/2r1WrZkPdtKMhYocI='],
  ['ort-wasm-simd-threaded.jsep.mjs', 'sha256-CPuG7EM8eL+wMsXYSmi46OWo2BJo+jniQxQXmldnpbk='],
  ['ort-wasm-simd-threaded.jsep.wasm', 'sha256-xGZV6KlK/EUzjUyyuEBHX4jlAS1SRQmRblBQecAL+jk='],
  ['config.json', 'sha256-N6EHO+ANGRGMBlV4lsfBSFmPTYJ37cD1vAfJ9VVIOfE='],
  ['generation_config.json', 'sha256-EyyVup20X0SY8uqz/qfB1qF0AFAQ+Pa30gz9XpeVmWs='],
  ['preprocessor_config.json', 'sha256-pqdtKMk+2yc2aeueCwY2or3bsScsMmHke3ym39usG40='],
  ['tokenizer.json', 'sha256-xu6PCJIgpbEYj2QmRWdyVyZxxhQa4Afuy4PGqDSfXes='],
  ['tokenizer_config.json', 'sha256-4ILBrSUVQb8neWenAyUs3dS7N6caQ3N+A9BQwi7Agjg='],
  ['onnx/encoder_model_quantized.onnx', 'sha256-jMPG+FY9Gz+9LFr59kwr7YsCC8WTxALR71O58I+/G5A='],
  ['onnx/decoder_model_merged_quantized.onnx', 'sha256-27LgY7f7xB2YA7lpj5PssDXFDLs/uHtWyxMeSl65kFk=']
]);

// Limit fetches to fixed, versioned assets. Strip arbitrary headers, credentials,
// request parameters and bodies. The policy on this worker restricts redirects.
export function assetRequest(url) {
  const name = url.startsWith(HUB) ? url.slice(HUB.length) : url.slice(RUNTIME.length);
  const integrity = hashes.get(name);
  const base = /\.(?:js|mjs|wasm)$/.test(name) ? RUNTIME : HUB;
  if (!integrity || url !== base + name) {
    throw new Error('Unsupported speech asset');
  }
  return {mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', integrity};
}

async function load() {
  const urls = [];
  const download = self.fetch.bind(self);
  self.fetch = async resource => {
    const url = resource instanceof Request ? resource.url : String(resource);
    return download(url, assetRequest(url));
  };
  async function runtime(name) {
    const response = await self.fetch(RUNTIME + name);
    if (!response.ok) throw new Error('Missing runtime');
    const bytes = await response.arrayBuffer();
    const url = URL.createObjectURL(new Blob([bytes], {type:'text/javascript'}));
    urls.push(url);
    return url;
  }
  try {
    const [bundle, mjs] = await Promise.all([
      runtime('transformers.min.js'),
      runtime('ort-wasm-simd-threaded.jsep.mjs')
    ]);
    const {pipeline, env} = await import(bundle);
    env.allowLocalModels = false;
    // A blob URL cannot resolve the relative WASM path. The explicit .wasm
    // request travels through our integrity-checked fetch wrapper above.
    env.backends.onnx.wasm.wasmPaths = {mjs, wasm: RUNTIME + 'ort-wasm-simd-threaded.jsep.wasm'};
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    let lastReport = 0;
    return await pipeline('automatic-speech-recognition', MODEL, {
      device: 'wasm', dtype: 'q8', revision: REVISION,
      progress_callback({status, file, progress}) {
        if (status !== 'progress' || !file?.endsWith('.onnx') || !Number.isFinite(progress) ||
            Date.now() - lastReport < 500) return;
        lastReport = Date.now();
        const part = file.includes('encoder') ? 'encoder' : 'decoder';
        self.postMessage({type: 'progress', message: 'Loading English ' + part + ' · ' + Math.min(100, Math.floor(progress)) + '%'});
      }
    });
  } finally {
    for (const url of urls) URL.revokeObjectURL(url);
    self.fetch = async () => { throw new Error('Downloads ended'); };
  }
}

// The word model occasionally returns a missing end time for the final word.
// If only segments are available, make interpolation explicit in the result.
export function timedWords(chunks, duration, estimates = false) {
  const words = [];
  for (const [i, chunk] of chunks.entries()) {
    const parts = chunk.text?.trim().split(/\s+/);
    if (!parts?.[0]) continue;
    const [a,b] = chunk.timestamp ?? [];
    const fallback = chunks[i + 1]?.timestamp?.[0];
    const start = Math.max(words.at(-1)?.start ?? 0, Number.isFinite(a) ? a : (words.at(-1)?.end ?? 0));
    if (start >= duration) continue;
    const end = Math.min(duration, Math.max(start, Number.isFinite(b) ? b : Number.isFinite(fallback) ? fallback : duration));
    const step = (end - start) / parts.length;
    const estimated = estimates || !Number.isFinite(a) || !Number.isFinite(b) || parts.length !== 1;
    parts.forEach((text,j) => {
      const word = {text, start:start + j * step, end:j === parts.length - 1 ? end : start + (j + 1) * step};
      if (estimated) word.estimated = true;
      words.push(word);
    });
  }
  return words;
}

export async function recognise(recogniser, pcm) {
  const options = {chunk_length_s: 30, stride_length_s: 5};
  let result, estimates = false;
  try {
    result = await recogniser(pcm, {...options, return_timestamps: 'word'});
  } catch (error) {
    if (!/attention|alignment|timestamp/i.test(error?.message)) throw error;
    estimates = true;
    result = await recogniser(pcm, {...options, return_timestamps: true});
  }
  if (!result.chunks?.length && result.text?.trim()) throw new Error('No timing data');
  return timedWords(result.chunks ?? [], pcm.length / 16000, estimates);
}

export function createSpeechHandler(loadModel, send) {
  let recogniser, started = false;
  return async ({data}) => {
    try {
      if (data.type === 'load' && !started) {
        started = true;
        recogniser = await loadModel();
        send({type: 'ready'});
      } else if ((data.type === 'listen' || data.type === 'segment') && recogniser &&
                 data.pcm instanceof Float32Array && data.pcm.length > 0 &&
                 data.pcm.length <= (data.type === 'segment' ? 4.5 : 181) * 16000) {
        const model = recogniser;
        recogniser = null;
        let words;
        try { words = await recognise(model, data.pcm); }
        finally { if (data.pcm.length) data.pcm.fill(0); }
        // Local live windows are processed serially. Clips stay one-shot.
        if (data.type === 'segment') recogniser = model;
        send({type: 'done', words});
      } else {
        send({type: 'failed'});
      }
    } catch {
      // Never forward model exceptions, URLs or audio to logs.
      send({type: 'failed'});
    }
  };
}

if (typeof self !== 'undefined' && typeof document === 'undefined') {
  self.onmessage = createSpeechHandler(load, message => self.postMessage(message));
}
