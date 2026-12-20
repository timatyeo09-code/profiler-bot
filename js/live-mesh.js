// Frame-local graphics only. The only reusable data is the model's fixed edge
// index list. Never cache a frame, a person's coordinates or iris positions.
const oval = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109,10];
const eyes = [
  {ends:[33,133], lids:[159,145], centre:468, rim:[33,246,161,160,159,158,157,173,133,155,154,153,145,144,163,7,33]},
  {ends:[263,362], lids:[386,374], centre:473, rim:[263,466,388,387,386,385,384,398,362,382,381,380,374,373,390,249,263]}
];
const features = [
  ...eyes.map(eye=>eye.rim),
  [70,63,105,66,107], [300,293,334,296,336],
  [46,53,52,65,55], [276,283,282,295,285],
  [61,185,40,39,37,0,267,269,270,409,291,375,321,405,314,17,84,181,91,146,61],
  [78,191,80,81,82,13,312,311,310,415,308,324,318,402,317,14,87,178,88,95,78]
];
const nose = [[168,6,197,195,5,4,1,2],[98,97,2,326,327]];
const minimal = [
  [10,109,67,103,127,234,93,132,172,150,176,152,400,379,397,361,323,454,356,332,297,338,10],
  [10,168,1,13], [67,70,127,33,234,61,172], [297,300,356,263,454,291,397],
  [70,168,300], [33,70,133,168,362,300,263], [33,61,133,1,61,152,291,1,362,291,263]
];
const focus = [10,70,300,33,133,362,263,168,1,61,291,152,234,454];
const teal = '#7bffe6', ice = '#e5fffc', ink = '#031b29';
const tau = Math.PI*2;
const range = (x,min,max) => Math.max(min,Math.min(max,x));
const unit = x => Number.isFinite(x) && x>=0 && x<=1;
const valid = p => p && unit(p.x) && unit(p.y);

// A sparse fallback for a detector that supplies points without connection data.
const sparse = [...minimal,oval,...nose,...features,
  [10,107,67,105,103,70,33,93,61,150,17,152],
  [10,336,297,334,332,300,263,323,291,379,17],
  [234,70,109,107,168,336,338,300,454],
  [168,55,133,98,61,145,98,1,133,107,159,70],
  [168,285,362,327,291,374,327,1,362,336,386,300],
  [168,109,338,168,98,0,327,168], [33,145,234,172,17,291,454,374,263],
  [13,98,2,0,1,327,13], [1,145,61,13,291,374,1]
];
export function meshEdges(connections) {
  const result = [], seen = new Set();
  function add(a,b){
    if(!Number.isInteger(a)||!Number.isInteger(b)||a===b||a<0||b<0||a>=468||b>=468)return;
    const key = Math.min(a,b)*468+Math.max(a,b);
    if(!seen.has(key)){seen.add(key);result.push([a,b]);}
  }
  if(Array.isArray(connections)){
    for(const c of connections) if(c) add(c.start,c.end);
  }
  if(!result.length)for(const path of sparse)for(let i=1;i<path.length;i++)add(path[i-1],path[i]);
  return result;
}
const fallback = meshEdges();

function line(ctx, paths, points, color, size){
  ctx.beginPath();
  for(const path of paths){
    let pen=false;
    for(const index of path){
      const p=points[index];
      if(!p){pen=false;continue;}
      if(pen)ctx.lineTo(p.x,p.y);
      else ctx.moveTo(p.x,p.y);
      pen=true;
    }
  }
  ctx.strokeStyle=color;ctx.lineWidth=size;ctx.stroke();
}
function dot(ctx,x,y,r,color){
  ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=color;ctx.fill();
}
function ring(ctx,x,y,r,color,size,a=0,b=tau){
  ctx.beginPath();ctx.arc(x,y,r,a,b);ctx.strokeStyle=color;ctx.lineWidth=size;ctx.stroke();
}
function depthLines(ctx,points,edges,weight,inset=false){
  // Z follows the normalised width convention. Use it only as a relative
  // depth cue, with the nose toward the viewer. No calibrated angles.
  const groups=[[],[],[]];
  let min=Infinity,max=-Infinity;
  for(const p of points)if(p && p.z!=null){min=Math.min(min,p.z);max=Math.max(max,p.z);}
  for(const edge of edges){
    const a=points[edge[0]],b=points[edge[1]];
    if(!a||!b)continue;
    const depth=max>min && a.z!=null && b.z!=null?(max-(a.z+b.z)*.5)/(max-min):.5;
    groups[depth<.33?0:depth<.68?1:2].push(edge);
  }
  const palette=inset?['#6097b947','#67cde685','#9fffe4c7']:['#82cfff74','#78ffed8f','#c0fff6aa'];
  groups.forEach((paths,i)=>line(ctx,paths,points,palette[i],weight));
}
function bounds(points){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const p of points)if(p){l=Math.min(l,p.x);r=Math.max(r,p.x);t=Math.min(t,p.y);b=Math.max(b,p.y);}
  return {l,r,t,b,w:r-l,h:b-t};
}
function corners(ctx,box,dpr,width,height){
  const pad=7*dpr;
  const l=Math.max(3*dpr,box.l-pad),r=Math.min(width-3*dpr,box.r+pad);
  const t=Math.max(height*.13,box.t-pad),b=Math.min(height*.79,box.b+pad);
  const length=Math.min(18*dpr,(r-l)*.14,(b-t)*.15);
  if(length<5*dpr)return;
  ctx.beginPath();
  for(const x of [l,r])for(const y of [t,b]){
    ctx.moveTo(x+(x===l?length:-length),y);ctx.lineTo(x,y);ctx.lineTo(x,y+(y===t?length:-length));
  }
  ctx.strokeStyle='#0521319c';ctx.lineWidth=3*dpr;ctx.stroke();
  ctx.strokeStyle=teal;ctx.lineWidth=1.3*dpr;ctx.stroke();
}

