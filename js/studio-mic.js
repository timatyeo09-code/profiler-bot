import {pitchFrame} from './studio-pitch.js';

// A short, local analysis window only. The analyser has no connection to a
// speaker, recorder, storage or network. The opted-in caption worker can also consume the active audio stream.
function release(stream) {
  for (const track of stream?.getTracks() ?? []) {
    try { track.stop(); } catch { /* Already detached. */ }
  }
}

export function createPitchMic({onPoint, onStatus, getTime}) {
  let current = null;

  function finish(session, state, message) {
    if (!session || current !== session) return;
    current = null;
    session.life.abort();
    clearTimeout(session.deadline);
    clearInterval(session.poll);
    if (!session.borrowed) release(session.stream);
    session.samples?.fill(0);
    for (const node of [session.source, session.analyser]) {
      try { node?.disconnect(); } catch { /* Already detached. */ }
    }
    try { session.context?.close()?.catch(() => {}); } catch { /* Already closed. */ }
    onStatus(state, message);
  }

  function stop() {
    finish(current, 'stopped', 'Microphone off.');
  }

  async function start(shared = null) {
    if (current) return;
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    const media = globalThis.navigator?.mediaDevices;
    if (!Context || (!shared && !media?.getUserMedia) || !globalThis.document || document.hidden) {
      onStatus('error', 'Open this page in a visible, secure browser tab with microphone support.');
      return;
    }
    const session = current = {life: new AbortController()};
    const {signal} = session.life;
    const end = () => finish(session, 'stopped', 'Microphone off.');
    const fail = () => finish(session, 'error', 'Live pitch stopped. Check your audio device and try again.');
    try {
      document.addEventListener('visibilitychange', () => { if (document.hidden) end(); }, {signal});
      window.addEventListener('pagehide', end, {signal});
      onStatus('starting', shared ? 'Connecting tab audio…' : 'Waiting for microphone permission…');
      if (signal.aborted) return;

      // Start Web Audio in the button gesture. If permission arrives after
      // cancellation, immediately release that stream without touching a retry.
      const ctx = session.context = new Context();
      const cancelled = new Promise(resolve => signal.addEventListener('abort', resolve, {once: true}));
      session.deadline = setTimeout(() => finish(session, 'error', 'Microphone request timed out. Try again.'), 45000);
      // Borrowed tab audio must never fall back to the local microphone.
      const permission = (shared ? Promise.resolve(shared) : media.getUserMedia({audio: true, video: false})).then(stream => {
        if (signal.aborted) { if (!shared) release(stream); return; }
        session.stream = stream; session.borrowed = !!shared;
        const tracks = stream.getAudioTracks();
        if (!tracks.length || tracks.some(track => track.readyState === 'ended')) return fail();
        for (const track of tracks) track.addEventListener('ended', end, {signal});
      });
      const ready = ctx.state === 'running' ? undefined : Promise.resolve().then(() => ctx.resume());
      await Promise.race([Promise.all([permission, ready]), cancelled]);
      clearTimeout(session.deadline);
      if (signal.aborted) return;
      if (document.hidden) return end();
      if (ctx.state !== 'running' || !Number.isFinite(ctx.sampleRate) || ctx.sampleRate <= 0) return fail();
      ctx.addEventListener('statechange', () => { if (ctx.state !== 'running') fail(); }, {signal});

      const source = session.source = ctx.createMediaStreamSource(session.stream);
      const analyser = session.analyser = ctx.createAnalyser();
      // At least 50 ms at the native rate, rounded up to a supported FFT size.
      analyser.fftSize = Math.min(32768, Math.max(4096, 2 ** Math.ceil(Math.log2(ctx.sampleRate * .05))));
      const samples = session.samples = new Float32Array(analyser.fftSize);
      const first = Math.max(0, samples.length - Math.round(ctx.sampleRate * .05));
      source.connect(analyser);

      session.poll = setInterval(() => {
        if (signal.aborted) return;
        if (document.hidden) return end();
        if (ctx.state !== 'running') return fail();
        try {
          analyser.getFloatTimeDomainData(samples);
          let peak = 0;
          for (let i = first; i < samples.length; i++) {
            if (Number.isFinite(samples[i])) peak = Math.max(peak, Math.abs(samples[i]));
          }
          const time = getTime();
          if (Number.isFinite(time) && time >= 0 && !signal.aborted) {
            onPoint({time, hz: pitchFrame(samples, ctx.sampleRate), level: Math.min(1, peak)});
          }
        } catch { fail(); }
        finally { samples.fill(0); }
      }, 60);
      onStatus('running', 'Live pitch on. Audio stays on this device.', session.stream);
    } catch (error) {
      if (error?.name === 'NotAllowedError') {
        finish(session, 'error', 'Microphone permission was not granted. Allow access to enable live pitch.');
      } else fail();
    }
  }

  return {start, stop};
}
