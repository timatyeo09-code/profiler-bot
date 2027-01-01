import {drawMesh,meshEdges} from './live-mesh.js';

// Optional playback aid. Download only fixed, integrity-checked assets.
// No media, coordinates, user identifiers or notes are sent with these requests.
const LIB = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const HASHES = {
  'vision_bundle.mjs': 'QPQSPfzXXPpYrdBGkZzG9S/eZvAJ/1gpl8CbpUxronw=',
  'vision_wasm_internal.js': 'SpfiUgulBsaA7Na6as+xRoiK+g4nRtV/IFNSvG67gus=',
  'vision_wasm_internal.wasm': '8A7Ecx+qI7PnFNAOiNTRDi31wKQn06K0rm41Jv3RTvc=',
  'vision_wasm_nosimd_internal.js': 'kn3ve0ZcUbhuSzBg+TZGrKTicSH0uPwEg3huQH6pzx8=',
  'vision_wasm_nosimd_internal.wasm': 'OCHqmx9/uMVJ7yoGTvXIV1C/N1xUWkn9buoN9EqV8fQ=',
  'face_landmarker.task': 'ZBhOIpsmMQe8K4BMZiXbE0H/K7cxh0sLzC/mVE4Lyf8='
};

export async function loadModel(signal, {blendshapes = false} = {}) {
  const urls = [];
  async function asset(url, type) {
    const hash = HASHES[url.split('/').pop()];
    if (!hash) throw new Error('Unknown asset');
    const response = await fetch(url, {
      signal, mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer',
      integrity: 'sha256-' + hash
    });
    if (!response.ok) throw new Error('Unavailable asset');
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    if (!type) return new Uint8Array(bytes);
    const link = URL.createObjectURL(new Blob([bytes], {type}));
    urls.push(link);
    return link;
  }
  try {
    const bundle = await asset(LIB + '/vision_bundle.mjs', 'text/javascript');
    const {FilesetResolver, FaceLandmarker} = await import(bundle);
    const wasm = await FilesetResolver.forVisionTasks(LIB + '/wasm');
    const [wasmLoaderPath, wasmBinaryPath, modelAssetBuffer] = await Promise.all([
      asset(wasm.wasmLoaderPath, 'text/javascript'),
      asset(wasm.wasmBinaryPath, 'application/wasm'),
      asset(MODEL)
    ]);
    signal.throwIfAborted();
    // Independent frames permit seeking in either direction. Detect a second face
    // to suspend measurements when the frame would be ambiguous.
    const detector = await FaceLandmarker.createFromOptions({wasmLoaderPath, wasmBinaryPath}, {
      baseOptions: {modelAssetBuffer, delegate: 'CPU'},
      runningMode: 'IMAGE', numFaces: 2, outputFaceBlendshapes: blendshapes,
      outputFacialTransformationMatrixes: false
    });
    const edges = meshEdges(FaceLandmarker.FACE_LANDMARKS_TESSELATION ?? FaceLandmarker.FACE_LANDMARKS_TESSELLATION);
    return {detector, edges};
  } finally {
    for (const url of urls) URL.revokeObjectURL(url);
  }
}

