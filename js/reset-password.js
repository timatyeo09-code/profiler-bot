import {createRecovery,readLink} from './recovery-client.js';

const $=id=>document.getElementById(id);
const site='https://suite.behaviouralintelligencelab.com';
const sections=['request-form','sent','factor-form','password-form','done','retry'];
const client=createRecovery(location.origin);
let step='',busy=false,cooldown,expiry,email='';
const sources=new Map([['staff',''],['setup','#setup'],['dashboard','#dashboard'],['manage','#manage']]);
const from=new URLSearchParams(location.search).get('from');
if(sources.has(from))$('back').href=site+'/safeguarding.html'+sources.get(from);

function message(text='',error=false){
  $('status').textContent=text;
  $('status').dataset.kind=error?'error':'';
}
function show(id,title,intro){
  step=id;
  for(const item of sections)$(item).hidden=item!==id;
  $('title').textContent=title;
  $('intro').textContent=intro;
  document.title=title+' · BIL Professional Suite';
  message();
  $('title').focus();
}
function visiblePasswords(state){
  for(const field of ['password','confirm'])$(field).type=state?'text':'password';
  $('reveal').setAttribute('aria-pressed',String(state));
  $('reveal').textContent=state?'Hide passwords':'Show passwords';
}
function clear(){
  clearInterval(cooldown);clearTimeout(expiry);
  for(const field of ['code','password','confirm','email'])$(field).value='';
  email='';
  $('identity').textContent='';
  $('factor').replaceChildren();
  visiblePasswords(false);
  client.dispose();
}
function stop(title='This link has expired',detail='Request a new link and open the most recent email. Each link can only be used once.'){
  clear();
  show('retry',title,detail);
}
function prompt(){
  show('request-form','Forgot your password?','Enter the email you use for the BIL Professional Suite. We’ll send you a link to choose a new password.');
}
function choose(){
  show('password-form','Choose a new password','Use a password you haven’t used for this account before.');
}
function sent(){
  show('sent','Check your email','If there’s a Suite account for that address, you’ll receive a password reset link. Open it to continue.');
  const until=Date.now()+60000;
  clearInterval(cooldown);
  const tick=()=>{
    const remaining=Math.max(0,Math.ceil((until-Date.now())/1000));
    $('resend').disabled=remaining>0;
    $('resend').textContent=remaining?'Resend in '+remaining+'s':'Resend reset link';
    if(!remaining)clearInterval(cooldown);
  };
  cooldown=setInterval(tick,1000);tick();
}
function failed(e){
  if(e.status===429||e.code==='over_email_send_rate_limit'){
    message('Too many attempts. Wait a little before trying again.',true);
  }else if(step==='request-form'||step==='sent'){
    message('We couldn’t send a reset link. Try again later or contact BIL for help with email delivery.',true);
  }else if(e.code==='invalid'||e.status===401||e.code==='session_not_found'||e.code==='otp_expired'){
    stop();
  }else if(step==='factor-form'){
    message('We couldn’t verify that code. Enter the latest code from your authenticator app. If you’ve lost access, contact BIL.',true);
  }else if(e.code==='same_password'||e.code==='weak_password'){
    message(e.code==='same_password'?'Choose a password different from your current one.':'Choose a longer, stronger password and try again.',true);
  }else if(e.status===403){
    stop('Verification required','Open a fresh reset link and complete two-step verification. Contact BIL if you no longer have access to your authenticator.');
  }else{
    message('We couldn’t confirm the password change. Try signing in or request another reset link.',true);
  }
}
async function run(button,text,task){
  if(busy)return;
  busy=true;
  const before=step, label=button.textContent;
  button.disabled=true;button.textContent=text;message();
  try{await task()}catch(e){if(before===step)failed(e)}
  finally{
    busy=false;
    if(button!==$('resend')||button.textContent===text){
      button.disabled=false;button.textContent=label;
    }
  }
}
function submit(id,action){
  $(id).addEventListener('submit',e=>{
    e.preventDefault();
    if(step===id&&!busy&&$(id).reportValidity())action();
  });
}
submit('request-form',()=>run($('send'),'Sending…',async()=>{
  email=$('email').value.trim();
  $('email').readOnly=true;
  try{await client.send(email);sent()}finally{$('email').readOnly=false}
}));
$('resend').onclick=()=>{
  if(step==='sent'&&!$('resend').disabled)run($('resend'),'Sending…',async()=>{await client.send(email);sent()});
};
$('change-email').onclick=()=>{if(!busy){clearInterval(cooldown);prompt();$('email').focus()}};
$('retry').onclick=()=>location.replace(site+'/reset-password.html');
submit('factor-form',()=>run($('verify'),'Verifying…',async()=>{
  const code=$('code').value;
  $('code').value='';
  await client.verify($('factor').value,code);
  choose();
}));
$('reveal').onclick=()=>visiblePasswords($('password').type==='password');
submit('password-form',()=>{
  if($('password').value!==$('confirm').value){
    message('Your passwords don’t match. Enter them again.',true);
    $('confirm').focus();return;
  }
  run($('save'),'Saving…',async()=>{
    const password=$('password').value;
    $('password').value=$('confirm').value='';
    visiblePasswords(false);
    await client.update(password);
    clear();
    $('back').hidden=true;
    show('done','Password updated','Sign in with your new password. Your access permissions haven’t changed.');
  });
});
// Following a link in the already-open request tab may only change the hash.
// Re-enter through the same parsing and verification path as a new tab.
addEventListener('hashchange',()=>{if(location.hash)location.reload()});
addEventListener('pagehide',()=>{clear();step='closed'});
addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
async function start(){
  let link=readLink(location);
  history.replaceState(null,'',location.pathname);
  if(window.top!==window.self||link.expired)return stop();
  if(!link.token&&!link.hash&&location.origin==='https://profiler-bot.vercel.app'){
    return location.replace(site+'/reset-password.html');
  }
  try{await client.init()}catch{
    return stop('Reset unavailable','Please open the reset page on the live BIL Professional Suite and try again.');
  }
  if(!link.token&&!link.hash)return prompt();
  try{
    const session=client.open(link);
    link=null;
    const {email:masked,factors}=await session;
    expiry=setTimeout(()=>stop(),15*60_000);
    $('identity').textContent='Account · '+masked;
    if(factors.length){
      for(const f of factors)$('factor').append(new Option(f.label,f.id));
      $('factor-choice').hidden=factors.length<2;
      show('factor-form','Verify your identity','Enter the current code from your authenticator app for '+masked+'.');
    }else choose();
  }catch(e){
    if(e.code==='factor_required')return stop('Contact BIL','You need your existing verification method to continue. Contact BIL for help.');
    if(e.code==='invalid'||[400,401,403,422].includes(e.status))return stop();
    stop('Link check unavailable','Check your internet connection, then request a new link.');
  }
}
void start();
