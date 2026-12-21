// Numerical aids for observation practice. These checks screen sample quality;
// they do not validate a physiological reading or provide medical information.
const finite = Number.isFinite;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

function spectrum(samples, minBpm = 48, maxBpm = 170) {
  const n = samples.length;
  if (n < 30) return null;
  // Remove a linear colour/illumination trend before inspecting periodicity.
  const t0 = samples[0].t;
  let st = 0, sy = 0, stt = 0, sty = 0;
  for (const p of samples) {
    const t = p.t - t0;
    st += t; sy += p.value; stt += t * t; sty += t * p.value;
  }
  const denominator = n * stt - st * st;
  if (!(denominator > 0)) return null;
  const slope = (n * sty - st * sy) / denominator;
  const intercept = (sy - slope * st) / n;
  const values = samples.map(p => p.value - intercept - slope * (p.t - t0));
  const energy = values.reduce((s, v) => s + v * v, 0);
  const rms = Math.sqrt(energy / n);
  if (!finite(rms) || rms < 0.00001 || rms > 0.05) return null;
  const powers = [];
  let peak = null;
  for (let bpm = minBpm; bpm <= maxBpm; bpm++) {
    const w = 2 * Math.PI * bpm / 60;
    let c = 0, s = 0;
    for (let i = 0; i < n; i++) {
      const a = w * (samples[i].t - t0);
      c += values[i] * Math.cos(a);
      s += values[i] * Math.sin(a);
    }
    // Fraction of detrended variance explained by this sinusoidal component.
    // A sample-quality screen, not a medical confidence percentage.
    const fraction = clamp(2 * (c * c + s * s) / (n * energy), 0, 1);
    const entry = {bpm, fraction};
    powers.push(entry);
    if (!peak || fraction > peak.fraction) peak = entry;
  }
  return {peak, powers, rms};
}

export class PulseTracker {
  constructor(options = {}) {
    this.windowSeconds = options.windowSeconds ?? 14;
    this.minSpan = options.minSpan ?? 10;
    this.minHz = options.minHz ?? 15;
    this.maxGap = options.maxGap ?? 0.2;
    this.staleAfter = options.staleAfter ?? 0.25;
    this.reset();
  }
  reset(reason = 'waiting-for-signal') {
    this.samples = [];
    this.lastTime = null;
    this.reason = reason;
  }
  add({t, value, valid = true, reason = 'signal-unavailable'} = {}) {
    if (!valid || !finite(t) || !finite(value) || value <= 0) {
      this.reset(reason);
      return false;
    }
    if (this.lastTime != null && (t <= this.lastTime || t - this.lastTime > this.maxGap)) {
      this.reset(t <= this.lastTime ? 'clock-reset' : 'sample-gap');
    }
    this.samples.push({t, value});
    this.lastTime = t;
    this.reason = 'collecting-signal';
    while (this.samples.length > 1 && this.samples[0].t < t - this.windowSeconds) this.samples.shift();
    // Bound memory even if a caller accidentally supplies a very high cadence.
    if (this.samples.length > 1800) this.samples.splice(0, this.samples.length - 1800);
    return true;
  }
  result(now = this.lastTime) {
    const unavailable = (reason, spanSeconds = 0, sampleHz = 0) => ({bpm:null, reason, spanSeconds, sampleHz});
    if (!this.samples.length || this.lastTime == null) return unavailable(this.reason);
    if (!finite(now) || now < this.lastTime || now - this.lastTime > this.staleAfter) return unavailable('signal-not-current');
    const spanSeconds = this.lastTime - this.samples[0].t;
    const sampleHz = spanSeconds > 0 ? (this.samples.length - 1) / spanSeconds : 0;
    if (spanSeconds + 1e-8 < this.minSpan) return unavailable('collecting-signal', spanSeconds, sampleHz);
    if (sampleHz + 1e-8 < this.minHz) return unavailable('sampling-too-slow', spanSeconds, sampleHz);
    for (let i = 1; i < this.samples.length; i++) {
      const gap = this.samples[i].t - this.samples[i - 1].t;
      if (!(gap > 0) || gap > this.maxGap) return unavailable('sample-gap', spanSeconds, sampleHz);
    }
    const all = spectrum(this.samples);
    if (!all || all.peak.fraction < 0.55) return unavailable('no-clear-periodic-signal', spanSeconds, sampleHz);
    if (all.peak.bpm <= 49 || all.peak.bpm >= 169) return unavailable('periodic-signal-at-band-edge', spanSeconds, sampleHz);
    const middle = (this.samples[0].t + this.lastTime) / 2;
    const first = spectrum(this.samples.filter(p => p.t <= middle));
    const second = spectrum(this.samples.filter(p => p.t > middle));
    if (!first || !second || first.peak.fraction < 0.45 || second.peak.fraction < 0.45 ||
        Math.abs(first.peak.bpm - second.peak.bpm) > 6 ||
        Math.abs(first.peak.bpm - all.peak.bpm) > 5 || Math.abs(second.peak.bpm - all.peak.bpm) > 5) {
      return unavailable('inconsistent-periodic-signal', spanSeconds, sampleHz);
    }
    // Reject competing unrelated peaks and ambiguous half/double-rate peaks.
    const competing = all.powers.filter(p => Math.abs(p.bpm - all.peak.bpm) > 10);
    if (competing.some(p => p.fraction > all.peak.fraction * 0.40)) {
      return unavailable('ambiguous-periodic-signal', spanSeconds, sampleHz);
    }
    return {bpm:all.peak.bpm, reason:'experimental-estimate', spanSeconds, sampleHz};
  }
}

