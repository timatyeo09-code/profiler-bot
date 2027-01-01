// Synthetic practice model. All deformation is authored for demonstration.
// Vertices are in 3D model coordinates, with +y up and +z towards the viewer.
import { points, triangles } from './face-geometry.js';

const clamp = x => Math.max(0, Math.min(1, x || 0));
const gauss = (x,y) => Math.exp(-x*x-y*y);
const sides = [-1, 1];
const mirror = points.map(([x,y,z], i) =>
  x < 0 ? points.findIndex(([a,b,c]) => a === -x && b === y && c === z) : i);
const topLid = [33,246,161,160,159,158,157,173,133];
const lowLid = [33,7,163,144,145,153,154,155,133];
const brow = [70,63,105,66,107,55,65,52,53,46];
const upperLip = [61,185,40,39,37,0,267,269,270,409,291];
const lowerLip = [61,146,91,181,84,17,314,405,321,375,291];
const upperRim = [61,191,80,81,82,13,312,311,310,415,291];
const lowerRim = [61,95,88,178,87,14,317,402,318,324,291];
const innerUpper = new Set([...upperLip,...upperRim,11,12,72,73,74,184,76,38,41,42,183,62,78,302,303,304,408,306,268,271,272,407,292,308]);
const innerLower = new Set([...lowerLip,...lowerRim,15,16,85,86,89,90,96,179,180,315,316,319,320,325,403,404]);
const mirrored = (arr,side) => side === 1 ? arr.map(i => mirror[i]) : arr;

function deform(pose) {
  const lift = clamp(pose.raise), knit = clamp(pose.knit), close = clamp(pose.blink);
  const jaw = clamp(pose.jaw), press = clamp(pose.press), smile = clamp(pose.smile);
  // Soften the transitions from a moving region into its neighbours.
  const v = points.map(([x,y,z],i) => {
    const d = Math.abs(x), s = Math.sign(x);
    const browUp = gauss((d-3.2)/3.3,(y-4.55)/1.34) * lift;
    const browIn = gauss((d-1.9)/2.45,(y-4.45)/1.03) * knit;
    const cheek = gauss((d-3.65)/2.13,(y+.48)/2.05) * smile;
    const corner = gauss((d-2.9)/2.3,(y+4.3)/1.7) * smile;
    const lipPoint = innerUpper.has(i) || innerLower.has(i);
    const bottom = clamp((-y-3.5)/3) * clamp((z+2.25)/5);
    let drop = bottom * jaw;
    // The original mesh has a slightly open mouth. Seat the lips together
    // at rest. Their inner and outer edges move independently on opening.
    let yLip = y;
    if (innerUpper.has(i)) {
      yLip -= .18 * clamp(1-d*d/5.4);
      drop = jaw*(.045+.41*clamp((d/2.35)**4));
    }
    if (innerLower.has(i)) {
      yLip += .22 * clamp(1-d*d/5.4);
      drop = jaw*(1-.54*clamp(d*d/5.5));
    }
    if (lipPoint) {
      yLip += (-4.25-yLip)*press*.66 + smile*(.19+.68*(d/2.46)**2);
    }
    return [
      x + s*(corner*.69 + cheek*.13 - browIn*.65 - press*.12*gauss((d-2)/1.8,(y+4.25)/1.1) - drop*.16),
      yLip + browUp*1.16 - browIn*.76 + cheek*.53 + (lipPoint?0:corner*.75) - drop*1.26,
      z + browUp*.08 + browIn*.2 + cheek*.17 - drop*.51 - corner*.32 + press*.105*gauss(d/2,(y+4.28)/.92)
    ];
  });
  for (const s of sides) {
    const top = mirrored(topLid,s), low = mirrored(lowLid,s);
    for (let k=1;k<top.length-1;k++) {
      const u=v[top[k]], l=v[low[k]], f=Math.sin(k*Math.PI/8);
      u[1] += f*.113; l[1] -= f*.075;
      const seam = l[1]+.11*(u[1]-l[1]);
      u[1] += close*(seam-u[1]); l[1] += close*(seam-l[1]);
      const avgDepth=(u[2]+l[2])/2;
      u[2] += f*.14 + close*(avgDepth-u[2]);
      l[2] += f*.14 + close*(avgDepth-l[2]);
    }
  }
  return v;
}

