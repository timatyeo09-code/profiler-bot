import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyCard,exampleCard} from '../js/next-session-core.js';
import {createFollowupFlow,makeFollowupDraft,normaliseFollowupDraft,reminderInstant,escapeCalendarText,foldCalendarLine,mountFollowupForm} from '../js/next-session-followup.js';

const NOW=new Date('2026-12-21T12:00:00Z'),ACTION='Send the revised proposal by Thursday; check together on Friday.',TIME='2026-12-24T10:30';
function fixture(){
  const card=exampleCard(),flow=createFollowupFlow({timeZone:'Europe/London',now:()=>NOW,id:()=> 'test-reminder-1'}),revision=1;
  const draft=flow.prepare({card,revision,action:ACTION,confirmed:true});draft.recipient='member@example.com';draft.localDateTime=TIME;
  return {card,flow,revision,draft};
}
function approved(u=fixture()){u.flow.approve({...u,confirmed:true});return u;}

test('no draft can be prepared from an incomplete card or an unconfirmed action',()=>{
  const flow=createFollowupFlow();
  assert.throws(()=>flow.prepare({card:emptyCard(),revision:1,action:ACTION,confirmed:true}),/Complete:/);
  assert.throws(()=>flow.prepare({card:exampleCard(),revision:1,action:ACTION,confirmed:false}),/Confirm/);
  assert.throws(()=>flow.prepare({card:exampleCard(),revision:1,action:' ',confirmed:true}),/agreed action/);
  assert.throws(()=>flow.prepare({card:exampleCard(),revision:-1,action:ACTION,confirmed:true}),/version/);
  assert.equal(flow.agreed,false);assert.equal(flow.approved,false);
});
test('drafts reuse only the separately confirmed action, never sensitive or proposed card fields',()=>{
  const card=exampleCard();
  for(const key of ['title','facts','assumption','alternatives','nextStep','outcome'])card[key]='PRIVATE_'+key;
  card.questions=['PRIVATE_q1','PRIVATE_q2','PRIVATE_q3'];
  const flow=createFollowupFlow({timeZone:'UTC',now:()=>NOW,id:()=> 'test-2'}),draft=flow.prepare({card,revision:7,action:ACTION,confirmed:true});
  draft.recipient='member@example.com';draft.localDateTime=TIME;
  const state={card,revision:7,draft};flow.approve({...state,confirmed:true});
  for(const exported of [JSON.stringify(draft),decodeURIComponent(flow.emailLink(state)),flow.calendar(state).replace(/\r\n /g,'')]){
    assert.doesNotMatch(exported,/PRIVATE_/);assert.ok(exported.includes(ACTION)||exported.includes(escapeCalendarText(ACTION)));
  }
  assert.equal(draft.subject,'Our agreed next step');assert.equal(draft.reminderTitle,'Check the agreed next step');
});
test('prepare, review checkbox and explicit approval are all required for each handoff',()=>{
  const u=fixture();assert.equal(u.flow.approved,false);
  assert.throws(()=>u.flow.emailLink(u),/confirm/);assert.throws(()=>u.flow.calendar(u),/confirm/);
  assert.throws(()=>u.flow.approve({...u,confirmed:false}),/Confirm/);assert.equal(u.flow.approved,false);
  u.flow.approve({...u,confirmed:true});assert.ok(u.flow.emailLink(u).startsWith('mailto:'));assert.match(u.flow.calendar(u),/BEGIN:VCALENDAR/);
});
test('any card field edit, replacement revision or invalidation makes an approval stale',()=>{
  for(const key of ['title','facts','assumption','alternatives','nextStep','outcome']){
    const u=approved();u.card[key]+=' changed';assert.throws(()=>u.flow.emailLink(u),/changed/);assert.throws(()=>u.flow.calendar(u),/changed/);
  }
  const question=approved();question.card.questions[1]+=' changed';assert.throws(()=>question.flow.emailLink(question),/changed/);
  const reopened=approved();reopened.revision++;assert.throws(()=>reopened.flow.calendar(reopened),/changed/);
  const cleared=approved();cleared.flow.invalidateCard();assert.equal(cleared.flow.approved,false);assert.throws(()=>cleared.flow.emailLink(cleared),/changed/);
});
test('every edited draft field requires fresh approval, even if change events were missed',()=>{
  for(const key of ['recipient','subject','body','reminderTitle','localDateTime']){
    const u=approved();u.draft[key]=key==='recipient'?'other@example.com':key==='localDateTime'?'2026-12-25T10:00':u.draft[key]+' edited';
    assert.throws(()=>u.flow.emailLink(u),/confirm/);assert.throws(()=>u.flow.calendar(u),/confirm/);
    u.flow.approve({...u,confirmed:true});assert.ok(u.flow.emailLink(u));
  }
  const u=approved();u.flow.edit();assert.equal(u.flow.approved,false);assert.throws(()=>u.flow.calendar(u),/confirm/);
});
test('email URI preserves punctuation and literal body text without adding headers or extra recipients',()=>{
  const u=fixture();u.draft.recipient='coach+practice@example.com';u.draft.subject='Check & confirm? #1';
  u.draft.body='A & B\nBcc: someone@example.net\n?subject=ignored # literal % café 📝';u.flow.approve({...u,confirmed:true});
  const url=new URL(u.flow.emailLink(u));assert.equal(url.protocol,'mailto:');
  assert.equal(decodeURIComponent(url.pathname),u.draft.recipient);assert.deepEqual([...url.searchParams.keys()],['subject','body']);
  assert.equal(url.searchParams.get('subject'),u.draft.subject);assert.equal(url.searchParams.get('body'),u.draft.body);
  for(const recipient of ['a@example.com,b@example.com','a@example.com;bcc=b@example.com','a@example.com\r\nBcc:b@example.com','Name <a@example.com>','mailto:a@example.com','a@example.com?body=x']){
    assert.throws(()=>normaliseFollowupDraft({...u.draft,recipient}));
  }
  assert.throws(()=>normaliseFollowupDraft({...u.draft,subject:'Hello\r\nBcc: b@example.com'}));
  assert.throws(()=>normaliseFollowupDraft({...u.draft,reminderTitle:'Hello\nATTENDEE:mailto:b@example.com'}));
});
test('email can be used without a reminder, but each handoff validates its required destination',()=>{
  const u=fixture();u.draft.localDateTime='';u.flow.approve({...u,confirmed:true});assert.ok(u.flow.emailLink(u));assert.throws(()=>u.flow.calendar(u),/date and time/);
  const v=fixture();v.draft.recipient='';v.flow.approve({...v,confirmed:true});assert.throws(()=>v.flow.emailLink(v),/recipient/);assert.ok(v.flow.calendar(v));
});
test('normalisation discards unrelated data, rejects control characters and enforces limits',()=>{
  const draft=makeFollowupDraft(ACTION),clean=normaliseFollowupDraft({...draft,facts:'private',approval:true,cc:'x@example.com'});
  assert.deepEqual(Object.keys(clean),['recipient','subject','body','reminderTitle','localDateTime']);
  assert.throws(()=>makeFollowupDraft('A\0B'));assert.throws(()=>makeFollowupDraft('x'.repeat(2001)));
  assert.throws(()=>normaliseFollowupDraft({...draft,body:'x'.repeat(4001)}));
  assert.throws(()=>normaliseFollowupDraft({...draft,body:'A\u001bB'}));
  assert.throws(()=>normaliseFollowupDraft({...draft,subject:'x'.repeat(161)}));
});
test('calendar timestamps honour winter, summer and fractional-offset time zones',()=>{
  assert.equal(reminderInstant('2026-12-24T10:30','Europe/London',NOW).toISOString(),'2026-12-24T10:30:00.000Z');
  assert.equal(reminderInstant('2027-07-01T10:30','Europe/London',NOW).toISOString(),'2027-07-01T09:30:00.000Z');
  assert.equal(reminderInstant('2027-07-01T10:30','Asia/Kathmandu',NOW).toISOString(),'2027-07-01T04:45:00.000Z');
  assert.equal(reminderInstant('2027-01-01T00:05','Pacific/Auckland',NOW).toISOString(),'2026-12-31T11:05:00.000Z');
});
test('invalid dates, past times, unavailable zones, DST gaps and duplicate times are rejected',()=>{
  for(const value of ['2027-02-29T10:30','2027-04-31T10:30','2027-13-01T10:30','2027-01-01T24:00','2027-01-01T10:60','2026-12-21T11:00','2026-12-21T12:00','', 'garbage'])assert.throws(()=>reminderInstant(value,'Europe/London',NOW));
  assert.throws(()=>reminderInstant(TIME,'Unknown/Zone',NOW));assert.throws(()=>reminderInstant(TIME,'',NOW));
  assert.throws(()=>reminderInstant('2027-03-28T01:30','Europe/London',NOW),/does not exist/);
  assert.throws(()=>reminderInstant('2027-10-31T01:30','Europe/London',NOW),/occurs twice/);
  assert.equal(reminderInstant('2028-02-29T10:30','UTC',NOW).toISOString(),'2028-02-29T10:30:00.000Z');
});
test('calendar has a private 15-minute event with an at-start alert, no invitees or email content',()=>{
  const u=approved(),ics=u.flow.calendar(u);
  assert.match(ics,/DTSTART:20261224T103000Z\r\nDTEND:20261224T104500Z/);assert.match(ics,/TRIGGER:PT0M/);assert.match(ics,/CLASS:PRIVATE/);
  assert.match(ics,/DTSTAMP:20261221T120000Z/);assert.doesNotMatch(ics,/ATTENDEE|ORGANIZER|member@example.com|Hello,/);
  const late=fixture();late.draft.localDateTime='2026-12-31T23:55';late.flow.approve({...late,confirmed:true});assert.match(late.flow.calendar(late),/DTEND:20270101T001000Z/);
});
test('ICS escapes property injection and folds at UTF-8 byte boundaries',()=>{
  const action='Line one, semi; slash\\\nEND:VEVENT\r\nBEGIN:VEVENT\nATTENDEE:mailto:intruder@example.com\n'+ '📝é'.repeat(90);
  const u=fixture();u.draft=u.flow.prepare({card:u.card,revision:u.revision,action,confirmed:true});u.draft.localDateTime=TIME;u.flow.approve({...u,confirmed:true});
  const ics=u.flow.calendar(u),unfolded=ics.replace(/\r\n /g,'');
  assert.equal(ics.split('\r\n').filter(line=>line==='BEGIN:VEVENT').length,1);assert.doesNotMatch(ics,/\r\nATTENDEE:/);
  assert.match(unfolded,/semi\\; slash\\\\\\nEND:VEVENT\\nBEGIN:VEVENT/);assert.ok(unfolded.includes('📝é'.repeat(90)));
  for(const line of ics.split('\r\n'))assert.ok(new TextEncoder().encode(line).length<=75);
  const folded=foldCalendarLine('SUMMARY:'+ 'é📝'.repeat(80));assert.equal(folded.replace(/\r\n /g,''),'SUMMARY:'+ 'é📝'.repeat(80));
});
test('a reminder is rechecked at download time if the approved time has passed',()=>{
  let time=NOW;const card=exampleCard(),flow=createFollowupFlow({timeZone:'UTC',now:()=>time,id:()=> 'time-test'});
  const draft=flow.prepare({card,revision:1,action:ACTION,confirmed:true});draft.localDateTime=TIME;
  const state={card,revision:1,draft};flow.approve({...state,confirmed:true});time=new Date('2026-12-25T12:00:00Z');assert.throws(()=>flow.calendar(state),/future/);
});
test('failed replacement preparation revokes a prior approved follow-up',()=>{
  const u=approved();assert.throws(()=>u.flow.prepare({...u,action:'',confirmed:true}));assert.equal(u.flow.approved,false);assert.throws(()=>u.flow.emailLink(u));
});

