const access=await window.BILAuth.init();
if(access.mode!=="authenticated"||(!access.is_owner&&!["professional","pilot","enterprise","admin"].includes(access.tier))){
 document.body.textContent="Movement Intelligence Lab requires an active Suite membership. ";
 const back=document.createElement("a");back.href="/";back.textContent="Return to the Suite";document.body.append(back);
 document.body.inert=false;throw Error("Membership required");
}
document.querySelector("main").inert=false;

/*ENGINE-START*/
/* ===== Analysis engine. Pure logic: no camera, no DOM. Fed one frame of landmarks at a time. ===== */
const CH = [
  { id:"HAND",  name:"Hand movement",  unit:"sw/s", sdMin:0.08, dp:2 },
  { id:"TOUCH", name:"Self-touch",     unit:"%",    sdMin:8,    dp:0 },
  { id:"BLINK", name:"Blink rate",     unit:"/min", sdMin:4,    dp:0 },
  { id:"GAZE",  name:"Gaze off-axis",  unit:"%",    sdMin:10,   dp:0 },
  { id:"HEAD",  name:"Head movement",  unit:"°/s",  sdMin:3,    dp:1 },
  { id:"MOUTH", name:"Lip press",      unit:"%",    sdMin:6,    dp:0 },
  { id:"BROW",  name:"Brow movement",  unit:"%",    sdMin:6,    dp:0 },
  { id:"DIST",  name:"Distance",       unit:"%",    sdMin:4,    dp:0 },
  { id:"SHLD",  name:"Shoulder raise", unit:"%",    sdMin:3,    dp:0 },
  { id:"SHIFT", name:"Body shift",     unit:"sw/s", sdMin:0.04, dp:2 },
];
const TIPS = [4,8,12,16,20];
const STATE_TXT = { none:"No baseline", green:"Green · Baseline", amber:"Amber · Drift", red:"Red · Cluster", blue:"Blue · Recovery" };
const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);
const clamp = (v,a,b) => Math.max(a, Math.min(b, v));

/* One Euro filter (Casiez et al. 2012): heavy smoothing when still, light when moving. */
class OneEuro {
  constructor(minCut=1.2, beta=0.02, dCut=1){ this.minCut=minCut; this.beta=beta; this.dCut=dCut; this.t=null; }
  f(x, t){
    if (this.t === null){ this.t=t; this.x=x; this.dx=0; return x; }
    const dt = Math.max(1e-3, (t-this.t)/1000); this.t = t;
    const a = c => { const r = 2*Math.PI*c*dt; return r/(r+1); };
    this.dx += a(this.dCut) * ((x-this.x)/dt - this.dx);
    this.x += a(this.minCut + this.beta*Math.abs(this.dx)) * (x-this.x);
    return this.x;
  }
}

function readHand(p){
  const size = dist(p[0], p[9]) || 1;
  const ext = [[8,6],[12,10],[16,14],[20,18]].map(([tip,pip]) => dist(p[tip],p[0]) > dist(p[pip],p[0])*1.12);
  const n = ext.filter(Boolean).length;
  let g = "Partial";
  if (dist(p[4],p[8]) < size*0.28) g = "Pinch";
  else if (n === 0) g = "Fist";
  else if (n === 4) g = dist(p[4],p[17]) > size*1.25 ? "Open hand" : "Flat hand";
  else if (n === 1 && ext[0]) g = "Point";
  return { gesture:g, spread:Math.round(clamp((dist(p[4],p[20])/size - 0.6)/1.6, 0, 1)*100), size };
}

class Engine {
  constructor(){ this.onEvent = () => {}; this.onTick = () => {}; this.reset(0); }
  reset(now){
    Object.assign(this, { t0:now, now, lastT:0, nextTick:now+1000, acc:this._acc(), ticks:[], events:[],
      base:null, baseN:0, cap:null, state:"none", blueLeft:0,
      active:CH.map(()=>0), hot:CH.map(()=>0), cool:CH.map(()=>0), nul:CH.map(()=>0), lastChange:CH.map(()=>-1e9),
      filters:{}, prev:{}, blinks:[], eyeClosed:false, lastBlink:0, faceSeenAt:0, touchHist:[], gazeHist:[],
      ref:{sw:0,gap:0,n:0}, fref:{yaw:0,pitch:0,n:0}, touchSince:0, touching:false, fist:{}, claspSince:0, clasped:false,
      noHandSince:0, hiddenLogged:false, quality:"init", fps:0, counts:{blink:0,touch:0},
      live:{hands:[], ratio:1, midX:.5, body:false, face:false}, trail:[] });
  }
  _acc(){ return {frames:0, hand:0, handDt:0, touchF:0, bodyF:0, faceF:0, gazeOff:0, head:0, headDt:0, mouth:0, brow:0, dst:0, shld:0, shift:0, shiftDt:0}; }
  filt(k, v, t){ return (this.filters[k] ||= new OneEuro()).f(v, t); }
  log(type, detail=""){ const e = { t:Math.round(this.now - this.t0), type, detail }; this.events.push(e); this.onEvent(e); }
  marker(text){ this.log("Marker", text); }

  startBaseline(secs=30){ if (this.cap) return; this.cap = { secs, n:0, elapsed:0, s:CH.map(()=>[]) }; this.log("Baseline capture started", secs+"s"); }

