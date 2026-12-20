// Local geometry comparisons only. These heuristics have not been validated as
// behavioural detection, identity matching, emotion recognition or probability.
// Every candidate needs a person to review the original clip and its context.
export const MOVEMENT_VERSION = 'bil-movement-1';
export const MOVEMENT_HEURISTICS = Object.freeze({
  baselineSeconds: 4,
  baselineMinSamples: 24,
  baselineSampleSpacing: 0.08,
  baselineMaxSamples: 96,
  maxGapSeconds: 0.75,
  persistenceSeconds: 0.5,
  persistenceMinSamples: 4,
  cooldownSeconds: 4,
  rearmSeconds: 0.4,
  rearmFraction: 0.5,
  baselineNoiseMultiplier: 5,
  mouthAbsoluteChange: 0.08,
  mouthRelativeChange: 0.35,
  eyeAbsoluteReduction: 0.06,
  eyeRelativeReduction: 0.30,
  headAbsoluteChange: 0.12
});

const H = MOVEMENT_HEURISTICS;
const LABELS = {
  mouth: {kind:'mouth-change', label:'Mouth opening changed', unit:'Mouth gap / width'},
  eyes: {kind:'eye-reduction', label:'Eye opening reduced', unit:'Eyelid gap / width'},
  headTurn: {kind:'head-change', label:'Head orientation changed', unit:'Nose offset / eye span'}
};
const finiteIn = (n, min, max) => Number.isFinite(n) && n >= min && n <= max;
const median = values => {
  const sorted = [...values].sort((a,b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const deviation = (values, centre) => median(values.map(n => Math.abs(n - centre)));
const blankCandidate = () => ({start:null, count:0, direction:0, armed:true, neutralSince:null, lastEvent:-Infinity});
const round = n => Math.round(n * 1000) / 1000;

/**
 * add({time, valid:true, mouth, eyes, headTurn?}) compares dimensionless ratios.
 * add({time, valid:false, reason}) suspends and discards the comparison window.
 * Omitted `valid` is accepted for the original face-ratio callback contract.
 * A ratio is sample coverage (valid / observed), never confidence or clip coverage.
 * Only the small calibration window and three candidate states are retained.
 */
export function createMovementTracker() {
  let run = 0, segment = 0, eventId = 0, phase, baseline, metrics, noise, quality;
  let calibration, candidates, lastTime, lastValidTime, lastWasValid, lastInvalidReason;
  let validSamples, totalSamples, trackedSeconds;

  function discardSegment(reason, suspended = true) {
    segment++;
    calibration = [];
    baseline = null;
    metrics = null;
    noise = null;
    candidates = Object.fromEntries(Object.keys(LABELS).map(k => [k, blankCandidate()]));
    lastValidTime = null;
    phase = suspended ? 'paused' : 'calibrating';
    quality = {valid:false, reason, description:'Comparison window cleared. A continuous view of one face is required.'};
  }

  function reset() {
    run++;
    segment = eventId = validSamples = totalSamples = trackedSeconds = 0;
    lastTime = null;
    lastWasValid = false;
    lastInvalidReason = null;
    discardSegment('waiting', false);
    phase = 'idle';
    quality = {valid:false, reason:'waiting', description:'Waiting for measured samples.'};
    return snapshot();
  }

  function state(event = null) {
    return {
      phase,
      baseline: baseline ? {...baseline} : null,
      metrics: metrics ? {...metrics} : null,
      event,
      quality: {...quality,
        referenceSeconds:round(baseline ? baseline.end - baseline.start :
          calibration.length && lastValidTime !== null ? lastValidTime - calibration[0].time : 0),
        referenceSamples:baseline ? baseline.samples : calibration.length},
      coverage: {
        validSamples, totalSamples,
        ratio:totalSamples ? validSamples / totalSamples : null,
        trackedSeconds:round(trackedSeconds)
      }
    };
  }
  function snapshot() { return state(); }

  function calibrate(time) {
    const last = calibration.at(-1);
    if (!last || time - last.time >= H.baselineSampleSpacing - 1e-8) {
      calibration.push({time, ...metrics});
      if (calibration.length > H.baselineMaxSamples) calibration.shift();
    }
    if (calibration.length < H.baselineMinSamples || time - calibration[0].time < H.baselineSeconds - 1e-8) return;
    baseline = {start:calibration[0].time, end:time, samples:calibration.length};
    noise = {};
    for (const key of Object.keys(LABELS)) {
      const values = calibration.map(p => p[key]).filter(Number.isFinite);
      // Optional head measurements must cover most of the same initial window.
      if (key === 'headTurn' && values.length < Math.ceil(calibration.length * 0.8)) {
        baseline[key] = noise[key] = null;
      } else {
        baseline[key] = median(values);
        noise[key] = deviation(values, baseline[key]);
      }
    }
    calibration = []; // No retained frame series once the comparison is ready.
    phase = 'tracking';
    quality.description = 'Comparing with the initial window. Changes need human review.';
  }

  function threshold(key) {
    const variation = H.baselineNoiseMultiplier * noise[key];
    if (key === 'mouth') return Math.max(H.mouthAbsoluteChange, baseline.mouth * H.mouthRelativeChange, variation);
    if (key === 'eyes') return Math.max(H.eyeAbsoluteReduction, baseline.eyes * H.eyeRelativeReduction, variation);
    return Math.max(H.headAbsoluteChange, variation);
  }

  function compare(time) {
    let event = null;
    for (const [key, labels] of Object.entries(LABELS)) {
      const item = candidates[key];
      if (!Number.isFinite(metrics[key]) || !Number.isFinite(baseline[key])) {
        item.start = null;
        item.count = 0;
        item.neutralSince = null;
        continue;
      }
      const delta = metrics[key] - baseline[key];
      const limit = threshold(key);
      const amount = key === 'eyes' ? -delta : Math.abs(delta);
      const direction = Math.sign(delta);
      if (amount < limit) {
        item.start = null;
        item.count = 0;
        item.direction = 0;
        if (Math.abs(delta) <= limit * H.rearmFraction) {
          item.neutralSince ??= time;
          if (time - item.neutralSince >= H.rearmSeconds - 1e-8) item.armed = true;
        } else item.neutralSince = null;
        continue;
      }
      item.neutralSince = null;
      if (!item.armed) continue;
      if (item.start === null || item.direction !== direction) {
        item.start = time;
        item.count = 1;
        item.direction = direction;
      } else item.count++;
      if (event || time - item.start < H.persistenceSeconds - 1e-8 ||
          item.count < H.persistenceMinSamples || time - item.lastEvent < H.cooldownSeconds) continue;
      event = {
        id:`movement-${run}-${segment}-${++eventId}`,
        time:round(item.start), end:round(time),
        kind:labels.kind, label:labels.label,
        measurement:`${labels.unit}: ${baseline[key].toFixed(3)} → ${metrics[key].toFixed(3)} (change ${delta >= 0 ? '+' : ''}${delta.toFixed(3)}).`,
        reason:`A change of at least ${limit.toFixed(3)} ratio units persisted for ${round(time - item.start).toFixed(2)} s across ${item.count} observed samples. This is a heuristic candidate for human review.${key === 'headTurn' ? ' The 2D offset is a proxy, not a calibrated head angle.' : ''}`,
        reviewRequired:true, version:MOVEMENT_VERSION
      };
      item.lastEvent = time;
      item.armed = false;
      item.start = null;
      item.count = 0;
    }
    return event;
  }

  function add(sample) {
    const time = sample?.time;
    if (!finiteIn(time, 0, Number.MAX_VALUE)) {
      discardSegment('invalid-time');
      lastTime = null;
      lastWasValid = false;
      return state();
    }
    const explicitInvalid = sample.valid === false;
    const readable = !explicitInvalid && finiteIn(sample.mouth,0,2) && finiteIn(sample.eyes,0,1);
    const reason = explicitInvalid ? String(sample.reason || 'unavailable').slice(0,100) : 'invalid-measurement';
    // A repeated frame must not manufacture duration, samples or candidates.
    if (time === lastTime && readable && lastWasValid) return state();
    if (time === lastTime && !readable && !lastWasValid && lastInvalidReason === reason) return state();
    const backwards = lastTime !== null && time < lastTime;
    const gap = lastTime !== null && time - lastTime > H.maxGapSeconds;
    if (backwards || gap) discardSegment(backwards ? 'seek' : 'gap', !readable);
    totalSamples++;
    if (!readable) {
      if (phase !== 'paused' || baseline || calibration.length) discardSegment(reason);
      else quality = {valid:false, reason, description:'Measurements paused. Waiting for one clear face.'};
      lastTime = time;
      lastWasValid = false;
      lastInvalidReason = reason;
      return state();
    }
    if (phase === 'idle' || phase === 'paused') phase = 'calibrating';
    if (lastValidTime !== null && time > lastValidTime && time - lastValidTime <= H.maxGapSeconds) {
      trackedSeconds += time - lastValidTime;
    }
    validSamples++;
    lastTime = lastValidTime = time;
    lastWasValid = true;
    lastInvalidReason = null;
    metrics = {mouth:sample.mouth, eyes:sample.eyes,
      headTurn:finiteIn(sample.headTurn,-1,1) ? sample.headTurn : null};
    quality = {valid:true, reason:null, description:baseline ?
      'Comparing with the initial window. Changes need human review.' :
      'Building an initial comparison window from one continuous view.'};
    if (!baseline) {
      calibrate(time);
      return state();
    }
    return state(compare(time));
  }

  reset();
  return {add, reset, snapshot};
}
