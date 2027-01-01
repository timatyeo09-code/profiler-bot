// Optional self-practice. The detector runs here, and only six movement weights
// and an approximate blink count reach the synthetic face. No recording or log.
import {faceRatios, graphicsAvailable, loadModel} from './video-face.js';

const neutral = () => ({raise:0, knit:0, blink:0, press:0, jaw:0, smile:0});
const keys = Object.keys(neutral());
const resting = 'Look straight ahead with your face relaxed for a moment.';
const centred = 'Centre your face in good light and look towards the camera.';

function weights(result, video) {
  const ratios = faceRatios(result.faceLandmarks, video.videoWidth, video.videoHeight);
  const categories = result.faceBlendshapes?.[0]?.categories;
  if (!ratios || !(Math.abs(ratios.headTurn) < .28) ||
      result.faceBlendshapes?.length !== 1 || !Array.isArray(categories)) return null;
  const scores = Object.fromEntries(categories.map(c => [c.categoryName, c.score]));
  const pair = key => (scores[key + 'Left'] + scores[key + 'Right']) / 2;
  const pose = {
    raise: (scores.browInnerUp + pair('browOuterUp')) / 2,
    knit: pair('browDown'),
    blink: Math.min(scores.eyeBlinkLeft, scores.eyeBlinkRight),
    press: pair('mouthPress'),
    jaw: scores.jawOpen,
    smile: pair('mouthSmile')
  };
  if (!keys.every(k => Number.isFinite(pose[k]) && pose[k] >= 0 && pose[k] <= 1)) return null;
  // Blendshape sensitivity varies. Back it up with local ratios relative to
  // this session's resting face. Discard every landmark after this frame.
  const p=result.faceLandmarks[0];
  const span=(i,j)=>Math.hypot((p[i].x-p[j].x)*video.videoWidth,(p[i].y-p[j].y)*video.videoHeight);
  const width=span(33,263);
  pose.leftGap=span(386,374)/span(362,263);
  pose.rightGap=span(159,145)/span(33,133);
  if (p[107] && p[336]) {
    pose.browGap=(span(107,133)+span(336,362))/(2*width);
  }
  return pose;
}

// Baseline and gains are animation controls, not validated measurements.
// Use a short median to avoid baking a brief blink into the resting face.
function createTracker(onPose, report) {
  let base, closedAt, previous, count = 0, samples = [], started, last;
  function reset(message, clearCount = false) {
    if (clearCount) count = 0;
    base = closedAt = previous = started = last = null;
    samples = [];
    onPose(neutral(), count);
    report(message);
  }
  function read(result, video, now) {
    const raw = weights(result, video);
    if (!raw) return reset(result.faceLandmarks?.length > 1 ?
      'Paused. Make sure only you are in view.' : centred);
    if (last != null && now - last > 500) reset(resting);
    last = now;
    if (!base) {
      started ??= now;
      samples.push(raw);
      report(resting);
      if (now - started < 1400 || samples.length < 10) return;
      base = {};
      for (const key of Object.keys(raw)) {
        base[key] = samples.map(s => s[key]).sort((a,b) => a-b)[Math.floor(samples.length / 2)];
      }
      samples = [];
      if (base.blink > .55 || Math.min(base.leftGap,base.rightGap) < .065) return reset('Keep your eyes open while the model calibrates.');
      previous = neutral();
      report('Ready. Try lifting your brows, blinking or opening your mouth.');
    }
    // Both eyes must narrow together. A wink or the mouth moving on its
    // own should not trigger the fallback. Ignore brow displacement in a blink.
    const closure = 1-Math.max(raw.leftGap/base.leftGap,raw.rightGap/base.rightGap);
    const blinkDelta = raw.blink-base.blink;
    const browDrop = base.browGap-raw.browGap;
    const pose = neutral();
    for (const key of keys) {
      const gain = key === 'press' ? 2.6 : key === 'blink' ? 1.5 : 1.8;
      let value = Math.min(1, Math.max(0, raw[key] - base[key] - .035) * gain);
      if(key==='blink' && blinkDelta>.16 && closure>.32) {
        value = Math.max(value,Math.min(1,(closure-.20)*4));
      }
      if(key==='knit' && closure<.23 && blinkDelta<.16 && browDrop>.018) {
        value = Math.max(value,Math.min(1,(browDrop-.018)*24));
      }
      // Preserve short eyelid changes. Smooth only the slower movements.
      pose[key] = key === 'blink' ? value : previous[key] * .35 + value * .65;
    }
    previous = pose;
    // Count a two-eye closure only when the eyes reopen promptly in view.
    if (pose.blink >= .72) closedAt ??= now;
    if (pose.blink <= .3 && closedAt != null) {
      if (now - closedAt <= 500) count++;
      closedAt = null;
    }
    onPose(pose, count);
  }
  return {read, reset};
}