  /* inp: { hands:[{side:"Left"|"Right", p:[{x,y}x21]}], face:{b:{blendshape:score}, yaw, pitch}|null,
            body:{sl,sr,el,er,nose (px), W}|null }  now: ms, monotonic */
  frame(inp, now){
    if (now - this.nextTick > 5000){ this.nextTick = now + 1000; this.acc = this._acc(); this.lastT = 0; this.prev = {}; this.filters = {}; }
    this.now = now;
    const dt = this.lastT ? Math.min(0.25, (now - this.lastT)/1000) : 0; this.lastT = now;
    const a = this.acc; a.frames++;
    const body = inp.body, face = inp.face;

    /* posture */
    let sw = 0, nose = null, faceR = 0, neck = null;
    if (body){
      a.bodyF++;
      const sl = { x:this.filt("slx",body.sl.x,now), y:this.filt("sly",body.sl.y,now) };
      const sr = { x:this.filt("srx",body.sr.x,now), y:this.filt("sry",body.sr.y,now) };
      sw = dist(sl, sr) || 1;
      const mid = { x:(sl.x+sr.x)/2, y:(sl.y+sr.y)/2 };
      const gap = (mid.y - (body.el.y+body.er.y)/2) / sw;
      nose = body.nose; faceR = Math.max(dist(body.el, body.er)*0.85, sw*0.22);
      neck = { x:(nose.x+mid.x)/2, y:(nose.y+faceR+mid.y)/2 };
      const R = this.ref;
      if (R.n < 45){ R.sw = (R.sw*R.n + sw/body.W)/(R.n+1); R.gap = (R.gap*R.n + gap)/(R.n+1); R.n++; }
      const ratio = (sw/body.W)/R.sw;
      a.dst += (ratio-1)*100; a.shld += (1 - gap/(R.gap||1))*100;
      if (this.prev.mid && dt > 0){ a.shift += dist(mid, this.prev.mid)/sw; a.shiftDt += dt; }
      this.prev.mid = mid;
      this.live.ratio += (ratio - this.live.ratio) * Math.min(1, dt/0.4 || 1);
      this.live.midX = mid.x/body.W;
      this.trail.push({ x:this.live.midX, r:this.live.ratio }); if (this.trail.length > 160) this.trail.shift();
    } else { this.prev.mid = null; for (const k of ["slx","sly","srx","sry"]) delete this.filters[k]; }
    this.live.body = !!body;

    /* hands */
    let touchNow = "";
    const seen = {};
    this.live.hands = (inp.hands || []).map(h => {
      const info = readHand(h.p), k = "w"+h.side;
      const w = { x:this.filt(k+"x",h.p[0].x,now), y:this.filt(k+"y",h.p[0].y,now) };
      if (this.prev[k] && dt > 0) a.hand += dist(w, this.prev[k]) / (sw || info.size*3);
      seen[k] = w;
      if (nose){
        if (TIPS.some(t => dist(h.p[t], nose) < faceR)) touchNow = "face";
        else if (!touchNow && TIPS.some(t => dist(h.p[t], neck) < faceR*0.6)) touchNow = "neck";
      }
      if (info.gesture === "Fist"){
        if (!this.fist[k]) this.fist[k] = now;
        else if (this.fist[k] > 0 && now - this.fist[k] > 1200){ this.log("Fist held", h.side+" hand"); this.fist[k] = -1; }
      } else this.fist[k] = 0;
      return { side:h.side, p:h.p, ...info };
    });
    for (const k of ["wLeft","wRight"]){
      this.prev[k] = seen[k] || null;
      if (!seen[k]){ delete this.filters[k+"x"]; delete this.filters[k+"y"]; this.fist[k] = 0; }
    }
    const H = this.live.hands;
    if (H.length){ a.handDt += dt; this.noHandSince = 0; this.hiddenLogged = false; }
    else {
      if (!this.noHandSince) this.noHandSince = now;
      if (!this.hiddenLogged && now - this.noHandSince > 3000){ this.hiddenLogged = true; this.log("Hands out of view", "3s+"); }
    }
    if (touchNow){
      if (!this.touchSince) this.touchSince = now;
      if (!this.touching && now - this.touchSince > 400){ this.touching = true; this.counts.touch++; this.log("Hand to " + touchNow); }
    } else { this.touchSince = 0; this.touching = false; }
    if (this.touching) a.touchF++;
    if (H.length === 2 && dist(H[0].p[0], H[1].p[0]) < (H[0].size + H[1].size)*0.65){
      if (!this.claspSince) this.claspSince = now;
      if (!this.clasped && now - this.claspSince > 1000){ this.clasped = true; this.log("Hands together"); }
    } else { this.claspSince = 0; this.clasped = false; }

    /* face */
    if (face){
      a.faceF++;
      const b = face.b, g2 = (x,y) => ((b[x]||0) + (b[y]||0))/2;
      if (!this.faceSeenAt) this.faceSeenAt = now;
      const bl = g2("eyeBlinkLeft","eyeBlinkRight");
      if (bl > 0.5){
        if (!this.eyeClosed && now - this.lastBlink > 150){ this.blinks.push(now); this.lastBlink = now; this.counts.blink++; }
        this.eyeClosed = true;
      } else if (bl < 0.35) this.eyeClosed = false;
      const yaw = this.filt("yaw", face.yaw, now), pitch = this.filt("pitch", face.pitch, now);
      const F = this.fref;
      if (F.n < 45){ F.yaw = (F.yaw*F.n + yaw)/(F.n+1); F.pitch = (F.pitch*F.n + pitch)/(F.n+1); F.n++; }
      const look = Math.max(g2("eyeLookOutLeft","eyeLookInRight"), g2("eyeLookInLeft","eyeLookOutRight"),
                            g2("eyeLookUpLeft","eyeLookUpRight"), bl > 0.35 ? 0 : g2("eyeLookDownLeft","eyeLookDownRight"));
      if (look > 0.45 || Math.abs(yaw-F.yaw) > 22 || Math.abs(pitch-F.pitch) > 18) a.gazeOff++;
      if (this.prev.face && dt > 0){ a.head += Math.hypot(yaw-this.prev.face.yaw, pitch-this.prev.face.pitch); a.headDt += dt; }
      this.prev.face = { yaw, pitch };
      a.mouth += Math.max(g2("mouthPressLeft","mouthPressRight"), g2("mouthRollLower","mouthRollUpper"))*100;
      a.brow += Math.max(b.browInnerUp||0, g2("browDownLeft","browDownRight"))*100;
    } else { this.prev.face = null; delete this.filters.yaw; delete this.filters.pitch; }
    this.live.face = !!face;

    while (now >= this.nextTick){ this._tick(); this.nextTick += 1000; }
  }