export class BlinkTracker {
  constructor(options = {}) {
    this.windowSeconds = options.windowSeconds ?? 30;
    this.minObserved = options.minObserved ?? 8;
    this.maxGap = options.maxGap ?? 0.2;
    this.staleAfter = options.staleAfter ?? 0.25;
    this.closedAt = options.closedAt ?? 0.55;
    this.openAt = options.openAt ?? 0.30;
    this.minDuration = options.minDuration ?? 0.05;
    this.maxDuration = options.maxDuration ?? 0.7;
    this.reset();
  }
  reset() {
    this.intervals = [];
    this.blinks = [];
    this.totalCount = 0;
    this.openObserved = false;
    this.lastTime = null;
    this.closedSince = null;
    this.lastClock = null;
    this.validNow = false;
    this.reason = 'waiting-for-face';
  }
  add({t, closure, valid = true} = {}) {
    if (finite(t) && this.lastClock != null && t < this.lastClock) this.reset();
    if (finite(t)) this.lastClock = t;
    if (!valid || !finite(t) || !finite(closure) || closure < 0 || closure > 1) {
      this.lastTime = null;
      this.closedSince = null;
      this.openObserved = false;
      this.validNow = false;
      this.reason = 'face-unavailable';
      return this.result(t);
    }
    if (this.lastTime != null && t <= this.lastTime) this.reset();
    const continuous = this.lastTime != null && t - this.lastTime <= this.maxGap;
    if (continuous) this.intervals.push({start:this.lastTime, end:t});
    else { this.closedSince = null; this.openObserved = false; }
    // A closure is only countable after an open eye was observed in this
    // uninterrupted tracking segment. Starting/gaining tracking on a closed
    // eye must not manufacture a blink when it subsequently opens.
    if (closure <= this.openAt) {
      if (this.closedSince != null) {
        const duration = t - this.closedSince;
        if (duration + 1e-9 >= this.minDuration && duration <= this.maxDuration) {
          this.blinks.push(t);
          this.totalCount++;
        }
      }
      this.closedSince = null;
      this.openObserved = true;
    } else if (this.openObserved && this.closedSince == null && closure >= this.closedAt) {
      this.closedSince = t;
      this.openObserved = false;
    }
    this.lastTime = t;
    this.validNow = true;
    this.reason = 'collecting-observation';
    this.prune(t);
    return this.result(t);
  }
  prune(now) {
    const start = now - this.windowSeconds;
    while (this.intervals.length && this.intervals[0].end <= start) this.intervals.shift();
    while (this.blinks.length && this.blinks[0] <= start) this.blinks.shift();
    if (this.intervals.length > 4000) this.intervals.splice(0, this.intervals.length - 4000);
  }
  result(now = this.lastTime) {
    if (!finite(now)) return {rate:null,count:0,totalCount:this.totalCount,observedSeconds:0,reason:this.reason};
    this.prune(now);
    const start = now - this.windowSeconds;
    const observedSeconds = this.intervals.reduce((sum,p) => sum + Math.max(0, Math.min(now,p.end) - Math.max(start,p.start)), 0);
    const count = this.blinks.filter(t => t > start && t <= now).length;
    const unavailable = reason => ({rate:null,count,totalCount:this.totalCount,observedSeconds,reason});
    if (!this.validNow || this.lastTime == null) return unavailable(this.reason);
    if (now < this.lastTime || now - this.lastTime > this.staleAfter) return unavailable('face-not-current');
    if (observedSeconds + 1e-8 < this.minObserved) return unavailable('collecting-observation');
    return {rate:count * 60 / observedSeconds,count,totalCount:this.totalCount,observedSeconds,reason:'observed-rate'};
  }
}

export function detectPitch(buffer, sampleRate) {
  if (!buffer || !finite(sampleRate) || sampleRate < 8000 || buffer.length < 256) return null;
  const minLag = Math.floor(sampleRate / 400), maxLag = Math.floor(sampleRate / 75);
  const n = buffer.length - maxLag;
  if (n < 128) return null;
  let mean = 0;
  for (let i = 0; i < buffer.length; i++) {
    if (!finite(buffer[i])) return null;
    mean += buffer[i];
  }
  mean /= buffer.length;
  let e0 = 0;
  for (let i = 0; i < n; i += 2) e0 += (buffer[i] - mean) ** 2;
  if (Math.sqrt(e0 / Math.ceil(n / 2)) < 0.005) return null;
  const correlations = new Float64Array(maxLag + 1);
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0, e = 0;
    for (let i = 0; i < n; i += 2) {
      const a = buffer[i] - mean, b = buffer[i + lag] - mean;
      c += a * b; e += b * b;
    }
    const value = c / Math.sqrt(e0 * e + 1e-12);
    correlations[lag] = value;
    best = Math.max(best, value);
  }
  if (best < 0.75) return null;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (correlations[lag] >= best * 0.96 && correlations[lag] >= correlations[lag - 1] && correlations[lag] >= correlations[lag + 1]) {
      const a = correlations[lag-1], b = correlations[lag], c = correlations[lag+1];
      const denominator = a - 2*b + c;
      const adjustment = Math.abs(denominator) > 1e-12 ? clamp(0.5*(a-c)/denominator,-0.5,0.5) : 0;
      return sampleRate / (lag + adjustment);
    }
  }
  return null;
}

export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

export function csvCell(value) {
  let text = String(value ?? '');
  // Quote the cell and neutralise spreadsheet-formula prefixes, including those
  // hidden behind leading whitespace or a carriage return/tab.
  if (/^[\s\u0000]*[=+@-]/.test(text) || /^[\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}
