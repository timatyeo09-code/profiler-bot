// Draw directly from the current video frame. Neither pixels nor landmarks are
// retained here. A missing sample must erase the previous person's image.
import {faceRatios} from './video-face.js';

// Outer corner, inner corner, upper lid, lower lid. The frame may be mirrored.
const eyeA = [33, 133, 159, 145], eyeB = [263, 362, 386, 374];
const eyes = [...eyeA, ...eyeB];
const mouth = [61, 291, 13, 14];

function clear(canvas) {
  try {
    const ctx = canvas?.getContext('2d');
    if (!ctx || !validSize(canvas.width, canvas.height)) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return ctx;
  } catch {
    return null;
  }
}

function validSize(w, h) {
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0;
}

function available(video) {
  return video && !video.seeking && video.readyState >= 2 &&
    validSize(video.videoWidth, video.videoHeight);
}

const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;

// Fit the padded feature into a window matching the output aspect. Slide the
// window in at edges. If even the full frame is too narrow or short, leave
// transparent bars instead of cutting off a feature or stretching the image.
function paint(video, canvas, ctx, cx, cy, w, h) {
  const scale = Math.max(w / canvas.width, h / canvas.height);
  const sw = Math.min(video.videoWidth, canvas.width * scale);
  const sh = Math.min(video.videoHeight, canvas.height * scale);
  const sx = Math.max(0, Math.min(cx - sw / 2, video.videoWidth - sw));
  const sy = Math.max(0, Math.min(cy - sh / 2, video.videoHeight - sh));
  const fit = Math.min(canvas.width / sw, canvas.height / sh);
  const dw = sw * fit, dh = sh * fit;
  const dx = (canvas.width - dw) / 2, dy = (canvas.height - dh) / 2;
  ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
  return {sx, sy, fit, dx, dy, dw, dh};
}

function feature(video, points, indices, padding, canvas, ctx, single = false) {
  let left = video.videoWidth, top = video.videoHeight, right = 0, bottom = 0;
  for (const i of indices) {
    const x = points[i].x * video.videoWidth, y = points[i].y * video.videoHeight;
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  // Base the margin on the wider dimension so even closed eyes or lips
  // retain surrounding context and a tilted face stays inside the crop.
  const w = right - left, h = bottom - top;
  const span = Math.max(w, h);
  // Keep one eye at a stable scale across a blink. Allow extra headroom
  // for tilted faces and unusually wide openings.
  const cy = single ? (points[indices[0]].y + points[indices[1]].y) * video.videoHeight / 2 : (top + bottom) / 2;
  const width = w + span * padding;
  const height = single ? Math.max(span * .48, 2 * Math.max(cy - top, bottom - cy) + span * .12) : h + span * padding;
  return paint(video, canvas, ctx, (left + right) / 2, cy, width, height);
}

// Mark the measured endpoints. Place the matching caliper outside the eye so
// the iris remains unobstructed, even when the head tilts or the frame clips.
function lidGuide(video, points, indices, ctx, crop) {
  const {sx, sy, fit, dx, dy, dw, dh} = crop;
  const [outer, inner, top, bottom] = indices.map(i => ({
    x: dx + (points[i].x * video.videoWidth - sx) * fit,
    y: dy + (points[i].y * video.videoHeight - sy) * fit
  }));
  const size = Math.max(.8, Math.min(dw / 360, dh / 100));
  const gap = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    ctx.beginPath();
    if (gap > 2 * size) {
      // The tick direction is perpendicular to the measured gap. Try the
      // outside corner first, then the inside if space at the edge runs out.
      const ux = (bottom.y - top.y) / gap, uy = (top.x - bottom.x) / gap;
      const offset = p => (p.x - top.x) * ux + (p.y - top.y) * uy;
      const span = Math.abs(offset(outer) - offset(inner));
      const room = 6 * size;
      const fits = p => p.x > dx + room && p.x < dx + dw - room &&
        p.y > dy + room && p.y < dy + dh - room;
      for (const corner of [outer, inner]) {
        const d = offset(corner);
        if (Math.abs(d) < room) continue;
        const shift = d + Math.sign(d) * Math.max(room * 1.5, span * .12);
        const [a,b] = [top,bottom].map(p => ({x:p.x + ux * shift, y:p.y + uy * shift}));
        if (!fits(a) || !fits(b)) continue;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        for (const p of [a,b]) {
          ctx.moveTo(p.x - ux * 5 * size, p.y - uy * 5 * size);
          ctx.lineTo(p.x + ux * 5 * size, p.y + uy * 5 * size);
        }
        break;
      }
    }
    ctx.lineWidth = 3 * size;
    ctx.strokeStyle = '#04202ad9';
    ctx.stroke();
    ctx.lineWidth = 1.3 * size;
    ctx.strokeStyle = ctx.fillStyle = '#80ffe9';
    ctx.stroke();
    ctx.strokeStyle = '#04202a';
    for (const p of [top,bottom]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.2 * size, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fill();
    }
  } finally {
    ctx.beginPath();
    ctx.restore();
  }
}

// Pass the single face's NormalizedLandmark[] synchronously or null on reset.
export function drawCloseups(video, landmarks, eyeCanvas, mouthCanvas, {region = 'both', guides = false} = {}) {
  const eyeCtx = clear(eyeCanvas), mouthCtx = clear(mouthCanvas);
  if (!eyeCtx || !mouthCtx || eyeCanvas === mouthCanvas || !available(video) ||
      !Array.isArray(landmarks) ||
      ![...eyes, ...mouth].every(i => unit(landmarks[i]?.x) && unit(landmarks[i]?.y)) ||
      !faceRatios([landmarks], video.videoWidth, video.videoHeight)) return false;
  try {
    const aFirst = landmarks[33].x + landmarks[133].x < landmarks[263].x + landmarks[362].x;
    const single = region === 'frame-left' || region === 'frame-right';
    const selected = (region === 'frame-left') === aFirst ? eyeA : eyeB;
    const crop = single ? feature(video, landmarks, selected, 0.58, eyeCanvas, eyeCtx, true) :
      feature(video, landmarks, eyes, 0.34, eyeCanvas, eyeCtx);
    if (guides) {
      for (const eye of single ? [selected] : [eyeA, eyeB]) {
        lidGuide(video, landmarks, eye, eyeCtx, crop);
      }
    }
    feature(video, landmarks, mouth, 0.60, mouthCanvas, mouthCtx);
    return true;
  } catch {
    // A decoded frame can disappear during a seek or camera shutdown.
    clear(eyeCanvas);
    clear(mouthCanvas);
    return false;
  }
}

// Position is relative to the intrinsic frame, excluding player letterboxing.
// At 1x the largest matching crop fills the lens, including for portrait video.
export function drawManualCloseup(video, x, y, canvas, zoom = 3) {
  const ctx = clear(canvas);
  if (!ctx || !available(video) || !unit(x) || !unit(y) || !Number.isFinite(zoom) || zoom < 1) return false;
  const scale = Math.min(video.videoWidth / canvas.width, video.videoHeight / canvas.height) / Math.min(zoom, 16);
  try {
    paint(video, canvas, ctx, x * video.videoWidth, y * video.videoHeight, canvas.width * scale, canvas.height * scale);
    return true;
  } catch {
    clear(canvas);
    return false;
  }
}
