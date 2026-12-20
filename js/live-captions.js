// One reusable local English recogniser per opt-in session. Only one inference
// may run at once. A slow device sheds old audio instead of building a backlog.
const live = 'English captions · delayed by a few seconds. Check the words and timing.';
const unavailable = 'Local captions unavailable. Check the model download and browser support or use a recorded clip.';
const interrupted = 'Local captions stopped. Check your audio source or try a recorded clip.';

const token = text => text.toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');

export function createLiveCaptions({getTime, onWords, onStatus}) {
  let current = null;
  function finish(s, state, msg) {
    if (!s || s !== current) return;
    current = null;
    s.life.abort();
    clearTimeout(s.timer);
    s.worker?.terminate();
    if (s.tap) {
      s.tap.port.onmessage = null;
      s.tap.port.close();
    }
    for (const node of [s.source, s.tap]) {
      try { node?.disconnect(); } catch { /* Already disconnected. */ }
    }
    try { s.ctx?.close()?.catch(() => {}); } catch { /* Already closed. */ }
    for (const block of s.buffer) block.pcm.fill(0);
    s.buffer.length = 0;
    s.tail = s.busy = null;
    // The caller owns the original tracks (also used for pitch).
    onStatus(state, msg);
  }
  function stop() { finish(current, 'stopped', 'Live captions off.'); }

  function start(stream) {
    if (current) return;
    const s = current = {life:new AbortController(), buffer:[], boundary:-1};
    const {signal} = s.life;
    const end = () => finish(s, 'stopped', 'Live captions off.');
    const fail = () => finish(s, 'error', s.ready ? interrupted : unavailable);
    function deadline(ms) {
      clearTimeout(s.timer);
      s.timer = setTimeout(() => finish(s,'error','Local captions timed out. Try a recorded clip on this device.'), ms);
    }
    function discard(n) {
      for (const block of s.buffer.splice(0, n)) block.pcm.fill(0);
    }
    function dispatch() {
      const blocks = s.buffer;
      if (s.busy || blocks.length < 16 || signal.aborted) return;
      // Prefer a phrase boundary. Continuous speech uses 3.2 s windows.
      if (blocks.length < 32 && blocks.slice(-4).some(b => b.active)) return;
      const end = blocks.at(-1).end;
      const start = end - blocks.length / 10;
      // Require at least 200 ms of new sound. Ignore the overlapping context.
      if (blocks.filter(b => b.active && b.end > s.boundary + .05).length < 2) {
        discard(blocks.length - 5);
        return;
      }
      const pcm = new Float32Array(blocks.length * 1600);
      blocks.forEach((block, i) => pcm.set(block.pcm, i * 1600));
      discard(blocks.length - 5);
      s.busy = {start, end};
      deadline(20000);
      s.worker.postMessage({type:'segment', pcm}, [pcm.buffer]);
    }
    function receive({data}) {
      if (signal.aborted) return;
      try {
        if (document.hidden) return end();
        s.tap.port.postMessage('ack');
        const {pcm, end} = data;
        if (!(pcm instanceof Float32Array) || pcm.length !== 1600 || !Number.isFinite(end)) return fail();
        const at = s.offset + end;
        const last = s.buffer.at(-1);
        if (last && Math.abs(at - last.end - .1) > .025) discard(s.buffer.length);
        if (getTime() - at > .75) { pcm.fill(0); return; }
        let sum = 0;
        for (const sample of pcm) sum += sample * sample;
        s.buffer.push({pcm, end:at, active:sum / pcm.length > .002 ** 2});
        if (s.buffer.length > 45) {
          // Shedding silence or previously submitted context loses no new speech.
          const dropped = s.buffer[0];
          discard(1);
          if (!s.behind && dropped.active && dropped.end > (s.busy?.end ?? s.boundary) + .05) {
            s.behind = true;
            onStatus('running', 'Captions falling behind. Some speech may be missed.');
          }
        }
        dispatch();
      } catch { fail(); }
    }
    function completed(words) {
      const {start, end} = s.busy;
      s.busy = null;
      clearTimeout(s.timer);
      const batch = [];
      for (const w of words.slice(0, 96)) {
        if (!w || typeof w.text !== 'string' || !w.text.trim() ||
            !Number.isFinite(w.start) || !Number.isFinite(w.end)) continue;
        const a = Math.max(0, start + w.start), b = Math.min(end, start + w.end);
        if (b <= a || (a + b) / 2 < s.boundary) continue;
        // The same word can straddle a window edge with slightly different
        // timestamps. Preserve repeats that merely touch or occur later.
        const text = w.text.trim().slice(0,128);
        if (!batch.length && s.tail?.key && a < s.tail.end - 1e-6 &&
            b > s.tail.start + 1e-6 && token(text) === s.tail.key) continue;
        batch.push({text, start:a, end:b, estimated:true});
      }
      const last = batch.at(-1);
      s.tail = last ? {key:token(last.text),start:last.start,end:last.end} : null;
      s.boundary = end;
      if (s.behind) {
        s.behind = false;
        onStatus('running', 'Catching up · some speech was skipped. Check the words.');
      }
      if (batch.length && !signal.aborted) onWords(batch);
      dispatch();
    }
    try {
      const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
      const tracks = stream?.getAudioTracks?.();
      if (!Audio || !globalThis.AudioWorkletNode || !globalThis.Worker || !globalThis.WebAssembly ||
          !globalThis.document || document.hidden) return fail();
      if (!tracks?.length || tracks.some(track => track.readyState === 'ended')) {
        return finish(s,'error','Captions need an active audio track. Enable audio first.');
      }
      for (const track of tracks) track.addEventListener('ended', end, {signal});
      document.addEventListener('visibilitychange', () => { if (document.hidden) end(); }, {signal});
      window.addEventListener('pagehide', end, {signal});
      onStatus('starting','Preparing English captions · first download about 65 MB. Wait for the model before speaking.');
      if (signal.aborted) return;
      deadline(120000);
      const ctx = s.ctx = new Audio();
      const worker = s.worker = new Worker(new URL('./studio-asr-worker.js', import.meta.url),
        {type:'module', name:'BIL local captions'});
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({data}) => {
        if (signal.aborted) return;
        try {
          if (document.hidden) return end();
          if (data?.type === 'progress' && !s.ready) onStatus('starting', data.message);
          else if (data?.type === 'ready' && !s.ready) {
            if (ctx.state !== 'running' || tracks.some(track => track.readyState === 'ended')) return fail();
            clearTimeout(s.timer);
            s.source = ctx.createMediaStreamSource(stream);
            s.tap = new AudioWorkletNode(ctx, 'bil-caption-pcm',
              {numberOfInputs:1, numberOfOutputs:0, channelCount:1, channelCountMode:'explicit'});
            s.tap.onprocessorerror = fail;
            s.tap.port.onmessage = receive;
            s.offset = getTime() - ctx.currentTime;
            s.source.connect(s.tap);
            s.ready = true;
            onStatus('running', live);
          } else if (data?.type === 'done' && s.busy && Array.isArray(data.words)) completed(data.words);
          else fail();
        } catch { fail(); }
      };
      // Prepare under the user's gesture, but connect no source until downloads
      // are complete and the dedicated worker has disabled further fetches.
      Promise.all([ctx.resume(), ctx.audioWorklet.addModule(new URL('./live-pcm.js', import.meta.url))])
        .then(() => {
          if (signal.aborted) return;
          if (ctx.state !== 'running') return fail();
          ctx.addEventListener('statechange', () => { if (ctx.state !== 'running') fail(); }, {signal});
          worker.postMessage({type:'load'});
        }).catch(fail);
    } catch { fail(); }
  }
  return {start, stop};
}