  _tick(){
    const a = this.acc; this.acc = this._acc();
    const tAbs = this.nextTick, t = tAbs - this.t0;
    this.fps = a.frames;
    const faceOk = a.frames > 0 && a.faceF/a.frames >= 0.6, bodyOk = a.frames > 0 && a.bodyF/a.frames >= 0.6;
    const q = a.frames >= 12 && (faceOk || bodyOk) ? (a.frames >= 18 && faceOk && bodyOk ? "good" : "fair") : "poor";
    if (q !== this.quality){
      if (q === "poor" && this.quality !== "init") this.log("Signal lost");
      else if (this.quality === "poor") this.log("Signal back");
      this.quality = q;
    }
    const avg = arr => { const v = arr.filter(x => x != null); return v.length ? v.reduce((s,x)=>s+x,0)/v.length : null; };
    this.touchHist.push(bodyOk ? a.touchF/a.frames : null); if (this.touchHist.length > 10) this.touchHist.shift();
    this.gazeHist.push(faceOk ? a.gazeOff/a.faceF : null);  if (this.gazeHist.length > 10) this.gazeHist.shift();
    this.blinks = this.blinks.filter(b => tAbs - b <= 30000);
    const faceAge = this.faceSeenAt ? (tAbs - this.faceSeenAt)/1000 : 0;
    const pc = x => x == null ? null : x*100;
    const v = [
      a.handDt > 0.3 ? a.hand/a.handDt : null,
      bodyOk ? pc(avg(this.touchHist)) : null,
      faceOk && faceAge >= 10 ? this.blinks.length*60/Math.min(30, faceAge) : null,
      faceOk ? pc(avg(this.gazeHist)) : null,
      faceOk && a.headDt > 0.3 ? a.head/a.headDt : null,
      faceOk ? a.mouth/a.faceF : null,
      faceOk ? a.brow/a.faceF : null,
      bodyOk ? a.dst/a.bodyF : null,
      bodyOk ? a.shld/a.bodyF : null,
      bodyOk && a.shiftDt > 0.3 ? a.shift/a.shiftDt : null,
    ];

    if (this.cap){
      const c = this.cap; c.elapsed++;
      if (q !== "poor"){ c.n++; v.forEach((x,i) => { if (x != null) c.s[i].push(x); }); }
      if (c.n >= c.secs || c.elapsed >= c.secs*2){
        this.cap = null;
        if (c.n < c.secs/2) this.log("Baseline failed", "signal too poor, try again");
        else {
          this.base = CH.map((ch,i) => {
            const s = c.s[i]; if (s.length < Math.min(10, c.secs/2)) return null;
            const m = s.reduce((x,y)=>x+y,0)/s.length;
            const sd = Math.sqrt(s.reduce((x,y)=>x+(y-m)*(y-m),0)/s.length);
            return { mean:m, sd:Math.max(sd, ch.sdMin) };
          });
          this.baseN = this.base.filter(Boolean).length;
          this.active.fill(0); this.hot.fill(0); this.cool.fill(0); this.nul.fill(0);
          if(!this.baseN){ this.base=null; this.state="none"; this.log("Baseline failed","No usable channels"); return; } this.state = "green"; this.blueLeft = 0;
          this.log("Baseline set", this.baseN + " of " + CH.length + " channels");
        }
      }
    }

    let z = CH.map(() => null);
    if (this.base && !this.cap && q !== "poor"){
      z = v.map((x,i) => x == null || !this.base[i] ? null : (x - this.base[i].mean)/this.base[i].sd);
      z.forEach((zi,i) => {
        if (zi == null){ if (++this.nul[i] >= 5) this.active[i] = 0; return; }
        this.nul[i] = 0;
        if (Math.abs(zi) >= 2){
          this.cool[i] = 0;
          if (++this.hot[i] >= 2 && !this.active[i]){
            this.active[i] = Math.sign(zi);
            if (t - this.lastChange[i] > 15000){ this.lastChange[i] = t; this.log("Change", CH[i].name + (zi > 0 ? " up" : " down") + " (z " + zi.toFixed(1) + ")"); }
          }
        } else {
          this.hot[i] = 0;
          if (Math.abs(zi) < 1.5){ if (++this.cool[i] >= 2) this.active[i] = 0; } else this.cool[i] = 0;
        }
      });
      const names = CH.filter((c,i) => this.active[i]).map((c,i,arr) => c.name);
      const D = names.length, want = D >= 3 ? "red" : D === 2 ? "amber" : "green";
      let s = this.state;
      if (want !== "green"){ s = want; this.blueLeft = 0; }
      else if (s === "amber" || s === "red"){ s = "blue"; this.blueLeft = 10; }
      else if (s === "blue"){ if (--this.blueLeft <= 0) s = "green"; }
      else s = "green";
      if (s !== this.state){ this.state = s; this.log("State", STATE_TXT[s] + (D >= 2 ? ": " + names.join(", ") : "")); }
    }
    const r2 = x => x == null ? null : Math.round(x*100)/100;
    const rec = { t, v:v.map(r2), z:z.map(r2), state:this.state, q };
    this.ticks.push(rec); if (this.ticks.length > 14400) this.ticks.shift();
    this.onTick(rec);
  }

  summary(){
    const scored = this.ticks.filter(k => k.z.some(x => x != null));
    const channels = CH.map((c,i) => {
      const vals = scored.map(k => k.v[i]).filter(x => x != null), zs = scored.map(k => k.z[i]).filter(x => x != null);
      const peak = zs.reduce((m,x) => Math.abs(x) > Math.abs(m) ? x : m, 0);
      return { id:c.id, name:c.name, unit:c.unit, base:this.base && this.base[i] ? +this.base[i].mean.toFixed(2) : null,
        sd:this.base && this.base[i] ? +this.base[i].sd.toFixed(2) : null,
        mean:vals.length ? +(vals.reduce((s,x)=>s+x,0)/vals.length).toFixed(2) : null,
        peakZ:zs.length ? +peak.toFixed(1) : null, secsChanged:zs.filter(x => Math.abs(x) >= 2).length };
    });
    const states = {}; for (const k of this.ticks) states[k.state] = (states[k.state]||0) + 1;
    return { durationMs:Math.round(this.now - this.t0), channels, states, counts:{...this.counts}, events:this.events.length };
  }
}

/* Synthetic signal for the self test. Calm, then a 20s burst on four channels, then calm. */
function simFrame(ts){
  const s = ts/1000, burst = s >= 45 && s < 65, W = 1280;
  const n = (k,amp) => Math.sin(s*k*1.7 + k)*amp;
  const body = { W, sl:{x:540+n(1,1.5), y:400+n(2,1)}, sr:{x:740+n(3,1.5), y:400+n(4,1)},
                 el:{x:600,y:250}, er:{x:680,y:250}, nose:{x:640,y:270} };
  const T = [[0,0],[.3,-.1],[.55,-.3],[.7,-.5],[.85,-.7],[.3,-.9],[.33,-1.3],[.35,-1.6],[.36,-1.85],[0,-1],[0,-1.45],[0,-1.8],[0,-2.05],
             [-.25,-.92],[-.3,-1.35],[-.33,-1.65],[-.35,-1.9],[-.48,-.78],[-.58,-1.1],[-.63,-1.35],[-.67,-1.55]];
  const amp = burst ? 110 : 8, f = burst ? 1.6 : 0.4;
  const hand = (side, cx, ph) => ({ side, p:T.map(([x,y]) => ({ x:cx + (side==="Left"?-x:x)*55 + Math.sin(s*6.283*f+ph)*amp, y:600 + y*55 + Math.cos(s*6.283*f*0.8+ph)*amp*0.5 })) });
  const period = burst ? 1.1 : 4, bl = (s % period) < 0.12 ? 1 : 0;
  const face = { yaw:n(5,1.2) + (burst ? Math.sin(s*3)*8 : 0), pitch:n(6,0.8),
    b:{ eyeBlinkLeft:bl, eyeBlinkRight:bl, eyeLookOutLeft:burst && (s%3) < 2 ? 0.7 : 0.1, eyeLookInRight:burst && (s%3) < 2 ? 0.7 : 0.1,
        mouthPressLeft:burst ? 0.55 : 0.08 + n(7,0.02), mouthPressRight:burst ? 0.55 : 0.08, browInnerUp:0.1 + n(8,0.02) } };
  return { hands:[hand("Left",470,0), hand("Right",810,2)], face, body };
}
/*ENGINE-END*/

