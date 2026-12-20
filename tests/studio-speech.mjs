import test from 'node:test';
import assert from 'node:assert/strict';
import {transcribe, repeatedPhrases} from '../js/studio-speech.js';
import {assetRequest, recognise, timedWords} from '../js/studio-asr-worker.js';

const sentence = text => text.split(' ').map((text, i) => ({text, start:i / 2, end:i / 2 + .3}));
const clip = () => new Float32Array(16000).fill(.2);

test('Repeats group local phrases without counting overlapping words twice', () => {
  assert.deepEqual(repeatedPhrases(sentence('You could, you could. You could have done it.')),
    [{text:'you could', start:0, end:2.8, count:3}]);
  assert.deepEqual(repeatedPhrases(sentence("I’ll try. I'll try! Maybe, maybe.")),
    [{text:"i'll try", start:0, end:1.8, count:2}, {text:'maybe', start:2, end:2.8, count:2}]);
  assert.equal(repeatedPhrases(sentence('Not now not now not now not now'))[0].count, 4);
  assert.deepEqual(repeatedPhrases(sentence('I I the and a a I I you me um uh')).map(x=>x.text), []);
  assert.deepEqual(repeatedPhrases(sentence('How would we talk about the team? How could I ask about the plan?')), []);
  assert.deepEqual(repeatedPhrases(sentence('My choice for this week is the same choice.')), []);
  const apart = sentence('Consider consider');
  apart[1].start = 12;
  apart[1].end = 13;
  assert.deepEqual(repeatedPhrases(apart), []);
});

test('Worker accepts only fixed models and integrity-checks both ONNX weights', () => {
  const model = 'https://huggingface.co/Xenova/whisper-tiny.en/resolve/79fb389fc764e7c395bd330e9531d9d32ada7049/';
  for (const file of ['encoder_model_quantized', 'decoder_model_merged_quantized']) {
    const init = assetRequest(model + 'onnx/' + file + '.onnx');
    assert.match(init.integrity, /^sha256-[a-zA-Z0-9+/]{43}=$/);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.body, undefined);
  }
  assert.equal(assetRequest(model+'tokenizer.json').referrerPolicy, 'no-referrer');
  assert.throws(() => assetRequest(model+'tokenizer.json?extra=true'));
  assert.throws(() => assetRequest(model+'onnx/other.onnx'));
  assert.throws(() => assetRequest('https://example.org/config.json'));
});

test('Word timestamps use local English alignment and clip boundaries', async () => {
  const input = clip();
  const words = await recognise(async (audio, opts) => {
    assert.equal(audio, input);
    assert.equal(opts.return_timestamps, 'word');
    assert.ok(opts.chunk_length_s > 2 * opts.stride_length_s);
    return {chunks:[{text:' Hello',timestamp:[-.01,.35]}, {text:' there',timestamp:[.48, null]}]};
  }, input);
  assert.deepEqual(words, [{text:'Hello',start:0,end:.35}, {text:'there',start:.48,end:1,estimated:true}]);
  assert.deepEqual(timedWords([{text:'past',timestamp:[1.1,2]}], 1), []);
  await assert.rejects(recognise(async () => ({text:'Speech but no timings'}), input), /timing/);
});

test('Missing alignment uses explicitly estimated segment times, unrelated errors do not retry', async () => {
  const words = await recognise(async (_audio, opts) => {
    if (opts.return_timestamps === 'word') throw new Error('Missing cross attentions');
    assert.equal(opts.return_timestamps, true);
    return {chunks:[{text:' Good morning',timestamp:[0,1.1]}]};
  }, clip());
  assert.deepEqual(words,[{text:'Good',start:0,end:.5,estimated:true},{text:'morning',start:.5,end:1,estimated:true}]);
  let attempts = 0;
  await assert.rejects(recognise(async () => {attempts++;throw Error('Bad audio');}, clip()), /Bad audio/);
  assert.equal(attempts, 1);
});

function workerFixture(t) {
  const saved = globalThis.Worker;
  const sessions = [];
  t.after(() => {if (saved) globalThis.Worker = saved; else delete globalThis.Worker;});
  globalThis.Worker = class {
    constructor(url, options) {
      this.messages = [];
      this.closed = false;
      this.url = url;
      this.kind = options.type;
      sessions.push(this);
    }
    postMessage(msg, transfer = []) { this.messages.push(structuredClone(msg,{transfer})); }
    terminate() { this.closed = true; }
    send(data) { this.onmessage({data}); }
  };
  return sessions;
}
test('The worker never receives audio until ready. PCM is copied, then worker terminates', async t => {
  const sessions = workerFixture(t), input = clip(), status = [];
  const result = transcribe(input, {onProgress: msg => status.push(msg)});
  const [job] = sessions;
  assert.match(job.url.pathname, /\/js\/studio-asr-worker\.js$/);
  assert.equal(job.kind, 'module');
  assert.deepEqual(job.messages, [{type:'load'}]);
  job.send({type:'ready'});
  assert.equal(job.messages[1].type, 'listen');
  assert.deepEqual(job.messages[1].pcm, input);
  assert.equal(input.length, 16000);
  const words = sentence('How are you?');
  job.send({type:'done', words});
  assert.deepEqual(await result, words);
  assert.ok(status.some(s => s.includes('Transcribing')));
  assert.equal(job.closed, true);
});
test('Aborted or silent clips transmit nothing, failed workers terminate', async t => {
  const sessions = workerFixture(t);
  const ac = new AbortController();
  assert.deepEqual(await transcribe(new Float32Array(900)), []);
  await assert.rejects(transcribe(null), /recorded clip/);
  assert.equal(sessions.length, 0);
  const p = transcribe(clip(), {signal:ac.signal});
  ac.abort();
  await assert.rejects(p, {name:'AbortError'});
  const [job] = sessions;
  assert.equal(job.closed, true);
  job.send({type:'ready'});
  assert.equal(job.messages.length, 1);
  await assert.rejects(transcribe(clip(), {signal:ac.signal}), {name:'AbortError'});
  const fault = transcribe(clip());
  sessions[1].send({type:'failed'});
  await assert.rejects(fault, /local speech recognition/);
  assert.ok(sessions[1].closed);
});