// Suppress rings for shut eyes, missing iris detail, bad fits or clipped
// landmarks. These guides are never measurements of gaze or attention.
export function irisGuide(points,eyeIndex){
  const e=eyes[eyeIndex];
  if(!e)return null;
  const [a,b,top,bottom,c,n,s]=[...e.ends,...e.lids,e.centre,e.centre+1,e.centre+3].map(i=>points[i]);
  if(![a,b,top,bottom,c,n,s].every(p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)))return null;
  const span=Math.hypot(a.x-b.x,a.y-b.y);
  const gap=Math.hypot(top.x-bottom.x,top.y-bottom.y);
  if(!span||gap<span*.1)return null;
  const r=Math.hypot(n.x-s.x,n.y-s.y)/2;
  const along=((c.x-a.x)*(b.x-a.x)+(c.y-a.y)*(b.y-a.y))/(span*span);
  const across=((c.x-top.x)*(bottom.x-top.x)+(c.y-top.y)*(bottom.y-top.y))/(gap*gap);
  if(r<span*.065||r>span*.29||along<.12||along>.88||across<0||across>1)return null;
  return {x:c.x,y:c.y,r};
}

function badge(ctx,x,y,r,dpr,label){
  ring(ctx,x,y,r+1.6*dpr,ink,3.7*dpr);
  ring(ctx,x,y,r+.65*dpr,'#d3fff8',1.05*dpr);
  ring(ctx,x,y,r+4*dpr,'#80ffec8c',.85*dpr,-2.5,-.12);
  ring(ctx,x,y,r+4*dpr,teal,1.8*dpr,.43,1.42);
  if(!label||r<42*dpr)return;
  const size=range(Math.round(r*.24/dpr),9,12)*dpr;
  ctx.font='600 '+size+'px monospace';ctx.textAlign='center';ctx.textBaseline='middle';
  const cy=y+r+14*dpr;
  ctx.fillStyle='#031421db';ctx.fillRect(x-2.9*size,cy-.77*size,5.8*size,1.54*size);
  ctx.fillStyle=ice;ctx.fillText(label,x,cy);
}

function eyeLens(ctx,video,points,idx,x,y,r,dpr,box,label){
  const [a,b]=eyes[idx].ends.map(i=>points[i]);
  if(!a||!b)return;
  const span=Math.hypot(b.x-a.x,b.y-a.y),cx=(a.x+b.x)/2,cy=(a.y+b.y)/2;
  if(span<3*dpr)return;
  const sw=span*1.55;
  // Do not replace missing source pixels by stretching an off-frame crop.
  if(cx-sw/2<box.x||cx+sw/2>box.x+box.w||cy-sw/2<box.y||cy+sw/2>box.y+box.h)return;
  const scale=video.videoWidth/box.w;
  const side=cx>x?1:-1,edge=x+side*(r+5*dpr);
  const p=(a.x-b.x)*side<0?a:b;
  ctx.beginPath();ctx.moveTo(edge,y);ctx.lineTo(edge+(p.x-edge)*.30,y);ctx.lineTo(p.x-side*6*dpr,p.y);
  ctx.strokeStyle='#0a1b2799';ctx.lineWidth=2.4*dpr;ctx.stroke();
  ctx.strokeStyle='#ccfff6ce';ctx.lineWidth=.88*dpr;ctx.stroke();
  dot(ctx,edge,y,2*dpr,ice);
  ctx.save();
  try {
    ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.clip();
    ctx.drawImage(video,(cx-sw/2-box.x)*scale,(cy-sw/2-box.y)*scale,sw*scale,sw*scale,x-r,y-r,2*r,2*r);
    const guide=irisGuide(points,idx);
    if(guide){
      const z=2*r/sw,X=x+(guide.x-cx)*z,Y=y+(guide.y-cy)*z,R=guide.r*z;
      for(const from of [-.85,Math.PI-.85]){
        ring(ctx,X,Y,R,'#001927a8',2.8*dpr,from,from+1.7);
        ring(ctx,X,Y,R,teal,1.2*dpr,from,from+1.7);
      }
    }
  } finally {ctx.restore();}
  badge(ctx,x,y,r,dpr,label);
}

