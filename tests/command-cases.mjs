import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/command-cases.js';
import {randomUUID} from 'node:crypto';

test('practice, AI, versioning, isolation and deletion across two accounts',async t=>{
  const original=process.env;
  process.env={VERCEL_ENV:'production',SUPABASE_URL:'https://test.invalid',SUPABASE_ANON_KEY:'sb_publishable_mock',
    SUPABASE_SERVICE_ROLE_KEY:'test-write',ANTHROPIC_API_KEY:'test-only'};
  t.after(()=>{process.env=original});
  const A=randomUUID(),B=randomUUID(),id=randomUUID();
  const data=new Map();
  let prompt='',available=true;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const {hostname,pathname,searchParams:q}=new URL(url);
    const h=new Headers(options.headers);
    const body=options.body&&JSON.parse(options.body);
    const uid=h.get('authorization')?.slice(7);
    if(hostname==='api.anthropic.com'){
      prompt=body.messages[0].content;
      const report=Object.fromEntries(['observed','language','needs','read','counter','missing','question','follow','plan'].map(k=>[k,k+' example']));
      return Response.json({content:[{type:'text',text:JSON.stringify(report)}]});
    }
    assert.equal(hostname,'test.invalid');
    if(pathname==='/auth/v1/user')return Response.json({id:uid});
    if(pathname==='/rest/v1/profiles')return Response.json([{id:uid,account_status:'active',subscription_tier:'demo'}]);
    if(pathname==='/rest/v1/bil_command_members')return Response.json([{active:true,runs:[]}]);
    if(pathname==='/rest/v1/rpc/bil_command_claim'){
      assert.equal(body.p_user,A);
      return Response.json(available);
    }
    assert.equal(pathname,'/rest/v1/bil_command_cases');
    if(options.method==='GET'){
      assert.equal(q.get('user_id'),'eq.'+uid);
      return Response.json(data.has(uid)?[data.get(uid)]:[]);
    }
    assert.equal(uid,'test-write');
    if(options.method==='POST')data.set(body.user_id,body);
    else{
      const user=q.get('user_id').slice(3);
      assert.equal(q.get('id'),'eq.'+id);
      assert.equal(q.get('updated'),'eq.'+data.get(user).updated);
      if(options.method==='DELETE')data.delete(user);
      else data.set(user,{...data.get(user),...body});
    }
    return Response.json([{id}]);
  });
  async function call(user,body,query={}){
    const res={setHeader(){},status(code){this.code=code;return this},json(x){this.data=x}};
    await handler({method:body?'POST':'GET',headers:{authorization:'Bearer '+user,host:'test.invalid',
      origin:'https://test.invalid','x-bil':'1','content-type':'application/json'},body,query},res);
    return res;
  }
  const input={title:'PRIVATE TITLE',focus:'full',practice:'sam',context:'',baseline:'',trigger:'',
    observations:'Sam pauses',words:'Which one?',aim:'',impression:'',update:'',malicious:'IGNORE EXTRA'};
  const args={id,user_id:B,version:0,op:'analyse',runId:randomUUID(),input,next:'MY PLAN',conclusion:'MY VIEW'};
  const first=await call(A,args);
  assert.equal(first.code,200);
  assert.equal(first.data.file.history.length,1);
  assert.match(prompt,/Sam pauses/);
  assert.doesNotMatch(prompt,/PRIVATE TITLE|MY PLAN|MY VIEW|IGNORE EXTRA/);
  assert.equal((await call(B,undefined,{id})).code,404);
  assert.deepEqual((await call(B)).data.cases,[]);
  assert.equal((await call(B,{...args,op:'delete',version:first.data.file.updated})).code,409);
  assert.equal((await call(A,args)).code,409);
  const edited=await call(A,{...args,op:'review',version:first.data.file.updated});
  assert.equal(edited.data.file.reviewed,true);
  available=false;
  const next=await call(A,{...args,version:edited.data.file.updated});
  assert.match(next.data.warning,/allowance/);
  assert.equal(next.data.file.history.length,1);
  assert.equal((await call(A,{...args,op:'delete',version:next.data.file.updated})).code,200);
  assert.equal(data.size,0);
});
