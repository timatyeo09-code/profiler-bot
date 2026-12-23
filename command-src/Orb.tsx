import { useEffect, useRef } from "react";

const tau = Math.PI*2;
const {sin, cos, min, max, abs, sqrt} = Math;

// A small high-dynamic-range buffer so fine strands and overlapping sparks
// brighten without clipping the glow around them.
function makeCore(ctx: CanvasRenderingContext2D, size: number) {
  const frame = ctx.createImageData(size, size);
  const half = size / 2;
  const R = size * 0.378;
  const scale = size / 400;
  const clip = size-2;
  const radiance = new Float32Array(size*size);
  const under = new Float32Array(size*size);
  const broad = new Float32Array(size*size);
  const palette = new Uint8ClampedArray(4096*4);
  let seed=8143;
  const random=()=> (seed = Math.imul(48271,seed)>>>0)/4294967296;

  for(let k=0;k<4096;k++){
    const v=k/512;
    const a=min(1,v*1.8);
    palette[k*4]=255 * (1-Math.exp(-v*2.4)) / (a||1);
    palette[k*4+1]=243 * (1-Math.exp(-v*.68)) / (a||1);
    palette[k*4+2]=205 * (1-Math.exp(-v*.21)) / (a||1);
    palette[k*4+3]=255*a;
  }
  const colours = new Uint32Array(palette.buffer), pixels = new Uint32Array(frame.data.buffer);
  for(let i=0;i<size*size;i++){
    const x=((i%size)-half)/R,y=((i/size|0)-half)/R;
    const d=sqrt(x*x+y*y);
    const z=sqrt(max(0,1-d*d));
    const scattering= Math.exp(-abs(d-1)*9) * .082 + Math.exp(-abs(d-1)*3) * .032;
    under[i]=scattering + (d<1 ? (.004 + .023*(1-z) + .005*max(0, -y)) : 0);
  }
  const sparks=Array.from({length:500},()=>{
    const theta=tau*random(), d=.94+random()**2*.34;
    return {d,theta,base:.015+1.7*random()**6,p:tau*random(),speed:.2+random()};
  });
  const dust=Float32Array.from({length:16384},random);
  function dot(x:number,y:number,L:number){
    if (x<0||y<0||x>clip||y>clip) return;
    const i=(y|0)*size+(x|0);
    x-=x|0;y-=y|0;
    radiance[i]+=L*(1-x)*(1-y);
    radiance[i+1]+=L*x*(1-y);
    radiance[i+size]+=L*(1-x)*y;
    radiance[i+size+1]+=L*x*y;
  }
  function bloom(radius:number,strength:number){
    const norm=1/(radius*2+1);
    for(let y=0;y<size;y++){
      let sum=0, start=y*size;
      for (let x=-radius;x<size;x++){
        if (x+radius<size) sum+=radiance[start+x+radius];
        if (x>radius) sum-=radiance[start+x-1-radius];
        if (x>=0) broad[start+x]=sum*norm;
      }
    }
    for(let x=0;x<size;x++){
      let sum=0;
      for(let y=-radius;y<size;y++){
        if(y+radius<size)sum+=broad[x+(y+radius)*size];
        if(y>radius)sum-=broad[x+(y-radius-1)*size];
        if(y>=0)radiance[x+y*size]+=sum*norm*strength;
      }
    }
  }
  return (t:number)=>{
    radiance.fill(0);
    let j=0;
    const tilt=-.34+.12*sin(t*.58);
    const ct=cos(tilt),st=sin(tilt);
    const pitch=.17+.25*sin(t*.32);
    const cp=cos(pitch),sp=sin(pitch);

    // Deformed parallels on a spinning sphere. The offsets change from
    // latitude to latitude, folding neighbouring rows into luminous ribbons.
    function strand(lat:number,n:number,brightness:number,loose:number,line:boolean){
      const latCos=cos(lat);
      const phase=.46*sin(lat*3.2+t*.45);
      const offset=1.1+lat*2.5+.34*sin(t*.39);
      const stretch=.87+.13*cos(lat*3+t*.36);
      const c=.23+sin(2.5*lat-.7*t)*.09;
      const nSeg=48+Math.round(42*latCos);
      let lastX=0,lastY=0,lastL=0,i=0;
      const fT=.32*sin(t*.51), fB=t*.43+lat*4;
      const interval=nSeg/n;
      for(let k=0;k<=nSeg;k++){
        const v=k*tau/nSeg+lat*.5;
        const u=v+t*.2;
        const f=sin(2*v+phase+1.02);
        const w=sin(3*v+offset+.56*f+fT);
        const a=lat+latCos*(stretch*(c*f+.245*w)+.062*sin(6*v+lat*5+t*.19));
        const r=1+latCos*(.018*w+.017*sin(3*v+4*lat)+.009*f);
        const h=r*sin(a), b=r*cos(a);
        const x=b*sin(u), z=b*cos(u);
        const p=h*cp-z*sp, depth=z*cp+h*sp;
        const X=half+R*(x*ct-p*st), Y=half+R*(x*st+p*ct);
        const luminance=.31+.81*(.5+.5*sin(2*v+fB+.5*f))**2;
        const L=brightness*luminance*(depth > 0 ? .56+.94*depth : .09)*scale;
        while(i*interval<k && i<n){
          const sparkle=dust[j++&16383],noise=dust[j++&16383]-.5;
          const delta=i*interval-(k-1);
          const strength=lastL+(L-lastL)*delta;
          const xj=lastX+(X-lastX)*delta+(sparkle-.5)*R*loose;
          const yj=lastY+(Y-lastY)*delta+noise*R*loose;
          dot(xj,yj,line?strength:strength*(.25+3.8*sparkle*sparkle*sparkle*sparkle*sparkle));
          i++;
        }
        lastX=X;lastY=Y;lastL=L;
      }
    }
    for(let i=0;i<112;i++){
      const lat=(i-55.5)*Math.PI/112;
      const n=40+Math.round(cos(lat)*195);
      strand(lat,n,.38+.26*sin(lat*11.5),.03,false);
    }
    for(let i=0;i<54;i++){
      const lat=(i-26.5)*Math.PI/54;
      strand(lat,Math.ceil((65+555*cos(lat))*scale),.14+.06*sin(i*4.7),0,true);
    }
    for (const lat of [-.97,-.46,.09,.5,.95]){
      strand(lat,Math.floor(1200*scale),1.14,0,true);
      strand(lat+.014,Math.floor(1050*scale),.4,0,true);
      strand(lat-.02,270,1.55,.03,false);
    }
    for(const {theta,d,base,p,speed} of sparks){
      const a=theta+t*.03*speed;
      const r=(d+.034*sin(t*.61+p))*R;
      dot(half+cos(a)*r,half+sin(a)*r,base*scale*(.56+.44*sin(t*speed+p)));
    }
    bloom(max(1,Math.round(scale*2)),.68);
    bloom(max(2,Math.round(scale*10)),.34);
    for(let i=0;i<radiance.length;i++){
      pixels[i]=colours[min(4095,max(0,((radiance[i]+under[i])*512+.5)|0))];
    }
    ctx.putImageData(frame,0,0);
  };
}

