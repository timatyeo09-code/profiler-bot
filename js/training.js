'use strict';
(async()=>{
const $=q=>document.querySelector(q),main=$('main'), offline=location.protocol==='file:';
let db;
if(offline){
 $('header a').href='https://profiler-bot.vercel.app/';
 try{db=localStorage;db.getItem('bil.training.v1')}catch{}
}else{
 try{
 const auth=await window.BILAuth.init();
 if(!window.BILAuth.state.profile?.id||auth.accountUnavailable)throw Error();
 db=await window.BILAuth.workspace()
 }catch{main.innerHTML='<p>Active Suite membership required.</p><a href="/login.html?next=%2Ftraining.html">Sign in to practise</a>';return}
}
const key='bil.training.v1',links=['https://www.skool.com/activesupport/classroom/09cce11a?md=3b923860826b4178ab3c03cbc45ad885','https://www.skool.com/behaviouralintelligencelab/classroom','https://www.skool.com/ai-profiling/classroom/c1422877?md=4d20cb5badb146e1ba46bacb15a3cbeb'];
let log={},track=1;
try{({log={},track=1}=JSON.parse(db.getItem(key)||'{}'))}catch{$('#notice').textContent='Storage unavailable. Results will last for this visit only.'}
$('#storage').textContent=offline?'Offline preview · Local scores only · AI requires the Suite':'Scores on this browser · Scoped to your Suite account';
if(!Number.isInteger(track)||track<0||track>2)track=1
if(!log||typeof log!=='object'||Array.isArray(log))log={}
for(const [k,r] of Object.entries(log)){
 if(!r||!Number.isInteger(r.day)||!Number.isInteger(r.id)||r.id<0||r.id>=100||
 !Array.isArray(r.bits)||r.bits.length!==3||!r.bits.every(x=>x===0||x===1)||
 r.score!==r.bits.reduce((a,b)=>a+b,0)||k!==String(r.daily?r.day:r.day+'-'+r.id))delete log[k]
}
function save(){try{db.setItem(key,JSON.stringify({log,track}))}catch{$('#notice').textContent='Changes could not be saved. Keep this tab open.'}}
const tracks=['60 Second Reset','Behavioural Intelligence Lab','AI Profiling Lab'];
const rows=`Sam|The handover|I can run the briefing.|Friday morning|a written summary|the client call|the rota|asking Jo to cover
Leah|A new client|I’d like to get started.|a March start|the deposit|weekly calls|the contract|sharing a draft
Tom|One more round|I’m ready for the next session.|training tonight|a different trainer|sparring|the early start|bringing a partner
Noor|Project review|The design looks good.|a public launch|the new colours|another review|the budget|showing the prototype
Kit|The interview|I’d love to join your team.|weekend shifts|the travel|the trial day|salary|meeting the team
Ella|Dinner plans|I’d like to cook tonight.|eating at six|the shopping list|inviting friends|the menu|trying a new recipe
Finn|The late delivery|I can sort the order.|a partial refund|a replacement|the delivery slot|the return label|calling the supplier
Asha|First presentation|I have some ideas to share.|opening the meeting|the slide deck|taking questions|the recording|presenting in pairs
Ben|A change of plan|That route usually works.|a later train|the extra stop|driving instead|the fare|meeting halfway
Rae|A team decision|I’ve read the proposal.|a vote today|the deadline|the staffing plan|the cost|asking the wider team
Lee|Coaching goals|I want a fresh challenge.|a weekly target|the journal|a group session|the time commitment|starting small
Mia|The workshop|I’ll help with the event.|the introduction|the venue|a bigger audience|the equipment|a rehearsal
Dev|The renewal|I like working with you.|another year|the new price|monthly reports|the notice period|a shorter agreement
Alex|The shared flat|I’m happy to do my share.|Sunday cleaning|the bills|having guests|the kitchen|making a rota
Zoe|The school fair|I can volunteer.|the first shift|handling cash|the busy stall|closing time|working with a friend
Jay|Practice feedback|I’d like to hear your thoughts.|feedback today|the written notes|a video review|the group discussion|choosing one change
Chris|The team trip|I’d like to come along.|staying overnight|the room share|travelling together|the itinerary|joining for lunch
Tess|The new system|I’ve tried the software.|switching tomorrow|the training guide|the demo|the login process|testing it in pairs
Drew|A quiet weekend|I’d love to see everyone.|a big gathering|the location|Saturday afternoon|the journey home|a shorter visit
Robin|A fresh start|I’m looking for a new role.|a second interview|the commute|the induction|the start date|a call with the manager`.split('\n').map(r=>r.split('|'));
const patterns=[
 ['Timing','pauses before replying','a pause','speaks over the question','They need time to think','They might be checking their availability or considering how to reply.','What would you like to consider about','Let me think.'],
 ['Attention','looks down at the notes','a glance at the notes','closes the notebook','They disagree with the proposal','They could be finding a detail or recalling an earlier point.','What stands out to you about','Can we go over that?'],
 ['Wording','changes from “I” to “we”','a change of pronoun','names another person','Someone else makes every decision','They might be including colleagues or simply using a familiar expression.','Who, if anyone, would you involve in a discussion about','We could look at that.'],
 ['Specificity','asks for a precise detail','a request for detail','rejects the suggestion','They distrust the speaker','They may be clarifying scope or working out a practical next step.','What would be useful to know about','What exactly would that involve?'],
 ['Choice','offers a condition','a conditional reply','agrees without qualification','They are trying to avoid responsibility','They may want flexibility or a chance to try the idea first.','What would make it easier to decide about','If we can try it first, perhaps.']
];
const cases=Array.from({length:100},(_,id)=>{
 const n=id%20,k=(Math.floor(id/20)+n)%5,[name,title,first,...topics]=rows[n],topic=topics[k],pat=patterns[k];
 return {id,name,title,first,topic,pat,k,ask:'How do you feel about '+topic+'?',last:pat[7],q:pat[6]+' '+topic+'?'}
});
const dateFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
function date(){const [d,m,y]=dateFmt.format(new Date()).split('/');return Date.UTC(+y,m-1,+d)/86400000}
const day=date(),idx=d=>((d%100)+100)%100,mon=day-(day+3)%7,stamp=d=>new Date(d*86400000).toISOString().slice(0,10);
const results=()=>Object.values(log),done=id=>results().some(x=>x.id===id),today=()=>cases[idx(day)],number=i=>String(i+1).padStart(3,'0');
let timer,recorder,stream,blobUrl,page,chosen=[],current,filter='All',pending,epoch=0;
function stop(){clearInterval(timer);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(x=>x.stop());if(blobUrl)URL.revokeObjectURL(blobUrl);pending?.abort();epoch++}
const btn=(label,action,css='')=>'<button class="'+css+'" data-go="'+action+'">'+label+'</button>';
function shell(name,html){
 stop();page=name;
 $('nav').innerHTML=Object.keys(pages).map(x=>btn(x,x,x===name?'on':'')).join('');
 main.innerHTML=html;main.focus({preventScroll:true});window.scrollTo(0,0)
}
function summary(){
 let dates=new Set(results().map(x=>x.day)),streak=0,d=dates.has(day)?day:day-1;
 while(dates.has(d--))streak++;
 const n=new Set(results().map(x=>x.id)).size;
 return '<div class="stats">'+[[n+'/100','Cases tried'],[streak,'Day streak'],[results().filter(x=>x.day>=mon).length,'This week']].map(([v,l])=>'<div class="stat"><b>'+v+'</b>'+l+'</div>').join('')+'</div>'
}
const paths=['Notice your own urge to jump in. Take a comfortable breath before you choose a reply.','Watch for a change. Separate what happened from what you think it means.','Choose your own opening question, then compare it with an AI alternative.'];
function home(){
 let c=today();shell('Today',`<div class="grid"><section><span class="tag">Daily challenge · ${stamp(day)} · UK</span><h1>${c.title}</h1><p>${paths[track]}</p>
 <div class="panel dark"><span class="tag">Fictional scene / ${number(c.id)}</span><h2>“${c.first}”</h2><p>${c.name} is about to hear a follow-up question. What changes next?</p><div class="row">${btn(log[day]?'Replay today’s case':'Play today’s case →','case:'+c.id,'lime')}${btn('Take a minute','Reset')}</div></div>
 ${summary()}${btn('View my progress','Progress')}</section>
 <aside class="panel"><span class="tag">Your community</span><select style="width:100%" aria-label="Community" id="track">${tracks.map((x,i)=>'<option value="'+i+'" '+(i===track?'selected':'')+'>'+x+'</option>').join('')}</select><div class="gap">${classLink()}</div><hr><h2>Weekly challenge</h2><p>Seven scenes. Three points a day. Compare first attempts with your group.</p>${btn('See my scorecard','Weekly')}<p class="quiet gap">Fictional practice only. A cue cannot establish feelings, intent or honesty.</p></aside></div>`);
 $('#track').onchange=e=>{track=+e.target.value;save();home()}
}
function classLink(){return '<a target="_blank" rel="noopener" href="'+links[track]+'">Open '+tracks[track]+' in Skool ↗</a>'}
function library(){
 shell('Cases','<span class="tag">100 fictional scenes</span><h1>Practice library</h1><p>Explore 20 conversations, each with five different follow-ups.</p><div class="row" id="filters"></div><div class="cards"></div>');
 function draw(){
 $('#filters').innerHTML=['All','Untried',...patterns.map(p=>p[0])].map(x=>btn(x,'filter:'+x,x===filter?'on':'')).join('');
 $('.cards').innerHTML=cases.filter(c=>filter==='All'||filter===c.pat[0]||filter==='Untried'&&!done(c.id)).map(c=>btn('<small>'+number(c.id)+' · '+c.pat[0]+(done(c.id)?' ✓':'')+'</small>'+c.title+'<br><span class="quiet">'+c.topic+'</span>','case:'+c.id)).join('')||'All 100 cases attempted.'
 }
 draw()
}
function film(id){
 current=cases[id];chosen=[];const c=current;
 shell('Cases',`<section class="narrow"><span class="tag">Case ${number(id)} · Fictional animation</span><h1>${c.title}</h1><p>${paths[track]}</p><canvas width="960" height="540" aria-label="Silent animated case. A text version is below."></canvas><div id="movie"></div><div class="row">${btn('Replay','case:'+id)}${btn('Answer questions →','question','primary')}</div>
 <details><summary>Read the scene instead</summary>${transcript(c)}</details><p class="quiet">Silent · 12 seconds · You can replay before answering.</p></section>`);
 const canvas=$('canvas'),ctx=canvas.getContext('2d'),start=performance.now(),version=epoch;
 if(window.MediaRecorder&&canvas.captureStream&&MediaRecorder.isTypeSupported('video/webm')){
 try{
 stream=canvas.captureStream(24);const rec=recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),parts=[];
 rec.ondataavailable=e=>parts.push(e.data);
 rec.onstop=()=>{if(version!==epoch||!parts.length)return;blobUrl=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));$('#movie').innerHTML='<a download="BIL-case-'+number(id)+'.webm" href="'+blobUrl+'">Save silent practice clip ↓</a>'};rec.start()
 }catch{}
 }
 function draw(){
 const t=Math.min(12,(performance.now()-start)/1000),x=ctx;
 const cue=Math.min(1,Math.max(0,(t-6.5)*2)),speaking=t<3||t>8.7;
 const bg=x.createLinearGradient(0,0,960,540);bg.addColorStop(0,'#08282f');bg.addColorStop(1,'#165654');x.fillStyle=bg;x.fillRect(0,0,960,540);
 function oval(a,b,w,h,color){x.fillStyle=color;x.beginPath();x.ellipse(a,b,w,h,0,0,Math.PI*2);x.fill()}
 function label(s,a,b,size,col='#f9f5df'){x.font='bold '+size+'px system-ui';x.fillStyle=col;x.fillText(s,a,b)}
 const skin=['#f1b391','#a36651','#da9571','#975e42'][id%4],lean=4*Math.sin(t*1.7),down=c.k===1?cue*16:0;
 oval(764,278,171,177,'#276764');oval(758,478+lean,140,137,['#659d9c','#d98c60','#aa99c4'][id%3]);
 x.fillStyle=skin;x.fillRect(728,279,60,90);oval(758,358,30,22,skin);
 x.save();x.translate(758+lean,240+down);oval(0,-32,89,111,'#162c33');oval(0,0,82,100,skin);
 oval(-10,-80,75,30,'#162c33');oval(62,-56,21,46,'#162c33');
 for(let u of [-35,28]){oval(u,-7,14,8,'#fff7e3');oval(u-5,-7+down*.3,6,6,'#163339');oval(u,-28,17,3,'#422f2d')}
 oval(-7,46,19,speaking?4+5*Math.abs(Math.sin(12*t)):2,'#673931');x.restore();
 x.fillStyle='#0c2328';x.fillRect(0,462,960,78);x.fillStyle='#eee4cf';x.fillRect(660,446,196,16);
 label('BIL    /    CASE '+number(id),40,58,23,'#bceca8');
 let who=t<3?c.name:t<6.5?'You':t<8.7?'Scene note':c.name;
 let line=t<3?c.first:t<6.5?c.ask:t<8.7?c.name+' '+c.pat[1]+'.':c.last;
 label(who,40,165,28,'#f5bb78');let y=233,w='';
 for(const word of line.split(' ')){x.font='bold 43px system-ui';if(x.measureText(w+word).width>530){label(w,40,y,43);y+=55;w=''}w+=word+' '}label(w,40,y,43);
 label(t>=12?'Your turn':'Watch for the change',40,509,23);label('0:'+String(Math.floor(t)).padStart(2,'0')+' / 0:12',755,509,22);
 x.fillStyle='#c9f99c';x.fillRect(0,532,960*t/12,8);
 if(t>=12){clearInterval(timer);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(z=>z.stop())}
 }
 timer=setInterval(draw,40);draw()
}
function transcript(c){return '<p>'+c.name+' — “'+c.first+'”</p><p>You — “'+c.ask+'”</p><p>'+c.name+' '+c.pat[1]+' and says “'+c.last+'”</p>'}
function quiz(c){
 const p=c.pat;
 return [
 ['What did you actually observe?',c.name+' '+p[1]+'.',p[4]+'.',c.name+' '+p[3]+'.','The scene showed '+p[2]+'. Stick to words and actions that someone else could check.'],
 ['What can you reasonably conclude?',[
 'They might be thinking or checking dates. I would ask.',
 'The notes might be relevant. I need more context.',
 '“We” could mean a team or be a habit of speech. I would check.',
 'They may want to clarify the details before deciding.',
 'The condition might reflect a preference for flexibility.'
 ][c.k],p[4]+'.',['The delay means a refusal.','They are avoiding eye contact deliberately.','They are passing responsibility to someone else.','They are challenging my authority.','They have already ruled the idea out.'][c.k],p[5]],
 ['Which question leaves room for their answer?',c.q,'Is '+c.topic+' the problem here?','Can we agree to move on now?','An open question lets '+c.name+' describe their perspective without having to defend an assumption.']
 ]
}
function question(){
 let c=current,i=chosen.length,row=quiz(c)[i],order=[[1,2,3],[2,3,1],[3,1,2],[2,1,3],[1,3,2],[3,2,1]][(c.id*7+i*5+Math.floor(c.id/3))%6];
 shell('Cases','<div class="narrow"><span class="tag">'+c.title+' · Question '+(i+1)+' of 3</span><h1>'+row[0]+'</h1><div class="gap">'+order.map((v,k)=>btn('<span>'+('ABC'[k])+'</span>'+row[v],'pick:'+v,'opt')).join('')+'</div><details><summary>Review scene</summary>'+transcript(c)+'</details></div>')
}
function finish(){
 const c=current;const bits=chosen.map(v=>Number(v===1)),score=bits.reduce((a,b)=>a+b,0);
 const daily=c.id===idx(day),k=daily?day:day+'-'+c.id;
 let repeat=!!log[k];
 if(!repeat){log[k]={day,id:c.id,bits,score,daily};save()}
 shell('Progress',`<div class="grid"><section><span class="tag">Case ${number(c.id)} · ${repeat?'Replay · first score kept':'First attempt'}</span><h1>${score} / 3</h1><p>${score===3?'You kept the explanation open.':'Compare your answer with the scene.'}</p>
 ${quiz(c).map((r,i)=>'<article><span class="tag">'+(bits[i]?'✓ Matched':'Review')+' · '+skills[i]+'</span><p>You chose “'+r[chosen[i]]+'”</p>'+(bits[i]?'':'<p><b>Try this instead</b><br>'+r[1]+'</p>')+r[4]+'</article>').join('')}</section>
 <aside><div class="panel mint"><h2>Try it out loud</h2><p>${c.q}</p><p>Leave a moment for ${c.name} to answer. What would change your first impression?</p>${btn('Rehearse again','case:'+c.id)} ${btn('My progress','Progress','primary')}</div>
 <div class="panel"><h2>AI second opinion</h2><p>Compare your opening with a different question, then decide which gives the speaker more room.</p>
 ${offline?'<p>Live AI is available through eligible Suite accounts. This preview uses the written feedback above.</p>':'<label><input id="ok" type="checkbox">Send only this fictional scene and my selected question to the Suite AI service.</label><select id="angle" aria-label="AI focus"><option value="observe">Observation</option><option value="needs">Needs</option><option value="values">Values</option><option value="decisions">Decisions</option></select><div class="gap">'+btn('Ask AI','ai')+'</div><p role="status" id="reply"></p>'}
 ${classLink()}</div></aside></div>`)
}
async function ai(){
 if(offline)return;
 const out=$('#reply'),b=$('[data-go=ai]'),c=current;
 if(!$('#ok').checked){out.textContent='Confirm the fictional example before sending.';return}
 const version=epoch;b.disabled=true;out.textContent='Preparing an alternative…';pending=new AbortController();
 const request=pending,timeout=setTimeout(()=>request.abort(),45000);
 try{
 const context=c.name+' said "'+c.first+'" I asked "'+c.ask+'" '+c.name+' '+c.pat[1]+' then said "'+c.last+'" My proposed question is "'+quiz(c)[2][chosen[2]]+'" Suggest a different opening.';
 const headers=await window.BILAuth.authHeaders();if(epoch!==version)return;
 const r=await fetch('/api/next-question',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({context,angle:$('#angle').value,consent:true,fictional:true}),signal:pending.signal});
 if(!r.ok){out.textContent=[401,403].includes(r.status)?'An eligible signed-in plan is needed. Use the practice question above.':'AI is unavailable. Use the written feedback above.';return}
 const data=await r.json();out.textContent=data.result||'No alternative returned.'
 }catch{out.textContent='Unable to reach AI. Your score is saved locally if storage is enabled.'}finally{clearTimeout(timeout);b.disabled=false}
}
const skills=['Observation','Considering alternatives','Open questions'];
function progress(){
 const a=results(),scores=skills.map((s,i)=>a.filter(r=>r.bits[i]).length),weak=scores.indexOf(Math.min(...scores));
 const next=cases.find(c=>!done(c.id)&&c.k===[1,0,4][weak])||cases.find(c=>!done(c.id))||today();
 const percent=r=>r.length?Math.round(r.reduce((v,x)=>v+x.score,0)*100/(3*r.length))+'%':'—';
 shell('Progress',`<span class="tag">Personal dashboard</span><h1>My progress</h1>${summary()}<div class="grid"><article><h2>First attempts</h2>${skills.map((s,i)=>'<p>'+s+' · '+scores[i]+' / '+a.length+'<progress value="'+scores[i]+'" max="'+(a.length||1)+'"></progress></p>').join('')}
 <p>Answer match this week · ${percent(a.filter(r=>r.day>=mon))}<br>Previous week · ${percent(a.filter(r=>r.day>=mon-7&&r.day<mon))}</p>
 <p class="quiet">These scores reflect choices in fictional exercises only. They do not measure your ability to judge real people.</p>
 <details><summary>Recent sessions</summary>${a.sort((x,y)=>y.day-x.day).slice(0,10).map(r=>'<p>'+stamp(r.day)+' · '+cases[r.id].title+' · '+r.score+'/3</p>').join('')||'Try a case to begin.'}</details></article>
 <article class="mint"><span class="tag">Recommended next</span><h2>${next.title}</h2><p>${a.length?'Practise '+skills[weak].toLowerCase()+'. '+['Name the exact movement.','Think of two ways to explain the pause.','Let the speaker choose what matters.'][weak]:'Try a first case for a personal recommendation.'}</p>${btn('Play case '+number(next.id),'case:'+next.id,'primary')}${classLink()}</article></div>`)
}
function weekly(){
 const days=Array.from({length:7},(_,i)=>mon+i),pts=days.reduce((s,d)=>s+(log[d]?.score||0),0),count=days.filter(d=>log[d]).length;
 shell('Weekly',`<span class="tag">Monday ${stamp(mon)} · UK time</span><h1>Seven-day challenge</h1><div class="grid"><article><h2>${pts} / 21 points</h2><p>One daily case per person. Only the first attempt counts. Compare totals on Sunday, with shared places for ties. Practice replays earn no extra points.</p>${days.map((d,i)=>'<p>'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]+' · '+(log[d]?cases[idx(d)].title+' · '+log[d].score+'/3':d>day?'Upcoming':d===day?'Open today':'Missed')+'</p>').join('')}${btn('Today’s case','case:'+today().id,'primary')}</article>
 <article class="mint"><h2>Challenge a member</h2><p id="card">BIL · Week of ${stamp(mon)} · ${pts}/21 · ${count}/7 cases. What question would you ask next?</p>${btn('Copy scorecard','copy')}<p id="copied" role="status"></p><p>Share manually in your Skool group. Scores are self-reported. No names or answers are sent.</p><a href="https://www.skool.com/${['activesupport','behaviouralintelligencelab','ai-profiling'][track]}" target="_blank" rel="noopener">Open community ↗</a>
 <label>Compare a friend’s points <input type="number" id="other" min="0" max="21" step="1"></label><b id="compare" role="status"></b></article></div>`);
 $('#other').oninput=e=>{const v=e.target.valueAsNumber;$('#compare').textContent=e.target.validity.valid&&Number.isInteger(v)?(pts===v?'Level scores':Math.abs(v-pts)+' points '+(pts>v?'ahead':'behind')):'Enter a whole number from 0 to 21.'}
}
function reset(){
 shell('Reset',`<section class="narrow"><span class="tag">60 Second Reset</span><h1>Before you reply</h1><p>When seated somewhere safe, notice your grip. Rest your hands and breathe comfortably. Keep your own pace. Stop if uncomfortable. Never use this while driving.</p>
 <div class="panel dark"><div id="ring">Ready</div><p id="cue">Choose a quiet minute. No breath holds or counting required.</p><div class="row">${btn('Begin minute','begin','lime')}${btn('Stop','Reset')}</div></div>
 <p class="gap">${btn('Try today’s case','case:'+today().id)}</p><a href="${links[0]}">Open Day 1 · Easy Rhythm ↗</a></section>`)
}
function breathe(){
 const start=performance.now();$('[data-go=begin]').disabled=true;
 function tick(){const t=(performance.now()-start)/1000;
 $('#ring').textContent=t>=60?'Done':Math.ceil(60-t)+'s';
 if(!matchMedia('(prefers-reduced-motion: reduce)').matches)$('#ring').style.setProperty('--s',1+.09*Math.sin(t*.55));
 $('#cue').textContent=t<15?'Feel the chair supporting you.':t<30?'Let your fingers rest.':t<45?'Notice one sound in the room.':t<60?'What do you want your next words to do?':'Take your time before replying.';
 if(t>=60){clearInterval(timer);$('[data-go=begin]').disabled=false}}
 timer=setInterval(tick,100);tick()
}
const pages={Today:home,Cases:library,Reset:reset,Progress:progress,Weekly:weekly};
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-go]');if(!b)return;if(date()!==day){location.reload();return}const [a,v]=b.dataset.go.split(':');
 if(Object.hasOwn(pages,a))return pages[a]();
 if(a==='case'&&cases[+v])film(+v);
 if(a==='filter'){filter=v;library()}
 if(a==='question')question();
 if(a==='pick'){chosen.push(+v);chosen.length===3?finish():question()}
 if(a==='ai')await ai();
 if(a==='begin')breathe();
 if(a==='copy'){let el=$('#copied');try{await navigator.clipboard.writeText($('#card').textContent);el.textContent='Copied'}catch{el.textContent='Select and copy the scorecard above.'}}
});
const requested=new URLSearchParams(location.search).get('track');
if(['reset','bil','ai'].includes(requested))track=['reset','bil','ai'].indexOf(requested);
if(requested==='reset')reset();else home()
})();
