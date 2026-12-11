'use strict';
const $ = id => document.getElementById(id);
const icon = name => '<i data-lucide="' + name + '"></i>';
const escapeText = value => {
  const node = document.createElement('div');
  node.textContent = String(value);
  return node.innerHTML.replaceAll('"','&quot;').replaceAll("'",'&#39;');
};
const ideas = [
  ['杭州 · 西湖慢游','2 天 1 晚','湖畔漫步、龙井寻茶','杭州玩两天一晚，从龙翔桥出发，想逛西湖、断桥和龙井茶园。请安排轻松的路线，注明交通和预算，保存行程单。'],
  ['苏州 · 园林水巷','2 天 1 晚','古典园林、平江路','在苏州玩两天一晚，喜欢古典园林和水巷，想去拙政园与平江路。请规划路线，核对预约信息并保存。'],
  ['成都 · 市井寻味','3 天 2 晚','老茶馆、地道川味','帮我安排成都三天两晚的美食之旅，想体验当地老茶馆、川菜和街巷生活，列出预算与交通，保存行程。'],
  ['大理 · 洱海听风','3 天 2 晚','苍山远眺、洱海日落','帮我规划大理三天两晚的慢旅行，在洱海边看日落，尽量少走回头路，保存行程。'],
  ['西安 · 长安夜色','3 天 2 晚','文博古迹、古城夜景','西安三天两晚，想逛博物馆、古城墙和钟楼，给我一份含预约提醒的行程单。'],
  ['厦门 · 海岸漫步','2 天 1 晚','海边骑行、岛屿风光','厦门两天一晚，想骑行环岛路、逛鼓浪屿，请安排交通与轮渡，保存行程单。']
];
const fields = {
  travel_interests:['旅行兴趣','如 茶文化、历史建筑',''],
  walk_km_per_day:['每日步行上限','如 5','公里'],
  budget_yuan:['本次旅行总预算','如 2000','元']
};
const modes = {lexical:['关键词检索','按原文词项匹配，适合明确的地名和线路。'],
  hybrid:['混合检索','结合关键词与语义排名，适合自然提问。'],
  rerank:['混合检索与重排','模型对候选逐条评分。首次加载需要一点时间。']};
let current = null, trips = [], services = {}, offset = 0;
let posting = false, polling, toastTimer, epoch = 0;
const settings = {maps:true, web:true, mode:'lexical'};
const mobile = matchMedia('(max-width:900px)');