function closeStream(stream) {
  for (const track of stream.getTracks()) track.stop();
}

// The caller checks explicit adult self-practice consent before calling start.
// Separate runs own their resources even if a permission prompt returns late.
export function createMirror({video, onPose, onStatus, onEnd}) {
  let current;
  function stop() {
    current?.finish('Camera off.');
  }
  function calibrate() {
    current?.tracker?.reset(resting, true);
  }
  async function start() {
    if (current) return;
    const controller = new AbortController();
    const {signal} = controller;
    const run = current = {finish};
    let stream, detector, animation, deadline, loading, status;
    function report(text) {
      if (status !== text) onStatus(status = text);
    }
    function finish(message) {
      if (signal.aborted) return;
      controller.abort();
      clearTimeout(deadline);
      clearTimeout(loading);
      cancelAnimationFrame(animation);
      if (stream) {
        closeStream(stream);
        if (video.srcObject === stream) video.srcObject = null;
      }
      try { detector?.close(); } catch { /* Camera already released. */ }
      run.tracker = detector = stream = current = null;
      onPose(neutral(), 0);
      report(message);
      onEnd();
    }
    const leave = () => finish('Camera off because you left the practice view.');
    const disconnected = () => finish('Camera interrupted. Start again when it is available.');
    let failure = 'Camera unavailable. Check your browser permissions or use the guided model.';
    try {
      if (document.hidden) return leave();
      if (!navigator.mediaDevices?.getUserMedia) return finish(failure);
      if (!graphicsAvailable()) return finish('Camera practice needs WebGL. You can still use the guided model.');
      document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); }, {signal});
      window.addEventListener('pagehide', leave, {signal});
      deadline = setTimeout(() => finish('Three minutes complete. Camera off.'), 180000);
      report('Allow your camera for this practice session.');
      const source = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:'user', width:{ideal:640}, height:{ideal:480}}
      });
      if (signal.aborted) return closeStream(source);
      stream = source;
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') return disconnected();
      track.addEventListener('ended', disconnected, {signal});
      video.addEventListener('error', disconnected, {signal});
      video.srcObject = stream;
      loading = setTimeout(() => finish('Camera setup took too long. Check your connection and try again.'), 45000);
      await video.play();
      if (signal.aborted) return;
      failure = 'The face model could not load. Check your connection or use the guided model.';
      report('Loading the face model for on-device practice…');
      const model = await loadModel(signal, {blendshapes:true});
      if (signal.aborted) return model.detector.close();
      detector = model.detector;
      clearTimeout(loading);
      const tracker = run.tracker = createTracker(onPose, report);
      tracker.reset(resting, true);
      let sampled = -Infinity, time = -1;
      function tick(now) {
        if (signal.aborted) return;
        if (document.hidden) return leave();
        if (track.readyState === 'ended') return disconnected();
        if (track.muted || video.paused || video.readyState < 2 || time === video.currentTime) {
          if (now - sampled > 500 && status !== centred) tracker.reset(centred);
        } else if (now - sampled >= 45) {
          sampled = now;
          time = video.currentTime;
          try { tracker.read(detector.detect(video), video, now); }
          catch { return finish('Tracking stopped. Try again or use the guided model.'); }
        }
        if (!signal.aborted) animation = requestAnimationFrame(tick);
      }
      animation = requestAnimationFrame(tick);
    } catch (error) {
      if (!signal.aborted) finish(error.name === 'NotAllowedError' ?
        'Camera permission was not granted. You can still use the guided model.' : failure);
    }
  }
  return {start, stop, calibrate};
}
