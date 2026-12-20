// A five-second strip of ratios only. Never reuse another source's readings
// or paint through a gap, a backwards seek or a lost face.
const seconds = 5;
export function addReading(history, sample) {
  if (!sample || ![sample.time,sample.eyes,sample.mouth].every(Number.isFinite) ||
      sample.time < 0 || sample.eyes < 0 || sample.mouth < 0 || sample.valid === false) {
    history.length = 0;
    return;
  }
  const {time,eyes,mouth} = sample;
  const last = history.at(-1);
  if (last && (time < last.time || time-last.time > .5)) history.length = 0;
  else if (last && time === last.time) history.pop();
  history.push({time,eyes,mouth});
  while (history[0].time < time - seconds || history.length > 100) history.shift();
}

export function drawTrace(canvas, history, key, colour) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const {width:w,height:h} = canvas;
  ctx.clearRect(0,0,w,h);
  if (!history.length) return;
  const end = history.at(-1).time;
  const limit = Math.max(key==='eyes' ? .45 : .6, ...history.map(p=>p[key]));
  const vertices = history.map(p=>[w-12-(end-p.time)*(w-16)/seconds, h-12-p[key]*(h-24)/limit]);
  const [x,y] = vertices.at(-1);
  ctx.save();
  ctx.beginPath();
  for (const pt of vertices) ctx.lineTo(...pt);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.lineTo(x,h);
  ctx.lineTo(vertices[0][0],h);
  const shade = ctx.createLinearGradient(0,0,0,h);
  shade.addColorStop(0,colour+'5c');
  shade.addColorStop(1,colour+'00');
  ctx.fillStyle = shade;
  ctx.fill();
  drawDot(ctx,x,y,colour);
  ctx.restore();
}

export function drawDot(ctx,x,y,colour) {
  ctx.fillStyle = colour+'36';
  ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.fill();
  ctx.fillStyle = colour;
  ctx.beginPath();ctx.arc(x,y,4.5,0,Math.PI*2);ctx.fill();
}