// Subdivide the surface once with a shared edge cache. The interpolated
// midpoint sits above the flat chord to round the cheeks and silhouette.
const edges=[], edgeIndex=new Map(), refined=[];
function edge(a,b) {
  const key=Math.min(a,b)*points.length+Math.max(a,b);
  if (!edgeIndex.has(key)) edgeIndex.set(key,points.length+edges.push([a,b])-1);
  return edgeIndex.get(key);
}
for(const [a,b,c] of triangles) {
  const ab=edge(a,b), bc=edge(b,c), ca=edge(c,a);
  refined.push([a,ab,ca],[b,bc,ab],[c,ca,bc],[ab,bc,ca]);
}
const unit = (x,y,z) => {
  const m=Math.hypot(x,y,z)||1;
  return [x/m,y/m,z/m];
};
function surface(v,press) {
  const n=v.map(()=>[0,0,0]);
  for(const tri of triangles) {
    const a=v[tri[0]],b=v[tri[1]],c=v[tri[2]];
    const r=b[0]-a[0], s=b[1]-a[1], t=b[2]-a[2];
    const u=c[0]-a[0], w=c[1]-a[1], h=c[2]-a[2];
    const [nx,ny,nz]=unit(s*h-t*w,t*u-r*h,r*w-s*u);
    for (const i of tri) {n[i][0]+=nx;n[i][1]+=ny;n[i][2]+=nz}
  }
  for(let i=0;i<n.length;i++) n[i]=unit(...n[i]);
  // Compressed lips bring neighbouring vertices close together. Soften
  // the resulting shading at the seam without moving any landmarks.
  if (press) {
    for (const i of [...innerUpper,...innerLower]) {
      const [x,y,z] = n[i], f = .68*press;
      n[i] = unit((1-f)*x+f*.22*v[i][0],(1-f)*y,(1-f)*z+f);
    }
  }
  for (const [i,j] of edges) {
    const a=v[i], b=v[j], p=n[i], q=n[j];
    const r=b[0]-a[0], s=b[1]-a[1], t=b[2]-a[2];
    const bump=.11*((q[0]-p[0])*r+(q[1]-p[1])*s+(q[2]-p[2])*t);
    const normal=unit(p[0]+q[0],p[1]+q[1],p[2]+q[2]);
    v.push([(a[0]+b[0])*.5+normal[0]*bump,(a[1]+b[1])*.5+normal[1]*bump,(a[2]+b[2])*.5+normal[2]*bump]);
    n.push(normal);
  }
  return n;
}

// A small depth-buffered renderer keeps the same output with GPU acceleration
// disabled. Shade the curved surface and interpolate in screen space.
function light(x,y,z,px,py) {
  const key=clamp((-.48*x+.58*y+.66*z+.24)/1.24);
  const spec=clamp(-.28*x+.32*y+.904*z)**30;
  const fill=clamp(.84*x+.29*y+.45*z)**4;
  const edge=clamp(1-z)**2;
  const rim=clamp(.85*x+.3*y-.1*z)**4 + .58*edge;
  const edgeLight=clamp(.92*x+.19*y+.1*z)**8 + .37*clamp(-.9*x+.3*y)**10;
  const a=Math.abs(px);
  const occlusion=1-.21*gauss((a-3.1)/2.12,(py-2.85)/1.04)
    -.27*gauss(a/1.54,(py+1.83)/.47)-.21*gauss(a/1.8,(py+5.7)/.57)
    -.15*gauss((a-2.18)/.52,(py+4.31)/.72);
  const k=key**1.26;
  return [(11+134*k+15*fill+46*spec+48*rim+42*edgeLight)*occlusion,
    (35+157*k+23*fill+42*spec+100*rim+82*edgeLight)*occlusion,
    (59+150*k+26*fill+41*spec+117*rim+77*edgeLight)*occlusion];
}
function raster(image, depth, v) {
  const {width:w,height:h,data}=image;
  depth.fill(-Infinity);
  data.fill(0);
  for(const tri of refined) {
    const a=v[tri[0]], b=v[tri[1]], c=v[tri[2]];
    const dx=b[0]-a[0], dy=b[1]-a[1], ex=c[0]-a[0], ey=c[1]-a[1];
    const area=dx*ey-dy*ex;
    if (area>=-.0001) continue;
    const x0=Math.max(0,Math.ceil(Math.min(a[0],b[0],c[0]))), x1=Math.min(w-1,Math.floor(Math.max(a[0],b[0],c[0])));
    const y0=Math.max(0,Math.ceil(Math.min(a[1],b[1],c[1]))), y1=Math.min(h-1,Math.floor(Math.max(a[1],b[1],c[1])));
    const du=ey/area, dv=-dy/area;
    for(let y=y0;y<=y1;y++) {
      let u=(x0-a[0])*du-(y-a[1])*ex/area, l=(x0-a[0])*dv+(y-a[1])*dx/area;
      for(let x=x0,pixel=y*w+x0;x<=x1;x++,pixel++,u+=du,l+=dv) {
        if(u<-.00001||l<-.00001||u+l>1.00001) continue;
        const r=1-u-l, z=r*a[2]+u*b[2]+l*c[2];
        if(z<depth[pixel]) continue;
        depth[pixel]=z;
        const q=pixel*4;
        data[q]=a[3]*r+b[3]*u+c[3]*l;
        data[q+1]=a[4]*r+b[4]*u+c[4]*l;
        data[q+2]=a[5]*r+b[5]*u+c[5]*l;
        data[q+3]=255;
      }
    }
  }
}

