import test from 'node:test';
import assert from 'node:assert/strict';
import {motion, contours, lid} from '../js/studio-portrait.js';
import {readFileSync} from 'node:fs';

test('Tim’s portrait follows the two review cues and resets on replay and seek',()=>{
  for(const [t,eyes,mouth] of [[0,0,0],[6,0,1],[7.4,0,0],[10,0,0],[11,1,0],[11.9,0,0],[18,0,0],[11,1,0],[0,0,0]]){
    const pose=motion(t);
    assert.ok(Math.abs(pose.eye-eyes)<1e-6);
    assert.ok(Math.abs(pose.lip-mouth)<1e-6);
  }
  for(const p of contours){
    let previous=Infinity;
    for(let i=0;i<=10;i++){
      const {top,bot}=lid(p,p.pupil,i/10);
      assert.ok(bot>top && bot-top<previous);
      previous=bot-top;
    }
  }
});

test('the offline shell includes the approved portrait at its calibrated size',()=>{
  const path='/assets/tim-observation.webp';
  const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  for(const item of [path,'/js/studio-portrait.js']) assert.ok(sw.includes(item));
  const bytes=readFileSync(new URL('..'+path,import.meta.url));
  assert.equal(bytes.toString('ascii',8,16),'WEBPVP8X');
  assert.equal(bytes[20] & 12,0,'No EXIF or XMP metadata');
  assert.deepEqual([bytes.readUIntLE(24,3)+1,bytes.readUIntLE(27,3)+1],[1231,1536]);
});
