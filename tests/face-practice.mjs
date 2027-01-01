import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {hasCompleteSet,movement,names,preview,roundFor,result,shuffle} from '../js/face-practice.js';
import {points,triangles} from '../js/face-geometry.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
async function request(access,module='face',method='GET') {
  const context={authenticate:async()=>access};
  vm.runInNewContext(read('api/training.js').replace(/^import .*/,'').replace('export default ',''),context);
  const res={setHeader(k,v){this[k]=v},status(code){this.code=code;return this},json(body){this.body=body}};
  await context.handler({method,query:{module}},res);
  assert.match(res['Cache-Control'],/no-store/);
  return res;
}
const member={mode:'authenticated',profile:{id:'approved'},tier:'professional'};

test('Only the preview ships to guests, the server requires full access for four further cases',async()=>{
  assert.equal(preview.length,2);
  for(const access of [{mode:'legacy'},{...member,profile:null},{...member,tier:'demo'},
    {error:'expired',status:403},{error:'no session',status:401}]){
    const res=await request(access);
    assert.equal(res.code,access.status||403);
    assert.equal(res.body.drills,undefined);
  }
  assert.equal((await request(member,'face','POST')).code,405);
  const library=await request(member,'');
  assert.ok(library.body.cases);
  assert.equal(library.body.drills,undefined);
  const {body,code}=await request(member);
  assert.equal(code,200);
  assert.deepEqual(Object.keys(body),['drills']);
  assert.ok(hasCompleteSet(body.drills));
  assert.equal(hasCompleteSet([...body.drills.slice(1),preview[0]]),false);
  assert.equal(hasCompleteSet(body.drills.slice(1)),false);
  assert.equal(hasCompleteSet([...body.drills.slice(1),{id:'unknown'}]),false);
});

test('Each challenge covers the set once and scores movement and question separately',async()=>{
  const deck=[...preview,...(await request(member)).body.drills];
  assert.equal(new Set(deck.map(d=>d.id)).size,6);
  for(const random of [()=>0,()=>.49,()=>.9999]){
    const copy=shuffle(deck,random);
    assert.notEqual(copy,deck);
    for(const d of copy){
      const r=roundFor(d,random);
      assert.equal(new Set(r.moves).size,3);
      assert.ok(r.moves.includes(d.id));
      assert.ok(r.moves.every(key=>names[key]));
      assert.deepEqual(r.questions.slice().sort(),['ask','assume']);
      assert.notEqual(d.ask,d.assume);
      assert.deepEqual(result(r,d.id,'assume'),{id:d.id,observed:true,neutral:false});
      assert.deepEqual(result(r,r.moves.find(v=>v!==d.id),'ask'),{id:d.id,observed:false,neutral:true});
      assert.equal(result(r,d.id,undefined),null);
      assert.equal(result(r,'invalid','ask'),null);
    }
  }
});

test('All six clips start and finish at rest with bounded movement and a clear peak',()=>{
  for(const id of Object.keys(names)){
    assert.equal(movement(id,0),0);
    assert.equal(movement(id,2),1);
    assert.equal(movement(id,4),0);
    for(let i=0;i<=400;i++){
      const amplitude=movement(id,i/100);
      assert.ok(amplitude>=0 && amplitude<=1);
      assert.ok(Math.abs(amplitude-movement(id,4-i/100))<1e-10);
    }
  }
  assert.equal(movement('blink',1.8),0);
  assert.equal(movement('press',1.8),1);
});

test('The 3D surface uses valid vertices, depth and triangles',()=>{
  assert.equal(points.length,468);
  assert.ok(points.every(p=>p.length===3&&p.every(Number.isFinite)));
  assert.ok(new Set(points.map(p=>p[2])).size>100);
  assert.ok(triangles.length>800);
  assert.ok(triangles.every(t=>t.length===3 && t.every(i=>Number.isInteger(i)&&points[i])));
});

test('Suite entry points link to local practice and no camera starts in preview',()=>{
  for(const page of ['index.html','observation.html','profiler.html','training.html']){
    assert.match(read(page),/href="\/?facial-training\.html"/);
  }
  const html=read('facial-training.html');
  assert.match(html,/id="start" disabled/);
  assert.match(html,/id="camControls" hidden/);
  assert.match(read('js/bil-auth.js'),/'\/facial-training\.html'/);
  assert.doesNotMatch(read('js/facial-training.js')+read('js/face-mirror.js'),/sessionStorage|localStorage|indexedDB|MediaRecorder|toDataURL|toBlob|sendBeacon/);
});
