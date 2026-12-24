// One-time, same-origin note transfer. No storage or automatic AI request.
const key=new URLSearchParams(location.search).get('movement');
if(/^[a-f0-9-]{36}$/.test(key||'')){
  const bus=new BroadcastChannel('bil-review-'+key);
  const timeout=setTimeout(()=>bus.close(),60000);
  bus.onmessage=({data})=>{
    if(typeof data!=='string'||data.length>29000)return;
    const field=document.getElementById('content');
    if(location.pathname==='/profiler.html'&&field&&!field.value){
      field.value=data;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.focus();
    }else{
      const panel=document.createElement('section');
      const title=document.createElement('h2');
      title.textContent='Confirmed movement notes · fictional exercise';
      const notes=document.createElement('p');
      notes.style.whiteSpace='pre-wrap';
      notes.style.overflowWrap='anywhere';
      notes.textContent=data;
      panel.append(title,notes);
      (document.getElementById('conversation-review')||document.querySelector('main')).prepend(panel);
      panel.scrollIntoView();
    }
    bus.postMessage('received');clearTimeout(timeout);bus.close();
  };
  bus.postMessage('ready');
}