/* ===== Page ===== */
const $ = id => document.getElementById(id);
const el = (tag, props={}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const mmss = ms => { const s = Math.floor(ms/1000); return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0"); };
const video = $("video"), overlay = $("overlay"), ctx = overlay.getContext("2d");

const params=new URLSearchParams(location.search);
let SELFTEST=true, recorded=false, sourceURL, raf, seconds=30;
const SPEED=clamp(+params.get('speed')||1,1,60);
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const LINK_COLS = ["#ff4fd8","#ffd84f","#6dff7a","#4fd8ff","#b06dff"];
const STATE_COL = { none:"#9FB2CC", green:"#3DDC84", amber:"#F5A623", red:"#FF5A5A", blue:"#4DA3FF" };

const E = new Engine();
let handLm, faceLm, poseLm, stream = null, facing = "user", running = false, frameN = 0, lastVT = -1, lite = false, slowSecs = 0;
let lastInp = { hands:[], face:null, body:null }, lastPose = null, facePts = null, meta = null, viewing = null, simT = 0;

/* ---------- channel table ---------- */
const rows = CH.map(c => {
  const now = el("td",{className:"n",textContent:".."}), base = el("td",{className:"n",textContent:".."}), z = el("td",{className:"n",textContent:".."});
  const bar = el("i"); const tr = el("tr",{}, el("td",{textContent:c.name, title:c.unit}), now, base, z, el("td",{}, el("span",{className:"zbar"}, bar)));
  $("chBody").append(tr); return { tr, now, base, z, bar };
});
function fmt(c, x){ return x == null ? ".." : x.toFixed(c.dp); }
function renderTick(rec){
  CH.forEach((c,i) => {
    const r = rows[i], z = rec.z[i], b = E.base && E.base[i];
    r.now.textContent = fmt(c, rec.v[i]); r.base.textContent = b ? fmt(c, b.mean) : "..";
    r.z.textContent = z == null ? ".." : (z > 0 ? "▲ " : z < 0 ? "▼ " : "") + Math.abs(z).toFixed(1);
    r.bar.style.width = (z == null ? 0 : clamp(Math.abs(z)/4, 0, 1)*100) + "%";
    r.bar.style.background = z == null || Math.abs(z) < 1 ? "#9FB2CC" : Math.abs(z) < 2 ? "rgba(245,166,35,.6)" : Math.abs(z) < 3 ? "#F5A623" : "#FF5A5A";
    r.tr.classList.toggle("hot", !!E.active[i]);
  });
  $("bQual").lastElementChild.textContent = rec.q; $("bFps").lastElementChild.textContent = E.fps;
  $("stateDot").style.background = STATE_COL[E.state]; $("stateTxt").textContent = STATE_TXT[E.state];
  $("baseInfo").textContent = E.cap ? "capturing " + E.cap.n + "/" + E.cap.secs + "s" : E.base ? E.baseN + " channels baselined" : "no baseline";
  if (!E.cap && $("baseBtn").dataset.busy){ delete $("baseBtn").dataset.busy; $("baseBtn").disabled = false; $("baseBtn").textContent = E.base ? "Reset baseline ("+seconds+"s)" : "Set baseline ("+seconds+"s)"; }
  if (!SELFTEST){ slowSecs = E.fps < 14 ? slowSecs + 1 : 0; if (slowSecs >= 3 && !lite){ lite = true; E.log("Lite mode on", "slow device, hand tracking halved"); } }
  drawHeat(E.ticks, E.events);
}
function renderEvent(e){
  const ul = $("log"); if (E.events.length === 1) ul.replaceChildren();
  ul.prepend(el("li",{}, el("time",{textContent:mmss(e.t)}), el("span",{textContent:e.detail ? e.type+": "+e.detail : e.type})));
  while (ul.children.length > 120) ul.lastChild.remove();
}
E.onTick = renderTick; E.onEvent = renderEvent;

/* ---------- timeline heatmap ---------- */
function drawHeat(ticks, events){
  const c = $("heat"), g = c.getContext("2d"), dpr = window.devicePixelRatio || 1, rowH = 16, top = 12, labelW = 108, cols = 180;
  const w = c.clientWidth || 600, h = top + CH.length*rowH + 2;
  c.style.height = h + "px";
  if (c.width !== Math.round(w*dpr) || c.height !== Math.round(h*dpr)){ c.width = Math.round(w*dpr); c.height = Math.round(h*dpr); }
  g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,w,h);
  const cw = (w - labelW)/cols, show = ticks.slice(-cols), off = cols - show.length;
  g.font = "11px system-ui,sans-serif"; g.textBaseline = "middle"; g.fillStyle = "#9FB2CC";
  g.fillText("State", 0, 5);
  CH.forEach((ch,i) => { g.fillStyle = E.active[i] && ticks === E.ticks ? "#F5A623" : "#9FB2CC"; g.fillText(ch.name, 0, top + i*rowH + rowH/2); });
  g.fillStyle = "#0F2140"; g.fillRect(labelW, top, w-labelW, CH.length*rowH);
  show.forEach((k,j) => {
    const x = labelW + (off+j)*cw;
    g.fillStyle = STATE_COL[k.state]; g.fillRect(x, 1, cw+0.5, 7);
    k.z.forEach((z,i) => {
      if (z == null) return;
      const m = Math.abs(z);
      g.fillStyle = m < 1 ? "#1B3760" : m < 2 ? "rgba(245,166,35,.38)" : m < 3 ? "#F5A623" : "#FF5A5A";
      g.fillRect(x, top + i*rowH + 1, cw+0.5, rowH-2);
    });
  });
  if (show.length){
    const t0 = show[0].t, t1 = show[show.length-1].t;
    g.strokeStyle = "#ffffff"; g.lineWidth = 1;
    for (const e of events){
      if (e.type !== "Marker" || e.t < t0 - 1000 || e.t > t1) continue;
      const x = labelW + (off + (e.t - t0)/1000 + 1)*cw;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
  }
}

/* ---------- stage drawing ---------- */
function drawStage(){
  const W = overlay.width, H = overlay.height, u = Math.max(1.5, W/640);
  ctx.clearRect(0,0,W,H);
  if (SELFTEST){ ctx.fillStyle = "#050B16"; ctx.fillRect(0,0,W,H); }
  const hands = E.live.hands;
  if ($("fx").checked){
    ctx.lineCap = "round";
    const b = lastInp.body;
    if (b){
      ctx.strokeStyle = "rgba(245,166,35,.55)"; ctx.lineWidth = 2*u;
      ctx.beginPath(); ctx.moveTo(b.sl.x,b.sl.y); ctx.lineTo(b.sr.x,b.sr.y); ctx.stroke();
      if (lastPose) for (const [p,q] of [[11,13],[13,15],[12,14],[14,16]]){ ctx.beginPath(); ctx.moveTo(lastPose[p].x*W,lastPose[p].y*H); ctx.lineTo(lastPose[q].x*W,lastPose[q].y*H); ctx.stroke(); }
      ctx.strokeStyle = E.touching ? "#FF5A5A" : "rgba(159,178,204,.35)"; ctx.lineWidth = 1.2*u;
      ctx.beginPath(); ctx.arc(b.nose.x, b.nose.y, Math.max(dist(b.el,b.er)*0.85, dist(b.sl,b.sr)*0.22), 0, 6.283); ctx.stroke();
    }
    if (facePts){ ctx.fillStyle = "#4DA3FF"; for (const i of [468,473]) if (facePts[i]){ ctx.beginPath(); ctx.arc(facePts[i].x*W, facePts[i].y*H, 2.5*u, 0, 6.283); ctx.fill(); } }
    if (hands.length === 2) TIPS.forEach((t,i) => {
      ctx.strokeStyle = LINK_COLS[i]; ctx.shadowColor = LINK_COLS[i]; ctx.shadowBlur = 14*u; ctx.lineWidth = 2.2*u;
      ctx.beginPath(); ctx.moveTo(hands[0].p[t].x, hands[0].p[t].y); ctx.lineTo(hands[1].p[t].x, hands[1].p[t].y); ctx.stroke();
    });
    for (const h of hands){
      ctx.strokeStyle = "#fff"; ctx.shadowColor = "#F5A623"; ctx.shadowBlur = 8*u; ctx.lineWidth = 1.8*u;
      ctx.beginPath(); for (const [p,q] of BONES){ ctx.moveTo(h.p[p].x,h.p[p].y); ctx.lineTo(h.p[q].x,h.p[q].y); } ctx.stroke();
      ctx.shadowBlur = 0; ctx.fillStyle = "#F5A623";
      for (const t of TIPS){ ctx.beginPath(); ctx.arc(h.p[t].x, h.p[t].y, 3.2*u, 0, 6.283); ctx.fill(); }
    }
    ctx.shadowBlur = 0;
  }
  const L = hands.find(h => h.side === "Left"), R = hands.find(h => h.side === "Right");
  $("gL").textContent = L ? L.gesture : "None"; $("sL").textContent = (L ? L.spread : 0) + "%";
  $("gR").textContent = R ? R.gesture : "None"; $("sR").textContent = (R ? R.spread : 0) + "%";
  $("cBlink").textContent = E.counts.blink; $("cTouch").textContent = E.counts.touch;
  if (E.cap) $("baseBtn").textContent = "Baseline " + E.cap.n + "/" + E.cap.secs + "s";
  drawRadar();
}
function drawRadar(){
  const c = $("radar"), g = c.getContext("2d"), dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w*dpr)){ c.width = Math.round(w*dpr); c.height = Math.round(h*dpr); }
  g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,w,h);
  const cx = w/2, cy = h-14, R = h-30, baseR = R*0.55;
  g.lineWidth = 1;
  for (const k of [0.3,0.55,0.8,1]){ g.strokeStyle = k === 0.55 ? "rgba(245,166,35,.8)" : "rgba(159,178,204,.22)"; g.beginPath(); g.arc(cx,cy,R*k,Math.PI*1.2,Math.PI*1.8); g.stroke(); }
  g.strokeStyle = "rgba(159,178,204,.22)";
  for (const a of [-0.6,0,0.6]){ g.beginPath(); g.moveTo(cx,cy); g.lineTo(cx+Math.sin(a)*R, cy-Math.cos(a)*R); g.stroke(); }
  g.fillStyle = "#9FB2CC"; g.font = "11px system-ui,sans-serif"; g.textAlign = "center"; g.fillText("CAMERA", cx, h-2); g.fillRect(cx-5, cy-3, 10, 6);
  const mirror = facing === "user" && !SELFTEST;
  const pt = t => { const x = mirror ? 1-t.x : t.x, ang = (x-0.5)*1.2, r = clamp(baseR/t.r, R*0.18, R); return [cx+Math.sin(ang)*r, cy-Math.cos(ang)*r]; };
  const n = E.trail.length;
  E.trail.forEach((t,i) => { const [x,y] = pt(t); g.fillStyle = "rgba(255,90,90,"+(0.05+0.45*i/n)+")"; g.fillRect(x-2,y-2,4,4); });
  if (n && E.live.body){ const [x,y] = pt(E.trail[n-1]); g.strokeStyle = g.fillStyle = "#FF5A5A"; g.lineWidth = 2; g.beginPath(); g.arc(x,y,7,0,6.283); g.stroke(); g.beginPath(); g.arc(x,y,3,0,6.283); g.fill(); }
}

