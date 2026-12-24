from playwright.sync_api import sync_playwright
import json
from pathlib import Path
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from threading import Thread
import os
class Handler(SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def end_headers(self):
  if self.path.startswith('/movement-lab.html'):
   for h in json.load(open('vercel.json'))['headers']:
    if h['source'].startswith('/((?!js') or h['source']=='/movement-lab.html':
     for x in h['headers']:self.send_header(x['key'],x['value'])
  super().end_headers()
server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/movement-lab.html?speed=30'%server.server_port
with sync_playwright() as p:
 b=p.chromium.launch(args=['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'])
 c=b.new_context()
 c.route('**/api/auth-config',lambda r:r.fulfill(json={'enabled':True}))
 tier='demo'
 c.route('**/api/me',lambda r:r.fulfill(json={'mode':'authenticated','profile':{'id':'abc'},'user':{'id':'abc'},'tier':tier}))
 c.add_init_script("window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'abc'}}}}),onAuthStateChange:()=>{}}})}")
 a=c.new_page()
 a.set_default_timeout(20000)
 a.on('pageerror',lambda e:print('error',e))
 a.on('console',lambda m:print(m.text[:190]) if m.type=='error' else None)
 a.goto(url)
 a.wait_for_selector('text=Movement Intelligence Lab requires')
 tier='professional'
 for width in [390,1350]:
  a.set_viewport_size({'width':width,'height':850})
  a.goto(url)
  a.wait_for_selector('main:not([inert])')
  print('layout',width,a.evaluate('document.body.scrollWidth'))
  a.check('#sConsent');a.click('#startBtn')
  a.wait_for_selector('#log >> text=Red',timeout=20000)
  a.click('[data-m="Question asked"]');a.click('#stopBtn')
  a.fill('#observed','Head moved');a.select_option('#tag',index=2)
  a.locator('#review textarea').nth(1).fill('Camera moved')
  a.click('text=Confirm observation')
  assert 'Ht · Head tilt' in a.locator('#review pre').text_content()
  a.check('#review input')
  with c.expect_page() as tab:a.click('text=Open in Behaviour Engine')
  t=tab.value;t.wait_for_function("document.querySelector('#content')?.value.includes('Head moved')")
  assert not t.is_checked('#dataConfirm')
  t.close()
  with c.expect_page() as tab:a.click('text=Open in Conversation Review')
  t=tab.value;t.wait_for_selector('text=Confirmed movement notes');t.close()
  a.click('#sumClose')
  print('passed')
 a.select_option('#mode','live');a.check('#sConsent');a.click('#startBtn')
 a.wait_for_selector('#stopBtn:enabled',timeout=60000)
 a.wait_for_function("document.querySelector('video').currentTime>1")
 a.evaluate("""async()=>{
    const stream=document.querySelector('video').srcObject;
    window.track=stream.getVideoTracks()[0];
    const recorder=new MediaRecorder(stream);
    const ready=new Promise(resolve=>recorder.ondataavailable=e=>{window.blob=e.data;resolve()});
    recorder.start(); await new Promise(resolve=>setTimeout(resolve,3200));recorder.stop();await ready;
 }""")
 a.click('#stopBtn');a.click('#sumClose')
 assert a.evaluate("window.track.readyState==='ended'")
 a.select_option('#mode','clip')
 a.evaluate("""()=>{
    const d=new DataTransfer();d.items.add(new File([window.blob],'practice.webm',{type:'video/webm'}));
    document.querySelector('#clip').files=d.files;
 }""")
 a.check('#sConsent');a.click('#startBtn')
 a.wait_for_selector('#stopBtn:enabled',timeout=60000)
 a.click('#pause');a.click('#pause')
 a.wait_for_selector('#sumDlg[open]')
 assert 'Video interrupted' not in a.locator('#review pre').text_content()
 assert 'Tracking interrupted' not in a.locator('#review pre').text_content()
 print('camera and recorded video passed')
 b.close()