export default function Orb({active=false,paused=false}:{active?:boolean;paused?:boolean}){
  const ref=useRef<HTMLCanvasElement>(null);
  const time=useRef(0);
  useEffect(()=>{
    const canvas=ref.current;
    if (!canvas) return;
    const ctx=canvas.getContext('2d');
    if (!ctx) return;
    const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
    let running=true, pending=0, previous=0, currentSize=0, cost=7;
    let render: ReturnType<typeof makeCore> | undefined;
    const update=(now:number)=>{
      if(document.hidden||paused||motion.matches||!running||!render) return;
      // Slow down on busy devices to keep input responsive.
      if(now-previous>=max(1000/(currentSize<300?16:22),min(450,cost*5))){
        const start=performance.now();
        time.current+=min(now-previous,200)*(active ? .0012 : .00053);
        previous=now;
        render(time.current);
        cost=cost*.82+.18*(performance.now()-start);
      }
      pending=requestAnimationFrame(update);
    };
    const refresh=()=>{
      cancelAnimationFrame(pending);
      previous=performance.now();
      const side=canvas.getBoundingClientRect().width;
      const size=min(408,Math.round(max(176,side*max(1.45,window.devicePixelRatio))));
      if (size!==currentSize&&side>0){
        currentSize=canvas.width=canvas.height=size;
        render=makeCore(ctx,size);
        render(time.current);
      }
      update(previous);
    };
    const resize=new ResizeObserver(refresh);
    const visibility=new IntersectionObserver(([entry])=>{running=entry.isIntersecting;refresh()});
    resize.observe(canvas);
    visibility.observe(canvas);
    document.addEventListener('visibilitychange',refresh);
    motion.addEventListener('change',refresh);
    refresh();
    return ()=>{
      motion.removeEventListener('change',refresh);
      document.removeEventListener('visibilitychange',refresh);
      resize.disconnect();
      visibility.disconnect();
      cancelAnimationFrame(pending);
    };
  },[active,paused]);
  return <canvas ref={ref} aria-hidden="true" style={{width:'100%',height:'100%',display:'block',pointerEvents:'none'}} />;
}
