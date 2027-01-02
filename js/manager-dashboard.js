// Live, read-only dashboard components. All records come from the current
// authorised register page. Only counts are available at service selection.
const london = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
const labelDay = new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',day:'numeric',month:'short'});
const day = time => {
  const [d,m,y]=london.format(new Date(time)).split('/').map(Number);
  return Date.UTC(y,m-1,d);
};
const dayLength=86400000;
export function summarise(records,total,now=Date.now(),days=7) {
  const today=day(now);
  const daysAhead=Array.from({length:days},(_,i)=>({date:labelDay.format(today+i*dayLength),count:0,urgent:0}));
  const counts={routine:0,urgent:0,immediate:0};
  let overdue=0,soon=0;
  for(const r of records) {
    if(r.state==='closed'||!Object.hasOwn(counts,r.priority)||!Number.isFinite(Date.parse(r.review))) throw Error('Could not confirm this review schedule. Open the register to check the dates.');
    counts[r.priority]++;
    const remaining=Date.parse(r.review)-now;
    if(remaining<=0) overdue++;
    else {
      if(remaining<=dayLength) soon++;
      const slot=daysAhead[(day(r.review)-today)/dayLength];
      if(slot){slot.count++;if(r.priority!=='routine')slot.urgent++}
    }
  }
  return {counts,overdue,soon,daysAhead,total,partial:total>records.length};
}
export function compareRows(services,values) {
  const grouped={casework:[],safeguarding:[],assigned:[]};
  if (values.length!==services.length || new Set(values.map(v=>v.service)).size!==services.length) throw Error('Service selection changed. Refresh your access.');
  for (const service of services) {
    const item=values.find(v=>v.service===service.id);
    if(!item || item.purpose!==service.purpose || !['lead','auditor','practitioner'].includes(item.role)) throw Error('Service details changed. Lock and sign in again.');
    if(item.role==='practitioner') grouped.assigned.push(service);
    else grouped[item.purpose].push({service,open:item.open,due:item.due,closed:item.closed,role:item.role});
  }
  for (const rows of [grouped.casework,grouped.safeguarding])
    rows.sort((a,b)=>b.due-a.due||b.open-a.open||a.service.name.localeCompare(b.service.name));
  return grouped;
}
const countsFormat=new Intl.NumberFormat('en-GB');
function node(tag,cls='',text) {
  const n=document.createElement(tag);if(cls)n.className=cls;
  if(text!==undefined)n.textContent=text;return n;
}
function block(cls,...children) {const n=node('div',cls);n.append(...children);return n}
function control(cls,txt,fn) {
  const n=node('button',cls,txt);n.type='button';n.addEventListener('click',fn);return n;
}
function svg(tag,attrs={}) {
  const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [key,value] of Object.entries(attrs))n.setAttribute(key,String(value));
  return n;
}
const paths={
  cases:'M3 6Q3 4 5 4H10L12 7H20Q22 7 22 9V18Q22 20 20 20H5Q3 20 3 18ZM3 10H22',
  clock:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M12 7V12L16 14',
  date:'M5 5H19Q21 5 21 7V19Q21 21 19 21H5Q3 21 3 19V7Q3 5 5 5ZM3 10H21M8 3V7M16 3V7M8 15L11 17L16 13',
  flag:'M5 21V4C10 0 14 8 20 4V14C14 18 9 10 5 14',
  home:'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
  team:'M11 8A4 4 0 1 1 3 8A4 4 0 0 1 11 8M1 20V18Q1 14 7 14Q13 14 13 18V20M15 5A4 4 0 0 1 15 12M16 14Q22 14 22 20',
  building:'M5 21V3H17V21M2 21H22M17 9H21V21M9 21V16H13V21M9 7H10M13 7H14M9 11H10M13 11H14',
  done:'M21 12A9 9 0 1 1 3 12A9 9 0 1 1 21 12M8 12L11 15L16 9',
  sync:'M4 11A8 8 0 0 1 18 7L21 10M21 4V10H15M20 14A8 8 0 0 1 6 17L3 14M3 20V14H9',
  note:'M5 3H14L19 8V21H5ZM14 3V9H19M9 13H15M9 17H14'
};
function icon(id){
  const n=svg('svg',{viewBox:'0 0 24 24',width:19,height:19,stroke:'currentColor','stroke-width':1.75,'stroke-linejoin':'round','stroke-linecap':'round',fill:'none','aria-hidden':true});
  n.append(svg('path',{d:paths[id]}));return n;
}
function withIcon(id,txt,fn,cls='') {const b=control(cls,txt,fn);b.prepend(icon(id));return b}
function card(title,body,action) {
  const n=node('section','md-panel'),head=block('md-row',node('h2','',title));
  if(action)head.append(action);
  n.append(head,body);return n;
}
function metric(tone,symbol,title,value,description,click) {
  const cls='md-stat md-'+tone;
  const result=click?control(cls,'',click):node('div',cls);
  result.append(block('md-statlabel',block('md-icon',icon(symbol)),node('span','',title)),node('strong','',countsFormat.format(value)),node('small','',description));
  return result;
}
function empty(title) {return node('p','md-empty',title)}
function managerTitle(title,detail,...controls) {
  const h=node('h1','',title);h.tabIndex=-1;
  return block('md-row md-heading',block('',h,node('p','hint',detail)),block('tools',...controls));
}
function plot(data) {
  const chart=svg('svg',{viewBox:'0 0 560 196','aria-hidden':true,class:'md-graph'});
  const peak=Math.max(3,...data.map(v=>v.count)),step=Math.ceil(peak/3),max=step*3;
  const x=i=>30+501*i/(data.length-1),y=v=>157-v*140/max;
  function label(x1,y1,t){const a=svg('text',{x:x1,y:y1,'text-anchor':'middle'});a.textContent=t;chart.append(a)}
  for(let j=0;j<=3;j++) {
    chart.append(svg('line',{x1:29,x2:537,y1:y(j*step),y2:y(j*step),stroke:'currentColor',opacity:.17,'stroke-dasharray':'4 5'}));
    label(11,y(j*step)+5,j*step);
  }
  const nums=data.length===7?[0,1,2,3,4,5,6]:[0,3,6,9,13];
  for(const i of nums)label(x(i),184,data[i].date);
  for (const [field,tone] of [['count','mint'],['urgent','blue']]){
    const points=data.map((v,i)=>[x(i),y(v[field])]);
    let d='M'+points[0].join(' ');
    for(let i=1;i<points.length;i++){
      const [a,b]=points[i-1],[c,e]=points[i],mid=(a+c)/2;
      d+=' C'+mid+' '+b+' '+mid+' '+e+' '+c+' '+e;
    }
    const group=svg('g',{class:'md-'+tone});
    group.append(svg('path',{d:d+' V157 H30Z',fill:'currentColor',opacity:.08}),svg('path',{d,fill:'none',stroke:'currentColor','stroke-width':2.8}));
    points.forEach(([cx,cy],i)=>{
      const point=svg('circle',{cx,cy,r:field==='count'?4:3,fill:'currentColor'});
      const title=svg('title');title.textContent=data[i].date+' · '+data[i].count+' scheduled · '+data[i].urgent+' urgent or immediate';point.append(title);group.append(point);
    });chart.append(group);
  }
  const details=node('details','md-details');
  details.append(node('summary','','Daily figures'));
  for(const d of data)details.append(block('md-row',node('b','',d.date),node('span','',d.count+' scheduled · '+d.urgent+' urgent or immediate')));
  return block('md-plot',block('md-keys',node('span','md-mint','All reviews'),node('span','md-blue','Urgent or immediate')),chart,details);
}
function ring(counts){
  const total=counts.routine+counts.urgent+counts.immediate;
  const graph=svg('svg',{viewBox:'0 0 120 120','aria-hidden':true});
  const base={cx:60,cy:60,r:51,'stroke-width':12,fill:'none',pathLength:100,transform:'rotate(-90 60 60)'};
  graph.append(svg('circle',{...base,stroke:'#2b393b'}));
  const key=block('md-legend');
  let offset=0;
  for(const [name,tone] of [['routine','mint'],['urgent','amber'],['immediate','red']]){
    const n=counts[name],fraction=total?100*n/total:0;
    const space=fraction===100?0:Math.min(1.3,fraction/4);
    if(n)graph.append(svg('circle',{...base,class:'md-'+tone,stroke:'currentColor','stroke-dasharray':(fraction-space)+' '+(100-fraction+space),'stroke-dashoffset':-offset}));
    offset+=fraction;
    key.append(block('md-row',node('span','md-'+tone,name[0].toUpperCase()+name.slice(1)),node('b','',n)));
  }
  return block('md-ring',block('md-wheel',graph,block('md-ringcopy',node('strong','',total),node('small','','Active'))),key);
}
function summaryList(rows,draw){
  const output=block('md-list');
  if(!rows.length)output.append(empty('No active records in this view.'));
  rows.forEach(r=>output.append(draw(r)));
  return output;
}
function recordButton(r,detail,side,open) {
  const b=control('md-entry','',()=>open(r.id));
  b.append(block('md-entrytext',node('b','',r.ref),node('small','',detail)),side);return b;
}
export function liveBoard({who,records,total,person,open,go,start,format,refresh,days=7,onPeriod}){
  const now=Date.now(),stats=summarise(records,total,now,days);
  const isLead=who.role!=='practitioner',label=who.purpose==='casework'?'Case register':'Safeguarding register';
  const board=block('md-layout'),rail=node('nav','md-rail'),body=block('md-body');
  rail.setAttribute('aria-label','Dashboard tools');
  const visit=target=>()=>{target.scrollIntoView({behavior:'instant',block:'start'});target.tabIndex=-1;target.focus({preventScroll:true})};
  const heading=managerTitle(isLead?'Manager dashboard':'My dashboard',who.serviceName+' · '+(who.role==='auditor'?'Read-only access':isLead?'Service records':'Assigned records')+' · UK time',
    withIcon('sync','Refresh',refresh));
  if(start)heading.lastChild.append(control('primary',who.purpose==='casework'?'+ Open a case':'+ Record a concern',start));
  const tag=stats.partial?'in first '+records.length:'in this view';
  const cards=block('md-stats',
    metric('mint','cases',who.purpose==='casework'?'Active cases':'Active concerns',total,'Open and referred',()=>go('open')),
    metric('blue','date','Due in 24h',stats.soon,'Upcoming '+tag,()=>go('due')),
    metric('amber','clock','Overdue',stats.overdue,'Reviews '+tag,()=>go('due')),
    metric('red','flag','Immediate',stats.counts.immediate,'Priority '+tag,()=>go('open')));
  const range=block('md-switch'),chartArea=block('');
  function drawChart(value){
    onPeriod(value);
    const dataset=summarise(records,total,Date.now(),value).daysAhead;
    chartArea.replaceChildren(plot(dataset));
    [...range.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(value===(i?14:7))));
  }
  for(const value of [7,14])range.append(control('',value+' days',()=>drawChart(value)));
  drawChart(days);
  const schedule=card('Review schedule',chartArea,range);
  const priority=card('Recorded priority',ring(stats.counts),control('link','View register',()=>go('open')));
  const sort=(a,b)=>Date.parse(a.review)-Date.parse(b.review);
  const first=[...records].sort(sort).slice(0,5);
  const priorityList=card('Next reviews',summaryList(first,r=>{
    const ms=Date.parse(r.review)-now;
    return recordButton(r,person(r.owner)+' · '+format(r.review),node('span','tag '+(ms<=0?'danger':ms<=dayLength?'warn':'teal'),ms<=0?'Overdue':ms<=dayLength?'Due in 24h':'Scheduled'),open);
  }),control('link','Review queue',()=>go('due')));
  const updates=card('Recent updates',summaryList([...records].sort((a,b)=>Date.parse(b.updated)-Date.parse(a.updated)).slice(0,5),r=>
    recordButton(r,format(r.updated),node('span','tag '+(r.state==='referred'?'teal':''),r.state==='referred'?'Referred':'Open'),open)));
  const workload=card(isLead?'Team workload':'Assigned work',summaryList([...new Set(records.map(r=>r.owner))],owner=>{
    const rows=records.filter(r=>r.owner===owner);
    const late=rows.filter(r=>Date.parse(r.review)<=now).length;
    return block('md-entry',node('b','',person(owner)),node('span','hint',rows.length+' active · '+late+' overdue'));
  }));
  rail.append(node('span','md-menu-title','Workspace'),withIcon('home','Overview',visit(heading),'md-current'),withIcon('cases',label,()=>go('open')),
    withIcon('clock','Review queue',()=>go('due')),withIcon('done','Closed records',()=>go('closed')),
    node('span','md-menu-title','Service'),withIcon('date','Schedule',visit(schedule)),withIcon('team',isLead?'Team workload':'My work',visit(workload)),
    withIcon('note','Recent updates',visit(updates)));
  const help=node('p','hint','Lock and sign in again to switch services.');
  body.append(heading);
  if(stats.partial)body.append(node('p','caution','The active total covers the full register. Other figures, charts and lists show the first '+records.length+' active records in review date order. Open the register for all pages.'));
  body.append(cards,block('md-split',schedule,priority),block('md-split',priorityList,updates),workload,help);
  board.append(rail,body);return board;
}