// Draw the fine facial features through the same projected landmarks as
// the skin. Closed contours clip the iris, pupil and highlights to each lid.
function details(ctx, v, scale, yaw, pitch, wire, highlight, pose) {
  const rad = Math.PI*2;
  const line = (ids, colour, thickness=.035, fill=false) => {
    const path = new Path2D();
    const coords = ids.map(i=>v[i]);
    path.moveTo(coords[0][0],coords[0][1]);
    for(let i=0;i<coords.length-1;i++) {
      const a=coords[Math.max(0,i-1)],b=coords[i],c=coords[i+1],d=coords[Math.min(i+2,coords.length-1)];
      path.bezierCurveTo(b[0]+(c[0]-a[0])/6,b[1]+(c[1]-a[1])/6,c[0]-(d[0]-b[0])/6,c[1]-(d[1]-b[1])/6,c[0],c[1]);
    }
    if(fill){path.closePath();ctx.fillStyle=colour;ctx.fill(path)}
    else {ctx.strokeStyle=colour;ctx.lineWidth=thickness*scale;ctx.stroke(path)}
    return path;
  };
  const ellipse = (x,y,rx,ry,colour) => {
    ctx.beginPath(); ctx.ellipse(x,y,rx*scale,ry*scale,0,0,rad);
    ctx.fillStyle=colour;ctx.fill();
  };
  const gradient = (first,last,colors) => {
    const g=ctx.createLinearGradient(first[0],first[1],last[0],last[1]);
    colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));
    return g;
  };
  const area = (top,bottom,color) => line(top.concat(bottom.slice(1,-1).reverse()),color,0,true);
  ctx.lineJoin=ctx.lineCap='round';
  for (const side of sides) {
    const ids = arr=>mirrored(arr,side);
    const top=ids(topLid), low=ids(lowLid);
    const arched=ids(brow).slice();
    // Taper only the drawn eyebrows. Preserve the original surface beneath.
    for (let i=0;i<5;i++) {
      const upper=v[arched[i]], lower=v[arched[9-i]];
      const t=[.94,.46,.28,.18,.29][i];
      arched[9-i]=v.push([lower[0]+t*(upper[0]-lower[0]),lower[1]+t*(upper[1]-lower[1])])-1;
    }
    // Brows follow the contour of the orbital ridge.
    line(arched,gradient(v[arched[0]],v[arched[4]],['#173e5940','#11334bce','#0d2f49bc','#0f32477c']),0,true);
    line(arched.slice(5).reverse(),'#0e2d4970',.038);
    const lid=ids([247,30,29,27,28,56,190]);
    line(lid,'#0a243b69',.044);
    const u=v[top[4]],l=v[low[4]];
    const anchorY=(v[top[0]][1]+v[top[8]][1])*.5, anchorX=(u[0]+l[0])*.5;
    const tilt=side*yaw;
    const irisW=.555*Math.cos(yaw+.08*side);
    if(clamp(pose.blink)<.965){
      ctx.save();
      ctx.clip(area(top,low,'#adced6'));
      const y=anchorY-.01*scale;
      ellipse(anchorX,y,irisW,.55,'#082a42');
      ellipse(anchorX,y,irisW*.88,.49,gradient([anchorX,y-.48*scale],[anchorX,y+.5*scale],['#092e48','#117485','#65d3cd']));
      ellipse(anchorX,y,irisW*.53,.3,'#031628');
      ellipse(anchorX-.17*scale,y-.12*scale,.096,.092,'#fff');
      ellipse(anchorX+.15*scale,y+.04*scale,.037,.037,'#d5ffff');
      if(l[1]>u[1]) area(top,low,gradient(u,l,['#04253cbb','#0f3b5533','#549eb100']));
      ctx.restore();
    }
    line(low,'#143954a1',.043);
    line(top,'#0d263b',.089);
    // Keep the far nostril tucked behind the nose in three-quarter views.
    ctx.save();
    ctx.globalAlpha=clamp(1-Math.max(0,-tilt-.17)*2.05)*clamp(1-pitch*2.8);
    line(ids([98,240,75,60,99]),'#0b2236cd',0,true);
    line(ids([102,129,98,97]),'#112b4452',.041);
    ctx.restore();
  }
  area(upperLip,upperRim,'#1739566b');
  area(lowerLip,lowerRim,'#2b52704a');
  const open = area(upperRim,lowerRim,gradient(v[13],v[14],['#03121d','#102436','#1d3e52']));
  // Upper teeth become visible behind the parted lips.
  const show = clamp((pose.jaw-.2)*1.25);
  if (show>0) {
    ctx.save();
    ctx.clip(open);
    const h=scale*.195*show;
    ctx.translate(-Math.sin(yaw)*.29*scale,h);
    ctx.globalAlpha=show;
    line(upperRim,gradient(v[80],v[310],['#27495c28','#abc5d199','#37506526']),.25);
    ctx.restore();
  }
  line(upperRim,'#0d293f',.074+clamp(pose.press)*.035);
  line(lowerRim,'#0b233894',.036);
  if(clamp(pose.press)<.7)line([180,85,16,315,404],'#c3f6ff3a',.046);
  if(wire){
    ctx.beginPath();
    for (const [i,j,k] of triangles) {
      const a=v[i],b=v[j],c=v[k];
      if ((b[0]-a[0])*(c[1]-a[1])>(b[1]-a[1])*(c[0]-a[0])) continue;
      ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.lineTo(c[0],c[1]);ctx.closePath();
    }
    ctx.strokeStyle='#9afaff75';ctx.lineWidth=Math.max(.7,.021*scale);ctx.stroke();
    for (const [x,y] of v.slice(0,points.length)) ellipse(x,y,.037,.037,'#cdfcffac');
  }
  if(!highlight)return;
  const focus = (arr,targets) => {
    line(arr,'#081d32b0',.19);
    line(arr,'#ffc469',.104);
    for(const i of targets){
      const [x,y]=v[i];
      ellipse(x,y,.27,.27,'#ffb44866');
      ellipse(x,y,.176,.176,'#0b2436');
      ellipse(x,y,.125,.125,'#ffd077');
    }
  };
  for(const s of sides) {
    const mark=(arr,targets)=>focus(mirrored(arr,s),mirrored(targets,s));
    if(highlight==='raise') mark([70,63,105,66,107],[105,107]);
    if(highlight==='knit') mark([52,65,55],[55]);
    if(highlight==='blink') mark(topLid,[159]);
    if(highlight==='smile') mark([91,146,61,185,40],[61]);
  }
  if(highlight==='press')focus(upperRim,[13,80,310]);
  if(highlight==='jaw')focus([149,176,148,152,377,400,378],[152]);
}

