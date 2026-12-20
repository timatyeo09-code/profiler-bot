// Only the guided walkthrough requests the public portrait. The photo, simulated
// samples and graphics never feed the face tracker or a user's clip.
import {createPortrait, motion, contours, lid} from './studio-portrait.js';

let render;
let placeholder='Loading portrait…';
export async function loadDemoPortrait(){
  try{
    const img=new Image();
    img.src=new URL('../assets/tim-observation.webp',import.meta.url).href;
    await img.decode();
    if(img.naturalWidth!==1231 || img.naturalHeight!==1536)throw Error('Unexpected portrait size');
    render=createPortrait(img,(width,height)=>Object.assign(document.createElement('canvas'),{width,height}));
  }catch{
    placeholder='Portrait unavailable · reload to retry';
  }
}

function pending(canvas){
  const c=canvas.getContext('2d');
  if(!c)return false;
  c.save();
  c.fillStyle='#071522';
  c.fillRect(0,0,canvas.width,canvas.height);
  c.textAlign='center';
  c.font='500 '+Math.round(canvas.width/23)+'px system-ui, sans-serif';
  c.fillStyle='#d6ebe9';
  c.fillText(placeholder,canvas.width/2,canvas.height/2,canvas.width*.92);
  c.restore();
  return false;
}

const amber='#ffc273',aqua='#72f9e2';
const eyeParts=contours.filter(p=>p.eye);
function line(c,x1,y1,x2,y2,ink,width) {
  c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);
  c.strokeStyle=ink;c.lineWidth=width;c.stroke();
}
function point(c,x,y,r,ink) {
  c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.fillStyle=ink;c.fill();
  c.strokeStyle='#001624';c.lineWidth=1.6;c.stroke();
}
export function paintDemoEyes(canvas, sample, {region='both',guides=false}={}){
  const c=canvas.getContext('2d');
  if(!c || !sample)return false;
  if(!render)return pending(canvas);
  const state=motion(sample.time),face=render(state);
  const part=region==='frame-left'?eyeParts[0]:region==='frame-right'?eyeParts[1]:null;
  const cx=part?part.pupil:620,cy=part?part.c:448;
  const {width,height}=canvas,w=part?244:562,s=width/w,h=height/s;
  const ox=cx-w/2,oy=cy-h/2;
  c.drawImage(face,ox,oy,w,h,0,0,width,height);
  if(guides){
    c.save();c.lineCap='round';c.shadowColor='#071522';c.shadowBlur=3;
    for(const p of part?[part]:eyeParts){
      const {top,bot}=lid(p,p.pupil,state.eye);
      const tint=sample.eyes<.15?amber:aqua;
      const x=(p.pupil-ox)*s,dx=x+84*s,y1=(top-oy)*s,y2=(bot-oy)*s;
      line(c,dx,y1,dx,y2,tint,3);
      for(const y of [y1,y2]){
        c.setLineDash([4,7]);line(c,x,y,dx,y,'#f0ffffcc',1.8);c.setLineDash([]);
        line(c,dx-9,y,dx+9,y,tint,3);point(c,x,y,5.4,tint);
      }
    }
    c.restore();
  }
  return true;
}
export function paintDemoMouth(canvas,sample){
  if(!render)return pending(canvas);
  canvas.getContext('2d')?.drawImage(render(motion(sample.time)),406,692,420,175,0,0,canvas.width,canvas.height);
}
function callout(c,x,y,label,value,changed){
  const tint=changed?amber:aqua;
  c.save();c.shadowColor='#031022';c.shadowBlur=3;
  line(c,x,y,628,y,tint,2);point(c,x,y,5,tint);point(c,628,y,4,tint);
  c.restore();
  c.fillStyle='#ebf3fa';c.font='500 33px system-ui, Arial, sans-serif';
  c.fillText(label,653,y-12);
  c.fillStyle=tint;c.font='600 58px ui-monospace, Liberation Mono, monospace';
  c.fillText(value.toFixed(2),650,y+52);
  c.fillStyle='#9bb4c4';c.font='24px system-ui, Arial, sans-serif';
  c.fillText('/ width',805,y+48);
}
export function paintDemo(canvas,time,sample){
  const c=canvas.getContext('2d');
  if(!c)return false;
  if(!render)return pending(canvas);
  const state=motion(time),face=render(state);
  c.save();
  c.fillStyle='#071522';c.fillRect(0,0,960,540);
  c.drawImage(face,0,0,1231,1231,0,0,540,540);
  const shade=c.createLinearGradient(428,0,540,0);
  shade.addColorStop(0,'#07152200');shade.addColorStop(1,'#071522');
  c.fillStyle=shade;c.fillRect(428,0,112,540);
  c.fillStyle='#85ecde';
  c.font='600 26px system-ui, sans-serif';
  c.fillText('TIM ATYEO',653,77);
  c.fillStyle='#a9bfd2';
  c.font='23px system-ui, sans-serif';
  c.fillText('Scripted values',653,469);
  callout(c,373,194,'Eyelid gap',sample.eyes,sample.eyes<.15);
  callout(c,349,334,'Mouth gap',sample.mouth,sample.mouth<.08);
  c.restore();
  return true;
}
