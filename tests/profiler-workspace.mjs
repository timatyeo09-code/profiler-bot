import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url),'utf8');
const html = read('profiler.html');
const script = read('js/profiler.js');
const settle = () => new Promise(resolve => setImmediate(resolve));

// Run the real workspace controller in a same-origin frame with local fixtures.
async function workspace(query='?audience=practitioner', mode='anonymous', status=200) {
  const requests = [];
  const top = {location:new URL('https://suite.invalid/' + query + '#profiler')};
  class Element extends EventTarget {
    constructor(text='') {
      super();
      Object.assign(this,{textContent:text,value:text,hidden:false,checked:false,disabled:false,options:[]});
    }
    append(...items) { this.options.push(...items); }
    set href(value) { this.url = new URL(value,top.location).href; }
    get href() { return this.url; }
    focus() {}
    click() {
      if (this.disabled) return;
      this.dispatchEvent(new Event('click'));
    }
  }
  const elements = {};
  for (const [,tag,id] of html.matchAll(/(<[^>]*\bid="([^"]+)"[^>]*>)/g)) {
    elements[id] = Object.assign(new Element(),{id,hidden:/\bhidden\b/.test(tag),disabled:/\bdisabled\b/.test(tag)});
  }
  for (const [,id,body] of html.matchAll(/<select[^>]*id="([^"]+)"[^>]*>(.*?)<\/select>/gs)) {
    for (const [,name] of body.matchAll(/<option[^>]*>([^<]+)<\/option>/g)) elements[id].append(new Element(name));
    elements[id].value = elements[id].options[0].value;
  }
  const document = {getElementById:id=>elements[id],createElement:()=>new Element()};
  const BILAuth = {init:async()=>({mode}),authHeaders:async()=>({Authorization:'Bearer test-only'})};
  const window = {document,top,parent:top,location:new URL('/profiler.html',top.location),BILAuth,confirm:()=>true};
  window.self = window;
  const fetch = async (url, options) => {
    requests.push({url,...options});
    return new Response('Fictional report',{status,headers:{'Content-Type':'text/plain'}});
  };
  runInNewContext(script,{...window,window,URL,URLSearchParams,fetch,TextDecoder});
  await settle();
  return {el:elements,top,requests};
}

test('report preview mirrors the nine headings requested by the server', () => {
  const headings = read('api/profile.js').split('using these headings:\\n')[1].split('\\n\\n')[0]
    .split('\\n').map(s=>s.replace(/^\d+\. /,''));
  const preview = html.split('id="preview"')[1].split('</ol>')[0];
  assert.equal(headings.length,9);
  assert.deepEqual([...preview.matchAll(/<li>([^<]+)<\/li>/g)].map(m=>m[1]), headings);
});

test('consumer contexts only appear in the member view', async () => {
  for (const query of ['', '?audience=practitioner', '?audience=organisation', '?audience=member&view=practitioner',
    '?audience=member&view=organisation', '?audience=member']) {
    const {el} = await workspace(query);
    const names = el.context.options.map(o=>o.textContent);
    assert.ok(names.includes('Child welfare'));
    for (const name of ['Dating and relationships','Sales and influence']) {
      assert.equal(names.includes(name),query==='?audience=member',query);
    }
    assert.ok(el.mode.options.some(o=>o.textContent==='Account consistency review'));
  }
});

test('guests can try Sam and go straight to sign-in without posting the form', async () => {
  const {el,top,requests} = await workspace('?audience=practitioner&extra=discard');
  assert.equal(el.runBtn.textContent,'Sign in to run an analysis');
  el.loadSam.click();
  assert.equal(el.workedExample.hidden,false);
  assert.equal(el.preview.hidden,true);
  assert.equal(el.sampleLink.hidden,false);
  assert.equal(el.copyBtn.disabled,true);
  assert.equal(el.mode.value,'Coaching plan');
  assert.match(el.content.value,/restructure/);
  assert.match(el.subject.value,/Sam/);
  assert.match(el.content.value,/Sam/);
  assert.ok(el.goal.value.trim());
  assert.equal(el.dataConfirm.checked,false);
  el.runBtn.click();
  await settle();
  assert.equal(top.location.pathname,'/login.html');
  assert.equal(top.location.searchParams.get('next'),'/?audience=practitioner&example=sam#profiler');
  assert.equal(requests.length,0);
});