/* ---------- camera to engine ---------- */
function adapt(hr, fr, now){
  const W = overlay.width, H = overlay.height, px = p => ({ x:p.x*W, y:p.y*H });
  const sides = hr.handednesses || hr.handedness || [], used = {};
  const hands = (hr.landmarks || []).slice(0,2).map((lm,i) => {
    const raw = sides[i]?.[0]?.categoryName;
    let side = raw === "Left" ? "Right" : "Left";            // raw camera feed is not mirrored
    if (used[side]) side = side === "Left" ? "Right" : "Left";
    used[side] = 1; return { side, p:lm.map(px) };
  });
  let face = null; facePts = null;
  if (fr && fr.faceBlendshapes && fr.faceBlendshapes[0]){
    const b = {}; for (const c of fr.faceBlendshapes[0].categories) b[c.categoryName] = c.score;
    const m = fr.facialTransformationMatrixes?.[0]?.data;
    face = { b, yaw:m ? Math.atan2(m[8], m[10])*57.2958 : 0, pitch:m ? Math.atan2(-m[9], Math.hypot(m[8], m[10]))*57.2958 : 0 };
    facePts = fr.faceLandmarks?.[0] || null;
  }
  let body = null; const P = lastPose;
  if (P && (P[11].visibility ?? 1) > 0.5 && (P[12].visibility ?? 1) > 0.5)
    body = { W, sl:px(P[11]), sr:px(P[12]), el:px(P[7]), er:px(P[8]), nose:px(P[0]) };
  return { hands, face, body };
}
let lastHands = { landmarks:[] };
function loop(){
  if (!running) return;
  if (SELFTEST){
    for (let i = 0; i < SPEED; i++){ simT += 1000/30; lastInp = simFrame(simT); E.frame(lastInp, simT); }
    drawStage();
  } else if (video.readyState >= 2 && video.currentTime !== lastVT){
    lastVT = video.currentTime; const now = recorded ? video.currentTime*1000 : performance.now();
    if (overlay.width !== video.videoWidth){ overlay.width = video.videoWidth; overlay.height = video.videoHeight; }
    if (!lite || frameN % 2 === 0) lastHands = handLm.detectForVideo(video, now);
    const fr = faceLm.detectForVideo(video, now);
    if (frameN % 3 === 0) lastPose = poseLm.detectForVideo(video, now).landmarks?.[0] || null;
    lastInp = adapt(lastHands, fr, now); E.frame(lastInp, now); drawStage(); frameN++;
  }
  raf=requestAnimationFrame(()=>{try{loop()}catch{E.log('Tracking interrupted');stop()}});
}