// Compute distances in image pixels before dividing. Normalised x and y have
// different scales in a non-square frame. Never substitute zero for no reading.
export function faceRatios(faces, width, height) {
  if (faces?.length !== 1 || !(width > 0 && height > 0)) return null;
  const points = faces[0];
  const distance = (i, j) => {
    const a = points?.[i], b = points?.[j];
    if (!a || !b || ![a.x,a.y,b.x,b.y].every(n => n >= 0 && n <= 1)) return NaN;
    return Math.hypot((a.x - b.x) * width, (a.y - b.y) * height);
  };
  const lipWidth = distance(61,291), right = distance(33,133), left = distance(362,263);
  if (!(lipWidth >= 12 && right >= 8 && left >= 8)) return null;
  const mouth = distance(13,14) / lipWidth;
  const eyes = (distance(159,145) / right + distance(386,374) / left) / 2;
  if (!Number.isFinite(eyes + mouth)) return null;
  const ratios = {mouth, eyes};
  // Optional 2D nose offset along the outer-eye line. This is not a calibrated
  // angle, identity feature or emotion measurement. Raw points stay in this call.
  const a = points[33], b = points[263], nose = points[1];
  if (nose && [nose.x,nose.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) {
    const dx = (b.x - a.x) * width, dy = (b.y - a.y) * height;
    const spanSquared = dx * dx + dy * dy;
    if (spanSquared >= 32 * 32) {
      const nx = (nose.x - (a.x + b.x) / 2) * width;
      const ny = (nose.y - (a.y + b.y) / 2) * height;
      const headTurn = (nx * dx + ny * dy) / spanSquared;
      if (Number.isFinite(headTurn) && Math.abs(headTurn) <= 1) ratios.headTurn = headTurn;
    }
  }
  return ratios;
}

export function containRect(width, height, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / width, boxHeight / height);
  const w = width * scale, h = height * scale;
  return {x:(boxWidth - w) / 2, y:(boxHeight - h) / 2, w, h};
}

function drawOverlay(canvas, ctx, video, points, edges) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.round(canvas.clientWidth * dpr), height = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const box = containRect(video.videoWidth, video.videoHeight, width, height);
  // Graphics are optional. A drawable frame can disappear during a seek.
  // A paint failure must not tear down the detector or its sample stream.
  try { drawMesh(canvas,ctx,video,points,box,dpr,edges); }
  catch { ctx.clearRect(0,0,width,height); }
}

// MediaPipe's CPU delegate still needs a browser graphics context for image
// input. Probe a detached canvas without changing the player's contexts.
export function graphicsAvailable(doc = globalThis.document) {
  let probe;
  try { probe = doc?.createElement('canvas'); } catch { return false; }
  if (!probe) return false;
  let context;
  for (const kind of ['webgl2', 'webgl']) {
    try { context = probe.getContext(kind); } catch { /* Try the other supported API. */ }
    if (context) break;
  }
  if (!context) return false;
  try { context.getExtension?.('WEBGL_lose_context')?.loseContext(); } catch { /* Cleanup is optional. */ }
  return true;
}

