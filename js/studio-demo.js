// A diagram, not a tracked subject. The two moving gaps use the same ratios
// as the walkthrough's sample stream. All coordinates are in a 960×540 frame.
const backgrounds = new WeakMap();
const aqua = '#72f9e2';
const amber = '#ffc273';

function path(c, points, fill, stroke, width = 1) {
  c.beginPath();
  for (const p of points) {
    if (p.length === 2) c.lineTo(...p);
    else if (p.length === 4) c.quadraticCurveTo(...p);
    else c.bezierCurveTo(...p);
  }
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}
function ellipse(c, x, y, w, h, fill, stroke, width = 1) {
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
}
function gradient(c, coords, ...colours) {
  const g = coords.length === 4 ? c.createLinearGradient(...coords) : c.createRadialGradient(...coords);
  colours.forEach((colour,i) => g.addColorStop(i/(colours.length-1),colour));
  return g;
}

// Half contours of the bust, from the crown down. The last number is relief.
// Joining the rows produces a continuous triangular surface across the bridge.
const head = [
  [[0,35,27], [33,39,20], [63,47,11]],
  [[0,57,73], [37,59,66], [70,65,47], [94,64,14]],
  [[0,91,100], [44,91,93], [81,90,78], [106,96,48], [121,94,13]],
  [[0,135,115], [51,129,107], [88,130,92], [121,135,55], [138,132,16]],
  [[0,173,117], [35,169,116], [71,167,107], [106,172,83], [130,164,47], [143,166,16]],
  [[0,200,116], [20,201,120], [53,193,117], [87,190,105], [110,197,86], [128,199,53], [140,205,22]],
  [[0,220,112], [18,218,112], [41,211,100], [72,209,95], [102,216,86], [120,222,74], [140,231,23]],
  [[0,249,127], [16,245,111], [28,238,98], [58,231,90], [94,230,84], [121,241,80], [139,254,27]],
  [[0,273,145], [17,269,115], [30,254,100], [60,253,98], [88,248,99], [111,261,93], [136,276,41]],
  [[0,286,148], [16,288,136], [29,281,114], [47,273,106], [78,274,102], [101,295,84], [132,303,39]],
  [[0,305,118], [17,301,110], [36,296,113], [52,307,102], [81,309,89], [111,327,66], [125,335,35]],
  [[0,323,115], [16,321,118], [38,326,109], [62,334,95], [94,346,75], [115,361,39]],
  [[0,345,122], [22,343,120], [52,344,101], [67,360,93], [92,372,65], [99,381,44]],
  [[0,372,108], [30,369,109], [48,372,101], [75,388,79], [68,405,52]],
  [[0,397,117], [25,397,112], [46,394,101], [48,419,66]],
  [[0,419,108], [23,417,105], [30,426,84]],
  [[0,428,94]]
];
const neck = [
  [[0,321,38], [53,325,32], [85,330,16]],
  [[0,389,56], [43,386,50], [83,385,24]],
  [[0,429,61], [39,428,57], [83,421,34]],
  [[0,465,72], [29,459,62], [58,452,55], [90,444,26], [102,457,15]],
  [[0,499,66], [20,495,67], [65,486,64], [106,479,48], [154,480,14]],
  [[0,529,56], [28,516,72], [69,520,79], [119,508,73], [170,503,51], [226,501,21]],
  [[0,549,75], [47,547,92], [95,550,87], [148,544,80], [202,545,67], [253,520,25], [276,550,18]]
];
function facet(c, a, b, d, body) {
  const [x,y,z]=a, dx=b[0]-x, dy=b[1]-y, ex=d[0]-x, ey=d[1]-y;
  const area=dx*ey-dy*ex;
  if (!area) return;
  const nx=(dy*(d[2]-z)-(b[2]-z)*ey)/area;
  const ny=((b[2]-z)*ex-dx*(d[2]-z))/area;
  const tilt=Math.max(0, (.48-.61*nx-.63*ny)/Math.hypot(nx,ny,1));
  const u=(x+b[0]+d[0])/3, v=(y+b[1]+d[1])/3;
  const edge=Math.min(1,Math.abs(u)/137)**3;
  const brightness=body ? .34 : .84;
  const violet=1/(1+Math.exp(-u/36));
  const light=brightness*(tilt+.36*edge+.10*Math.sin(u*.12+v*.11));
  const r=10+light*(29+violet*60)+violet*edge*36;
  const g=31+light*(130-violet*61);
  const blue=53+light*(115+violet*22)+violet*edge*47;
  path(c,[a.slice(0,2),b.slice(0,2),d.slice(0,2),a.slice(0,2)],
    'rgb('+[r,g,blue].map(Math.round).join(',')+')',body?'#77c4e629':'#94e9f33c',.85);
}
function shell(c,contours,body=false) {
  for(const sign of [-1,1]){
    const rows=contours.map(row=>row.map(([x,y,z])=>[sign*x,y,z]));
    for(let k=1;k<rows.length;k++){
      const a=rows[k-1],b=rows[k];
      let i=0,j=0;
      while(i<a.length-1||j<b.length-1){
        const da=a[i+1]?Math.hypot(a[i+1][0]-b[j][0],a[i+1][1]-b[j][1]):Infinity;
        const db=b[j+1]?Math.hypot(b[j+1][0]-a[i][0],b[j+1][1]-a[i][1]):Infinity;
        if(da<db) facet(c,a[i],b[j],a[++i],body);
        else facet(c,a[i],b[j],b[++j],body);
      }
    }
    path(c,rows.map(row=>row.at(-1).slice(0,2)),null,sign<0?'#8eebebae':'#a69ffc9a',1.6);
    for(const [i,row] of rows.entries()){
      for(const [j,[x,y]] of row.entries()){
        if(body || (i+j)%2===0)continue;
        ellipse(c,x,y,1.7,1.7,sign<0?'#a5fff2a0':'#b9dbffa0');
      }
    }
  }
}
function backdrop(c) {
  c.fillStyle='#071522';
  c.fillRect(0,0,960,540);
  c.translate(355,0);
  c.fillStyle=gradient(c,[-99,211,0,-99,211,356],'#07505c','#0c3544','#07152200');
  c.fillRect(-355,0,710,540);
  c.fillStyle=gradient(c,[143,255,0,143,255,339],'#36386f','#192d47aa','#07152200');
  c.fillRect(-210,0,790,540);
  for(let x=-336;x<585;x+=24)for(let y=18;y<540;y+=24)ellipse(c,x,y,1,1,'#85c6d52b');
  for(const r of [210,239,306])ellipse(c,0,231,r,r,null,'#6cc9d324',1);
  c.setLineDash([1.1,8]);
  ellipse(c,0,231,228,228,null,'#91e4e759',5);
  c.setLineDash([]);
  c.lineJoin='round'; c.lineCap='round';
  shell(c,neck,true);
  c.fillStyle=gradient(c,[0,431,0,540],'#07152200','#071522a0');
  c.fillRect(-355,431,960,109);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    path(c,[[132,228],[148,211],[159,214],[165,230],[159,263],[145,297],[135,301],[127,291],[132,228]],'#15344b','#73b2c09c');
    path(c,[[138,228],[151,221],[158,230],[152,253],[145,262],[149,273],[136,283],[138,228]],'#091929','#71c3c491');
    path(c,[[143,237],[150,231],[145,258],[139,267]],null,'#78c4c880',2);
    c.restore();
  }
  shell(c,head);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    // Supraorbital ridge, cheek, nostril, lower lip shadow.
    path(c,[[19,203],[39,196],[77,189],[97,191],[114,204],[83,198],[47,204],[25,212],[19,203]],'#102438d9','#8ee8e499',1.2);
    path(c,[[18,219],[31,256],[85,260],[120,225],[87,212],[45,211],[18,219]],'#06162660');
    path(c,[[4,300],[17,292],[27,291],[31,295],[21,296],[13,301]],'#091725da','#5e96a6ac');
    path(c,[[0,287],[15,288],[20,284],[17,271]],null,'#94fff393',1.25);
    path(c,[[0,373],[29,370],[49,360],[27,379],[0,380]],'#0715223d');
    c.restore();
  }
}
function eye(c, gap, colour) {
  const opening=gap*76;
  const top=230-opening*.57, lower=230+opening*.43;
  const lid=[[26,233],[48,top-4,75,top-5,102,228],[78,lower+5,52,lower+2,26,233]];
  c.save();
  path(c,lid,'#113342');c.clip();
  c.fillStyle=gradient(c,[0,top,0,lower],'#4e98ab','#c9fff3','#6dd6d7');
  c.fillRect(25,210,80,40);
  ellipse(c,63,229,13,13,'#083444','#0e4f5c',2);
  ellipse(c,63,229,10,10,'#168596',colour,1.5);
  for(let i=0;i<20;i++) {
    const a=i*Math.PI/10;
    path(c,[[63+Math.sin(a)*5,229+Math.cos(a)*5],[63+Math.sin(a)*10,229+Math.cos(a)*10]],null,'#9bffff99',.8);
  }
  ellipse(c,63,229,5.5,5.5,'#031423');
  ellipse(c,60,225,2.5,2.5,'white');
  c.restore();
  path(c,lid,null,colour,1.8);
  path(c,[[27,229],[55,top-14,76,top-14,104,224]],null,'#6ec5d6b9',1.2);
  path(c,[[33,241],[59,lower+12,86,lower+8,102,233]],null,'#a7efe683',1.2);
  path(c,[[63,top],[63,lower]],null,'#ffffff66',1);
  for(const [x,y] of [[26,233],[102,228],[63,top],[63,lower]])ellipse(c,x,y,2.5,2.5,colour,'#102f42',.85);
}
function lips(c, gap, colour) {
  const h=gap*104/2, u=345-h, v=345+h;
  const top=[[0,u],[12,u-2],[27,u+1],[52,345]];
  const bottom=[[0,v],[14,v],[33,v-3],[52,345]];
  path(c,[...top,[28,u-5],[12,u-9],[0,u-6]],'#477899',colour,1.1);
  path(c,[...bottom,[27,v+7],[13,v+10],[0,v+11]],'#4db0bf',colour,1.1);
  path(c,[[0,u-6],[12,u-2],[12,u-9],[27,u+1],[28,u-5]],null,'#9bf7e599',1);
  path(c,[[0,v+11],[14,v],[13,v+10],[33,v-3],[27,v+7],[52,345]],null,'#b2fdf499',1);
  path(c,[...top,...bottom.slice(0,3).reverse()],'#061627',colour,1.6);
  ellipse(c,52,345,2.6,2.6,colour);
}
function callout(c,x,y,ty,label,value,changed) {
  const colour=changed?amber:aqua;
  if(changed){
    c.fillStyle=gradient(c,[0,y,0,0,y,133],'#ffab4c2f','#ffab4c00');c.fillRect(-134,y-104,268,208);
  }
  c.setLineDash([3,5]);path(c,[[x,y],[148,y]],null,colour,1.2);c.setLineDash([]);
  path(c,[[148,y],[213,ty],[302,ty]],null,colour,1.45);
  ellipse(c,302,ty,4.5,4.5,colour);
  ellipse(c,x,y,6,6,null,colour,1.1);
  c.fillStyle='#c7dae8'; c.font='500 31px system-ui, Arial, Liberation Sans, sans-serif';
  c.fillText(label,322,ty-10);
  c.fillStyle=colour; c.font='600 53px ui-monospace, Liberation Mono, monospace';
  c.fillText(value.toFixed(2),320,ty+47);
  c.fillStyle='#98b5c9'; c.font='22px system-ui, Arial, Liberation Sans, sans-serif';
  c.fillText('/ width',460,ty+41);
}

export function paintDemo(canvas, time, sample) {
  const c=canvas.getContext('2d');
  if(!c)return false;
  let layer=backgrounds.get(canvas);
  if(!layer){
    layer=document.createElement('canvas');
    layer.width=960;layer.height=540;
    const fixed=layer.getContext('2d');
    if(!fixed)return false;
    backdrop(fixed);
    backgrounds.set(canvas,layer);
  }
  c.save();
  c.drawImage(layer,0,0);
  c.translate(355,0);
  const eyes=sample.eyes<.15, mouth=sample.mouth<.08;
  c.lineJoin='round'; c.lineCap='round';
  for(const sign of [-1,1]){
    c.save();c.scale(sign,1);
    eye(c,sample.eyes,eyes?amber:aqua);
    lips(c,sample.mouth,mouth?amber:aqua);
    c.restore();
  }
  for(const sign of [-1,1])ellipse(c,0,345+sign*52*sample.mouth,2.5,2.5,mouth?amber:aqua,'#0b2333');
  callout(c,102,228,166,'Eyelid gap',sample.eyes,eyes);
  callout(c,52,345,322,'Mouth gap',sample.mouth,mouth);
  c.restore();
  return true;
}