const buffers=new WeakMap();
export function drawFace(canvas,{yaw=0,pitch=0,zoom=1,wire=false,highlight=null,pose={}}={}) {
  const {width:w,height:h}=canvas;
  if(!w||!h)return;
  let buffer=buffers.get(canvas);
  if(!buffer||buffer.width!==w||buffer.height!==h) {
    const ctx=canvas.getContext('2d');
    buffer={ctx,width:w,height:h,image:ctx.createImageData(w,h),depth:new Float32Array(w*h)};
    buffers.set(canvas,buffer);
  }
  const {ctx,image,depth}=buffer;
  const y=yaw*Math.PI/180, p=pitch*Math.PI/180;
  const cy=Math.cos(y),sy=Math.sin(y),cp=Math.cos(p),sp=Math.sin(p);
  const rotate=([a,b,c])=>[a*cy+c*sy,b*cp+(c*cy-a*sy)*sp,(c*cy-a*sy)*cp-b*sp];
  const scale=Math.min(w*.89/15.49,h*.88/17.67)*zoom;
  // Keep the silhouette in frame during a full jaw drop and a pitched turn.
  const centreX=2.66*sy, centreY=sp*1.9-.07;
  const v=deform(pose),normals=surface(v,clamp(pose.press));
  const projected=v.map((pos,i)=>{
    const [x,y,z]=rotate([pos[0],pos[1]+1,pos[2]-1.75]);
    return [w*.5+(x+centreX)*scale,h*.5-(y-centreY)*scale,z,...light(...rotate(normals[i]),...pos)];
  });
  raster(image,depth,projected);
  ctx.save();
  ctx.resetTransform();
  ctx.putImageData(image,0,0);
  details(ctx,projected,scale,y,p,wire,highlight,pose);
  ctx.restore();
}