/* ---------- assets: self-hosted first, CDN fallback ---------- */
async function loadModels(){

  $('gateErr').textContent='Loading local tracking models…';
  const lib=await import('/mr-assets/vision_bundle.mjs');
  const fs=await lib.FilesetResolver.forVisionTasks('/mr-assets/wasm');
  async function make(Cls,file,extra){
    const baseOptions={modelAssetPath:'/mr-assets/models/'+file+'.task'};
    return Cls.createFromOptions(fs,{baseOptions,runningMode:'VIDEO',...extra});
  }
  handLm=await make(lib.HandLandmarker,'hand_landmarker',{numHands:2});
  faceLm=await make(lib.FaceLandmarker,'face_landmarker',{numFaces:1,outputFaceBlendshapes:true,outputFacialTransformationMatrixes:true});
  poseLm=await make(lib.PoseLandmarker,'pose_landmarker_lite',{numPoses:1});
  $('bAssets').lastElementChild.textContent='self-hosted';
}
async function openCamera(){
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({ audio:false, video:{ facingMode:facing, width:{ideal:1280}, height:{ideal:720}, frameRate:{ideal:30} } });
  video.srcObject = stream; await video.play();
  $("stage").classList.toggle("mirror", facing === "user");
  $("stage").style.aspectRatio = video.videoWidth + "/" + video.videoHeight;
}

/* ---------- session control ---------- */
function setLive(on){
  running = on;
  $("splash").hidden = on; $("hud").hidden = $("stateBar").hidden = !on;
  for (const b of document.querySelectorAll(".markers button, #mTxt, #baseBtn, #stopBtn")) b.disabled = !on;
  $("flip").disabled = !on || SELFTEST || recorded;
  if (!on){ $("bQual").lastElementChild.textContent = "off"; $("bFps").lastElementChild.textContent = "0"; }
}
async function start(){
  if(running || !$('sConsent').checked)return;
  SELFTEST=$('mode').value==='training';
  recorded=$('mode').value==='clip';
  seconds=+$('window').value;
  facing=recorded?'environment':'user';
  const file=$('clip').files[0];
  if(recorded&&!file){$('gateErr').textContent='Choose a practice video first.';return}
  for(const id of ['mode','window','clip','sConsent','openBtn']) $(id).disabled=true;
  $('banner').hidden=true;
  lastVT=-1;

  $("startBtn").disabled = true; $("gateErr").textContent = "";
  try {
    if (SELFTEST){ overlay.width = 1280; overlay.height = 720; $("stage").classList.remove("mirror"); $("bAssets").lastElementChild.textContent = "self test";
      $("banner").hidden = false; $("banner").textContent = "SELF TEST: SYNTHETIC DATA, NO CAMERA"; }
    else { await loadModels(); $("gateErr").textContent = "Starting camera..."; if(recorded){
     sourceURL=URL.createObjectURL(file);
     video.src=sourceURL;
     await video.play();
     $("stage").classList.remove("mirror");
     $("stage").style.aspectRatio=video.videoWidth+"/"+video.videoHeight;
   } else await openCamera(); }
  } catch (e){
    release(); $("gateErr").textContent = e && e.name === "NotAllowedError" ? "Camera blocked. Allow it in the browser and try again." : "Could not start: " + String(e && e.message || e).slice(0,160);
    $("startBtn").disabled = !$("sConsent").checked; return;
  }
  $("gateErr").textContent = "";
  meta = { ref:$("sRef").value.trim(), operator:$("sOp").value.trim(), consentConfirmed:true, startedAt:new Date().toISOString(), tool:"BIL Movement Intelligence Lab",mode:$("mode").selectedOptions[0].textContent,seconds };
  $('reopen').hidden=true;viewing = null; simT = 0; frameN = 0; lite = false; slowSecs = 0; lastPose = null;
  E.reset(SELFTEST || recorded ? 0 : performance.now());
  $("log").replaceChildren(el("li",{}, el("time",{textContent:"--:--"}), el("span",{textContent:"Nothing logged yet."})));
  $("baseBtn").textContent = "Set baseline ("+seconds+"s)"; delete $("baseBtn").dataset.busy;
  setLive(true);
  E.log("Session started", meta.ref || "no reference");
  $("pause").hidden=!recorded;
  $("baseBtn").click();
  try{loop()}catch{E.log("Tracking interrupted");stop()}
}

function release(){
  cancelAnimationFrame(raf);
  stream?.getTracks().forEach(track=>track.stop());
  stream=null;
  video.pause();video.srcObject=null;video.removeAttribute('src');video.load();
  if(sourceURL) URL.revokeObjectURL(sourceURL);
  sourceURL=null;
  for(const lm of [handLm,faceLm,poseLm]) lm?.close();
  handLm=faceLm=poseLm=null;
  ctx.clearRect(0,0,overlay.width,overlay.height);
  for(const id of ['mode','window','clip','sConsent','openBtn']) $(id).disabled=false;
  $('pause').hidden=true;$('pause').textContent='Pause video';
  $('banner').hidden=true;
}
function stop(){
  if(!running)return;
  E.log('Session ended');
  setLive(false);release();
  $('sConsent').checked=false;
  $('clip').value=$('mTxt').value='';
  $('startBtn').disabled=true;
  showSummary(buildSession());
  $('sRef').value=$('sOp').value='';
}
function buildSession(){
  return { format:"bil-session", v:2, meta:{...meta, endedAt:new Date().toISOString()}, summary:E.summary(),
           channels:CH.map(c => c.id), events:E.events, ticks:E.ticks.map(k => [k.t, k.state, k.q, k.v, k.z]) };
}