function formFixture(){
  const fields=new Map(),clicks=[],downloads=[];let active=true;
  const element=id=>{if(!fields.has(id))fields.set(id,{value:'',checked:false,hidden:false,disabled:false,textContent:'',className:'',listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},focus(){}});return fields.get(id);};
  const doc={getElementById:element,createElement:()=>({href:'',click(){clicks.push(this.href);},remove(){}}),body:{append(){}}};
  const card=exampleCard(),ui=mountFollowupForm({doc,win:{},snapshot:()=>card,getRevision:()=>1,available:()=>active,download:(...args)=>downloads.push(args)});
  const event=(id,type='click')=>element(id).listeners[type]?.();
  return {ui,card,element,event,clicks,downloads,setActive:value=>{active=value;}};
}
test('UI requires a fresh review after editing and closed auth state blocks handoffs',()=>{
  const u=formFixture();u.element('agreedAction').value=ACTION;u.element('agreementConfirmed').checked=true;u.event('prepareFollowup');
  assert.equal(u.element('followupDraft').hidden,false);assert.equal(u.element('openFollowupEmail').disabled,true);
  u.element('followupRecipient').value='member@example.com';u.event('followupRecipient','input');u.element('followupReviewed').checked=true;u.event('confirmFollowup');
  assert.equal(u.element('openFollowupEmail').disabled,false);assert.equal(u.clicks.length,0);assert.equal(u.downloads.length,0);
  u.element('followupSubject').value='Updated';u.event('followupSubject','input');assert.equal(u.element('followupReviewed').checked,false);assert.equal(u.element('openFollowupEmail').disabled,true);
  u.element('followupReviewed').checked=true;u.event('confirmFollowup');u.setActive(false);u.event('openFollowupEmail');u.event('downloadFollowupReminder');assert.equal(u.clicks.length,0);assert.equal(u.downloads.length,0);
  u.setActive(true);u.event('openFollowupEmail');assert.equal(u.clicks.length,1);
  u.ui.cardChanged();assert.equal(u.element('followupDraft').hidden,true);assert.equal(u.element('agreedAction').value,'');assert.equal(u.element('followupRecipient').value,'');assert.equal(u.element('openFollowupEmail').disabled,true);
});
