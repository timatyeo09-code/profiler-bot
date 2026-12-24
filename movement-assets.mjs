import {mkdir, writeFile} from 'node:fs/promises';
const vision='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/';
const models='https://storage.googleapis.com/mediapipe-models/';
const assets = Object.fromEntries(['vision_bundle.mjs',...['','_nosimd'].flatMap(s=>['js','wasm'].map(ext=>'wasm/vision_wasm'+s+'_internal.'+ext))].map(path=>[path,vision+path]));
for(const name of ['face_landmarker','hand_landmarker','pose_landmarker_lite']){
  const file=name+'.task';
  assets['models/'+file]=models+name.replace('_lite','')+'/'+name+'/float16/1/'+file;
}
await Promise.all(Object.entries(assets).map(async ([path,url])=>{
  const dest='mr-assets/'+path;
  await mkdir(dest.slice(0,dest.lastIndexOf('/')),{recursive:true});
  for(let attempt=1;attempt<=3;attempt++){
    try {
      const response=await fetch(url,{signal:AbortSignal.timeout(60000),redirect:'error'});
      const bytes=Buffer.from(await response.arrayBuffer());
      if(!response.ok || bytes.length<50000 || /html/.test(response.headers.get('content-type')) ||
        (path.endsWith('.wasm') && bytes.readUInt32LE()!==0x6d736100) ||
        (path.endsWith('.task') && !bytes.includes('PK\x03\x04'))) throw Error('Invalid asset '+path);
      await writeFile(dest,bytes);
      break;
    } catch(error){if(attempt===3) throw error;}
  }
}));