/* ---------- summary, export, encryption ---------- */
async function sha256(str){ const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2,"0")).join(""); }
async function showSummary(s){
  viewing = s; const sm = s.summary, body = $("sumBody"); body.replaceChildren();
  $("sumTitle").textContent = "Session summary" + (s.meta.ref ? ": " + s.meta.ref : "");
  const st = sm.states || {};
  const kv = el("div",{className:"kv"});
  const add = (k,v,cls) => kv.append(el("span",{textContent:k}), el("b",{textContent:v, className:cls||""}));
  add("Started", s.meta.startedAt.replace("T"," ").slice(0,19) + " UTC"); add("Operator", s.meta.operator || "not given");
  add("Length", mmss(sm.durationMs)); add("Consent confirmed", s.meta.consentConfirmed ? "Yes" : "No");
  add("Time by state", ["green","amber","red","blue"].map(k => k[0].toUpperCase()+k.slice(1)+" "+mmss((st[k]||0)*1000)).join("  ·  "));
  add("Blinks / self-touches", sm.counts.blink + " / " + sm.counts.touch); add("Events logged", String(s.events.length));
  add("Log fingerprint (SHA-256)", await sha256(JSON.stringify(s.events)), "mono");
  const tb = el("tbody");
  for (const c of sm.channels) tb.append(el("tr",{}, el("td",{textContent:c.name+" ("+c.unit+")"}), el("td",{className:"n",textContent:c.base ?? ".."}),
    el("td",{className:"n",textContent:c.mean ?? ".."}), el("td",{className:"n",textContent:c.peakZ == null ? ".." : (c.peakZ > 0 ? "+" : "") + c.peakZ}), el("td",{className:"n",textContent:c.secsChanged+"s"})));
  body.append(kv, el("table",{}, el("thead",{}, el("tr",{}, el("th",{textContent:"Channel"}), el("th",{className:"n",textContent:"Baseline"}), el("th",{className:"n",textContent:"Session"}), el("th",{className:"n",textContent:"Peak z"}), el("th",{className:"n",textContent:"Time changed"}))), tb));
  review(s); if (!$("sumDlg").open) $("sumDlg").showModal();
}
function download(name, text, type){ const a = el("a",{href:URL.createObjectURL(new Blob([text],{type})), download:name}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }
const fileStem = s => "movement-read-" + (s.meta.ref || "session").replace(/[^A-Za-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,40);
const b64 = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i+0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function deriveKey(pass, salt, iter){
  const km = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name:"PBKDF2", salt, iterations:iter, hash:"SHA-256" }, km, { name:"AES-GCM", length:256 }, false, ["encrypt","decrypt"]);
}
async function encryptSession(obj, pass){
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), iter = 600000;
  const ct = await crypto.subtle.encrypt({ name:"AES-GCM", iv }, await deriveKey(pass, salt, iter), new TextEncoder().encode(JSON.stringify(obj)));
  return { format:"bil-session-enc", v:1, kdf:"PBKDF2-SHA256", iter, cipher:"AES-256-GCM", salt:b64(salt), iv:b64(iv), ct:b64(new Uint8Array(ct)) };
}
async function decryptSession(env, pass){
  const pt = await crypto.subtle.decrypt({ name:"AES-GCM", iv:unb64(env.iv) }, await deriveKey(pass, unb64(env.salt), env.iter), unb64(env.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}
function askPass(title, hint, minLen){
  return new Promise(res => {
    const d = $("passDlg"); $("passTitle").textContent = title; $("passHint").textContent = hint; $("passIn").value = ""; $("passErr").textContent = "";
    const done = v => { $("passOk").onclick = $("passCancel").onclick = d.oncancel = null; $("passIn").value = ""; d.close(); res(v); };
    $("passOk").onclick = () => { const v = $("passIn").value; if (v.length < minLen){ $("passErr").textContent = "Use at least " + minLen + " characters."; return; } done(v); };
    $("passCancel").onclick = () => done(null); d.oncancel = () => done(null);
    $("passIn").onkeydown = e => { if (e.key === "Enter") $("passOk").click(); };
    d.showModal(); $("passIn").focus();
  });
}
$("encBtn").onclick = async () => {
  if (!viewing) return;
  const pass = await askPass("Set a passphrase", "At least 12 characters. It is not stored and cannot be recovered.", 12); if (!pass) return;
  download(fileStem(viewing) + ".bilsession", JSON.stringify(await encryptSession(viewing, pass)), "application/json");
};
$("csvBtn").onclick = async () => {
  if (!viewing) return;
  const q = s => '"' + String(s).replace(/^[\s]*[=+@-]/,"' $&").replace(/"/g,'""') + '"';
  const lines = ["time,event,detail", ...viewing.events.map(e => [mmss(e.t), q(e.type), q(e.detail)].join(",")), "",
    "time,state,signal," + viewing.channels.map(c => c+"_value").join(",") + "," + viewing.channels.map(c => c+"_z").join(","),
    ...viewing.ticks.map(k => [mmss(k[0]), k[1], k[2], ...k[3].map(x => x ?? ""), ...k[4].map(x => x ?? "")].join(",")),
    "", "# log sha256," + await sha256(JSON.stringify(viewing.events))];
  download(fileStem(viewing) + ".csv", lines.join("\n"), "text/csv");
};
$("sumClose").onclick = () => $("sumDlg").close();
$("openBtn").onclick = () => $("fileIn").click();
$("fileIn").onchange = async ev => {
  const f = ev.target.files[0]; ev.target.value = ""; if (!f) return;
  try {
    const env = JSON.parse(await f.text());
    if (env.format !== "bil-session-enc" || env.iter!==600000) throw new Error("Not a Movement Read session file.");
    const pass = await askPass("Enter passphrase", "The passphrase used when this session was saved.", 1); if (!pass) return;
    let s; try { s = await decryptSession(env, pass); } catch { throw new Error("Wrong passphrase, or the file has been altered."); }
    $("gateErr").textContent = "";
    const ul = $("log"); ul.replaceChildren();
    for (const e of s.events) ul.prepend(el("li",{}, el("time",{textContent:mmss(e.t)}), el("span",{textContent:e.detail ? e.type+": "+e.detail : e.type})));
    drawHeat(s.ticks.map(k => ({ t:k[0], state:k[1], q:k[2], v:k[3], z:k[4] })), s.events);
    showSummary(s);
  } catch (e){ $("gateErr").textContent = e.message || String(e); }
};

/* ---------- controls ---------- */
$("sConsent").onchange = () => { $("startBtn").disabled = !$("sConsent").checked; };
$("startBtn").onclick = start;
$("stopBtn").onclick = stop;
$("baseBtn").onclick = () => { if (!running || E.cap) return; E.startBaseline(seconds); $("baseBtn").disabled = true; $("baseBtn").dataset.busy = "1"; };
$("flip").onclick = async () => {
  facing = facing === "user" ? "environment" : "user";
  try { await openCamera(); } catch { facing = "user"; try { await openCamera(); } catch {} }
  if(!running){release();return} if(!stream?.active){E.log("Camera unavailable");stop();return} E.base=null; E.cap=null; E.state="none"; E.startBaseline(seconds); E.trail = []; E.log("Camera flipped", facing === "user" ? "front" : "rear");
};
for (const b of document.querySelectorAll(".markers button")) b.onclick = () => running && E.marker(b.dataset.m);
$("mTxt").onkeydown = e => { if (e.key === "Enter" && running && e.target.value.trim()){ E.marker(e.target.value.trim()); e.target.value = ""; } };
document.addEventListener("visibilitychange", () => { if(document.hidden && running && !SELFTEST){ if(recorded){video.pause();$("pause").textContent="Resume video"}else stop(); } });
window.addEventListener("resize", () => { drawHeat(E.ticks, E.events); drawRadar(); });
drawHeat([], []); drawRadar();

const guides={
 training:'Watch the simulated hands. Mark the first change, then check your timing against the timeline. The sample changes around 00:45. No camera needed.',
 live:'Frame your face, hands and shoulders. Speak normally through the baseline, then practise asking one question. Switching tabs ends camera use.',
 clip:'Choose a single-person role-play longer than your baseline. Play starts muted. Pause to mark a question or topic change. Switching tabs pauses playback.'
};
$('mode').onchange=()=>{
  $('clip').hidden=$('mode').value!=='clip';
  $('guide').textContent=guides[$('mode').value];
  $('sConsent').checked=false;$('startBtn').disabled=true;
  $('window').disabled=$('mode').value==='training';
  if($('window').disabled)$('window').value='30';
};
$('mode').onchange();
$('pause').onclick=async()=>{
  if(video.paused)await video.play();else video.pause();
  $('pause').textContent=video.paused?'Resume video':'Pause video';
};
video.onended=()=>{if(recorded&&running)stop()};
video.onerror=()=>{if(recorded&&running){E.log('Video interrupted');stop()}};
addEventListener('pagehide',()=>{running=false;release()});

function review(s){
  $('reopen').hidden=false;
  const area=$('review');
  area.replaceChildren();
  const line=e=>mmss(e.t)+' · '+e.type+(e.detail?' — '+e.detail:'');
  const moments=el('select',{id:'moment'},...s.events.map((e,i)=>el('option',{value:i,textContent:line(e)})));
  moments.value=String(Math.max(0,s.events.findIndex(e=>e.type==='Marker'||e.type==='Change')));
  const codes=el('select',{id:'tag'});
  for(const tag of ['No BTE code','Lc · Lip compression','Ht · Head tilt','Ss · Single shrug','Ef · Eyebrow flash','Ft · Facial touching','Sq · Squint']){
    codes.append(el('option',{textContent:tag}));
  }
  const note=el('textarea',{maxLength:700,id:'observed',placeholder:'Describe only what you saw. Leave names out.'});
  const context=el('textarea',{maxLength:500,placeholder:'What happened just before? What else could explain it?'});
  const question=el('textarea',{maxLength:300,value:'What would you like to go over again?'});
  const btn=(title,onclick)=>el('button',{textContent:title,onclick,type:'button'});
  const draft=el('pre'),list=el('div'),msg=el('p',{role:'status'});
  const rows=s.reviewed??=[];
  const render=()=>{
    list.replaceChildren();
    rows.forEach((r,i)=>list.append(el('p',{textContent:r}),btn('Remove observation '+(i+1),()=>{rows.splice(i,1);render()})));
    const usable=s.events.some(e=>e.type==='Baseline set');
    draft.textContent=['BIL · Draft observation report',s.meta.mode||'Imported session',s.meta.startedAt+' · '+mmss(s.summary.durationMs),
      usable?'Baseline captured. Check the signal and channel coverage.':'No complete baseline. Review manual observations only.',
      'Multiple changes can follow one movement. Consider the camera angle and task. No conclusion about intent, emotion or honesty.',
      'Practitioner observations',...rows,rows.length?'':'None confirmed.',
      'Timeline · automated events and manual markers',...s.events.map(line)].join('\n');
  };
  const confirm=btn('Confirm observation',()=>{
    if(!note.value.trim()||!context.value.trim()||!question.value.trim()){msg.textContent='Add an observation, context and a question first.';return}
    rows.push([mmss(s.events[moments.value].t)+' · '+codes.value,note.value.trim(),'Context / alternative — '+context.value.trim(),'Ask — '+question.value.trim()].join('\n'));
    note.value=context.value='';codes.selectedIndex=0;msg.textContent='Added to the report.';render();
  });
  function send(target){
    if(!rows.length||!fiction.checked){msg.textContent='Confirm a fictional observation and tick the sharing box first.';return}
    const key=crypto.randomUUID();
    const channel=new BroadcastChannel('bil-review-'+key);
    const close=()=>channel.close();
    const timeout=setTimeout(close,60000);
    channel.onmessage=({data})=>{
      if(data==='ready')channel.postMessage(rows.join('\n\n').slice(0,29000));
      if(data==='received'){clearTimeout(timeout);close();msg.textContent='Opened in a new tab.'}
    };
    window.open(target+'?movement='+key+(target.includes('observation')?'#conversation-review':''),'_blank','noopener');
    msg.textContent='Keep this tab open while the review loads. If needed, allow pop-ups.';
  }
  const fiction=el('input',{type:'checkbox'});
  const label=(title,field)=>el('label',{},title,field);
  area.append(el('h3',{textContent:'Review a moment'}),label('Timeline',moments),label('BTE · choose only what you observed',codes),
    label('What changed?',note),label('Context and alternative explanation',context),label('Next question',question),confirm,msg,list,
    el('div',{},fiction,' I confirm these notes are fictional and contain no personal details. Only confirmed notes transfer.'),
    btn('Open in Behaviour Engine',()=>send('/profiler.html')),btn('Open in Conversation Review',()=>send('/observation.html')),
    el('details',{},el('summary',{textContent:'Preview draft report'}),draft),
    btn('Download draft · plain text',()=>download(fileStem(s)+'.txt',draft.textContent,'text/plain')));
  const comparison=el('div');
  const selectFile=el('input',{type:'file',accept:'.bilsession,application/json'});
  selectFile.onchange=async()=>{
    const file=selectFile.files[0];selectFile.value='';
    if(!file)return;
    comparison.replaceChildren();
    try{
      if(file.size>24000000)throw Error();
      const env=JSON.parse(await file.text());
      if(env.format!=='bil-session-enc'||env.iter!==600000)throw Error();
      const pass=await askPass('Compare saved exercise','Enter the other session’s passphrase.',1);
      if(!pass)return;
      const other=await decryptSession(env,pass);
      const table=el('table');
      function add(tag,...values){table.append(el('tr',{},...values.map(v=>el(tag,{textContent:v??'—'}))))}
      add('th','Session mean','This exercise','Saved exercise');
      for(const c of s.summary.channels)add('td',c.name+' ('+c.unit+')',c.mean,other.summary.channels.find(x=>x.id===c.id)?.mean);
      comparison.append(el('p',{textContent:'Saved exercise · '+other.meta.startedAt+' · '+mmss(other.summary.durationMs)+'. Compare similar tasks and framing. A different mean does not indicate improvement.'}),table);
    }catch{comparison.textContent='Check the session file and passphrase.'}
  };
  area.append(label('Compare with an encrypted session',selectFile),comparison);
  render();
}
$('reopen').onclick=()=>{if(viewing)$('sumDlg').showModal()};
