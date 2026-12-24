import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=readFileSync('js/movement-lab.js','utf8');
const {Engine,simFrame}=vm.runInNewContext(src.split('/*ENGINE-START*/')[1].split('/*ENGINE-END*/')[0]+';({Engine,simFrame})');
test('synthetic exercise establishes baseline, cluster and recovery with timed notes',()=>{
  const e=new Engine();
  e.startBaseline(30);
  for(let i=1;i<=3300;i++){
    const t=i*1000/30;
    e.frame(simFrame(t),t);
    if(i===1500)e.marker('Question asked');
  }
  assert.equal(e.baseN,10);
  assert.equal(e.events.find(x=>x.type==='Marker').t,50000);
  assert.ok(e.ticks.some(t=>t.state==='red'&&t.t>45000));
  assert.ok(e.ticks.some(t=>t.state==='blue'&&t.t>65000));
  assert.equal(e.state,'green');
});
test('no landmarks cannot produce a baseline',()=>{
  const e=new Engine();
  e.startBaseline(30);
  for(let i=1;i<=2000;i++)e.frame({hands:[],face:null,body:null},i*1000/30);
  assert.ok(!e.base);
  assert.ok(!e.ticks.some(t=>t.state==='red'));
});