function depthInset(ctx,points,edges,x,y,r,dpr){
  if(![1,33,263,152,10,234,454].every(i=>points[i]?.z!=null))return;
  // Orthographic three-quarter projection of the very same depth estimates.
  // A fixed lateral view lets head movements remain visible in the inset.
  const view=points.slice(0,468).map(p=>p && ({x:p.x*.866+p.z*.5,y:p.y,z:p.z*.866-p.x*.5}));
  const b=bounds(view);
  if(!(b.w>0&&b.h>0))return;
  const k=1.70*r/Math.max(b.w,b.h);
  for(const p of view)if(p){p.x=x+(p.x-b.l-b.w/2)*k;p.y=y+(p.y-b.t-b.h/2)*k;}
  dot(ctx,x,y,r,'#061b2cef');
  depthLines(ctx,view,edges,.42*dpr,true);
  line(ctx,[oval,...features],view,'#adffefc7',.58*dpr);
  badge(ctx,x,y,r,dpr,'DEPTH');
}

function insets(ctx,canvas,video,points,b,box,dpr,edges){
  const h=canvas.height,w=canvas.width;
  const r=Math.min(.117*h,.073*w,64*dpr);
  if(r<18*dpr||!video.videoWidth||!video.videoHeight)return;
  const margin=Math.max(9*dpr,w*.03);
  const left=margin+r,right=w-left;
  const freeL=b.l-left-r,freeR=right-r-b.r;
  const first=points[33]?.x<points[263]?.x?0:1;
  const top=.305*h;
  // Opt out per side on tight crops. Never cover the other eye or stretch
  // a wire across the subject to fill an unsuitable layout.
  if(freeL>=15*dpr)eyeLens(ctx,video,points,first,left,top,r,dpr,box,'FRAME L');
  if(freeR>=15*dpr)eyeLens(ctx,video,points,1-first,right,top,r,dpr,box,'FRAME R');
  if(r>=20*dpr&&Math.max(freeL,freeR)>=15*dpr){
    depthInset(ctx,points,edges,freeR>=15*dpr?right:left,.603*h,r*.94,dpr);
  }
}

export function drawMesh(canvas,ctx,video,landmarks,box,dpr=1,edges=fallback){
  const mode=canvas.dataset?.mesh;
  if(mode==='off'||!landmarks?.length||!(box.w>0&&box.h>0))return;
  const points=landmarks.map(p=>valid(p)?{
    x:box.x+p.x*box.w,y:box.y+p.y*box.h,z:Number.isFinite(p.z)?p.z*box.w:null
  }:null);
  const b=bounds(points);
  if(!(b.w>0&&b.h>0))return;
  const detail=mode!=='minimal' && typeof ctx.save==='function';
  if(!detail){
    line(ctx,minimal,points,'rgba(111,232,255,.49)',.85*dpr);
    line(ctx,eyes.map(e=>e.rim).concat(features.slice(-1)),points,'#85efff',1.25*dpr);
    for(const i of focus)if(points[i])dot(ctx,points[i].x,points[i].y,1.65*dpr,'#cbfbff');
    return;
  }
  ctx.save();
  try {
    ctx.lineJoin='round';ctx.lineCap='round';
    // Keep eyes and the inside of the mouth clear. A light tint under the
    // mesh keeps near-white edges legible over bright or backlit footage.
    if(oval.every(i=>points[i])){
      ctx.beginPath();
      for(const loop of [oval,eyes[0].rim,eyes[1].rim,features.at(-1)]){
        if(!loop.every(i=>points[i]))continue;
        const [first,...rest]=loop;
        ctx.moveTo(points[first].x,points[first].y);
        for(const i of rest)ctx.lineTo(points[i].x,points[i].y);
      }
      ctx.fillStyle='#00233b35';ctx.fill('evenodd');
    }
    const compact=b.w<125*dpr;
    depthLines(ctx,points,edges,range(b.w/430,(compact ? .32 : .56)*dpr,.92*dpr));
    line(ctx,[oval,...nose],points,'#b4fff8b5',.9*dpr);
    line(ctx,features,points,'#03263387',(compact?1.5:2.3)*dpr);
    line(ctx,features,points,teal,(compact ? .75 : 1.04)*dpr);
    if(!compact)for(const i of focus)if(points[i]){
      dot(ctx,points[i].x,points[i].y,2*dpr,'#002533a0');
      dot(ctx,points[i].x,points[i].y,1.24*dpr,ice);
    }
    corners(ctx,b,dpr,canvas.width,canvas.height);
    insets(ctx,canvas,video,points,b,box,dpr,edges);
  } finally {ctx.restore();}
}
