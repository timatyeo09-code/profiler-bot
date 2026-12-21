import {normaliseCard, completion} from './next-session-core.js';

// Only a separately confirmed action crosses into a follow-up. Card notes and
// approval stay in memory; only reviewed fields enter an explicit handoff.
const fail=message=>{throw new Error(message);};
function text(value,label,max,{multiline=false,optional=false}={}){
  if(typeof value!=='string')fail(label+' must be text.');
  const clean=value.trim().replace(/\r\n?/g,'\n');
  if(!optional&&!clean)fail('Add '+label.toLowerCase()+'.');
  if(clean.length>max)fail(label+' is too long.');
  if((multiline?/[\u0000-\u0008\u000b-\u001f\u007f]/:/[\u0000-\u001f\u007f]/).test(clean))fail(label+' contains unsupported line breaks or control characters.');
  return clean;
}
function recipient(value){
  const clean=text(value,'Recipient',254,{optional:true});
  if(clean&&!/^[A-Z0-9.!#$%&'*+\/=\?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+$/i.test(clean))fail('Enter one email address, without a name, extra recipients or other fields.');
  return clean;
}
export function normaliseFollowupDraft(value){
  if(!value||typeof value!=='object')fail('Prepare a follow-up first.');
  return {recipient:recipient(value.recipient),subject:text(value.subject,'Email subject',160),body:text(value.body,'Email message',4000,{multiline:true}),
    reminderTitle:text(value.reminderTitle,'Reminder title',160),localDateTime:text(value.localDateTime,'Reminder date and time',16,{optional:true})};
}
export function makeFollowupDraft(agreedAction){
  const action=text(agreedAction,'Agreed action',2000,{multiline:true});
  return {recipient:'',subject:'Our agreed next step',body:'Hello,\n\nFollowing our conversation, we agreed:\n'+action+'\n\nPlease let me know if I have misunderstood anything.\n\nBest wishes',
    reminderTitle:'Check the agreed next step',localDateTime:''};
}
function zoneFormatter(timeZone){
  try{return new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});}
  catch{fail('Your time zone could not be checked. Reload after checking your device time-zone settings.');}
}
function localParts(formatter,date){
  const p=Object.fromEntries(formatter.formatToParts(date).map(({type,value})=>[type,value]));
  return [p.year,p.month,p.day,p.hour,p.minute,p.second].map(Number);
}
// Resolve a local wall-clock time against its IANA zone, rejecting both DST gaps
// and duplicate times rather than silently choosing an unintended instant.
export function reminderInstant(localDateTime,timeZone,now=new Date()){
  const value=text(localDateTime,'Reminder date and time',16),match=/^(20\d{2})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if(!match)fail('Choose a complete reminder date and time between 2000 and 2099.');
  const [year,month,day,hour,minute]=match.slice(1).map(Number),naive=Date.UTC(year,month-1,day,hour,minute),check=new Date(naive);
  if(check.getUTCFullYear()!==year||check.getUTCMonth()!==month-1||check.getUTCDate()!==day||check.getUTCHours()!==hour||check.getUTCMinutes()!==minute)fail('Choose a valid reminder date and time.');
  if(typeof timeZone!=='string'||!timeZone)fail('Your device time zone is unavailable.');
  const formatter=zoneFormatter(timeZone),offsets=new Set(),matches=[];
  for(let hours=-36;hours<=36;hours+=6){
    const sample=naive+hours*3600000,[y,m,d,h,min,s]=localParts(formatter,new Date(sample));
    offsets.add(Date.UTC(y,m-1,d,h,min,s)-sample);
  }
  for(const offset of offsets){
    const candidate=new Date(naive-offset),parts=localParts(formatter,candidate);
    if(parts.join(',')===[year,month,day,hour,minute,0].join(','))matches.push(candidate);
  }
  if(!matches.length)fail('That time does not exist because the clocks change. Choose a different local time.');
  if(matches.length!==1)fail('That time occurs twice because the clocks change. Choose a different local time.');
  const current=new Date(now);if(!Number.isFinite(current.getTime()))fail('The current time could not be checked.');
  if(matches[0]<=current)fail('Choose a reminder time in the future.');
  return matches[0];
}
export function escapeCalendarText(value){return value.replace(/\\/g,'\\\\').replace(/\r\n?|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');}
export function foldCalendarLine(line){
  const encoder=new TextEncoder();let output='',part='',size=0;
  for(const char of line){const length=encoder.encode(char).length;if(size+length>75){output+=part+'\r\n';part=' ';size=1;}part+=char;size+=length;}
  return output+part;
}
const calendarDate=date=>date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
function calendarFile(draft,action,timeZone,now,uid){
  const start=reminderInstant(draft.localDateTime,timeZone,now),end=new Date(start.getTime()+15*60000);
  if(typeof uid!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(uid))fail('A reminder identifier could not be created. Try again.');
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//AI Profiling Lab//Reviewed Follow-up//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH',
    'BEGIN:VEVENT','UID:'+uid+'@ai-profiling-lab','DTSTAMP:'+calendarDate(new Date(now)),'DTSTART:'+calendarDate(start),'DTEND:'+calendarDate(end),
    'SUMMARY:'+escapeCalendarText(draft.reminderTitle),'DESCRIPTION:'+escapeCalendarText('Review the agreed next step:\n'+action),'CLASS:PRIVATE',
    'BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY','DESCRIPTION:Follow-up reminder','END:VALARM','END:VEVENT','END:VCALENDAR'];
  return lines.map(foldCalendarLine).join('\r\n')+'\r\n';
}
export function createFollowupFlow({timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone,now=()=>new Date(),id=()=>globalThis.crypto.randomUUID()}={}){
  let agreement=null,approval=null;
  const cardKey=card=>JSON.stringify(normaliseCard(card,{complete:true}));
  function current(card,revision){
    if(!agreement||agreement.revision!==revision||agreement.card!==cardKey(card))fail('The card or agreement changed. Confirm the agreed action again.');
  }
  function checked(card,revision,value){
    current(card,revision);const draft=normaliseFollowupDraft(value);
    if(!approval||approval!==JSON.stringify(draft))fail('Review the current follow-up and confirm it before opening or downloading.');
    return draft;
  }
  return Object.freeze({
    prepare({card,revision,action,confirmed}){
      agreement=null;approval=null;
      if(confirmed!==true)fail('Confirm the action agreed in the conversation first.');
      if(!Number.isSafeInteger(revision)||revision<0)fail('The card version could not be checked.');
      const key=cardKey(card),clean=text(action,'Agreed action',2000,{multiline:true});
      agreement={card:key,revision,action:clean};return makeFollowupDraft(clean);
    },
    invalidateCard(){agreement=null;approval=null;},
    edit(){approval=null;},
    approve({card,revision,draft,confirmed}){
      approval=null;current(card,revision);
      if(confirmed!==true)fail('Confirm that you have reviewed this follow-up.');
      const clean=normaliseFollowupDraft(draft);
      if(clean.localDateTime)reminderInstant(clean.localDateTime,timeZone,now());
      approval=JSON.stringify(clean);return clean;
    },
    emailLink({card,revision,draft}){
      const clean=checked(card,revision,draft);if(!clean.recipient)fail('Enter the recipient, then review and confirm the follow-up again.');
      const url='mailto:'+encodeURIComponent(clean.recipient)+'?subject='+encodeURIComponent(clean.subject)+'&body='+encodeURIComponent(clean.body);
      if(url.length>8000)fail('This message is too long to open reliably in an email app. Shorten it, then confirm again.');
      return url;
    },
    calendar({card,revision,draft}){return calendarFile(checked(card,revision,draft),agreement.action,timeZone,now(),id());},
    get agreed(){return !!agreement;},get approved(){return !!approval;},timeZone
  });
}

export function mountFollowupForm({doc,win,snapshot,getRevision,available,download}){
  const $=id=>doc.getElementById(id),flow=createFollowupFlow(),draftFields={recipient:$('followupRecipient'),subject:$('followupSubject'),body:$('followupBody'),reminderTitle:$('reminderTitle'),localDateTime:$('reminderWhen')};
  const readDraft=()=>Object.fromEntries(Object.entries(draftFields).map(([key,input])=>[key,input.value]));
  const message=(value,error=false)=>{$('followupStatus').textContent=value;$('followupStatus').className='status'+(error?' error':'');};
  const gate=()=>{for(const id of ['openFollowupEmail','downloadFollowupReminder'])$(id).disabled=!flow.approved;};
  $('reminderZone').textContent=flow.timeZone+' · your device time zone';
  function clearAgreement({clearAction=false}={}){
    flow.invalidateCard();$('agreementConfirmed').checked=false;$('followupReviewed').checked=false;$('followupDraft').hidden=true;
    for(const field of Object.values(draftFields))field.value='';if(clearAction)$('agreedAction').value='';gate();
  }
  function datePreview(){
    const value=draftFields.localDateTime.value;
    if(!value){$('reminderPreview').textContent='Optional: add a date and time to download a 15-minute calendar reminder.';return;}
    try{const date=reminderInstant(value,flow.timeZone);$('reminderPreview').textContent='Reminder: '+new Intl.DateTimeFormat('en-GB',{timeZone:flow.timeZone,dateStyle:'full',timeStyle:'long'}).format(date)+'.';}
    catch(error){$('reminderPreview').textContent=error.message;}
  }
  $('agreedAction').addEventListener('input',()=>{clearAgreement();message('Confirm the agreed action before preparing a new draft.');});
  $('agreementConfirmed').addEventListener('change',()=>{if(!$( 'agreementConfirmed').checked){clearAgreement();message('Agreement confirmation removed. Nothing has been opened or sent.');}});
  $('prepareFollowup').addEventListener('click',()=>{
    if(!available())return;
    try{const draft=flow.prepare({card:snapshot(),revision:getRevision(),action:$('agreedAction').value,confirmed:$('agreementConfirmed').checked});
      for(const [key,input] of Object.entries(draftFields))input.value=draft[key];$('followupDraft').hidden=false;$('followupReviewed').checked=false;gate();datePreview();
      message('Draft prepared from the confirmed action. Review the message and any reminder details below. Nothing has been sent or scheduled.');draftFields.recipient.focus();
    }catch(error){gate();message(error.message,true);}
  });
  for(const input of Object.values(draftFields))input.addEventListener('input',()=>{flow.edit();$('followupReviewed').checked=false;gate();datePreview();message('Follow-up changed. Review and confirm this version before opening or downloading.');});
  $('followupReviewed').addEventListener('change',()=>{flow.edit();gate();});
  $('confirmFollowup').addEventListener('click',()=>{
    if(!available())return;
    try{flow.approve({card:snapshot(),revision:getRevision(),draft:readDraft(),confirmed:$('followupReviewed').checked});gate();message('This version is confirmed. Choose an email draft or a reminder download. You still send or save it in your chosen app.');}
    catch(error){gate();message(error.message,true);}
  });
  $('openFollowupEmail').addEventListener('click',()=>{
    if(!available())return;
    try{const url=flow.emailLink({card:snapshot(),revision:getRevision(),draft:readDraft()}),link=doc.createElement('a');link.href=url;doc.body.append(link);link.click();link.remove();
      message('Requested your email app with the reviewed draft. Check it there and send only when ready. If no app opens, copy the reviewed message above.');
    }catch(error){message(error.message,true);}
  });
  $('downloadFollowupReminder').addEventListener('click',()=>{
    if(!available())return;
    try{const file=flow.calendar({card:snapshot(),revision:getRevision(),draft:readDraft()});download('Agreed-Next-Step-Reminder.ics',file,'text/calendar;charset=utf-8');message('Reminder file downloaded. Open or import it in your calendar, check the time and alert, then save. Nothing was scheduled automatically.');}
    catch(error){message(error.message,true);}
  });
  $('clearFollowup').addEventListener('click',()=>{clearAgreement({clearAction:true});datePreview();message('Follow-up cleared from this page. Any email draft or downloaded file already opened remains in your chosen app.');});
  gate();datePreview();
  return {cardChanged(){clearAgreement({clearAction:true});datePreview();message('The card changed. Complete it and confirm the agreed action again.');},
    refresh(){const c=completion(snapshot());$('followupReadiness').textContent=c.done===c.total?'Your card is complete. After the conversation, record the action you agreed together.':'Complete all 8 card fields before preparing a follow-up.';},
    hasEdits:()=>!!$('agreedAction').value.trim()||flow.agreed};
}