export function serviceSelection({services,select,compare,values,back,asOf}) {
  const page=block('md-body md-choose');
  const assignedButton=s=>{
    const b=control('md-service','',()=>select(s));
    b.append(block('md-icon md-mint',icon('building')),block('',node('b','',s.name),node('small','',s.nation+' · '+(s.purpose==='casework'?'Casework':'Safeguarding'))));
    return b;
  };
  if(!values) {
    page.append(managerTitle('Choose a service','Open a service directly or compare review queues across your authorised services.',
      withIcon('building','Compare services',compare,'primary')),block('md-services',...services.map(assignedButton)));
  } else {
    const sets=compareRows(services,values);
    page.append(managerTitle('Service comparison','Checked '+asOf+' UK time · Counts clear after one minute.',
      withIcon('sync','Refresh',compare),control('','Choose service',back)));
    if(sets.casework.length+sets.safeguarding.length)page.append(node('p','notice','Review queue includes overdue reviews and those due in the next 24 hours. Services with the largest queues are listed first within each group.'));
    for (const purpose of ['casework','safeguarding']) {
      const rows=sets[purpose];
      if(!rows.length)continue;
      const total=key=>rows.reduce((a,v)=>a+v[key],0);
      const area=block('md-body md-group');
      area.append(node('h2','',purpose==='casework'?'Live casework':'Safeguarding'),
        block('md-stats',metric('mint','building','Services',rows.length,'Lead or auditor access'),
          metric('blue','cases','Active',total('open'),'Open and referred'),
          metric('amber','clock','Review queue',total('due'),'Overdue or due in 24h'),
          metric('mint','done','Closed',total('closed'),'Closed records')));
      const max=Math.max(1,...rows.map(r=>r.open));
      const grid=block('md-panel md-compare');
      for(const {service,open,due,closed,role} of rows){
        const name=block('md-entrytext',node('b','',service.name),node('small','',service.nation+' · '+(role==='lead'?'Lead':'Read-only')));
        const bar=svg('svg',{viewBox:'0 0 200 9',class:'md-bar','aria-hidden':true,preserveAspectRatio:'none'});
        bar.append(svg('rect',{width:200,height:9,rx:4,fill:'#2a3d3d'}),
          svg('rect',{width:200*open/max,height:9,rx:4,fill:'#90adff'}),
          svg('rect',{width:200*due/max,height:9,rx:4,fill:'#ffc17c'}));
        const cell=(n,l,css='')=>block('md-num '+css,node('strong','',countsFormat.format(n)),node('small','',l));
        const pick=control('','Open dashboard',()=>select(service,true));
        pick.setAttribute('aria-label','Open dashboard for '+service.name);
        grid.append(block('md-comparerow',name,bar,cell(open,'Active','md-blue'),cell(due,'Review queue',due?'md-amber':''),cell(closed,'Closed'),pick));
      }
      area.append(grid);
      page.append(area);
    }
    if(sets.assigned.length)page.append(node('h2','','Assigned records only'),node('p','hint','These services do not grant access to service totals.'),block('md-services',...sets.assigned.map(assignedButton)));
  }
  page.append(node('p','hint','Once you open a service, lock and sign in again to switch services.'));
  return page;
}

