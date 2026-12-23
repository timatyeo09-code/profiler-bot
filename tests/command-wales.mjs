import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

const src=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const html=Buffer.from(src.match(/\badult:\s*"([A-Za-z0-9+/=]+)"/)[1],'base64').toString();
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
function mount(initial){
  let output;
  const storage=new Map();
  if(initial)storage.set('bil-as-v2-bte',JSON.stringify(initial));
  const fields=new Map();
  const element=()=>({
    style:{},textContent:'',innerHTML:'',value:'',hidden:false,checked:false,
    classList:{toggle(){},add(){},remove(){}},addEventListener(name,callback){this[name]=callback},
    setAttribute(key,value){this[key]=value;},appendChild(){},click(){}
  });
  const get=id=>{
    if(!fields.has(id)){
      assert.ok(html.includes('id="'+id+'"'),'Missing element #'+id);
      fields.set(id,element());
    }
    return fields.get(id);
  };
  const referral=Object.assign(element(),{dataset:{e:'referral'},querySelector:()=>get('referralLabel')});
  const ctx=vm.createContext({
    window:{},setInterval(){},clearTimeout(){},setTimeout(){},confirm:()=>true,
    Blob,URL:{createObjectURL(b){output=b;return 'blob:local'},revokeObjectURL(){}},
    document:{getElementById:get,createElement:element,body:element(),querySelectorAll:q=>q==='.esc'?[referral]:[],addEventListener(){}},
    parent:{BILAuth:{workspaceStorage:()=>({getItem:key=>storage.get(key),setItem:(k,v)=>storage.set(k,v),removeItem:key=>storage.delete(key)})}}
  });
  vm.runInContext(script,ctx);
  return {
    get,
    choose(v){const j=get('jurisdiction');j.value=v;j.change();},
    refer(){ctx.setEsc(referral);},
    selected(){return referral['aria-pressed']==='true'},
    current(){return JSON.parse(storage.get('bil-as-v2-bte'));},
    report(){ctx.openReport();return get('reportOut').textContent;},
    async json(){ctx.downloadJSON();return JSON.parse(await output.text());}
  };
}
test('Adult practice log uses separate legal routes and keeps the chosen country through reload and JSON export',async()=>{
  const demo=mount();
  assert.equal(demo.get('jurisdiction').value,'England');
  assert.match(demo.report(),/Care Act 2014 · Section 42/);
  demo.choose('Wales');
  assert.match(demo.get('legalDuties').textContent,/Section 128.*relevant partner.*Section 126/);
  demo.refer();
  const copy=mount(demo.current());
  assert.equal(copy.get('jurisdiction').value,'Wales');
  assert.ok(copy.selected());
  const record=copy.report();
  assert.match(record,/Social Services and Well-being \(Wales\) Act 2014/);
  assert.match(record,/Report an adult at risk in Wales/);
  assert.doesNotMatch(record,/Care Act|Section 42|deception likelihood/);
  const json=await copy.json();
  assert.equal(json.jurisdiction,'Wales');
  assert.match(json.legalBasis,/Sections 126 and 128/);
  assert.match(json.esc,/in Wales/);
});
test('Older logs default to England and preserve observations and superseded action after changing jurisdiction',()=>{
  const oldAction='Section 42 enquiry / safeguarding referral';
  const demo=mount({adultRef:'Fictional Sam',esc:oldAction,judgement:'A draft',entries:[{state:'AMBER',obs:'Sam pauses'}]});
  assert.ok(demo.selected());
  demo.choose('Wales');
  const current=demo.current();
  assert.equal(current.judgement,'A draft');
  assert.equal(current.entries[0].obs,'Sam pauses');
  assert.equal(current.esc,'');
  assert.equal(current.jurisdictionHistory[0].previousStep,oldAction);
  assert.equal(demo.selected(),false);
  const report=demo.report();
  assert.match(report,/PROPOSED NEXT STEP \(Wales\): Not yet selected/);
  assert.ok(report.indexOf('Section 42')>report.indexOf('SUPERSEDED NEXT STEPS'));
  demo.refer();
  demo.choose('England');
  assert.equal(demo.current().esc,'');
  assert.equal(demo.current().jurisdictionHistory.length,2);
});