function icons(){
  lucide.createIcons();
}
function toast(text){
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 3600);
}
async function request(path, body){
  const res = await fetch('/api/'+path, body ? {method:'POST',
    headers:{'Content-Type':'application/json','X-Xingjian':'1'}, body:JSON.stringify(body)} : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || '请求失败');
  return data;
}
function showDialog(title, html, wide=false){
  $('dialogTitle').textContent = title;
  $('panel').innerHTML = html;
  $('dialog').classList.toggle('wide',wide);
  if (!$('dialog').open) $('dialog').showModal();
  $('dialog').scrollTop=0;
  icons();
}
function closeMenu(){
  document.body.classList.remove('menu');
  $('shade').hidden = true;
}
function updateTools(){
  for (const key of ['web','maps']){
    $(key).disabled = !services[key];
    $(key).setAttribute('aria-pressed',String(settings[key]));
    $(key).title = !services[key] ? '请先配置服务' : settings[key] ? '点击关闭' : '点击开启';
  }
  $('mode').title = modes[settings.mode][0];
  $('mode').setAttribute('aria-label', '本地指南 · '+modes[settings.mode][0]);
  localStorage.setItem('xingjian-settings',JSON.stringify(settings));
}
function drawCards(){
  $('cards').innerHTML = ideas.slice(offset,offset+3).map(([title,days,info],index)=>{
    const n = offset + index;
    return '<button class="card" data-card="'+n+'"><div class="photo"><img src="/static/trips.png" alt="" style="top:-'+
      (Math.floor(n/2)*100.7+.2)+'%;'+(n%2?'right':'left')+':-.3%"></div><div class="caption"><span><strong>'+
      title+'</strong><small>'+days+' · '+info+'</small></span>'+icon('arrow-up-right')+'</div></button>';
  }).join('');
  icons();
}
function tripButton(t, full=false){
  const date = new Date(t.updated*1000).toLocaleDateString('zh-CN');
  return '<button data-trip="'+t.id+'" class="'+(full?'item':'trip')+(current?.id===t.id?' active':'')+
    '">'+(full?'':icon('message-circle'))+'<span>'+escapeText(t.title)+(full?'<small>'+date+'</small>':'')+
    '</span>'+(full?icon('arrow-up-right'):'')+'</button>';
}
function drawTrips(){
  $('trips').innerHTML = trips.slice(0,15).map(t=>tripButton(t)).join('');
  document.querySelector('.recent').hidden=!trips.length;
  icons();
}
async function overview(init=false){
  const data=await request('overview');
  services=data.services;
  trips=data.trips;
  if(init){
    let saved={};
    try { saved=JSON.parse(localStorage.getItem('xingjian-settings')) || {}; } catch {}
    for(const key of ['maps','web']) settings[key]=services[key] && saved[key]!==false;
    settings.mode=services.modes.includes(saved.mode) ? saved.mode : services.modes.at(-1);
    $('status').classList.toggle('online',services.ready);
    updateTools();
  }
  drawTrips();
}
function pretty(field,value){
  if(value==null) return '已撤回';
  return Array.isArray(value)?value.join('、'):value+' '+fields[field][2];
}
function proposals(m, index){
  return (m.pending||[]).map(x => '<div class="proposal"><strong>确认'+(x.value==null?'撤回':'保存')+
    ' · '+fields[x.field][0]+'</strong><p>'+escapeText(pretty(x.field,x.value))+
    '</p><p class="note">来自你的原话「'+escapeText(x.quote)+'」</p>'+
    '<button class="primary" data-decision="accept" data-index="'+index+'" data-field="'+x.field+'">确认'+
    (x.value==null?'撤回':'保存')+'</button><button data-decision="dismiss" data-index="'+index+
    '" data-field="'+x.field+'">忽略</button></div>').join('');
}
function renderMessage(m,index){
  if(m.role==='user') return '<div class="message user">'+escapeText(m.text)+'</div>';
  if(m.role==='error') return '<div class="message error">'+escapeText(m.text)+'<button data-retry="'+index+'">重新编辑</button></div>';
  const steps=m.steps.map(s=> (s.ok?'✓ ':'未完成 · ')+escapeText(s.title)).join('　');
  const sources=m.sources.map(s=>s.url?'<div><a target="_blank" rel="noopener noreferrer" href="'+escapeText(s.url)+'">'+
    escapeText(s.label)+'</a></div>':'<details class="source"><summary>'+escapeText(s.label)+'</summary>'+escapeText(s.text)+'</details>').join('');
  return '<div class="message"><div class="by">'+document.querySelector('.logo').outerHTML+'行笺'+
    (m.saved?'<small>已保存并回读</small>':'')+'</div>'+
    (m.notices||[]).map(n=>'<p class="notice">'+escapeText(n)+'</p>').join('')+
    '<div class="rich">'+m.html+'</div>'+proposals(m,index)+
    (steps||sources?'<details><summary>工具记录与引用 · '+m.steps.length+' 步</summary><div class="source">'+steps+'</div>'+sources+'</details>':'')+'</div>';
}
function refreshProgress(){
  const p=current?.progress;
  if(!p) return;
  $('thinkingText').textContent=p.label+(p.steps.length?'　已执行 '+p.steps.length+' 步':'');
}
function drawTrip(scroll=true){
  clearTimeout(polling);
  const chat=current && (current.messages.length>current.start || current.progress);
  $('topic').textContent=current?.title||'旅行规划';
  $('rename').hidden=!current;
  $('restart').hidden=!current?.messages.length;
  $('restart').disabled=!!current?.progress;
  $('welcome').hidden=$('inspiration').hidden=!!chat;
  $('chat').hidden=!chat;
  $('workspace').classList.toggle('intrip',!!chat);
  $('prompt').disabled=!!current?.progress;
  document.querySelector('.send').disabled=!!current?.progress || posting;
  $('prompt').placeholder=current?.progress?'正在处理你的旅行需求…':current?.plan?'继续提问，或告诉我想调整哪一段行程…':'比如，周末想去杭州玩两天，预算 1500 元，喜欢茶园和小众景点…';
  const values=Object.entries(current?.prefs||{}).filter(([,v])=>v.value!=null);
  $('prefline').hidden=!values.length;
  $('prefline').innerHTML='<button data-prefs="1">'+icon('sliders-horizontal')+
    values.map(([field,v])=>escapeText(pretty(field,v.value))).join('　·　')+'</button>';
  $('chat').innerHTML=chat?current.messages.map((m,i)=>i>=current.start?renderMessage(m,i):'').join('')+
    (current.progress?'<div id="thinking"><span class="spinner"></span><span id="thinkingText"></span></div>':''):'';
  refreshProgress();
  drawTrips();
  if(scroll) $('workspace').scrollTop=chat?$('workspace').scrollHeight:0;
  if(current?.progress) poll(epoch);
}
function poll(ticket){
  polling=setTimeout(async()=>{
    if(ticket!==epoch || !current?.progress) return;
    try {
      const data=await request('trips/'+current.id);
      if(ticket!==epoch) return;
      current=data;
      if(data.progress){ refreshProgress(); poll(ticket); }
      else {
        drawTrip(false);
        const latest=$('chat').lastElementChild;
        latest?.scrollIntoView({block:'start'});
        await overview();
      }
    } catch { if(ticket===epoch){ $('thinkingText').textContent='正在重新连接…'; poll(ticket); } }
  },1700);
}
function fill(text){
  $('prompt').value=text;
  $('prompt').style.height='auto';
  if(text) $('prompt').style.height=Math.min(165,$('prompt').scrollHeight)+'px';
}
async function openTrip(id){
  if(posting) return;
  const ticket=++epoch;
  closeMenu();
  $('dialog').close();
  try {
    const data=id?await request('trips/'+id):null;
    if(ticket!==epoch) return;
    current=data;
    fill('');
    drawTrip();
  } catch(e){toast(e.message);}
}
async function change(action,body={},after){
  if(posting || current?.progress) return toast('请等当前规划完成');
  posting=true;
  document.querySelector('.send').disabled=true;
  try {
    current=await request('action',{action,id:current?.id,revision:current?.revision,...body});
    ++epoch;
    if(action==='send') fill('');
    if(action==='restart') fill('');
    $('dialog').close();
    drawTrip(['send','restart'].includes(action));
    if(after) after();
    await overview();
  } catch(e) {
    $('dialog').close();
    toast(e.message||'无法连接本机服务');
  } finally {
    posting=false;
    document.querySelector('.send').disabled=!!current?.progress;
  }
}
function preferencePanel(){
  if(current?.progress) return toast('规划完成后可修改偏好');
  const rows=Object.entries(fields).map(([field,[label,example,unit]])=>{
    const val=current?.prefs[field]?.value;
    const value=Array.isArray(val)?val.join('、'):val??'';
    return '<form class="field" data-form="'+field+'"><label for="'+field+'">'+label+
      (unit?'（'+unit+'）':'')+'</label><div class="row"><input id="'+field+'" placeholder="'+example+
      '" value="'+escapeText(value)+'" '+(unit?'type="number" step="any" min="0.01"':'maxlength="160"')+
      '><button class="primary">保存</button></div>'+(val!=null?'<button type="button" data-remove="'+field+'">撤回此项</button>':'')+'</form>';
  }).join('');
  showDialog('旅行偏好','<p class="note">偏好仅用于这趟行程，保存在本机。确认后会随规划请求提供给模型。兴趣用顿号分隔。</p>'+rows);
}
function settingsPanel(){
  const rows=[['DeepSeek',services.ready?services.model:'未配置'],['Tavily 联网搜索',services.web?'已配置':'未配置'],
    ['高德地图 MCP',services.maps?'已配置':'未配置'],['本地指南','杭州、苏州']];
  showDialog('服务设置',rows.map(([k,v])=>'<div class="row">'+k+'<span>'+escapeText(v)+'</span></div>').join('')+
    '<button class="item active" data-mode-panel="1"><span>本地检索方式<small>'+modes[settings.mode][0]+'</small></span>'+icon('chevron-right')+
    '</button><p class="note">搜索和地图可在输入框下方开关。服务密钥从本机 .env 读取，修改后重启生效。生成内容与指南快照仅供参考，请核对实时安排。</p>');
}
function modePanel(){
  showDialog('本地指南','<p class="note">杭州、苏州指南使用维基导游快照，开放时间以实时查询为准。</p>'+
    services.modes.map(k=>'<button data-mode="'+k+'" class="item '+(settings.mode===k?'active':'')+
    '"><span>'+modes[k][0]+'<small>'+modes[k][1]+'</small></span>'+(settings.mode===k?icon('check'):'')+'</button>').join(''));
}
$('toggle').onclick=()=>{
  if(mobile.matches) $('shade').hidden=!document.body.classList.toggle('menu');
  else document.body.classList.toggle('collapsed');
};
mobile.addEventListener('change',()=>{closeMenu();document.body.classList.remove('collapsed');});
$('shade').onclick=closeMenu;
$('new').onclick=()=>openTrip(null);
$('close').onclick=()=>$('dialog').close();
$('library').onclick=async()=>{
  closeMenu();
  await overview();
  showDialog('我的行程',trips.length?trips.map(t=>tripButton(t,true)).join(''):'<p class="note">发送第一条旅行需求后，行程会自动保存在这里。</p>');
};
$('preferences').onclick=()=>{closeMenu();preferencePanel();};
$('settings').onclick=()=>{closeMenu();settingsPanel();};
$('mode').onclick=modePanel;
$('refresh').onclick=()=>{offset=offset?0:3;drawCards();};
$('plan').onclick=()=>{
  if(!current?.plan) return showDialog('行程单','<p class="note">这趟旅行还没有行程单。告诉我你想去哪里，并请我规划和保存行程。</p>');
  showDialog('行程单','<div class="row"><button class="secondary" id="download">'+icon('download')+
    '下载 Markdown</button><button class="secondary" id="copy">'+icon('copy')+'复制全文</button></div><div class="rich">'+current.planHtml+'</div>',true);
  $('download').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([current.plan],{type:'text/markdown;charset=utf-8'}));
    a.download=current.title+'.md';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('copy').onclick=async()=>{
    try {await navigator.clipboard.writeText(current.plan);$('copy').textContent='已复制';}
    catch {$('copy').textContent='请选中正文复制';}
  };
};
$('rename').onclick=()=>{
  showDialog('修改行程名','<form id="renameForm" class="row"><input aria-label="行程名" value="'+escapeText(current.title)+
    '" maxlength="48" required><button class="primary">保存</button></form>');
  $('renameForm').onsubmit=e=>{e.preventDefault();change('rename',{title:e.target.elements[0].value});};
};
$('restart').onclick=()=>{
  showDialog('开启新对话','<p class="note">清空本次对话上下文，保留当前行程单和已确认偏好。历史消息仍保存在本机。</p><br><button id="confirmRestart" class="primary">开启新对话</button>');
  $('confirmRestart').onclick=()=>change('restart');
};
for(const key of ['maps','web']) $(key).onclick=()=>{settings[key]=!settings[key];updateTools();};
document.addEventListener('click', e=>{
  const btn=e.target.closest('button');
  if(!btn) return;
  const d=btn.dataset;
  if(d.trip) openTrip(d.trip);
  if(d.card!=null) {fill(ideas[Number(d.card)][3]);$('prompt').focus();}
  if(d.retry) {fill(current.messages[Number(d.retry)-1].text);$('prompt').focus();}
  if(d.modePanel) modePanel();
  if(d.mode){settings.mode=d.mode;updateTools();$('dialog').close();toast('已选择'+modes[d.mode][0]);}
  if(d.prefs) preferencePanel();
  if(d.decision) change(d.decision,{index:Number(d.index),field:d.field},()=>toast(d.decision==='accept'?'已更新本次行程的偏好':'已忽略'));
  if(d.remove) change('preference',{field:d.remove,value:null},preferencePanel);
});
$('panel').addEventListener('submit', e=>{
  const field=e.target.dataset.form;
  if(!field) return;
  e.preventDefault();
  const raw=$(field).value.trim();
  if(!raw) return $(field).focus();
  const value=field==='travel_interests'?raw.split(/[，、,]/).map(s=>s.trim()).filter(Boolean):Number(raw);
  change('preference',{field,value},preferencePanel);
});
$('prompt').oninput=()=>{const t=$('prompt');t.style.height='auto';t.style.height=Math.min(t.scrollHeight,165)+'px';};
$('prompt').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('composer').requestSubmit();}
};
$('composer').onsubmit=e=>{
  e.preventDefault();
  const text=$('prompt').value.trim();
  if(text) change('send',{text,settings}); else $('prompt').focus();
};
drawCards();
overview(true).catch(()=>toast('未能连接服务，请检查本机启动窗口'));
