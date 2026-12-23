import {mountConversationReview} from './conversation-review.js';
import {reviewTime, segmentsForReview} from './conversation-core.js';

// Text navigation only. Keep these four lines in step with the Friday example
// in studio.js without loading the Lab's media, camera or speech modules.
const friday = [
  ['I will get it finished by Friday.', 0.5, 4.9],
  ['I’ll try.', 6.6, 7.9],
  ['I’ll try to make it work.', 8.2, 11.1],
  ['It depends on when the figures arrive.', 12.4, 17.7]
];

function scriptSource(rows, duration) {
  const words = [];
  for (const [line, from, to] of rows) {
    const parts = line.split(/\s+/);
    const at = n => Math.round(10 * (from + (to - from) * n / parts.length)) / 10;
    parts.forEach((text, i) => words.push({text, start:at(i), end:at(i+1), estimated:true}));
  }
  const excerpts = segmentsForReview(words, duration);
  if (excerpts.length < 2 || excerpts.length >= 80) {
    throw Error('Use a shorter script with 2–79 separate excerpts. Each full stop can start a new excerpt.');
  }
  return {
    excerpts,
    source: {
      mode:'demo', words, duration,
      setup:{message:'Fictional script. Times are estimated reading positions in seconds. “Go to excerpt” moves the script reader.'}
    }
  };
}

export function practiceScript(text) {
  if (text.length > 8000) throw Error('Keep the script under 8,000 characters.');
  const lines = text.split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
  if (lines.length < 2 || lines.length > 40) throw Error('Enter 2–40 non-empty lines, with one statement per line.');
  const parts = text.trim().split(/\s+/);
  if (parts.length > 400) throw Error('Use up to 400 words at a time.');
  if (parts.some(s => s.length > 120)) throw Error('Break up any words longer than 120 characters.');
  // The shared review module splits at gaps over 1.2 s. Leave 1.5 s
  // between lines so that separate unpunctuated statements remain separate.
  const step = Math.min(0.4, (180 - (lines.length-1)*1.5)/parts.length);
  let start = 0;
  const rows = lines.map(line => {
    const end = start + line.split(/\s+/).length * step;
    const row = [line, start, end];
    start = end + 1.5;
    return row;
  });
  return scriptSource(rows, Math.min(180, Math.ceil(rows.at(-1)[2])));
}

function start() {
  const el = id => document.getElementById(id);
  const host = el('conversation-review');
  const example = scriptSource(friday,18);
  let current = example;
  let index = 0;
  let time = 0;
  const review = mountConversationReview({parent:host, getTime:()=>time, seek:seconds=>moveTo(seconds,true)});
  el('initial').remove();
  host.querySelector('.cr-title').textContent = 'Compare the statements';
  host.querySelector('.iw-login').href = el('signIn').href;
  const fields = host.querySelector('.cr-pair');
  const formNotes = host.querySelector('.cr-notes');

  function moveTo(seconds, focus=false) {
    time = seconds;
    const ordered = current.excerpts;
    index = ordered.findIndex(item => seconds >= item.start && seconds < item.end);
    if (index === -1) {
      const gap = item => Math.max(item.start-seconds, seconds-item.end, 0);
      index = ordered.reduce((best,item,n)=>gap(item)<gap(ordered[best])?n:best,0);
    }
    el('position').textContent = 'Excerpt '+(index+1)+' of '+ordered.length;
    el('clock').textContent = reviewTime(time);
    el('line').textContent = ordered[index].text;
    el('back').disabled = !index;
    el('forward').disabled = index === ordered.length-1;
    review.update(current.source);
    if (focus) {
      el('cue').focus({preventScroll:true});
      el('cue').scrollIntoView({block:'nearest'});
    }
  }

  function load(next) {
    if (review.hasEdits() && !window.confirm('Start a new practice session? Export any work you want to keep first. Saved library entries will stay in this browser.')) return false;
    review.clear();
    current = next;
    el('sourceTitle').textContent = next===example ? 'The Friday deadline' : 'Your practice script';
    el('exercise').textContent = next===example ? 'A colleague talks about a deadline. What, if anything, changes in the commitment?' : 'Choose two statements. What stayed the same and what changed?';
    el('custom').open = false;
    el('issues').textContent = '';
    el('guide').textContent = 'Add an alternative explanation and a neutral question under “Add your review”. Save the comparison, then export it to keep a copy.';
    moveTo(next.excerpts[0].start, true);
    return true;
  }

  // Adjacent sentences share a boundary. Match inside the chosen excerpt.
  const moment = n => (current.excerpts[n].start + current.excerpts[n].end) / 2;
  function choose(key) {
    if (review.selectMoment(moment(index),key)) {
      el('guide').textContent = 'Statement '+key.toUpperCase()+' copied. Check both statements and their context before saving.';
    }
  }
  el('asA').onclick = () => choose('a');
  el('asB').onclick = () => choose('b');
  el('back').onclick = () => moveTo(current.excerpts[index-1].start);
  el('forward').onclick = () => moveTo(current.excerpts[index+1].start);
  el('apply').onclick = () => {
    try { load(practiceScript(el('script').value)); }
    catch(error) { el('issues').textContent=error.message; }
  };
  el('reset').onclick = () => {
    if(el('script').value.trim() && !window.confirm('Clear the text in your practice script editor?'))return;
    if (load(example)) el('script').value='';
  };
  el('quick').onclick = () => {
    if (!review.selectMoment(moment(0),'a')) return;
    if (!review.selectMoment(moment(1),'b')) return;
    formNotes.open=true;
    el('guide').textContent='The first two statements are ready. Check the wording, then add your review.';
    fields.scrollIntoView({block:'start'});
  };
  for (const id of ['quick','asA','asB','apply','reset']) el(id).disabled=false;
  moveTo(current.excerpts[0].start);

  const auth = window.BILAuth;
  if (auth) auth.init({requireAuth:false}).then(data=>{
    if (!data?.profile?.id) {
      el('session').textContent='Guest practice · this tab';
      return;
    }
    el('session').textContent='Signed in · this browser';
    el('signIn').hidden=true;
    el('signOut').hidden=false;
    el('signOut').onclick=async()=>{
      if (review.hasEdits()&&!window.confirm('Sign out and close this practice session? Export any work you want to keep first.')) return;
      try { await auth.signOut(); }
      catch { el('accountStatus').textContent='Could not sign out. Check the connection and try again.'; }
    };
  }).catch(()=>{el('accountStatus').textContent='Sign-in unavailable. Export your work before leaving.';});
}

if (typeof document !== 'undefined') {
  try { start(); }
  catch {
    const status = document.getElementById('initial');
    if (status) status.textContent='Could not open Conversation Review. Reload this page or open Observation Lab.';
    else document.getElementById('accountStatus').textContent='Could not finish opening the review. Reload this page.';
  }
}
