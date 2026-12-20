import test from 'node:test';
import assert from 'node:assert/strict';
import {drawMesh,meshEdges,irisGuide} from '../js/live-mesh.js';
import {containRect} from '../js/video-face.js';

function frame(){
  const points=Array.from({length:478},()=>({x:.5,y:.5,z:0}));
  const put=(i,x,y,z=0)=>{points[i]={x:x/1000,y:y/600,z:z/1000};};
  put(234,250,301,104);put(454,750,301,104);put(1,500,300,-20);
  put(10,500,112);put(152,500,486);put(61,424,390);put(291,576,390);
  put(13,500,380);put(14,500,400);
  for(const [x,a,b,up,down,c] of [[400,33,133,159,145,468],[600,263,362,386,374,473]]){
    put(a,x+(x<500?-38:38),230);put(b,x+(x<500?38:-38),230);
    put(up,x,220);put(down,x,240);put(c,x,230);put(c+1,x+11,230);put(c+3,x-11,230);
  }
  return points;
}

function painter(width=1000, height=600){
  const calls=[];
  const ctx={};
  for(const op of ['moveTo','lineTo','save','restore','beginPath','stroke','clip','fill','arc','fillText','fillRect','drawImage']){
    ctx[op]=(...args)=>calls.push([op,...args]);
  }
  const video={videoWidth:1000,videoHeight:600};
  const canvas={width,height,dataset:{}};
  return {calls,paint(points,mode='detail'){
    calls.length=0;canvas.dataset.mesh=mode;
    drawMesh(canvas,ctx,video,points,containRect(1000,600,width,height),1);
  }};
}

test('Topology removes reverse duplicates and invalid indices and works without a bundle table',()=>{
  const edges=meshEdges([{start:3,end:1},{start:1,end:3},{start:-1,end:2},{start:3,end:3},{start:2,end:900},undefined,{start:.1,end:3}]);
  assert.deepEqual(edges,[[3,1]]);
  assert.ok(meshEdges().length>100);
});

test('Iris guide disappears on closure, unreliable locations, or missing detail',()=>{
  const ps=frame().map(({x,y})=>({x:x*1000,y:y*600}));
  const ring=irisGuide(ps,0);
  assert.equal(ring.r,11);
  assert.equal(irisGuide(ps,1).x,600);
  ps[145]=ps[159];
  assert.equal(irisGuide(ps,0),null);
  ps[473].x=200;
  assert.equal(irisGuide(ps,1),null);
  assert.equal(irisGuide([],1),null);
});

test('Eye crops are square in source pixels, track both sides under pillarboxing and leave readouts clear',()=>{
  const points=frame(),original=structuredClone(points);
  const {calls,paint}=painter(1320,600);
  paint(points);
  assert.deepEqual(points,original);
  const images=calls.filter(c=>c[0]==='drawImage');
  assert.equal(images.length,2);
  for(const [i,[,,x,y,w,h,dx,dy,dw,dh]] of images.entries()){
    assert.equal(w,h);assert.equal(dw,dh);
    assert.ok(Math.abs(x+w/2-(i?600:400))<1e-6);
    assert.ok(Math.abs(y+h/2-230)<1e-6);
    assert.ok(dy>=72&&dy+dh<480);
    assert.ok(i?dx>910:dx+dw<410);
  }
  assert.deepEqual(calls.filter(c=>c[0]==='fillText').map(c=>c[1]),['FRAME L','FRAME R','DEPTH']);
  assert.equal(calls.filter(c=>c[0]==='restore').length,calls.filter(c=>c[0]==='save').length);
  for(const p of points)p.x=1-p.x;
  paint(points);
  assert.ok(calls.find(c=>c[0]==='drawImage')[2]<500);
});

test('No invented head view without Z, no insets over a tight face or when disabled',()=>{
  const points=frame();
  const {calls,paint}=painter();
  paint(points.map(({x,y})=>({x,y})));
  assert.ok(!calls.some(c=>c[1]==='DEPTH'));
  points[234].x=.016;points[454].x=.984;
  paint(points);
  assert.ok(!calls.some(c=>c[0]==='drawImage'));
  paint(frame(),'minimal');
  assert.ok(calls.some(c=>c[0]==='lineTo'));
  assert.ok(!calls.some(c=>c[0]==='drawImage'));
  paint(frame(),'off');
  assert.deepEqual(calls,[]);
  paint(null);
  assert.deepEqual(calls,[]);
});
