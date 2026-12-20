// Tim Atyeo / Observation Lab. The uploaded portrait is the rest-pose texture.
// Rest contours traced in the original photo coordinate system. The iris and teeth
// are a separate, stationary layer beneath the lids and lips.
const sat=x=>Math.max(0,Math.min(1,x)), smooth=x=>sat(x)**2*(3-2*sat(x));
const mix=(a,b,t)=>a+(b-a)*t;
function motion(t){
 // The demo cues are step changes. Lead into the cue so exact seeks show the pose.
 const cue=(from,to,attack,release)=>smooth((t-from)/attack)*smooth((to-t)/release);
 return {eye:cue(10.90,11.9,.10,.14),lip:cue(5.87,7.4,.13,.15)};
}
const contours=[
 {x:386,y:399,w:157,h:124, eye:true, pupil:463,r:72,c:456,
  edges:[[400,469,469],[410,463.5,468],[420,456.5,468],[430,450.5,469.6],[440,446,470.5],[450,443,470.6],[460,441.4,470.2],[470,441,469.2],[480,441.7,466.8],[490,445,464.8],[500,449,462.7],[510,453.8,461],[520,458,458]]},
 {x:696,y:383,w:162,h:124, eye:true,pupil:777,r:72,c:441,
  edges:[[716,446,446],[726,441.8,447.8],[736,436,449.6],[746,431.5,450.9],[756,429.2,452.2],[766,427.3,453.8],[776,426.7,454.6],[786,427.1,454.4],[796,428.1,453],[806,431.1,451.9],[816,435.7,450.7],[826,441.8,449.8],[836,447,449.6],[841,450,450]]},
 {x:404,y:630,w:420,h:348,eye:false,pupil:610,r:220,c:782,
  edges:[[448,752,752],[460,752,760],[480,753.6,768.1],[498,754.9,775.7],[512,754,782.1],[530,754.4,788.5],[550,755,796.1],[568,757.5,799.8],[580,757.5,804],[596,759.4,806.1],[610,760,807.9],[625,759,808],[645,757.7,805.6],[661,759,803.6],[675,759.4,801.6],[692,760.3,799],[716,760.5,796],[737,760,788.3],[753,760.6,781.6],[767,760.2,773.1],[781,757.3,757.3]]}
];
function curve(a,x,k){
 if(x<a[0][0]||x>a.at(-1)[0])return null;
 let j=0;while(j<a.length-2&&a[j+1][0]<x)j++;
 const p=a[Math.max(0,j-1)],q=a[j],r=a[j+1],s=a[Math.min(a.length-1,j+2)];
 const dx=r[0]-q[0],f=(x-q[0])/dx,m=dx*(r[k]-p[k])/(r[0]-p[0]),n=dx*(s[k]-q[k])/(s[0]-q[0]);
 return q[k]+f*(m+f*(3*(r[k]-q[k])-2*m-n+f*(m+n+2*(q[k]-r[k]))));
}
function lid(part,x,amount){
 const a=curve(part.edges,x,1),b=curve(part.edges,x,2);
 if(a===null || b<=a) return null;
 const eye=part.eye, r=Math.sqrt(Math.max(800,part.r**2-(x-part.pupil)**2)),c=part.c;
 // Angular travel around the cornea. The lower lid and cheek lift as the upper lid descends.
 const ta=Math.asin((a-c)/r),tb=Math.asin((b-c)/r),arc=(tb-ta)*amount*(eye?1-.10/.27:.75);
 const share=eye?.62:.34;
 const top=c+r*Math.sin(ta+arc*share),bot=c+r*Math.sin(tb-arc*(1-share));
 return {a,b,top,bot,r,ta,tb};
}
function createPortrait(texture,makeCanvas){
 const base=makeCanvas(1231,1536),ctx=base.getContext('2d',{willReadFrequently:true});
 ctx.drawImage(texture,0,0,1231,1536);
 const layers=contours.map(p=>({
   ...p, src:ctx.getImageData(p.x,p.y,p.w,p.h), out:ctx.createImageData(p.w,p.h), prev:0
 }));
 const render=({eye,lip})=>{
 for(const p of layers){
  const f=p.eye?eye:lip;
  if(p.prev===f)continue;
  p.prev=f;
  if(!f){ctx.putImageData(p.src,p.x,p.y);continue}
  const src=p.src.data,out=p.out.data,row=p.w*4;
  out.set(src);
  for(let X=0;X<p.w;X++){
   const x=p.x+X,L=lid(p,x,f);if(!L)continue;
   const {a,b,top,bot,ta,tb,r}=L;
   const fade=smooth(Math.min(x-p.edges[0][0],p.edges.at(-1)[0]-x)/(p.eye?12:16));
   const eye=p.eye, c=p.c, span=eye?3.1:3.5;
   const newAngA=Math.asin((top-c)/r),newAngB=Math.asin((bot-c)/r);
   for(let Y=1;Y<p.h-1;Y++){
    const y=p.y+Y;
    let sample=y,light=1,alpha=1;
    if(y<top+span){
      const d=top-y,fall=smooth(1-Math.max(0,d)/(eye?43:90));
      if(!fall)continue;
      const ty=Math.asin(Math.min(.997,Math.max(-.997,(y-c)/r)));
      sample=mix(y,c+r*Math.sin(ty+ta-newAngA),fall);
      alpha=smooth(.5+d/(2*span));light=1+f*fall*(eye?.056:.021)*smooth(d/9);
    } else if(y>bot-span){
      const d=y-bot,fall=smooth(1-Math.max(0,d)/(eye?51:159));
      if(!fall)continue;
      const ty=Math.asin(Math.min(.997,Math.max(-.997,(y-c)/r)));
      sample=mix(y,c+r*Math.sin(ty+tb-newAngB),fall);
      alpha=smooth(.5+d/(2*span));light=1+f*fall*.022*smooth(d/9);
    } else alpha=0;
    const edge=Math.min(y-top,bot-y);
    const shade=1-f*(eye?.30:.14)*Math.exp(-Math.abs(edge)/(eye?3.7:4.5));
    const pos=(Y*p.w+X)*4,sy=Math.max(0,Math.min(p.h-1.01,sample-p.y)),id=(Math.floor(sy)*p.w+X)*4,k=sy%1;
    for(let ch=0;ch<3;ch++)out[pos+ch]=mix(src[pos+ch],mix(src[pos+ch],mix(src[id+ch],src[id+ch+row],k)*light,alpha)*shade,fade);
   }
  }
  ctx.putImageData(p.out,p.x,p.y);
 }
 return base;
 };
 return render;
}

export {createPortrait,motion,contours,lid};