test('changing Sam resets confirmation and keeps all draft text out of sign-in links', async () => {
  const {el,top,requests} = await workspace('?audience=member&view=practitioner&example=sam');
  assert.match(el.subject.value,/Sam/);
  el.dataConfirm.checked = true;
  el.content.value = 'A different fictional scene';
  el.content.dispatchEvent(new Event('input'));
  assert.equal(el.workedExample.hidden,true);
  assert.equal(el.sampleLink.hidden,true);
  assert.equal(el.preview.hidden,false);
  assert.equal(el.dataConfirm.checked,false);
  el.runBtn.click();
  assert.equal(top.location.searchParams.get('next'),'/?audience=member&view=practitioner#profiler');
  assert.equal(requests.length,0);
});

test('authenticated analysis requires explicit confirmation, then streams a report and resets cleanly', async () => {
  const {el,requests} = await workspace('?audience=practitioner','authenticated');
  assert.equal(el.runBtn.textContent,'Run BIL analysis');
  el.loadSam.click();
  el.runBtn.click();
  await settle();
  assert.equal(requests.length,0);
  el.dataConfirm.checked = true;
  el.runBtn.click();
  await settle();
  assert.equal(requests.length,1);
  const [req] = requests;
  assert.equal(req.url,'/api/profile');
  assert.equal(req.method,'POST');
  assert.equal(req.headers.Authorization,'Bearer test-only');
  assert.equal(JSON.parse(req.body).content,el.content.value);
  assert.equal(el.output.textContent,'Fictional report');
  assert.equal(el.downloadBtn.disabled,false);
  assert.equal(el.workedExample.hidden,true);
  assert.equal(el.earlierReport.hidden,true);
  el.goal.value = 'Changed question';
  el.goal.dispatchEvent(new Event('input'));
  assert.equal(el.earlierReport.hidden,false);
  assert.equal(el.output.textContent,'Fictional report');
  assert.equal(el.dataConfirm.checked,false);
  el.clearBtn.click();
  assert.equal(el.content.value,'');
  assert.equal(el.dataConfirm.checked,false);
  assert.equal(el.preview.hidden,false);
  assert.ok(el.downloadBtn.disabled && el.copyBtn.disabled && el.printBtn.disabled);
});

test('loading the training example replaces the prior report without sharing anything', async () => {
  const {el,requests} = await workspace('?audience=practitioner&example=sam','authenticated');
  el.dataConfirm.checked = true;
  el.runBtn.click();
  await settle();
  assert.equal(el.downloadBtn.disabled,false);
  el.loadSam.click();
  assert.equal(el.dataConfirm.checked,false);
  assert.equal(el.workedExample.hidden,false);
  assert.equal(el.output.textContent,'');
  assert.equal(el.earlierReport.hidden,true);
  assert.ok(el.downloadBtn.disabled && el.copyBtn.disabled && el.printBtn.disabled);
  assert.equal(requests.length,1);
});

test('an expired session restores sign-in and prevents report exports', async () => {
  const {el} = await workspace('?audience=practitioner&example=sam','authenticated',401);
  el.dataConfirm.checked = true;
  el.runBtn.click();
  await settle();
  assert.equal(el.runBtn.textContent,'Sign in to run an analysis');
  assert.equal(el.guestAiNotice.hidden,false);
  assert.ok(el.downloadBtn.disabled && el.copyBtn.disabled && el.printBtn.disabled);
});
