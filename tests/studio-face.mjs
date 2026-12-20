import test from 'node:test';
import assert from 'node:assert/strict';
import {drawCloseups, drawManualCloseup} from '../js/studio-face.js';

const frame = (videoWidth = 640, videoHeight = 360) => ({videoWidth, videoHeight, readyState: 2});
function canvas(width = 360, height = 150) {
  const ctx = {
    last: null,
    clearRect(...args) { assert.deepEqual(args, [0,0,width,height]); this.last = null; },
    drawImage(...args) { this.last = args; }
  };
  return {width,height,ctx,getContext: type => type === '2d' ? ctx : null};
}
function face() {
  const points = [];
  for (const [i,x,y] of [
    [33,.32,.35],[133,.42,.35],[159,.37,.325],[145,.37,.375],
    [362,.58,.35],[263,.68,.35],[386,.63,.325],[374,.63,.375],
    [61,.4,.65],[291,.6,.65],[13,.5,.63],[14,.5,.67]
  ]) points[i] = {x,y};
  return points;
}
function checkCrop(canvas, video, points) {
  const [source,x,y,w,h,dx,dy,dw,dh] = canvas.ctx.last;
  assert.equal(source,video);
  assert.ok(w > 0 && h > 0 && dw > 0 && dh > 0);
  assert.ok(x >= 0 && y >= 0 && x + w <= video.videoWidth + 1e-7 && y + h <= video.videoHeight + 1e-7);
  assert.ok(dx >= -1e-7 && dy >= -1e-7 && dx + dw <= canvas.width + 1e-7 && dy + dh <= canvas.height + 1e-7);
  assert.ok(Math.abs(w / h - dw / dh) < 1e-7, 'intrinsic proportions are preserved');
  for (const p of points) {
    const px = p.x * video.videoWidth, py = p.y * video.videoHeight;
    assert.ok(px >= x - 1e-7 && px <= x + w + 1e-7 && py >= y - 1e-7 && py <= y + h + 1e-7);
  }
}

test('both eyes and mouth stay in separate, padded, undistorted close-ups', () => {
  for (const video of [frame(),frame(360,640),frame(1920,1080)]) {
    const eyes = canvas(), lips = canvas(), p = face();
    assert.equal(drawCloseups(video,p,eyes,lips),true);
    checkCrop(eyes,video,[p[33],p[263],p[159],p[374]]);
    checkCrop(lips,video,[p[61],p[291],p[13],p[14]]);
    assert.ok(eyes.ctx.last[3] < video.videoWidth && lips.ctx.last[3] < eyes.ctx.last[3]);
    assert.ok(eyes.ctx.last[2] < lips.ctx.last[2]);
    p[13] = p[14]; p[159] = p[145]; p[386] = p[374];
    assert.equal(drawCloseups(video,p,eyes,lips),true);
    checkCrop(lips,video,[p[13],p[14]]);
  }
});

test('tilted and edge-adjacent features stay visible even in an unusually wide lens', () => {
  const video = frame(360,640), eyes = canvas(480,100), lips = canvas(), p = face();
  p[33] = {x:0,y:0}; p[263] = {x:1,y:.45}; p[61] = {x:0,y:1}; p[291] = {x:.3,y:.95};
  assert.equal(drawCloseups(video,p,eyes,lips),true);
  checkCrop(eyes,video,[p[33],p[263]]);
  checkCrop(lips,video,[p[61],p[291]]);
  assert.ok(eyes.ctx.last[5] > 0);
});

test('bad input, reset and a partial drawing failure never leave stale close-ups', () => {
  const video = frame(), eyes = canvas(), lips = canvas(), p = face();
  const broken = face(); broken[145].y = NaN;
  const clipped = face(); clipped[291].x = 1.01;
  const tiny = face(); tiny[61] = tiny[291];
  for (const [v,points] of [[video,null],[video,[]],[video,[p,p]],[video,broken],[video,clipped],[video,tiny],
    [null,p],[frame(0,0),p],[{...video,seeking:true},p],[{...video,readyState:1},p]]) {
    assert.equal(drawCloseups(video,p,eyes,lips),true);
    assert.equal(drawCloseups(v,points,eyes,lips),false);
    assert.equal(eyes.ctx.last,null); assert.equal(lips.ctx.last,null);
  }
  lips.ctx.drawImage = () => { throw new Error('unavailable frame'); };
  assert.equal(drawCloseups(video,p,eyes,lips),false);
  assert.equal(eyes.ctx.last,null);
  assert.equal(drawCloseups(video,p,eyes,null),false);
});

test('manual zoom centres on normalised coordinates, shifts at edges and clears on invalid input', () => {
  const lens = canvas();
  for (const video of [frame(),frame(360,640)]) {
    for (const [x,y] of [[0,0],[1,1],[.5,.5],[.98,.1]]) {
      assert.equal(drawManualCloseup(video,x,y,lens),true);
      checkCrop(lens,video,[{x,y}]);
      const original = lens.ctx.last[3];
      assert.equal(drawManualCloseup(video,x,y,lens,6),true);
      assert.ok(Math.abs(lens.ctx.last[3]*2 - original) < 1e-7);
    }
    for (const [x,y,zoom] of [[.5,-.1,3],[1.1,.2,3],[null,.5,3],[0,1,0],[.4,.4,Infinity]]) {
      assert.equal(drawManualCloseup(video,x,y,lens,zoom),false);
      assert.equal(lens.ctx.last,null);
    }
    assert.equal(drawManualCloseup({...video,seeking:true},.5,.5,lens),false);
  }
});
