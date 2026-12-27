/* The map draws a path only when a review cites a numbered source note. */
(() => {
  'use strict';
  const mounted = new WeakMap();
  const TAU = Math.PI * 2;
  const symbols = {
    change: 'M2 12h4l3-8 5 16 3-8h5',
    priorities: 'M21 12a9 9 0 1 1-9-9M16 12a4 4 0 1 1-4-4M12 12l8-8M16 8V4l3-2v3h3l-2 3z',
    axes: 'M12 2l9 5v10l-9 5-9-5V7zM12 2v20M3 7l18 10M3 17l18-10M12 6l5 3v6l-5 3-5-3V9z',
    consistency: 'M4 8h13l-3-3m3 3-3 3M20 16H7l3-3m-3 3 3 3',
    language: 'M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-7l-5 4v-4a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3zM8 9h8M8 13h5',
    safety: 'M12 2c3 2 6 3 8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5c2 0 5-1 8-3zM8.5 11.5l2.5 2.5 5-5',
    alternatives: 'M12 21v-7a7 7 0 0 1 7-7h2m-4-4 4 4-4 4m-5 3a7 7 0 0 0-7-7H3m4-4L3 7l4 4',
    questions: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M9 9a3 3 0 1 1 5.5 1.65C14 11.5 12 12 12 14M12 17h.01'
  };
  const styles = `
    .bil-net{position:relative;isolation:isolate;width:100%;height:100%;min-height:320px;overflow:hidden;
      background:radial-gradient(ellipse at center,#0c2534 0%,#081726 45%,#07131f00 84%);
      color:#e5f5ff;container-type:inline-size}
    .bil-net canvas,.bil-net .bn-total,.bil-net .bn-agent span{position:absolute;pointer-events:none}
    .bil-net canvas{inset:0;width:100%;height:100%}
    .bil-net .bn-total{top:50%;left:50%;transform:translate(-50%,-50%);text-align:center;
      font-size:clamp(8px,1.65cqw,10px);letter-spacing:.14em;color:#a8cbde;font-weight:600;line-height:1.5}
    .bil-net .bn-total b{display:block;color:#edfcff;font-size:clamp(23px,5.3cqw,34px);letter-spacing:-.05em;line-height:1.11}
    .bil-net button.bn-btn{position:absolute;display:grid;place-items:center;box-sizing:border-box;
      min-height:0;min-width:0;max-width:none;padding:0;margin:0;border:0;box-shadow:none;appearance:none;
      font:inherit;cursor:pointer;transform:translate(-50%,-50%);border-radius:50%;background:none;
      color:var(--ink);touch-action:manipulation;outline-offset:3px;-webkit-tap-highlight-color:transparent}
    .bil-net button.bn-btn:focus-visible{outline:2px solid white;z-index:2}
    .bil-net button.bn-agent{width:clamp(40px,7.2cqw,48px);height:clamp(40px,7.2cqw,48px)}
    .bil-net .bn-agent svg{box-sizing:border-box;display:block;width:95%;height:95%;padding:20%;
      border-radius:50%;background:#0b1d2c;border:1px solid color-mix(in srgb,var(--ink) 68%,#0b1d2c);
      box-shadow:inset 0 0 14px color-mix(in srgb,var(--ink) 13%,transparent)}
    .bil-net .bn-agent span{left:50%;transform:translateX(-50%);font-size:clamp(11px,2.35cqw,14px);
      line-height:1.1;font-weight:600;letter-spacing:-.01em;white-space:nowrap;color:#d6e4ef;
      pointer-events:auto;text-shadow:0 1px 4px #030a10}
    .bil-net .bn-top span{bottom:calc(100% + 6px)}
    .bil-net .bn-bottom span{top:calc(100% + 6px)}
    .bil-net .bn-agent[aria-pressed=true] svg,.bil-net .bn-agent.bn-lit svg{border-color:var(--ink);
      color:#fff;background:color-mix(in srgb,var(--ink) 24%,#0a1d2f);
      box-shadow:0 0 18px color-mix(in srgb,var(--ink) 32%,transparent)}
    .bil-net .bn-agent[aria-pressed=true] svg{outline:1px solid var(--ink);outline-offset:4px}
    .bil-net .bn-agent[aria-pressed=true] span,.bil-net .bn-agent.bn-lit span{color:var(--ink)}
    .bil-net button.bn-note{height:clamp(29px,10cqw,32px);width:clamp(29px,10cqw,32px);color:#bed9e9}
    .bil-net .bn-note span{display:grid;place-items:center;border-radius:50%;box-sizing:border-box;
      height:clamp(23px,4.8cqw,28px);aspect-ratio:1;border:1px solid #48657a;background:#102738;
      font-size:clamp(11px,2.3cqw,12px);font-weight:650;line-height:1;font-variant-numeric:tabular-nums}
    .bil-net button.bn-note.bn-lit span{color:var(--ink);border-color:var(--ink);
      box-shadow:0 0 12px color-mix(in srgb,var(--ink) 33%,transparent);background:#0d2434}
    .bil-net button.bn-note.bn-current span{background:var(--ink);color:#08141f}
    @media (forced-colors:active){.bil-net button.bn-btn{border:1px solid ButtonText}
      .bil-net button.bn-agent[aria-pressed=true]{outline:2px solid Highlight}}
  `;

  function mount(container, options) {
    mounted.get(container)?.destroy();
    const {notes, onSelect, onNote} = options;
    const agents = options.agents.map((a, i) => ({
      ...a, colour: /^#[\da-f]{6}$/i.test(a.colour) ? a.colour : '#74e4ed',
      refs: [...new Set(a.refs)].filter(r => Number.isInteger(r) && r > 0 && r <= notes.length),
      angle: (i - 2.5) * TAU / 8
    }));
    const root = document.createElement('div');
    root.className = 'bil-net';
    root.setAttribute('role','group');
    root.setAttribute('aria-label','Evidence map. Choose a review or open a numbered source note.');
    const style = document.createElement('style');
    style.textContent = styles;
    const field = document.createElement('canvas');
    const motion = document.createElement('canvas');
    field.ariaHidden = motion.ariaHidden = 'true';
    const total = document.createElement('div');
    total.className = 'bn-total';
    const count = document.createElement('b');
    count.textContent = notes.length;
    total.append(count, notes.length === 1 ? 'NOTE' : 'NOTES');
    root.append(style, field, motion, total);
    container.replaceChildren(root);
    let chosen = options.selected, paused = !!options.paused, hovering, focused;
    let visible = true, disposed = false, frame = 0, last = 0, elapsed = 0;
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const ctx = field.getContext('2d'), fx = motion.getContext('2d');
    const pins = notes.map((note, index) => ({
      ref: index + 1, angle: -TAU/4 + index * TAU/notes.length, text: note
    }));
    let width, height, rx, ry, core, edges = [];

    function control(item, className, name, action) {
      const el = document.createElement('button');
      el.className = 'bn-btn ' + className;
      el.type = 'button';
      el.setAttribute('aria-label', name);
      el.title = name;
      el.addEventListener('click', action);
      el.addEventListener('pointerenter', ev => {
        if (ev.pointerType !== 'touch') { hovering = item; paint(); }
      });
      el.addEventListener('pointerleave', () => {
        if (hovering === item) { hovering = null; paint(); }
      });
      el.addEventListener('focus', () => {
        if (el.matches(':focus-visible')) { focused = item; paint(); }
      });
      el.addEventListener('blur', () => { focused = null; paint(); });
      root.append(el);
      item.el = el;
      return el;
    }

    for (const a of agents) {
      const summary = a.refs.length ? 'Notes ' + a.refs.join(', ') : 'No linked notes';
      const button = control(a, 'bn-agent ' + (Math.sin(a.angle)<0?'bn-top':'bn-bottom'),
        a.label + '. ' + summary, () => { select(a.id); onSelect?.(a.id); });
      button.style.setProperty('--ink', a.colour);
      const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
      icon.setAttribute('viewBox','0 0 24 24');
      icon.setAttribute('aria-hidden','true');
      const path = document.createElementNS(icon.namespaceURI,'path');
      const key = a.label.toLowerCase().replace(/[^a-z]/g,'');
      path.setAttribute('d',symbols[a.id] || symbols[key] || symbols.change);
      path.setAttribute('fill','none');
      path.setAttribute('stroke','currentColor');
      path.setAttribute('stroke-width','1.7');
      path.setAttribute('stroke-linecap','round');
      path.setAttribute('stroke-linejoin','round');
      icon.append(path);
      const label = document.createElement('span');
      label.textContent = a.label;
      button.append(icon,label);
    }
    for (const p of pins) {
      const button = control(p,'bn-note','Note ' + p.ref + '. ' + p.text, () => onNote?.(p.ref));
      const label = document.createElement('span');
      label.textContent = p.ref;
      button.append(label);
    }

    function position(item, x, y) {
      item.x = x; item.y = y;
      item.el.style.left = width/2 + x + 'px';
      item.el.style.top = height/2 + y + 'px';
    }

    // Bundle each citation along an elliptical arc so nearby text and the hub stay clear.
    function route(agent, pin, outerX, outerY) {
      const delta = Math.atan2(Math.sin(pin.angle-agent.angle),Math.cos(pin.angle-agent.angle));
      const points = [];
      const paths = [0,-1,1].map(offset => {
        const path = new Path2D();
        for (let step=0; step<=80; step++) {
          const t = step/80, wave = Math.sin(Math.PI*t);
          const radius = (1-t)*(1-.16*wave) + offset*.068*wave;
          const angle = agent.angle + delta*t*t*(3-2*t) + wave*(offset*.04 + .06);
          const x = (rx + (outerX-rx)*radius)*Math.cos(angle);
          const y = (ry + (outerY-ry)*radius)*Math.sin(angle);
          path.lineTo(x,y);
          if (offset === 0) points.push({x,y});
        }
        return path;
      });
      return {agent,pin,paths,points,phase:(pin.ref*.62+agent.angle+TAU*2)%1};
    }

    function layout() {
      width = root.clientWidth; height = root.clientHeight;
      if (!width || !height || disposed) return;
      const scale = Math.min(devicePixelRatio || 1, 2);
      for (const c of [ctx, fx]) {
        c.canvas.width = Math.round(width*scale);
        c.canvas.height = Math.round(height*scale);
        c.setTransform(scale,0,0,scale,width*scale/2,height*scale/2);
      }
      const side = Math.min(68,Math.max(44,width*.12));
      const top = Math.min(64,Math.max(53,height*.145));
      const outerX = (width/2-side)/Math.cos(TAU/16), outerY = (height/2-top)/Math.cos(TAU/16);
      rx = Math.max(59,Math.min(outerX*.50,height*.31));
      ry = Math.max(60,Math.min(outerY*.58,width*.225));
      core = Math.min(51,Math.min(rx,ry)-24);
      pins.forEach(p => position(p,rx*Math.cos(p.angle),ry*Math.sin(p.angle)));
      agents.forEach(a => position(a,outerX*Math.cos(a.angle),outerY*Math.sin(a.angle)));
      edges = agents.flatMap(a => a.refs.map(n => route(a,pins[n-1],outerX,outerY)));
      paint();
    }

    function ring(x,y,w,h,colour,alpha,dash=[]) {
      ctx.beginPath(); ctx.ellipse(x,y,w,h,0,0,TAU);
      ctx.lineWidth = 1; ctx.strokeStyle = colour; ctx.globalAlpha = alpha;
      ctx.setLineDash(dash); ctx.stroke(); ctx.setLineDash([]);
    }

    function halo(x,y,radius,colour,strength) {
      const gradient = ctx.createRadialGradient(x,y,0,x,y,radius);
      gradient.addColorStop(0,colour);
      gradient.addColorStop(1,colour+'00');
      ctx.fillStyle = gradient; ctx.globalAlpha = strength;
      ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
    }

    function backdrop(accent) {
      ctx.clearRect(-width/2,-height/2,width,height);
      ctx.fillStyle = '#79bedc'; ctx.globalAlpha = .19;
      for (let x=0;x<width;x+=19) for(let y=0;y<height;y+=19) {
        ctx.fillRect(x-width/2,y-height/2,1,1);
      }
      ring(0,0,rx,ry,'#7ec9ef',.27);
      ring(0,0,rx+7,ry+7,'#83c5f5',.23,[2,6]);
      ring(0,0,rx-8,ry-8,'#83c5f5',.17,[1,4]);
      halo(0,0,core*1.8,accent,.18);
      ring(0,0,core,core,accent,.46);
      ring(0,0,core-4,core-4,accent,.22);
      for(let i=0;i<60;i++) {
        const theta = i*TAU/60;
        const x = Math.cos(theta), y = Math.sin(theta);
        const major = i%5===0;
        ctx.strokeStyle = accent; ctx.globalAlpha = major ? .75 : .3;
        ctx.beginPath(); ctx.moveTo(x*(core+3),y*(core+3));
        ctx.lineTo(x*(core+(major?8:5)),y*(core+(major?8:5)));
        ctx.stroke();
      }
    }

    function paint() {
      if (disposed || !width || !height) return;
      const active = hovering || focused || agents.find(a => a.id === chosen);
      const accent = active?.colour || '#70e0e9';
      backdrop(accent);
      for (const a of agents) {
        const lit = a === active || a.refs.includes(active?.ref);
        a.el.setAttribute('aria-pressed',String(a.id === chosen));
        a.el.classList.toggle('bn-lit',lit);
        halo(a.x,a.y,lit ? 60 : 45,a.colour,lit ? .3 : .15);
        const r = Math.max(20,Math.min(24,width*.036)) + 7;
        ring(a.x,a.y,r,r,a.colour,lit ? .45 : .25,[1,4]);
      }
      for (const p of pins) {
        p.el.style.setProperty('--ink',accent);
        p.el.classList.toggle('bn-lit',active===p || !!active?.refs?.includes(p.ref));
        p.el.classList.toggle('bn-current',active===p);
      }
      for (const edge of edges) edge.lit = edge.agent === active || edge.pin === active;
      for (const lit of [false,true]) {
        for (const edge of edges) {
          if(edge.lit !== lit) continue;
          const [line,above,below] = edge.paths;
          ctx.strokeStyle = edge.agent.colour;
          ctx.globalAlpha = lit ? .105 : .03;
          ctx.lineWidth = lit?7:4; ctx.stroke(line);
          ctx.globalAlpha = lit ? .51 : .20;
          ctx.lineWidth = .75; ctx.stroke(above); ctx.stroke(below);
          ctx.globalAlpha = lit ? .97 : .56;
          ctx.lineWidth = lit?1.65:1; ctx.stroke(line);
        }
      }
      lights();
    }

    function lights() {
      fx.clearRect(-width/2,-height/2,width,height);
      for (const {agent,lit,points,phase} of edges) {
        const t = 1-(elapsed/5300+phase)%1;
        const n = t*80, i = Math.min(79,Math.floor(n)), f = n-i;
        const a = points[i], b = points[i+1];
        const x = a.x + f*(b.x-a.x), y = a.y + f*(b.y-a.y);
        fx.fillStyle = agent.colour;
        fx.globalAlpha = lit ? .28 : .13;
        fx.beginPath(); fx.arc(x,y,lit?5:3,0,TAU); fx.fill();
        fx.globalAlpha = lit?1:.83;
        if(lit) fx.fillStyle = '#ffffff';
        fx.beginPath(); fx.arc(x,y,lit?2:1.2,0,TAU); fx.fill();
      }
    }

    function tick(now) {
      if (now-last >= 40) {
        elapsed += last ? Math.min(now-last,100) : 0;
        last = now;
        lights();
      }
      frame = requestAnimationFrame(tick);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      last = 0;
      if (!disposed && visible && !paused && !preference.matches) frame = requestAnimationFrame(tick);
    }
    const resize = new ResizeObserver(layout);
    const visibility = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      schedule();
    });
    function select(id) { chosen = id; paint(); }
    function pause(value) { paused = !!value; schedule(); }
    function destroy() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      preference.removeEventListener('change', schedule);
      visibility.disconnect(); resize.disconnect();
      mounted.delete(container);
      root.remove();
    }
    preference.addEventListener('change', schedule);
    resize.observe(root); visibility.observe(root);
    layout(); schedule();
    const api = {select,pause,destroy};
    mounted.set(container,api);
    return api;
  }
  window.BILEvidenceNetwork = {mount};
})();
