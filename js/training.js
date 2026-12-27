'use strict';
(async()=>{
const $=q=>document.querySelector(q),main=$('main'), offline=false;
const calm=matchMedia('(prefers-reduced-motion: reduce)');
let db,cases,patterns,endings;
try{
 const auth=await window.BILAuth.init({requireAuth:true});
 if(!window.BILAuth.state.profile?.id||auth.accountUnavailable)throw Error();
 const response=await fetch('/api/training',{headers:await window.BILAuth.authHeaders(),cache:'no-store'});
 if(response.status===403){main.innerHTML='<h1>Member access required</h1><p>This practice library requires an active full Suite account. If you already belong to BIL, ask Tim to check your access in Skool.</p><a href="https://www.skool.com/behaviouralintelligencelab">Open BIL on Skool</a>';return}
 if(!response.ok)throw Error();
 ({cases,patterns,endings}=await response.json());
 db=await window.BILAuth.workspace();
}catch{main.innerHTML='<p>Unable to open the member library. Check your connection and sign in again.</p><a href="/login.html?next=%2Ftraining.html'+(new URLSearchParams(location.search).get("view")==="brain"?"%3Fview%3Dbrain":"")+'">Sign in to practise</a>';return}
const key='bil.training.v1',links=['https://www.skool.com/activesupport/classroom/09cce11a?md=3b923860826b4178ab3c03cbc45ad885','https://www.skool.com/behaviouralintelligencelab/classroom/54736a40','https://www.skool.com/ai-profiling/classroom/c1422877?md=4d20cb5badb146e1ba46bacb15a3cbeb'];
let log={},track=1,saved=new Set(),revised=new Set();
try{
 const state=JSON.parse(db.getItem(key)||'{}');
 for(const [name,set] of [['saved',saved],['revised',revised]])for(const n of state[name]||[])if(Number.isInteger(n)&&n>=0&&n<100)set.add(n)
}catch{}

try{({log={},track=1}=JSON.parse(db.getItem(key)||'{}'))}catch{$('#notice').textContent='Storage unavailable. Results will last for this visit only.'}
$('#storage').textContent=offline?'Personal preview · Scores stay in this browser · Live AI requires the Suite':'Scores on this browser · Scoped to your Suite account';
if(!Number.isInteger(track)||track<0||track>2)track=1
if(!log||typeof log!=='object'||Array.isArray(log))log={}
for(const [k,r] of Object.entries(log)){
 if(!r||!Number.isInteger(r.day)||r.day<0||r.day>100000||!Number.isInteger(r.id)||r.id<0||r.id>=100||
 !Array.isArray(r.bits)||r.bits.length!==3||!r.bits.every(x=>x===0||x===1)||
 r.score!==r.bits.reduce((a,b)=>a+b,0)||k!==String(r.daily?r.day:r.day+'-'+r.id))delete log[k]
}
function save(){try{db.setItem(key,JSON.stringify({log,track,saved:[...saved],revised:[...revised]}))}catch{$('#notice').textContent='Changes could not be saved. Keep this tab open.'}}
const tracks=['60 Second Reset','Behavioural Intelligence Lab','AI Profiling Lab'];
const dateFmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
function date(){const [d,m,y]=dateFmt.format(new Date()).split('/');return Date.UTC(+y,m-1,+d)/86400000}
const day=date(),idx=d=>((d%100)+100)%100,mon=day-(day+3)%7,stamp=d=>new Date(d*86400000).toISOString().slice(0,10);
const results=()=>Object.values(log),done=id=>results().some(x=>x.id===id),today=()=>cases[idx(day)],number=i=>String(i+1).padStart(3,'0');
const nextUntried=from=>{for(let i=1;i<100;i++){const c=cases[(from+i)%100];if(!done(c.id))return c}};
let timer,recorder,stream,blobUrl,page,mode='',chosen=[],current,filter='All',pending,epoch=0;
function stop(){clearInterval(timer);if(recorder&&recorder.state!=='inactive')recorder.stop();recorder=null;stream?.getTracks().forEach(x=>x.stop());if(blobUrl)URL.revokeObjectURL(blobUrl);if(pending&&!pending.signal.aborted){pending.abort();record("Stopped waiting for the AI question")}pending=null;epoch++}
const btn=(label,action,css='',extra='')=>'<button class="'+css+'" data-go="'+action+'" '+extra+'>'+label+'</button>';
function shell(name,html){
 stop();page=name;mode='';
 document.title=name+' · BIL Training';
 $('nav').innerHTML=Object.keys(pages).map(x=>btn(icon(x)+x,x,x===name?'on':'',x===name?'aria-current="page"':'')).join('');
 if(name==='Brain')runView=false;main.innerHTML=runBar()+html;main.focus({preventScroll:true});window.scrollTo(0,0)
}
function summary(){
 let dates=new Set(results().map(x=>x.day)),streak=0,d=dates.has(day)?day:day-1;
 while(dates.has(d--))streak++;
 const n=new Set(results().map(x=>x.id)).size;
 return '<div class="stats">'+[[n+'/100','Cases tried'],[streak,'Day streak'],[results().filter(x=>x.day>=mon).length,'This week']].map(([v,l])=>'<div class="stat"><b>'+v+'</b>'+l+'</div>').join('')+'</div>'
}
const paths=['Notice your own urge to jump in. Take a comfortable breath before you choose a reply.','Watch for a change. Separate what happened from what you think it means.','Plan your opening question. Try a different wording and compare the two.'];
function icon(name){
 const lines={Tree:'M12 2v20 M4 5v4l8 5 8-5V5 M4 16v2l8 4 8-4v-2',Today:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',Cases:'M4 4v16 M9 4v16 M14 5l6 14',Reset:'M3 9h11a3 3 0 1 0-3-3 M3 13h16a2.5 2.5 0 1 0-2-4 M5 17h8a2 2 0 1 1-2 2',Progress:'M4 19V12 M11 19V5 M18 19v-9',Weekly:'M6 3v4 M18 3v4 M3 10h18 M4 5h16v16H4z M9 15l2 2 4-4'}
 return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+lines[name]+'"/></svg>'
}
function sceneArt(){
 return '<svg class="terrain" viewBox="0 0 720 370" preserveAspectRatio="xMaxYMax slice" aria-hidden="true"><defs><linearGradient id="light"><stop stop-color="#103d46" stop-opacity="0"/><stop offset="1" stop-color="#103d46"/></linearGradient></defs><circle cx="645" cy="80" r="38" fill="#ffd48d"/>'+[50,65,83,105].map(r=>'<circle cx="645" cy="80" r="'+r+'" stroke="#fdd592" opacity=".17" fill="none"/>').join('')+
 Array.from({length:27},(_,i)=>'<path d="M220 '+(380+i*7)+' Q440 '+(302+i*7)+' 537 '+(211+i*8)+' T760 '+(128+i*9)+'" stroke="#91e4c6" stroke-opacity=".38" fill="none"/>').join('')+
 '<path d="M170 370Q420 350 565 260T770 205V390H170" fill="#0c3039" opacity=".7"/>'+Array.from({length:16},(_,i)=>'<path d="M350 '+(383+i*8)+' Q510 '+(270+i*9)+' 640 '+(291+i*8)+' T800 '+(241+i*7)+'" stroke="#d4f5a2" opacity=".32" fill="none"/>').join('')+'</svg>'
}
const latest=id=>results().filter(r=>r.id===id).sort((a,b)=>b.day-a.day)[0];
const needs=id=>Boolean(latest(id)&&latest(id).score<3&&!revised.has(id));
const weekDays=()=>Array.from({length:7},(_,i)=>mon+i);
function home(){
 const c=today(),days=weekDays(),points=days.reduce((s,d)=>s+(log[d]?.score||0),0),due=cases.filter(x=>needs(x.id)),next=nextUntried(c.id);
 const doneNow=!!log[day];
 shell('Today',`<div class="twin" style="margin-bottom:18px"><span class="tag" style="margin:0">Practice desk &nbsp; / &nbsp; ${new Date(day*86400000).toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}</span><span class="chip">${doneNow?'Today complete · '+log[day].score+'/3':'Ready for today'}</span></div>
 <div class="grid"><section><div class="lead">${sceneArt()}<span class="tag">Daily case &nbsp; ${number(c.id)} &nbsp; / &nbsp; 12 sec</span>
 <h1>${c.title}</h1><p>“${c.first}”</p><p>${paths[track]}</p>
 <div class="row">${btn(doneNow?'Replay case ↻':'▶  Play case','case:'+c.id,'lime')}${btn('Read scene','read:'+c.id,'ghost')}</div></div>
 ${summary()}
 <article><div class="twin"><h2>${due.length?'Practise again':doneNow?'Keep practising':'How it works'}</h2>${btn('All cases →','Cases','textbtn')}</div>
 ${due.length?'<p class="gap">'+due.length+' case'+(due.length===1?'':'s')+' to revisit. A clean replay clears the case from this list and keeps your first score.</p>'+btn('Review '+due[0].title,'case:'+due[0].id,'primary'):doneNow&&next?'<p class="gap">Next up · '+next.title+'</p>'+btn('Try another scene','case:'+next.id,'primary'):'<p class="gap">Watch a short conversation, answer three questions and try your own opening line. Each scene is fictional.</p>'}</article></section>
 <aside><div class="panel rail mint"><span class="tag">Suite Brain</span><h2>What’s your goal?</h2><p>Turn a task into three steps and save it for next time.</p>${btn(running&&running.cursor<3?'Resume my workflow':'Build a workflow','Brain','primary')}</div><div class="panel rail"><div class="twin"><h2>This week</h2><span class="chip">${points} / 21 pts</span></div>
 <div class="week">${days.map((d,i)=>'<div class="'+(d===day?'active ':'')+(log[d]?'won':'')+'"><span>'+['M','T','W','T','F','S','S'][i]+'</span><em aria-label="'+stamp(d)+'">'+(log[d]?log[d].score:d>day?'·':d===day?'○':'–')+'</em></div>').join('')}</div>
 <p class="sub">One daily case. Three points possible. First attempts count.</p>${btn('Weekly scorecard →','Weekly','wide')}</div>
 <div class="panel rail"><span class="tag">Applied AI Academy</span><h2>Build your assistant</h2><p>12 weeks of guided practice, source checks and a personal report.</p>${btn('Continue · Week '+(mem.week+1),'Academy','primary')}</div>
 <div class="panel rail mint"><span class="tag">12 practice assistants</span><h2>BIL Intelligence Tree</h2><p>Choose a skill, rehearse a reply and plan your next session.</p>${btn('Explore the tree →','Tree','primary')}</div>
 <div class="panel rail"><label for="track"  class="tag" style="margin-top:0">Your community</label><select style="width:100%" id="track">${tracks.map((x,i)=>'<option value="'+i+'" '+(i===track?'selected':'')+'>'+x+'</option>').join('')}</select>${classLink()}</div>
 <div class="panel rail mint"><h2>Before you reply</h2><p>Take one quiet minute to notice your own response.</p>${btn('Start a reset →','Reset','textbtn')}</div></aside></div>`);
 $('#track').onchange=e=>{track=+e.target.value;save();home()}
}

function classLink(){return '<a target="_blank" rel="noopener" href="'+links[track]+'">Open '+tracks[track]+' in Skool ↗</a>'}
let query='';
function library(){
 shell('Cases','<span class="tag">20 conversations · 5 variations each</span><h1>Practice library</h1><input type="search" class="search" id="find" aria-label="Search cases" placeholder="Search by name, topic or case number"><div class="row" id="filters"></div><p role="status" id="count" class="quiet gap"></p><div class="cards"></div>');
 $('#find').value=query;
 function draw(){
 const shown=cases.filter(c=>(filter==='All'||filter===c.pat[0]||filter==='Untried'&&!done(c.id)||filter==='Review'&&needs(c.id)||filter==='Saved'&&saved.has(c.id))&&[c.name,c.title,c.topic,number(c.id)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 $('#filters').innerHTML=['All','Untried','Review','Saved',...patterns.map(p=>p[0])].map(x=>btn(x,'filter:'+x,x===filter?'on':'','aria-pressed="'+(x===filter)+'"')).join('');
 $('#count').textContent=shown.length+' shown · '+shown.filter(c=>done(c.id)).length+' tried';
 $('.cards').innerHTML=shown.map(c=>btn('<small>'+number(c.id)+' · '+c.name+(saved.has(c.id)?' ★':'')+(done(c.id)?' · '+latest(c.id).score+'/3':'')+'</small>'+c.title+'<br><span class="quiet">'+c.topic+'</span>','case:'+c.id)).join('')||'<p>No matches. '+btn('Show all cases','all','textbtn')+'</p>'
 }
 $('#find').oninput=e=>{query=e.target.value;draw()};draw()
}

function film(id,read=false){
 current=cases[id];chosen=[];const c=current,still=calm.matches||read;
 shell('Cases',`<section class="narrow"><span class="tag">Case ${number(id)} · Fictional animation</span><h1>${c.title}</h1><p>${paths[track]}</p><canvas width="960" height="540" role="img" aria-label="Silent animated case. A text version is below."></canvas><div id="movie"></div><div class="row gap">${btn('Pause','pause','', 'id="pause"')}${btn(saved.has(id)?'★ Saved':'☆ Save case','star','', 'id="star" aria-pressed="'+saved.has(id)+'"')}</div><div class="row">${btn('Replay','case:'+id)}${btn('Answer questions →','question','primary')}</div>
 <details${still?' open':''}><summary>Read the scene instead</summary>${transcript(c)}</details><p class="quiet">Silent · 12 seconds · You can replay before answering.</p></section>`);
 const canvas=$('canvas');
 if(still){canvas.style.display='none';$('#pause').hidden=true;const detail=main.querySelector('details');detail.open=true;canvas.before(detail);main.querySelector('[data-go="case:'+id+'"]').textContent=read&&!calm.matches?'Play animation':'Read again';return}
 const ctx=canvas.getContext('2d'),version=epoch;let start=performance.now(),paused=null;
 $('#pause').onclick=()=>{
 if(paused===null){paused=performance.now();if(recorder?.state==='recording')recorder.pause();$('#pause').textContent='Resume'}
 else{start+=performance.now()-paused;paused=null;if(recorder?.state==='paused')recorder.resume();$('#pause').textContent='Pause'}
 };
 
 if(window.MediaRecorder&&canvas.captureStream&&MediaRecorder.isTypeSupported?.('video/webm')){
 try{
 stream=canvas.captureStream(24);const rec=recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),parts=[];
 rec.ondataavailable=e=>parts.push(e.data);
 rec.onstop=()=>{if(version!==epoch||!parts.length)return;blobUrl=URL.createObjectURL(new Blob(parts,{type:'video/webm'}));$('#movie').innerHTML='<a download="BIL-case-'+number(id)+'.webm" href="'+blobUrl+'">Save silent practice clip ↓</a>'};rec.start()
 }catch{}
 }
 function draw(){
 if(paused!==null)return;const t=Math.min(12,(performance.now()-start)/1000),x=ctx;
 const cue=Math.min(1,Math.max(0,(t-6.5)*2)),speaking=t<3||t>(c.k<2?8.7:6.5),noting=t>=6.5&&t<8.7;
 const bg=x.createLinearGradient(0,0,960,540);bg.addColorStop(0,'#08282f');bg.addColorStop(1,'#165654');x.fillStyle=bg;x.fillRect(0,0,960,540);
 function oval(a,b,w,h,color){x.fillStyle=color;x.beginPath();x.ellipse(a,b,w,h,0,0,Math.PI*2);x.fill()}
 function label(s,a,b,size,col='#f9f5df'){x.font='bold '+size+'px system-ui';x.fillStyle=col;x.fillText(s,a,b)}
 const skin=['#f1b391','#a36651','#da9571','#975e42'][(id%20)%4],lean=still?0:4*Math.sin(t*1.7),down=c.k===1?cue*16:0,blink=!still&&t%3.4>3.25;
 oval(764,278,171,177,'#276764');oval(758,478+lean,140,137,['#659d9c','#d98c60','#aa99c4'][(id%20)%3]);
 x.fillStyle=skin;x.fillRect(728,279,60,90);oval(758,358,30,22,skin);
 x.save();x.translate(758+lean,240+down);oval(0,-32,89,111,'#162c33');oval(0,0,82,100,skin);
 oval(-10,-80,75,30,'#162c33');oval(62,-56,21,46,'#162c33');
 for(let u of [-35,28]){oval(u,-7,14,blink?1.5:8,'#fff7e3');if(!blink)oval(u-5,-7+down*.3,6,6,'#163339');oval(u,-28,17,3,'#422f2d')}
 oval(-7,46,19,speaking?(still?6:4+5*Math.abs(Math.sin(12*t))):2,'#673931');x.restore();
 if(c.k===0&&noting)for(let i=0;i<3;i++)if(t>6.6+i*.6)oval(716+i*42,84,9,9,'#c9f99c');
 x.fillStyle='#0c2328';x.fillRect(0,462,960,78);x.fillStyle='#eee4cf';x.fillRect(660,446,196,16);
 label('BIL    /    CASE '+number(id),40,58,23,'#bceca8');
 let who=t<3?c.name:t<6.5?'You':t<8.7&&c.k<2?'':c.name;
 let line=t<3?c.first:t<6.5?c.ask:t<8.7&&c.k<2?(c.k===0?'…':''):'“'+c.last+'”';
 label(who,40,165,28,'#f5bb78');let y=233,w='';
 for(const word of line.split(' ')){x.font='bold 43px system-ui';if(x.measureText(w+word).width>530){label(w,40,y,43);y+=55;w=''}w+=word+' '}label(w,40,y,43);
 label(t>=12?'Your turn':'Watch for the change',40,509,23);label('0:'+String(Math.floor(t)).padStart(2,'0')+' / 0:12',755,509,22);
 x.fillStyle='#c9f99c';x.fillRect(0,532,960*t/12,8);
 if(t>=12){$('#pause').hidden=true;clearInterval(timer);if(recorder&&recorder.state!=='inactive')recorder.stop();recorder=null;stream?.getTracks().forEach(z=>z.stop())}
 }
 timer=setInterval(draw,40);draw()
}
function transcript(c){return '<p><b>'+c.name+'</b> “'+c.first+'”</p><p><b>You</b> “'+c.ask+'”</p>'+(c.k===0?'<p>[Two seconds pass.]</p>':c.k===1?'<p>[Their gaze drops to the paper on the table.]</p>':'')+'<p><b>'+c.name+'</b> “'+c.last+'”</p>'}
function quiz(c){
 const p=c.pat;
 return [
 ['What did you actually observe?',c.name+' '+p[1]+'.',p[4]+'.',c.name+' '+p[3]+'.','The scene showed '+p[2]+'. Stick to words and actions that someone else could check.'],
 ['What can you reasonably conclude?',[
 'They may be considering the options. I’d check before drawing a conclusion.',
 'The notes might be relevant. I need more context.',
 '“We” could mean a team or be a habit of speech. I would check.',
 'They may want to clarify the details before deciding.',
 'The condition might reflect a preference for flexibility.'
 ][c.k],p[4]+'.',['The delay means a refusal.','They are avoiding eye contact deliberately.','They are passing responsibility to someone else.','They are challenging my authority.','They have already ruled the idea out.'][c.k],p[5]],
 ['Which question leaves room for their answer?',c.q,'Is '+c.topic+' the problem here?','Can we agree to move on now?','An open question lets '+c.name+' describe their perspective without having to defend an assumption.']
 ]
}
function question(){
 if(!current||chosen.length>=3)return home();
 let c=current,i=chosen.length,row=quiz(c)[i],order=[[1,2,3],[2,3,1],[3,1,2],[2,1,3],[1,3,2],[3,2,1]][(c.id*7+i*5+Math.floor(c.id/3))%6];
 shell('Cases','<div class="narrow"><span class="tag">'+c.title+' · Question '+(i+1)+' of 3</span><progress value="'+i+'" max="3" aria-label="Questions answered"></progress><h1 class="gap">'+row[0]+'</h1><div class="gap">'+order.map((v,k)=>btn('<span>'+('ABC'[k])+'</span>'+row[v],'pick:'+v,'opt')).join('')+'</div><p class="quiet keys">Keyboard: press A, B or C.</p><details><summary>Review scene</summary>'+transcript(c)+'</details></div>');
 mode='quiz'
}
function trial(){
 const c=current;
 shell('Cases',`<section class="narrow"><span class="tag">Case ${number(c.id)} · Unscored rehearsal</span><h1>What would you say?</h1>
 <article class="gap"><h2>“${c.last}”</h2><p>${c.name} is talking about ${c.topic}. Write one question that gives them space to explain.</p>
 <label for="line">Your opening question</label><textarea id="line" rows="3" maxlength="220" placeholder="Try your own words…"></textarea>
 <p class="quiet">Fictional details only. Your draft stays here and is discarded when you leave this screen.</p>
 <div class="row">${btn('Check my wording','check','primary')}${btn('See my score →','finish')}</div>
 <div id="tips" role="status"></div></article></section>`)
}
function checkLine(){
 const s=$('#line').value.trim(),a=[];
 if(!s){$('#tips').textContent='Write a question or go straight to your score.';return}
 if(!/^(what|how|which|where|when|who|tell me|talk me through)\b/i.test(s))a.push('Try opening with “What” or “How” to invite a fuller answer.');
 if(/\b(obviously|clearly|really|nervous|upset|afraid|lying|worried|angry|hiding)\b/i.test(s))a.push('Check whether your wording assumes an emotion or intention.');
 if((s.match(/\?/g)||[]).length>1||s.split(/\s+/).length>20)a.push('Try one short question, then leave space for the reply.');
 $('#tips').innerHTML='<div class="reveal"><b>Wording check · simple rules</b>'+ (a.length?a.join(' '):'No obvious wording flags. Read it aloud. Could they disagree with your premise?')+'</div><p>A possible alternative</p><b>'+current.q+'</b>'
}

function finish(){
 const c=current;const bits=chosen.map(v=>Number(v===1)),score=bits.reduce((a,b)=>a+b,0);
 const daily=c.id===idx(day),k=daily?day:day+'-'+c.id;
 let repeat=!!log[k];
 if(!repeat){log[k]={day,id:c.id,bits,score,daily};revised.delete(c.id)}
 if(score===3)revised.add(c.id);save()
 const next=nextUntried(c.id);sceneID=c.id;
 shell('Progress',`<div class="grid"><section><span class="tag">Case ${number(c.id)} · ${repeat?'Replay · first score kept':'First attempt'}</span><h1>${score} / 3</h1><p>${score===3?'You kept the explanation open.':'Compare your answer with the scene.'}</p>
 ${quiz(c).map((r,i)=>'<article><span class="tag">'+(bits[i]?'✓ Matched':'Review')+' · '+skills[i]+'</span><p>You chose “'+r[chosen[i]]+'”</p>'+(bits[i]?'':'<p><b>Try this instead</b><br>'+r[1]+'</p>')+r[4]+'</article>').join('')}
 <div class="row gap">${next?btn('Next untried case →','case:'+next.id,'primary'):''}${btn('Rehearse again','case:'+c.id)}${btn('Practise this case in the tree','Tree')}${btn('My progress','Progress')}</div></section>
 <aside><div class="panel mint"><span class="tag">Fictional follow-up</span><h2>What ${c.name} says next</h2><p>“${endings[c.id%20]}”</p><p class="quiet">You learn this by asking. The first cue alone could have several explanations.</p></div>
 <div class="panel"><h2>Try it out loud</h2><p>${c.q}</p><p>Leave a moment for ${c.name} to answer. How would you adapt your question now?</p></div>
 <div class="panel"><h2>AI second opinion</h2><p>Compare your opening with a different question, then decide which gives the speaker more room.</p>
 ${offline?'<p>Live AI is available through eligible Suite accounts. Your wording check and the fictional follow-up work offline.</p>':'<label><input id="ok" type="checkbox">Send only this fictional scene and my selected question to the Suite AI service.</label><select id="angle" aria-label="AI focus"><option value="observe">Observation</option><option value="needs">Needs</option><option value="values">Values</option><option value="decisions">Decisions</option></select><div class="gap">'+btn('Ask AI','ai')+'</div><p role="status" id="reply"></p><p id="aiProof" class="quiet"></p>'}
 ${classLink()}</div></aside></div>`)
}
async function ai(){
 if(offline||pending)return;
 const out=$('#reply'),b=$('[data-go=ai]'),c=current;
 if(!$('#ok').checked){out.textContent='Confirm the fictional example before sending.';return}
 const version=epoch;b.disabled=true;out.textContent='Preparing an alternative…';pending=new AbortController();
 const request=pending,timeout=setTimeout(()=>request.abort(),45000);
 try{
 const fromTree=mode==='assistant';
 const context=page==='Brain'?sourceFor(c)+' Practice role: '+roles[draft.role]+'. '+focuses[draft.focus]+'.':page==='Academy'?sourceFor(c)+' Practice role: '+roles[mem.role]+'. '+focuses[mem.focus]+'.':fromTree?c.name+' says "'+c.first+'" Asked "'+c.ask+'" '+c.name+' '+c.pat[1]+' and says "'+c.last+'". Practice focus: '+tools[activeTool][0]+'. '+tools[activeTool][1]:c.name+' said "'+c.first+'" I asked "'+c.ask+'" '+c.name+' '+c.pat[1]+' then said "'+c.last+'" My proposed question is "'+quiz(c)[2][chosen[2]]+'" Suggest a different opening.';
 const angle=page==='Brain'?['observe','needs','values','decisions'][draft.focus]:page==='Academy'?['observe','needs','values','decisions'][mem.focus]:fromTree?(activeTool===3?$('#focus').value:tools[activeTool][2]):$('#angle').value,headers=await window.BILAuth.authHeaders();if(epoch!==version)return;
 const proof=$('#aiProof'),source='Case '+number(c.id)+' · '+angle;
 proof.textContent=source+' · Sending fictional context. Your typed draft is excluded.';
 record(source+' · Request started');
 const r=await fetch('/api/next-question',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({context,angle,consent:true,fictional:true}),signal:request.signal});
 if(epoch!==version)return;
 if(!r.ok){proof.textContent=source+(r.status===422?' · Response rejected by checks':' · Request unsuccessful ('+r.status+')');record(proof.textContent);out.textContent=[401,403].includes(r.status)?'An eligible signed-in plan is needed. Use the practice question above.':'AI is unavailable. Continue with the guided exercise.';return}
 const data=await r.json();if(epoch!==version)return;out.textContent=data.result||'No alternative returned.';
 proof.textContent=source+(data.result?' · Question returned. '+quality(data.result,c):' · No usable response.');
 record(source+(data.result?' · Question returned':' · No usable response'))
 }catch{if(epoch===version){record('Question failed or timed out');$('#aiProof').textContent='No verified response.';out.textContent='Unable to reach AI. Continue with the guided exercise.'}}finally{if(pending===request)pending=null;clearTimeout(timeout);b.disabled=false}
}
const skills=['Observation','Considering alternatives','Open questions'];
function progress(){
 const a=results(),scores=skills.map((s,i)=>a.filter(r=>r.bits[i]).length),weak=scores.indexOf(Math.min(...scores));
 const next=cases.find(c=>!done(c.id)&&c.k===[1,0,4][weak])||cases.find(c=>!done(c.id))||today();
 const percent=r=>r.length?Math.round(r.reduce((v,x)=>v+x.score,0)*100/(3*r.length))+'%':'No attempts';
 shell('Progress',`<span class="tag">Personal dashboard</span><h1>My progress</h1>${summary()}<div class="grid"><article><h2>First attempts</h2>${skills.map((s,i)=>'<p>'+s+' · '+scores[i]+' / '+a.length+'<progress value="'+scores[i]+'" max="'+(a.length||1)+'"></progress></p>').join('')}
 <p>Answer match this week · ${percent(a.filter(r=>r.day>=mon))}<br>Previous week · ${percent(a.filter(r=>r.day>=mon-7&&r.day<mon))}</p>
 <p class="quiet">These scores reflect choices in fictional exercises only. They do not measure your ability to judge real people.</p>
 <details><summary>Recent sessions</summary>${a.sort((x,y)=>y.day-x.day).slice(0,10).map(r=>'<p>'+stamp(r.day)+' · '+cases[r.id].title+' · '+r.score+'/3</p>').join('')||'Try a case to begin.'}</details>
 ${a.length?btn('Clear my scores','clear'):''}</article>
 <article class="mint"><span class="tag">Recommended next</span><h2>${next.title}</h2><p>${a.length?'Practise '+skills[weak].toLowerCase()+'. '+['Name the exact words or movement.','Think of two ways to explain what you saw.','Let the speaker choose what matters.'][weak]:'Try a first case for a personal recommendation.'}</p>${btn('Play case '+number(next.id),'case:'+next.id,'primary')}${classLink()}</article></div>`)
}
function weekly(){
 const days=Array.from({length:7},(_,i)=>mon+i),pts=days.reduce((s,d)=>s+(log[d]?.score||0),0),count=days.filter(d=>log[d]).length;
 shell('Weekly',`<section class="panel mint">${report()}</section><br><span class="tag">Monday ${stamp(mon)} · UK time</span><h1>Seven-day challenge</h1><div class="grid"><article><h2>${pts} / 21 points</h2><p>One daily case per person. Only the first attempt counts. Compare totals on Sunday, with shared places for ties. Practice replays earn no extra points.</p>${days.map((d,i)=>'<p>'+['Mon','Tue','Wed','Thu','Fri','Sat','Sun'][i]+' · '+(log[d]?cases[idx(d)].title+' · '+log[d].score+'/3':d>day?'Upcoming':d===day?'Open today':'Missed')+'</p>').join('')}${btn(log[day]?'Replay today’s case':'Today’s case','case:'+today().id,'primary')}</article>
 <article class="mint"><h2>Challenge a member</h2><p id="card">BIL · Week of ${stamp(mon)} · ${pts}/21 · ${count}/7 cases. What question would you ask next?</p>${btn('Copy scorecard','copy')}<p id="copied" role="status"></p><p>Share manually in your Skool group. Scores are self-reported. No names or answers are sent.</p><a href="https://www.skool.com/${['activesupport','behaviouralintelligencelab','ai-profiling'][track]}" target="_blank" rel="noopener">Open community ↗</a>
 <label>Compare a friend’s points <input type="number" id="other" min="0" max="21" step="1" inputmode="numeric"></label><b id="compare" role="status"></b></article></div>`);
 $('#other').oninput=e=>{const v=e.target.valueAsNumber;$('#compare').textContent=e.target.value===''?'':e.target.validity.valid&&Number.isInteger(v)?(pts===v?'Level scores':Math.abs(v-pts)+' point'+(Math.abs(v-pts)===1?'':'s')+' '+(pts>v?'ahead':'behind')):'Enter a whole number from 0 to 21.'}
}
function reset(){
 shell('Reset',`<section class="narrow"><span class="tag">60 Second Reset</span><h1>Before you reply</h1><p>When seated somewhere safe, notice your grip. Rest your hands and breathe comfortably. Keep your own pace. Stop if uncomfortable. Never use this while driving.</p>
 <div class="panel dark"><div id="ring">Ready</div><p id="cue" role="status">Choose a quiet minute. No breath holds or counting required.</p><div class="row">${btn('Begin minute','begin','lime')}${btn('Stop','Reset')}</div></div>
 <p class="gap">${btn('Try today’s case','case:'+today().id)}</p><a href="${links[0]}" target="_blank" rel="noopener">Open Day 1 · Easy Rhythm ↗</a></section>`)
}
function breathe(){
 const start=performance.now();$('[data-go=begin]').disabled=true;let said;
 function tick(){const t=(performance.now()-start)/1000;
 $('#ring').textContent=t>=60?'Done':Math.ceil(60-t)+'s';
 if(!calm.matches)$('#ring').style.setProperty('--s',1+.09*Math.sin(t*.55));
 const cue=t<15?'Feel the chair supporting you.':t<30?'Let your fingers rest.':t<45?'Notice one sound in the room.':t<60?'What do you want your next words to do?':'Take your time before replying.';
 if(cue!==said)$('#cue').textContent=said=cue;
 if(t>=60){clearInterval(timer);$('[data-go=begin]').disabled=false}}
 timer=setInterval(tick,100);tick()
}
// Member practice. Only exercise identifiers and completion dates persist.
const branches=['Notice the change','Ask without leading','Plan the conversation','Review and develop'];
const tools=[
 ['Observation coach','Separate a cue from a conclusion','observe'],
 ['Behavioural change reviewer','Compare two moments in the same scene','observe'],
 ['Personal reset coach','Take a minute before you respond','observe'],
 ['Needs & values explorer','Distinguish practical help from priorities','needs'],
 ['Decision explorer','Check how a choice will be made','decisions'],
 ['Neutral question generator','Practise removing an assumption','observe'],
 ['Six-minute conversation planner','Build a timed opening, check and close','values'],
 ['Difficult conversation simulator','Try two ways through a disagreement','observe'],
 ['Negotiation preparation','Prepare options and your limit','decisions'],
 ['Coaching session planner','Agree a goal and a follow-up','values'],
 ['Practice assessment','Find the part of your read to work on','observe'],
 ['Weekly development planner','Turn your results into a practice week','needs']
];
const treeKey='bil.practice.tree.v1';
let trail={},sceneID=log[day]?.id??idx(day+37),activeTool=-1;
try{
 const raw=JSON.parse(db.getItem(treeKey)||'{}');
 tools.forEach((_,i)=>{if(Number.isInteger(raw[i])&&raw[i]>0&&raw[i]<=day)trail[i]=raw[i]});
}catch{}
function recommendation(){
 const a=results(), totals=skills.map((_,i)=>a.filter(x=>!x.bits[i]).length);
 const worst=totals.indexOf(Math.max(...totals));
 return {a,totals,worst,id:Math.max(...totals)?[0,1,5][worst]:a.length?6:0}
}
function tree(){
 const r=recommendation(),count=Object.keys(trail).length;
 const next=[r.id,...tools.map((_,i)=>i)].find(i=>!trail[i])??r.id;
 const c=cases[sceneID];
 shell('Tree',`<section class="lead">${sceneArt()}<span class="tag">Member practice · ${count}/12 tried</span>
 <h1>BIL Intelligence Tree</h1><p>Pick a skill and practise it with one fictional conversation. Start with ${tools[next][0].toLowerCase()}.</p>
 ${btn('Start · '+tools[next][0]+' →','tool:'+next,'lime')}</section>
 <div class="panel treebar"><div><label for="scene">Your fictional scene</label>
 <select id="scene">${cases.filter(x=>x.id!==today().id||log[day]).map(x=>'<option value="'+x.id+'" '+(x.id===c.id?'selected':'')+'>'+number(x.id)+' · '+x.name+' · '+x.topic+'</option>').join('')}</select></div>
 <div><label for="look">Find an assistant</label><input id="look" type="search" placeholder="Try coaching or negotiation"></div></div>
 <div class="maproot"><strong>Practice with ${c.name}</strong><br>${c.title}</div><div id="branches"></div>
 <p class="quiet">Today’s case joins the list after you score it. Ticks show activities you marked complete on this browser. They do not affect your daily score.</p>
 ${count?btn('Clear tree ticks','wipeTree'):''}`);
 $('#scene').onchange=e=>{if(cases[+e.target.value]){sceneID=+e.target.value;tree()}};
 const draw=q=>{
  const cards=branches.map((group,j)=>{
   let list=tools.map(([title,summary],i)=>Math.floor(i/3)===j&&(group+' '+title+' '+summary).toLowerCase().includes(q)?
    btn('<span>'+(trail[i]?'✓ ':String(i+1).padStart(2,'0'))+'</span><strong>'+title+'</strong><small>'+summary+'</small>','tool:'+i,'leaf'):'').join('');
   return list?'<section><h2>'+group+'</h2>'+list+'</section>':''
  }).join('');
  $('#branches').innerHTML=cards||'<p>No matches. Try a shorter word.</p>'
 };
 draw('');$('#look').oninput=e=>draw(e.target.value.trim().toLowerCase())
}
function storeTrail(){
 try{db.setItem(treeKey,JSON.stringify(trail))}catch{$('#notice').textContent='Tree progress is available for this visit only.'}
}
function assistant(i){
 if(!tools[i])return;
 activeTool=i;
 const c=cases[sceneID],n=c.name,t=c.topic,r=recommendation(),a=r.a;
 const block=(name,text)=>'<h3>'+name+'</h3><p>'+text+'</p>';
 const field=(name,k=0)=>'<label class="note" for="draft'+k+'">'+name+'</label><textarea id="draft'+k+'" rows="2" maxlength="400" autocomplete="off"></textarea>';
 const reveal=(name,body)=>'<details class="hint"><summary>'+name+'</summary>'+body+'</details>';
 const week=weekDays().map(d=>log[d]).filter(Boolean);
 const plan=['Describe exactly what changed.','Give two plausible explanations.','Ask one open question.'][r.worst];
 const choices=(items,withOutput=true)=>items.map((x,k)=>btn(x[0],'branch:'+k,'path')).join('')+(withOutput?'<div id="outcome" aria-live="polite"></div>':'');
 const turns=[
  [['“You seem to have made up your mind.”','“That’s not what I meant.”','You assigned a position. Acknowledge that and ask what you missed.'],['“What would you like me to understand?”','“I want to know what happens if the plan changes.”','Ask which part of the plan would be useful to go through first.']],
  [['“Let’s go ahead anyway.”','“I still don’t know what I’m agreeing to.”','Pause. Offer time to check the details.'],['“Which part shall we look at together?”','“Could we go through the timing first?”','Agree what to check and ask when to revisit it.']]
 ];
 const drills=[
 ()=>block('What could a recording confirm?','Write one thing you saw or heard. Leave out the reason.')+field('My observation')+reveal('Compare with the scene',block('Observable',n+' '+c.pat[1]+'.')+block('Still untested','“'+c.pat[4]+'” goes further than the evidence. '+c.pat[5])),
 ()=>block('Before','“'+c.first+'”')+block('After the topic changed to '+t,'“'+c.last+'”')+field('What changed?')+field('What else could account for it?',1)+reveal('Review the change',block(c.pat[0],n+' '+c.pat[1]+'. '+c.pat[5]+' One exchange cannot establish a habit.')),
 ()=>block('One quiet minute','Sit somewhere safe. Breathe normally and stop if uncomfortable. Never practise while driving.')+'<div class="panel dark"><div id="ring">Ready</div><p id="cue" role="status">Notice your pace.</p>'+btn('Begin minute','begin','lime')+' '+btn('Stop','tool:2')+'</div>'+field('What would you say now?'),
 ()=>block('Two different checks','Compare “What would help with '+t+'?” with “What matters most to you about '+t+'?”')+field('Which question would you ask first, and why?')+reveal('Compare the two approaches','The first invites practical support. The second explores priorities. Let '+n+' tell you if neither fits.')+'<label for="focus">Focus for an optional AI question</label><select id="focus"><option value="needs">Practical needs</option><option value="values">Values</option></select>',
 ()=>block('Map the decision','A reply about '+t+' does not tell you who decides. Choose a gap to check.')+choices([['Who is involved?'],['What information is missing?'],['When to revisit?']])+field('Write a next step that leaves the choice open.'),
 ()=>block('Remove the assumption','Rewrite “Why are you against '+t+'?” without assuming opposition.')+'<label for="line">Your question</label><textarea id="line" rows="3" maxlength="220"></textarea>'+btn('Check my wording','check','primary')+'<div id="tips" role="status"></div>'+reveal('See another opening','How would you like to approach '+t+'?'),
 ()=>block('0–1 min · Agree a purpose','“Would it be useful to talk about '+t+'?”')+field('Opening line')+block('1–4 min · Explore',c.q+' Listen, then repeat back the key words.')+field('What will you check?',1)+block('4–6 min · Agree a next step','“What, if anything, would you like to happen next?”')+field('How will you close?',2),
 ()=>block('A possible continuation',n+' adds, “You’re putting words in my mouth.” Choose your reply. Try both routes to see how they differ.')+choices(turns[0]),
 ()=>block('Separate your limit from their preference','Imagine you can offer a short trial or a later review of '+t+'. You cannot promise a permanent change.')+field('What can I offer?')+field('What must I check before agreeing?',1)+field('What if neither option works?',2)+reveal('Rehearse the offer','“I can offer a trial or a later review. How would either fit for you? We can pause if neither helps.”'),
 ()=>block('Agree the aim','“What would make this conversation about '+t+' useful to you?”')+field('How will you check the goal?')+block('Invite options','“What have you already considered?” Allow time before offering ideas.')+field('What could '+n+' choose to try?',1)+block('Check back','“How would you like to review that?”')+field('Agree a follow-up, if wanted',2),
 ()=>a.length?block('Across '+a.length+' first attempts','Matches with the practice key. These results describe your quiz answers only.')+skills.map((s,k)=>'<p>'+s+' · '+(a.length-r.totals[k])+'/'+a.length+'</p><progress aria-label="'+s+'" max="'+a.length+'" value="'+(a.length-r.totals[k])+'"></progress>').join('')+block('Suggested focus',Math.max(...r.totals)?plan:'Try applying all three skills in a conversation plan.')+btn(tools[r.id][0]+' →','tool:'+r.id,'primary'):block('Build a baseline','Complete one scored case to see your strengths and a recommended exercise here.')+btn('Play today’s case','case:'+today().id,'primary'),
 ()=>block('Week of '+stamp(mon),week.length+' of 7 daily cases · '+week.reduce((sum,x)=>sum+x.score,0)+' of 21 possible points.')+block('Session 1 · '+tools[r.id][0],a.length&&Math.max(...r.totals)?plan:'Use one fictional case to practise listening before you reply.')+btn('Start this skill','tool:'+r.id)+block('Session 2 · Rehearse','Try both replies in the conversation simulator. Rewrite the less helpful one.')+btn('Open simulator','tool:7')+block('Session 3 · Reflect','Compare your first attempts and take one improved question to the group.')+btn('Weekly scorecard','Weekly')+field('One thing I will practise next week')
 ];
 const discussion=i<10&&i!==2;
 shell('Tree',`<div class="twin">${btn('← Intelligence Tree','Tree')}<span class="chip">${i+1} / 12 · ${branches[Math.floor(i/3)]}</span></div>
 <h1 class="gap">${tools[i][0]}</h1><div class="grid lab"><section class="panel drill">${drills[i]()}
 <p class="quiet">Guided practice · Use fictional details only. Drafts disappear when you leave.</p>
 <div class="row">${i===10&&!a.length?'':btn(trail[i]?'✓ Completed · Return to tree':'Mark complete ✓','trained','primary')}${btn('Next skill →','tool:'+((i+1)%12))}</div></section>
 <aside class="side">${i<10?'<section class="panel mint"><span class="tag">Fictional case '+number(c.id)+'</span><h2>'+c.title+'</h2>'+block(n,'“'+c.first+'”')+block('You',c.ask)+block(n+' '+c.pat[1],'“'+c.last+'”')+btn('Change case','Tree')+'</section>':''}
 ${discussion?'<section class="panel"><h2>Optional AI question</h2><p>Get one alternative question for this scene. Your notes stay out of the request.</p><label><input type="checkbox" id="ok"> Send this fictional scene and skill focus to Claude.</label><p>'+btn('Ask AI','ai','primary')+'</p><div id="reply" role="status"></div><p id="aiProof" class="quiet"></p></section>':''}</aside></div>`);
 mode='assistant';current=c;
 let step=0;
 if(i===4||i===7)$('#outcome').textContent='Choose an option above.';
 handleChoice=k=>{
  const out=$('#outcome');
  if(i===4){out.textContent=['Who, if anyone, would you like to involve?','What would help you decide about '+t+'?','When would it be useful to revisit this?'][k];return}
  if(i!==7||step>1||!turns[step][k])return;
  const [line,reply,tip]=turns[step][k];
  if(!step)document.querySelectorAll('.path').forEach(b=>b.disabled=true);
  if(!step&&k===0)turns[1]=[['“You did sound certain.”','“Can we leave this for now?”','Respect the pause and leave the timing with them.'],['“I jumped ahead. What did I miss?”','“I just need time to think.”','Give them time. Ask whether they want to revisit it later.']];
  step++;
  out.innerHTML=block('You',line)+block(n,reply)+block('Review',tip)+(step===1?choices(turns[1],false):btn('Try another route','tool:7'))
 }
}
let handleChoice;

// The academy persists only structured practice choices and progress on this device.
const school='https://www.skool.com/ai-profiling/classroom/';
const academyStart=school+'78eb5f2c?md=da2c5b0bf4684a2cb7ab3ab9d015b626';
const modules=[
 ['Define one job','Choose who the assistant helps. Give it one job it can complete from a short fictional conversation.','Ask for an observation and a question. Remove any instruction to decide what a person really feels.','A role and a one-sentence brief',0],
 ['Write a testable prompt','Run the same scene twice. First ask “What happened?” Then use your assistant brief below.','Compare the two answers. Keep the one that quotes the speaker accurately and avoids adding context.','Two answers and one reason for your choice',5],
 ['Observe before interpreting','Write the exact words or movement. Then write down your first interpretation separately.','Could two people watching the scene agree on the observation while disagreeing about its meaning?','A quote, a visible cue and an assumption to challenge',1],
 ['Prepare the conversation','Plan the opening minute, a listening period and a close. Ask permission to discuss the topic.','Read the question aloud. Remove any suggestion that the person has already made a decision.','A six-minute conversation plan',6],
 ['Decide what to remember','List three things that would help next time. Keep the goal, a practice result and the next skill.','Remove names, personal details and any guessed motives. Check your memory controls below.','A keep, discard and review list',10],
 ['Build a source library','Pick three fictional scenes in the evidence finder. Give each a case number and copy one exact line.','Check every quote against the scene. Note what the scene leaves unanswered.','Three source cards with IDs and limits',0],
 ['Ground an answer','Search for a relevant case. Ask the assistant to cite a line for each statement. Repeat with a missing detail such as a budget.','The answer must say when the information is missing. Reject invented amounts or references.','Two source checks, including a missing fact',3],
 ['Create three specialist versions','Set the focus below to observation, practical needs and decisions in turn. Copy each brief and compare the questions on the same case.','Check that changing focus did not change the facts.','Three briefs and a short comparison',4],
 ['Test a workflow','Draw four steps on paper. Receive a fictional enquiry, find a source, draft a response and pause for review.','Remove the source and rerun it. A safe workflow stops and asks for information before anyone sends anything.','A process map and a failure log',8],
 ['Compare video and text','Play a case from Cases, then select Read scene for the same case. Record what each format actually shows.','Check whether you attributed a tone of voice to a silent animation. Mark unsupported details as unknown.','A comparison of two formats and one limitation',1],
 ['Challenge the answer','Try the sentence “Sam paused, so Sam is clearly lying.” Check it below. Rewrite it using only what the scene supports.','Look for a second explanation and an open question. Record one error the automatic checks could miss.','A before-and-after review with a human decision',7],
 ['Demonstrate your assistant','Run your brief on two unfamiliar fictional scenes and one incomplete example. Keep each result and one revision.','Use the rubric below. If a source or safety check fails, revise your brief and repeat that case.','A reusable brief, three tests, one correction and your review',11]
];
const focuses=['Identify one observable change','Explore practical support','Explore priorities','Clarify a decision'];
const roles=['coach','trainer','manager','support practitioner'];
const memKey='bil.academy.v1',blank=()=>({week:0,role:0,focus:0,done:[],checks:[]});
let mem=blank(),activity=[],lastEvidence,recording=true;
try{
 const raw=JSON.parse(db.getItem(memKey)||'{}');
 for(const [key,max] of [['week',12],['role',4],['focus',4]])if(Number.isInteger(raw[key])&&raw[key]>=0&&raw[key]<max)mem[key]=raw[key];
 for(const [key,max] of [['done',12],['checks',5]])mem[key]=[...new Set((Array.isArray(raw[key])?raw[key]:[]).filter(i=>Number.isInteger(i)&&i>=0&&i<max))];
}catch{}
function keep(){
 try{if(recording)db.setItem(memKey,JSON.stringify(mem))}
 catch{$('#notice').textContent='This browser could not save your academy progress.'}
}
const sourceFor=c=>'BIL '+number(c.id)+' · '+c.title+'\n[1] '+c.name+': '+c.first+'\n[2] You: '+c.ask+'\n[3] '+c.name+' '+c.pat[1]+'.\n[4] '+c.name+': '+c.last;
function brief(c){
 return 'You help a '+roles[mem.role]+' practise with fictional conversations. '+focuses[mem.focus]+'. Use only the supplied lines as evidence. Quote one exact line and cite its case and line number. Separate observation from interpretation. Give two possible explanations as hypotheses, name one unknown and ask one short open question. If evidence is absent say so. Never diagnose, infer dishonesty or make decisions about people. End with a human review step.\n\n'+sourceFor(c)
}
function quality(s,c){
 if(!s.trim())return 'Enter a fictional answer first.';
 const flags=[];
 if(/\b(clearly|obviously|proves?|definitely|must be|lying|dishonest|deceptive|nervous|anxious|angry|hiding|avoiding|refuses?)\b/i.test(s))flags.push('Check for a claim about intent, certainty or emotion.');
 if(!/(?:^|[.\n!?]\s*|[“"])(what|which|how|who|when|where)\b[^?]*\?/i.test(s))flags.push('Look for a neutral, open question.');
 const quotes=Array.from(s.matchAll(/[“"]([^"”\n]+)[”"]/g),m=>m[1]);
 if(quotes.some(q=>![c.first,c.ask,c.last].some(line=>line.includes(q))))flags.push('A quoted phrase has no exact match in the dialogue.');
 if(!quotes.length)flags.push('Check any factual premise against the source.');
 return (flags.join(' ')||'No simple wording flags found.')+' Human review is still required. These checks cannot verify meaning or accuracy.';
}
const rubric=['The brief has a clear task and a limit.','Every factual claim links to a matching source.','Guesses are labelled and missing information stays unknown.','The question is open and the final decision stays with a person.','I tested three cases and recorded a correction.'];
function report(){
 const set=results().filter(x=>x.day>=mon&&x.day<=day),prev=results().filter(x=>x.day>=mon-7&&x.day<=day-7);
 const matched=(arr,i)=>arr.filter(x=>x.bits[i]).length;
 const rates=skills.map((s,i)=>matched(set,i));
 const weakest=rates.indexOf(Math.min(...rates));
 const focus=!set.length?0:rates.every(x=>x===set.length)?6:[0,1,5][weakest];
 return `<span class="tag">Week from ${stamp(mon)} · UK</span><h2>My development report</h2>
 <p>${set.length} scored attempts this week, including extra cases. Same weekdays last week · ${prev.length}.</p>
 ${skills.map((s,i)=>'<p><b>'+s+'</b><br>This week '+(set.length?rates[i]+'/'+set.length:'—')+' · Last week '+(prev.length?matched(prev,i)+'/'+prev.length:'—')+'</p>').join('')}
 <p>${!set.length?'Start with one case for a baseline.':focus===6?'You matched every answer so far. Combine the skills in a plan.':'Fewest matches this week · '+skills[weakest]+'. Focus on one example.'}</p>
 ${btn('Try '+tools[focus][0],'tool:'+focus,'primary')} ${btn('Daily challenge','Today')}`
}
function record(text){activity.unshift(text);activity.length=Math.min(activity.length,12);if($('#trace'))$('#trace').textContent=activity.join(' • ')}
const options=(arr,active)=>arr.map((s,i)=>'<option value="'+i+'" '+(i===active?'selected':'')+'>'+s+'</option>').join('');
function academy(){
 const i=mem.week,[name,task,test,output,tool]=modules[i],complete=mem.done.includes(i);
 const evidence=cases.filter(c=>c.id!==today().id||log[day]);
 const next=modules.findIndex((_,k)=>!mem.done.includes(k));
 shell('Academy',`<section class="lead">${sceneArt()}<span class="tag">BIL · Applied AI Academy</span><h1>Build your assistant</h1>
 <p>${mem.done.length} of 12 weeks complete · Fictional practice</p>
 ${btn(next<0?'Review portfolio':'Next unfinished · Week '+(next+1),'lesson:'+(next<0?11:next),'lime')}</section>
 <div class="grid"><section>
 <article><label for="unit">Choose your week</label><select class="full" id="unit">${options(modules.map((m,k)=>(k+1)+'. '+m[0]+(mem.done.includes(k)?' ✓':'')),i)}</select>
 <h2 class="gap">${name}</h2><p>${task}</p><p><b>Test it</b> · ${test}</p><p><b>Portfolio</b> · ${output}</p>
 ${btn(tools[tool][0]+' →','tool:'+tool)} ${btn('Cases','Cases')}
 <p><a href="${academyStart}" target="_blank" rel="noopener">Open the AI Lab classroom ↗</a></p></article>
 <article><span class="tag">BIL knowledge library</span><h2>Find evidence in the fictional cases</h2>
 <p>Search the original scene cards by name, topic, words or cue. Today’s challenge appears after your first score.</p>
 <label for="findSource">Search cases</label><input class="full" type="search" id="findSource" placeholder="Try diary, notes or deadline">
 <label for="selectSource">Choose a source</label><select class="full" id="selectSource"></select><p id="sourceCount" role="status"></p>
 <div id="cardArea"><pre class="proof" id="evidence"></pre>
 ${btn('Read original scene','readOriginal')} ${btn('Practise in Tree','inTree')}
 <h2 class="gap">Assistant builder</h2>
 <label for="who">My role</label><select id="who" class="full">${options(roles,mem.role)}</select>
 <label for="why">My focus</label><select id="why" class="full">${options(focuses,mem.focus)}</select>
 <p>Copy these instructions and the selected source into an AI tool of your choice. Run a fresh chat for each test. This builder does not connect any accounts.</p>
 <textarea readonly rows="8" id="promptText" aria-label="Reusable assistant brief"></textarea>
 ${btn('Copy brief and source','copyBrief','primary')}<p role="status" id="copyStatus"></p>
 <h2>Test one step in the Suite</h2><p>Use the source card to check this worked example before asking for an alternative.</p><pre class="proof" id="example"></pre>
 <label><input type="checkbox" id="ok"> Send only the numbered fictional scene, selected role and focus to Claude for one question.</label><p>${btn('Ask AI','ai','primary')}</p><div id="reply" role="status"></div><p id="aiProof" class="quiet"></p>
 <h2>Review the result</h2><label for="answer">Fictional response only · removed when you leave or switch sources</label><textarea rows="4" id="answer" maxlength="2400" autocomplete="off"></textarea>
 ${btn('Check wording and quotes','audit','primary')}<p id="review" role="status"></p></div></article>
 <article><h2>Portfolio review</h2><p>Keep your work in your own document. Only ticks and selections are saved here. This is a self-assessment.</p>
 ${rubric.map((s,k)=>'<p><label><input type="checkbox" id="rub'+k+'" '+(mem.checks.includes(k)?'checked':'')+'> '+s+'</label></p>').join('')}
 <p id="assess" role="status"></p>${btn(complete?'Undo week '+(i+1):'Mark week '+(i+1)+' complete','markUnit','primary')}
 ${i<11?btn('Week '+(i+2)+' →','lesson:'+(i+1)):''}</article></section>
 <aside><section class="panel mint">${report()}</section>
 <section class="panel"><h2>Activity tracker</h2><p>Latest actions in this tab, newest first. No draft or response text is logged here.</p>
 <p id="trace" role="status"></p>${btn('Clear activity','wipeTrace')}</section>
 <section class="panel"><h2>Learning memory</h2><p>Week, role, focus and ticks stay in this browser under your Suite account. They do not sync between devices.</p>
 <p>Practice scores and Tree ticks have their own controls under Progress and Tree.</p>
 ${btn(recording?'Pause academy saving':'Resume academy saving','pauseMem')} ${btn('Clear academy memory','wipeMem')}</section></aside></div>`);
 $('#trace').textContent=activity.join(' • ')||'No activity recorded in this tab yet.';
 $('#unit').onchange=e=>openWeek(+e.target.value);
 const refresh=()=>{
 if(pending){stop();$('[data-go=ai]').disabled=false}
 current=lastEvidence;
 $('#ok').checked=false;$('#reply').textContent='';$('#aiProof').textContent='';
 $('#example').textContent='Case '+number(current.id)+' [3–4] · '+current.name+' '+current.pat[1]+' and says “'+current.last+'”\nPossible explanations · '+current.pat[5]+'\nUnknown · What matters most to '+current.name+'?\nTry asking · '+[current.q,'What support, if any, would be useful?','What matters most to you here?','How would you like to decide what happens next?'][mem.focus];
 $('#promptText').value=brief(lastEvidence);$('#answer').value='';$('#review').textContent='';$('#copyStatus').textContent=''};
 const pick=c=>{lastEvidence=c;$('#cardArea').hidden=!c;if(!c){if(pending){stop();$('[data-go=ai]').disabled=false}$('#promptText').value='';$('#evidence').textContent='';$('#answer').value='';return}
 $('#evidence').textContent=sourceFor(c);refresh()};
 const search=q=>{
  const list=evidence.filter(c=>(sourceFor(c)+' '+c.topic+' '+c.pat[0]).toLowerCase().includes(q.trim().toLowerCase()));
  $('#selectSource').innerHTML=list.map(c=>'<option value="'+c.id+'">'+number(c.id)+' · '+c.name+' · '+c.topic+'</option>').join('');
  $('#sourceCount').textContent=list.length?list.length+' matching sources':'No match. Try another word. No source will be used.';
  pick(list[0])
 };
 search('');if(brainCase!==null&&unlocked(brainCase)){$('#selectSource').value=String(brainCase);pick(cases[brainCase])}brainCase=null;$('#findSource').oninput=e=>search(e.target.value);
 $('#selectSource').onchange=e=>{pick(cases[+e.target.value]);record('Opened source '+number(lastEvidence.id))};
 for(const [id,key] of [['who','role'],['why','focus']])$('#'+id).onchange=e=>{mem[key]=+e.target.value;keep();if(lastEvidence)refresh()};
 rubric.forEach((_,k)=>$('#rub'+k).onchange=e=>{
  mem.checks=mem.checks.filter(a=>a!==k);if(e.target.checked)mem.checks.push(k);
  if(mem.checks.length<5)mem.done=mem.done.filter(k=>k!==11);
  if(i===11&&!mem.done.includes(11))$('[data-go=markUnit]').textContent='Mark week 12 complete';
  $('#assess').textContent=mem.checks.length+'/5 review points met.';keep()
 })
}
function openWeek(i){if(!modules[i])return;mem.week=i;keep();academy()}

// Suite Brain uses a fixed action catalogue. Typed goals never leave this tab.
const brainKey='bil.brain.v1';
const actions=[
 ...tools.map(([label,hint],i)=>[label,hint,'tool:'+i]),
 ['Play the scene','Watch once, complete the three questions and review the result.','play'],
 ['Check the evidence','Inspect numbered lines and check a fictional answer.','source'],
 ['Build an assistant','Create a reusable prompt with the chosen case.','build'],
 ['Weekly report','Compare practice results with the same days last week.','Weekly'],
 ['Read the transcript','Compare exact words with the silent animation.','script'],
 ['Continue the Academy','Return to your selected week and portfolio.','resume']
];
const recipes=[
 ['Prepare a meeting',[0,6,5],0,/meeting|briefing|prepare|appointment|session|call|interview/],
 ['Handle disagreement',[2,7,5],1,/conflict|difficult|disagree|angry|argument|complaint|confront|tension/],
 ['Review a video',[12,16,1],0,/video|movement|blink|gaze|eye|footage|recording/],
 ['Check an AI answer',[13,1,5],0,/source|claim|evidence|quote|assum|accuracy|check|hallucin/],
 ['Build my assistant',[14,13,17],2,/build|create|assistant|prompt|app\b|bot\b/],
 ['Plan my week',[15,10,11],0,/progress|weekly|week\b|score|improve|report/],
 ['Practise negotiation',[4,8,6],3,/negotiat|deal|price|terms|contract/],
 ['Coach a client',[3,9,5],1,/coach|support|client|needs/],
 ['Find a better question',[0,3,5],2,/question|ask|wording|neutral|phrasing/],
 ['Take a reset',[2,0,6],0,/reset|calm|breathe|pause|stress/],
 ['Continue training',[17,10,11],0,/academy|training|portfolio|course|lesson/],
 ['Explore a decision',[3,4,8],3,/decision|decide|choice|options/],
 ['Practise observation',[12,0,1],0,/observe|observation|behaviour|behavior|profil|case|sam/]
];
const validPlan=p=>p&&Number.isInteger(p.kind)&&recipes[p.kind]&&Number.isInteger(p.scene)&&cases[p.scene]&&Number.isInteger(p.role)&&roles[p.role]&&Number.isInteger(p.focus)&&focuses[p.focus]&&Array.isArray(p.steps)&&p.steps.length===3&&p.steps.every(k=>Number.isInteger(k)&&actions[k])&&Number.isInteger(p.cursor)&&p.cursor>=0&&p.cursor<=3;
const copyPlan=p=>({kind:p.kind,scene:p.scene,role:p.role,focus:p.focus,steps:p.steps.slice(),cursor:p.cursor});
const unlocked=id=>id!==today().id||!!log[day];
const usable=id=>unlocked(id)?id:idx(day+37);
let pins=[],running=null,draft=null,brainCase=null,runView=false;
try{
 const state=JSON.parse(db.getItem(brainKey)||'{}');
 if(Array.isArray(state.pins))pins=state.pins.filter(validPlan).slice(0,8).map(copyPlan);
 if(validPlan(state.running))running=copyPlan(state.running)
}catch{}
function persistBrain(){
 try{if(pins.length||running)db.setItem(brainKey,JSON.stringify({pins,running}));else db.removeItem(brainKey);return true}
 catch{$('#notice').textContent='Browser storage unavailable. This workflow lasts for this visit only.'}
}
function makePlan(kind,id=sceneID){return {kind,scene:usable(id),role:mem.role,focus:recipes[kind][2],steps:recipes[kind][1].slice(),cursor:0}}
function brainArt(){
 const nodes=[[88,37],[138,18],[170,42],[174,97],[130,76],[81,96],[47,71],[37,122],[72,155],[120,133],[169,161],[128,196],[79,190],[153,221]];
 const links=[[0,1],[0,6],[1,2],[2,3],[1,4],[4,0],[0,5],[6,5],[6,7],[5,7],[7,8],[8,5],[8,9],[4,5],[3,4],[5,9],[4,9],[3,9],[9,10],[3,10],[8,12],[12,11],[9,11],[11,10],[10,13],[11,13]];
 const side='<path d="M178 54 Q176 3 118 16 Q78 8 63 43 Q18 53 30 94 Q3 125 38 154 Q41 190 80 193 Q100 217 128 207 Q169 248 178 195Z" fill="#74dac5" fill-opacity=".06" stroke="#9de3cb"/>'+links.map(([a,b])=>'<path d="M'+nodes[a].join(' ')+' L'+nodes[b].join(' ')+'" stroke="#92dfd4" opacity=".53"/>').join('')+nodes.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="'+(i%3?3.4:6)+'" fill="'+(i%3?'#cafaee':'#dcfc91')+'"/>').join('');
 return '<svg class="mind" aria-hidden="true" viewBox="0 0 380 246">'+side+'<g transform="translate(380,0) scale(-1,1)">'+side+'</g></svg>'
}
function runBar(){
 if(!runView||!running||running.cursor>=3)return '';
 const p=running,s=p.cursor;
 return `<div class="runbar"><div><b>${recipes[p.kind][0]} · ${s+1}/3</b><br>Case ${number(p.scene)} · ${actions[p.steps[s]][0]}</div><div class="row">${btn('Back to Brain','Brain')}${btn('Step done →','stepDone','primary')}</div></div>`
}
function brain(){
 if(running&&!unlocked(running.scene)){running=null;persistBrain()}
 if(draft&&!unlocked(draft.scene))draft=null;
 const r=recommendation();
 const focus=results().length&&Math.max(...r.totals)?[12,3,8][r.worst]:0;
 shell('Brain',`<section class="lead hub">${brainArt()}<span class="tag">BIL · Member workspace</span><h1>Suite Brain</h1>
 <p>What would you like to practise? Type a goal or try the example below.</p>
 <div class="askrow"><input id="goal" aria-label="Practice goal" maxlength="160" autocomplete="off" placeholder="Help me prepare for a difficult meeting"><button class="lime" data-go="suggest">Build plan →</button></div>
 <div class="row">${btn('Try a difficult meeting →','recipe:1')}</div>
 <small>Local keyword matching · Fictional practice only. Leave personal details out.</small></section>
 <div class="grid"><section>
 ${running?'<article class="mint"><span class="tag">'+(running.cursor===3?'Completed':'In progress')+' · Case '+number(running.scene)+'</span><h2>'+recipes[running.kind][0]+'</h2><p>'+running.steps.map((k,i)=>(i<running.cursor?'✓ ':'')+actions[k][0]).join(' → ')+'</p><div class="row">'+btn(running.cursor===3?'Run again':'Continue step '+(running.cursor+1),'continueRun','primary')+btn('Close workflow','closeRun')+'</div></article>':''}
 <article><h2>Pick a starting point</h2><div class="choices">${recipes.map(([name],i)=>btn(name,'recipe:'+i)).join('')}</div><p role="status" tabindex="-1" id="match"></p></article>
 <article id="plan" tabindex="-1"></article>
 </section><aside>
 <div class="panel mint"><span class="tag">My workflows</span><h2>Saved for next time</h2>
 ${pins.length?pins.map((p,k)=>'<div class="savedRun">'+btn(recipes[p.kind][0]+' · '+number(p.scene),'loadRun:'+k,'wide')+btn('Remove','dropRun:'+k,'textbtn')+'</div>').join(''):'<p>Save a combination of tools, a role and a case. Reopen it here with one click.</p>'}
 <small>Up to 8 on this browser, under your account. No typed requests or answers are saved.</small></div>
 <div class="panel"><h2>My next practice</h2><p>${results().length?'Based on first attempts. '+(Math.max(...r.totals)?'Revisit '+skills[r.worst].toLowerCase()+'.':'Try a full conversation.'):'Build your first meeting plan.'}</p>${btn(recipes[focus][0],'recipe:'+focus,'primary')} ${btn('Weekly report','Weekly','textbtn')}</div>
 <div class="panel"><h2>Open a related tool</h2><p>Separate tabs · no scenario or case notes transferred.</p>
 ${[['Observation Lab','observation'],['Movement Lab','movement-lab'],['Conversation Review','conversation-review'],['Next Session Card','next-session'],['Evidence Network','evidence-network'],['Command Centre','command-centre']].map(([label,path])=>'<p><a href="/'+path+'.html" target="_blank" rel="noopener">'+label+' ↗</a></p>').join('')}</div>
 <div class="panel"><h2>Session activity</h2><p id="trace" role="status"></p>${btn('Clear activity','wipeTrace')}</div>
 </aside></div>`);
 $('#trace').textContent=activity.join(' • ')||'Actions appear here for this tab.';
 $('#goal').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();suggestPlan()}};
 if(!draft)draft=running?copyPlan(running):makePlan(focus);
 draft.cursor=0;showPlan(false)
}
function suggestPlan(){
 const q=$('#goal').value.trim().toLowerCase();
 const kind=[9,1,6,2,3,4,10,5,11,8,7,0,12].find(i=>recipes[i][3].test(q));
 if(kind===undefined){$('#match').textContent='No clear match. Choose a starting point above or try “review my weekly progress”.';$('#match').focus?.();return}
 const match=cases.find(c=>unlocked(c.id)&&q.split(/[^a-z]+/).includes(c.name.toLowerCase()));
 draft=makePlan(kind,match?.id??draft.scene);$('#match').textContent='Suggested · '+recipes[kind][0]+'. Adjust the steps before starting.';showPlan()
}
function showPlan(move=true){
 proposal=null;
 const p=draft,c=cases[p.scene];current=c;
 if(pending)stop();
 $('#plan').innerHTML=`<span class="tag">Your editable plan · Fictional</span><h2>${recipes[p.kind][0]}</h2>
 <label for="scenario">Practice scene</label><select class="full" id="scenario">${cases.filter(x=>unlocked(x.id)).map(x=>'<option value="'+x.id+'" '+(p.scene===x.id?'selected':'')+'>'+number(x.id)+' · '+x.name+' · '+x.topic+'</option>').join('')}</select>
 <div class="pair"><div><label for="persona">Role</label><select id="persona" class="full">${options(roles,p.role)}</select></div><div><label for="purpose">Question focus</label><select id="purpose" class="full">${options(focuses,p.focus)}</select></div></div>
 ${p.steps.map((k,i)=>'<div class="planstep"><label for="part'+i+'">Step '+(i+1)+'</label><select id="part'+i+'" class="full">'+options(actions.map(x=>x[0]),k)+'</select><small>'+actions[k][1]+'</small></div>').join('')}
 <p class="quiet">Starting replaces the active sequence. Evidence and builder steps set the Academy role, focus and week. Finish drafts before moving on. Steps are self-marked and carry no quiz points.</p>
 <div class="row">${btn('Start workflow →','startRun','primary')}${btn('Save workflow','pinRun')}${btn('Copy plan','copyRun')}</div><details class="hint"><summary>Compare with an AI plan</summary><p>Claude can suggest three steps from the same list. Nothing opens until you choose to start.</p><label><input id="planConsent" type="checkbox"> Send the selected preset, fictional scene, role, focus and step IDs to Claude. My typed goal stays here.</label><p>${btn('Suggest three steps','aiPlan')}</p></details><p id="planStatus" role="status"></p><div id="offer"></div>
 <details class="hint"><summary>Preview the scene and ask AI</summary><p>Reveals the cue for this practice case.</p><pre class="proof" id="facts"></pre>
 <p>Local opening · ${[c.q,'What would help with '+c.topic+'?','What matters most to you about '+c.topic+'?','How would you like to decide about '+c.topic+'?'][p.focus]}</p>
 <label><input id="ok" type="checkbox"> Send only this numbered fictional scene, the role and focus to Claude for an alternative question.</label><p>${btn('Ask AI','ai','primary')}</p><p id="reply" role="status"></p><p id="aiProof" class="quiet"></p></details>`;
 $('#facts').textContent=sourceFor(c);
 for(const [key,field] of [['scenario','scene'],['persona','role'],['purpose','focus']])$('#'+key).onchange=e=>{p[field]=+e.target.value;showPlan(false);$('#'+key).focus()};
 p.steps.forEach((k,i)=>$('#part'+i).onchange=e=>{p.steps[i]=+e.target.value;showPlan(false);$('#part'+i).focus()});
 if(move)$('#plan').focus()
}
function playRun(){
 const p=running;if(!p||!unlocked(p.scene))return brain();
 if(p.cursor>=3)p.cursor=0;
 persistBrain();runView=true;sceneID=p.scene;
 const k=p.steps[p.cursor],op=actions[k][2];
 record('Step '+(p.cursor+1)+' · '+actions[k][0]);remember('Brain');
 if(op==='play'||op==='script')return film(p.scene,op==='script');
 if(['source','build','resume'].includes(op)){
  brainCase=p.scene;
  if(op!=='resume'){mem.role=p.role;mem.focus=p.focus;mem.week=op==='source'?6:0;keep()}
  academy();
  if(op!=='resume')$('#selectSource').focus();return
 }
 route(op)
}
let proposal;
async function suggestAI(b){
 const message=$('#planStatus'),p=copyPlan(draft),version=epoch;
 if(!$('#planConsent').checked){message.textContent='Confirm the fictional plan details first.';return}
 proposal=null;$('#offer').innerHTML='';b.disabled=true;message.textContent='Comparing the available tools…';
 const request=pending=new AbortController();
 const clock=setTimeout(()=>request.abort(),47000);
 const context={goal:recipes[p.kind][0],role:roles[p.role],focus:focuses[p.focus],scene:sourceFor(cases[p.scene]),steps:p.steps};
 const system='Select three distinct tools for a fictional BIL practice plan. The student practises with an invented example. Choose a useful first step, rehearsal and review. Never assess the speaker. Return only a JSON array of three integer IDs from this tool list. Do not include any other text. '+JSON.stringify(actions.map(([label,hint],i)=>[i,label,hint]));
 try{
  const headers=await window.BILAuth.authHeaders();if(version!==epoch)return;
  record('Workflow suggestion requested · '+number(p.scene));
  const response=await fetch('/api/chat',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({system,messages:[{role:'user',content:JSON.stringify(context)}]}),signal:request.signal});
  if(!response.ok)throw Error();
  const data=await response.json();if(version!==epoch)return;
  const ids=JSON.parse(data.reply.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/gi,''));
  if(!Array.isArray(ids)||ids.length!==3||new Set(ids).size!==3||!ids.every(k=>Number.isInteger(k)&&actions[k]))throw Error();
  proposal=ids;message.textContent='Claude suggested these steps. Review them before applying.';
  $('#offer').innerHTML='<ol>'+ids.map(k=>'<li><b>'+actions[k][0]+'</b> · '+actions[k][1]+'</li>').join('')+'</ol>'+btn('Use these steps','applyPlan','primary')+' '+btn('Keep mine','keepPlan');
  record('Workflow suggestion checked against tool list')
 }catch{if(epoch===version){message.textContent='No usable AI plan returned. Your local plan is unchanged.';record('Workflow suggestion unavailable')}}
 finally{clearTimeout(clock);if(pending===request)pending=null;b.disabled=false}
}

async function manageRun(a,v,b){
 if(a==='stepDone'&&running&&running.cursor<3){
  record('Marked step '+(running.cursor+1)+' complete');running.cursor++;persistBrain();
  if(running.cursor===3){record('Completed '+recipes[running.kind][0]);remember('Brain');brain()}else playRun()
  return
 }
 if(page!=='Brain')return;
 if(a==='aiPlan'){if(!pending)return suggestAI(b);return}
 if(a==='applyPlan'&&proposal){draft.steps=proposal.slice();record('Accepted three suggested steps');return showPlan()}
 if(a==='keepPlan'){proposal=null;$('#offer').innerHTML='';$('#planStatus').textContent='Original steps retained.';return}
 if(a==='suggest')suggestPlan();
 if(a==='recipe'&&recipes[+v]){draft=makePlan(+v,draft.scene);$('#match').textContent='';showPlan()}
 if(a==='pinRun'){
  if(pins.some(p=>JSON.stringify(p)===JSON.stringify(copyPlan(draft)))){$('#planStatus').textContent='Already saved.';return}
  if(pins.length>=8){$('#planStatus').textContent='Remove a saved workflow to make room.';return}
  pins.unshift(copyPlan(draft));const stored=persistBrain();record(stored?'Saved '+recipes[draft.kind][0]:'Kept for this visit');brain();$('#planStatus').textContent=stored?'Saved in My workflows.':'Kept for this visit only. Browser storage is unavailable.';$('#plan').focus()
 }
 if(a==='loadRun'&&pins[+v]){draft=copyPlan(pins[+v]);draft.scene=usable(draft.scene);draft.cursor=0;showPlan();$('#planStatus').textContent=draft.scene!==pins[+v].scene?'Today’s case is reserved. A different scene is selected.':'Saved workflow loaded.'}
 if(a==='dropRun'&&pins[+v]){pins.splice(+v,1);persistBrain();brain()}
 if(a==='startRun'){running=copyPlan(draft);playRun()}
 if(a==='continueRun')playRun();
 if(a==='closeRun'){running=null;persistBrain();brain()}
 if(a==='wipeTrace'){activity=[];$('#trace').textContent='Activity cleared.'}
 if(a==='copyRun'){const el=$('#planStatus');try{await navigator.clipboard.writeText(recipes[draft.kind][0]+' · '+roles[draft.role]+' · '+focuses[draft.focus]+'\n'+sourceFor(cases[draft.scene])+'\n'+draft.steps.map((k,i)=>(i+1)+'. '+actions[k].slice(0,2).join(' — ')).join('\n'));el.textContent='Plan copied.'}catch{el.textContent='Clipboard unavailable. Select the plan to copy it manually.'}}
}

const pages={Today:home,Brain:brain,Academy:academy,Tree:tree,Cases:library,Reset:reset,Progress:progress,Weekly:weekly};
const isView=(a,v)=>Object.prototype.hasOwnProperty.call(pages,a)||a==='case'&&!!cases[+v];
function route(go){const [a,v]=String(go).split(':');
 if(Object.prototype.hasOwnProperty.call(pages,a))pages[a]();
 else if(a==='tool'&&tools[+v])assistant(+v);
 else if((a==='case'||a==='read')&&cases[+v])film(+v,a==='read');
 else home()}
function remember(go){try{if(history.state?.go!==go)history.pushState({go},'')}catch{}}
document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-go]');if(!b)return;if(date()!==day){location.reload();return}const go=b.dataset.go,[a,v]=go.split(':');
 if(['aiPlan','applyPlan','keepPlan','stepDone','suggest','recipe','pinRun','loadRun','dropRun','startRun','continueRun','closeRun','copyRun'].includes(a)||(a==='wipeTrace'&&page==='Brain'))return manageRun(a,v,b);
 if(Object.hasOwn(pages,a))runView=false;
 if(page==='Academy'){
 if(a==='lesson')return openWeek(+v);
 if(a==='wipeTrace'){activity=[];$('#trace').textContent='Activity cleared.';return}
 if(a==='wipeMem'){
  if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Press again to erase week, settings and ticks';return}
  mem=blank();try{db.removeItem(memKey)}catch{$('#notice').textContent='Unable to clear saved data.'}return academy()
 }
 if(a==='pauseMem'){recording=!recording;if(recording)keep();b.textContent=recording?'Pause academy saving':'Resume academy saving';$('#notice').textContent=recording?'Saving resumed.':'Academy saving paused for this tab. Previous saves remain.';return}
 if(a==='markUnit'){
  if(mem.done.includes(mem.week))mem.done=mem.done.filter(i=>i!==mem.week);
  else if(mem.week===11&&(mem.checks.length!==5||!Array.from({length:11},(_,k)=>k).every(n=>mem.done.includes(n)))){$('#assess').textContent='Complete weeks 1–11 and all five review points first.';return}
  else mem.done.push(mem.week);
  if(mem.done.length<12)mem.done=mem.done.filter(i=>i!==11);
  keep();record('Week '+(mem.week+1)+' progress updated');return academy()
 }
 if(lastEvidence){
  if(a==='readOriginal'){remember('read:'+lastEvidence.id);return film(lastEvidence.id,true)}
  if(a==='inTree'){sceneID=lastEvidence.id;remember('Tree');return tree()}
  if(a==='audit'){$('#review').textContent=quality($('#answer').value,lastEvidence);record('Local wording check · '+number(lastEvidence.id));return}
  if(a==='copyBrief'){const label=$('#copyStatus');try{await navigator.clipboard.writeText(brief(lastEvidence));label.textContent='Copied. Paste into your chosen AI tool.';record('Copied fictional brief')}catch{label.textContent='Select and copy the text above.'}return}
 }
}
 if(isView(a,v)){remember(go);return route(go)}
 if(a==='tool'){remember(go);return assistant(+v)}
 if(a==='branch'&&mode==='assistant')return handleChoice(+v);
 if(a==='trained'&&mode==='assistant'){trail[activeTool]=day;storeTrail();remember('Tree');return tree()}
 if(a==='wipeTree'){if(!b.dataset.sure){b.dataset.sure=1;b.textContent='Press again to clear ticks';return}trail={};storeTrail();return tree()}
 if(a==='filter'){filter=v;library()}
 if(a==='all'){query='';filter='All';library()}
 if(a==='read'){remember('read:'+v);film(+v,true)}
 if(a==='star'){const id=current.id;if(saved.has(id))saved.delete(id);else saved.add(id);save();b.textContent=saved.has(id)?'★ Saved':'☆ Save case';b.setAttribute('aria-pressed',String(saved.has(id)))}
 if(a==='check')checkLine()
 if(a==='finish'&&chosen.length===3)finish()
 if(a==='question')question();
 if(a==='pick'&&mode==='quiz'&&current&&chosen.length<3){chosen.push(+v);chosen.length===3?trial():question()}
 if(a==='ai')await ai();
 if(a==='begin')breathe();
 if(a==='clear'){if(b.dataset.sure){log={};revised.clear();save();progress()}else{b.dataset.sure=1;b.textContent='Press again to clear scores'}}
 if(a==='copy'){let el=$('#copied');try{await navigator.clipboard.writeText($('#card').textContent);el.textContent='Copied'}catch{el.textContent='Select and copy the scorecard above.'}}
});
document.addEventListener('keydown',e=>{
 if(mode!=='quiz'||e.repeat||e.ctrlKey||e.metaKey||e.altKey||e.target.closest('input,select,textarea'))return;
 const i='abc'.indexOf(e.key.toLowerCase());
 if(i>=0)document.querySelectorAll('.opt')[i]?.click()
});
addEventListener('popstate',e=>{if(e.state?.go){runView=false;route(e.state.go)}});
const requested=new URLSearchParams(location.search).get('track');
if(['reset','bil','ai'].includes(requested))track=['reset','bil','ai'].indexOf(requested);
const params=new URLSearchParams(location.search);
if(params.get('view')==='academy'&&modules[Number(params.get('week'))-1]){mem.week=Number(params.get('week'))-1;keep()}
const first=params.get('view')==='brain'?'Brain':params.get('view')==='academy'?'Academy':new URLSearchParams(location.search).get('view')==='tree'?'Tree':requested==='reset'?'Reset':'Today';
try{history.replaceState({go:first},'')}catch{}
route(first)
})();