export async function startFaceTracking(video, canvas, {onStatus, onSample, onLandmarks, signal, includeInvalid = false}) {
  signal?.throwIfAborted();
  // Optional synchronous lens. Consume points only while painting this frame.
  // Keep them separate from recorded samples, reviews and exports.
  function lens(points) {
    try { onLandmarks?.(points); }
    catch {
      // A closed or unavailable lens must not interrupt the detector.
      if (points) lens(null);
    }
  }
  const ctx = canvas.getContext('2d');
  if (!graphicsAvailable()) {
    lens(null);
    ctx?.clearRect(0, 0, canvas.width, canvas.height);
    const error = new Error('Facial measurement needs browser graphics support. Use a browser with WebGL enabled, or continue with manual observations.');
    error.code = 'GRAPHICS_UNAVAILABLE';
    onStatus?.(error.message);
    throw error;
  }
  const sample = document.createElement('canvas');
  const pixels = sample.getContext('2d', {alpha:false});
  const controller = new AbortController();
  const {signal: active} = controller;
  const clear = () => ctx?.clearRect(0, 0, canvas.width, canvas.height);
  let model, edges, raf = 0, lastTime = -1, lastRun = -Infinity, resize, status;
  function report(message) {
    if (status !== message && !signal?.aborted) onStatus?.(status = message);
  }
  // Opt-in preserves existing consumers that only accept mouth/eye readings.
  function unavailable(reason) {
    lens(null);
    const time = video.currentTime;
    if (includeInvalid && !active.aborted && Number.isFinite(time) && time >= 0) {
      onSample?.({time, valid:false, reason});
    }
  }
  function stop() {
    if (active.aborted) return;
    controller.abort();
    signal?.removeEventListener('abort', stop);
    resize?.disconnect();
    cancelAnimationFrame(raf);
    clear();
    lens(null);
    sample.width = sample.height = 0;
    model?.close();
    model = null;
  }
  signal?.addEventListener('abort', stop, {once:true});
  report('Loading the on-device face model…');
  const timeout = setTimeout(stop, 45000);
  try {
    if (!ctx || !pixels) throw new Error('Canvas unavailable');
    ({detector:model, edges} = await loadModel(active));
    if (active.aborted) {
      model.close();
      active.throwIfAborted();
    }
  } catch {
    stop();
    signal?.throwIfAborted();
    const error = 'Face tracking unavailable. Check your connection and browser, or continue with manual marks.';
    report(error);
    throw new Error(error);
  } finally {
    clearTimeout(timeout);
  }

  function schedule() {
    if (!raf && !active.aborted) raf = requestAnimationFrame(update);
  }
  function reset() {
    if (active.aborted) return;
    clear();
    lens(null);
    lastTime = -1;
    lastRun = -Infinity;
    schedule();
  }
  // Changing a lens setting while paused needs a redraw, but must not add
  // duplicate samples to the reference window or retain the landmark array.
  let refresh = false;
  video.addEventListener('bil-lenschange', () => {
    refresh = true;
    schedule();
  }, {signal:active});
  function update(now) {
    raf = 0;
    if (active.aborted) return;
    if (video.seeking || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      // A paused player can become drawable again at exactly the same time.
      lastTime = -1;
      lastRun = -Infinity;
      clear();
      unavailable(video.seeking ? 'seek' : 'unavailable-frame');
      return;
    }
    if (!video.paused && !video.ended) schedule();
    const time = video.currentTime;
    const repaint = time === lastTime;
    if (!refresh && (repaint || (!video.paused && now - lastRun < 125))) return;
    refresh = false;
    lastTime = time;
    lastRun = now;
    clear();
    try {
      // Bound per-frame work even for high-resolution phone clips.
      const scale = Math.min(1, 640 / Math.max(video.videoWidth,video.videoHeight));
      const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
      if (sample.width !== w) sample.width = w;
      if (sample.height !== h) sample.height = h;
      pixels.drawImage(video, 0, 0, w, h);
      const {faceLandmarks} = model.detect(sample);
      const ratios = faceRatios(faceLandmarks, w, h);
      if (repaint) {
        if (ratios) drawOverlay(canvas, ctx, video, faceLandmarks[0], edges);
        lens(ratios ? faceLandmarks[0] : null);
        return;
      }
      if (!ratios) {
        unavailable(faceLandmarks?.length > 1 ? 'multiple-faces' : faceLandmarks?.length === 0 ? 'no-face' : 'unclear-face');
        report(faceLandmarks?.length > 1 ? 'Multiple faces in view. Measurements paused.' :
          'Waiting for one clear, front-facing face.');
        return;
      }
      drawOverlay(canvas, ctx, video, faceLandmarks[0], edges);
      lens(faceLandmarks[0]);
      report('Tracking one face on this device. Angle and lighting can affect the readings.');
      onSample?.({time, valid:true, ...ratios});
    } catch {
      unavailable('tracking-error');
      stop();
      report('Tracking stopped. You can still mark the clip manually.');
    }
  }
  for (const event of ['play','playing','pause','loadeddata','seeked','canplay']) {
    video.addEventListener(event, schedule, {signal:active});
  }
  video.addEventListener('seeking', () => { unavailable('seek'); reset(); }, {signal:active});
  video.addEventListener('emptied', () => { unavailable('source-change'); reset(); }, {signal:active});
  if (window.ResizeObserver) {
    resize = new ResizeObserver(reset);
    resize.observe(canvas);
  } else {
    window.addEventListener('resize', reset, {signal:active});
  }
  report('Model ready. Play or seek the clip to inspect a face.');
  schedule();
  return {stop, reset};
}
