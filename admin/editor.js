'use strict';
const $ = id => document.getElementById(id);
const hosted = location.hostname === 'admin.discoverhighworth.com';
const token = hosted ? null : location.hash.slice(1) || sessionStorage.getItem('editor');
if (token) sessionStorage.setItem('editor', token);
history.replaceState(null, '', '/');
let catalogue = [], targets = [], record, dirty = false, busy = false, tab = 'Listing';
const panel = $('panel');
const pages = p => p.replace(/\.html$/, '').split('/').pop().replace(/-/g, ' ')
  .replace(/^index$/, 'Council').replace(/^./, c => c.toUpperCase());
const pretty = d => d ? new Date(d+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : 'Undated';
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(new Date());
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}
function button(text, click, cls='secondary') {
  const n = el('button',text,cls);
  n.type = 'button';
  n.onclick = click;
  return n;
}
function option(select, value, label) { select.add(new Option(label,value)); }
function hint(text) { return el('p',text,'hint'); }
function grid(parent) {
  const g = el('div',undefined,'grid');
  parent.append(g);
  return g;
}
function notice(text, error=false) {
  $('message').textContent = text;
  $('message').className = error ? 'error' : '';
}
async function api(action, args={}) {
  const res = await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',...(token ? {Authorization:'Bearer '+token} : {})},
    body:JSON.stringify({action,...args})});
  const result = await res.json();
  if (result.error) throw new Error(result.error);
  return result;
}
function setDirty(value=true) {
  dirty = value;
  $('dirty').textContent = dirty ? 'Unsaved changes' : 'Up to date';
  $('cancel').disabled = $('save').disabled = !dirty || busy;
}
function lock(value) {
  busy = value;
  for (const node of [panel,$('tabs'),$('list')]) node.inert = value;
  $('new').disabled = $('reload').disabled = value;
  setDirty(dirty);
}
function field(parent, label, obj, key, type='text', full=false, choices=null) {
  const wrap = el('label',label,full?'full':'');
  const input = el(choices?'select':type==='area'?'textarea':'input');
  input.setAttribute('aria-label',label);
  if (choices) choices.forEach(([v,t])=>option(input,v,t));
  else if (type==='area') input.rows = Math.min(9,Math.max(3,Math.ceil((obj[key]||'').length/77)));
  else input.type = type;
  input.value = obj[key] ?? '';
  input.oninput = () => { obj[key]=input.value; setDirty(); };
  wrap.append(input);
  parent.append(wrap);
  return input;
}
function check(parent,label,value,onchange) {
  const wrap=el('label',undefined,'check');
  const box=el('input');
  box.type='checkbox'; box.checked=value;
  box.onchange=()=>{onchange(box.checked);setDirty();};
  wrap.append(box,label);parent.append(wrap);
}
function detail(parent,title,open=false) {
  const d=el('details');d.open=open;d.append(el('summary',title));parent.append(d);return d;
}
function removeButton(parent,label,arr,item,container) {
  parent.append(button(label,()=>{
    if (!confirm(label+'? This takes effect when you save.')) return;
    arr.splice(arr.indexOf(item),1);container.remove();setDirty();
    if (arr===record.hours) renderTab();
  },'link danger'));
}
function list() {
  const search=$('search').value.trim().toLowerCase();
  const status=$('status').value;
  const shown=catalogue.filter(x=>[x.name,x.address,x.id].join(' ').toLowerCase().includes(search)
    && (!$('page').value || x.pages.includes($('page').value))
    && (!status || (status==='archived' && !x.published) || (status==='undated' && !x.checked)
        || (status==='review' && x.due && x.due<today())));
  $('count').textContent=shown.length+' of '+catalogue.length+' listings';
  $('list').replaceChildren();
  if (!shown.length) $('list').append(hint('No matching listings.'));
  for (const x of shown) {
    const b=button(x.name,()=>openItem(x.id),'');
    b.setAttribute('aria-current',String(record?.venue.id===x.id));
    const state=!x.published?'Archived':x.due && x.due<today()?'Hours overdue':x.checked?'Checked '+pretty(x.checked):'No review date';
    b.append(el('small',x.pages.map(pages).join(' · ')+' · '+state));$('list').append(b);
  }
}
async function refresh() {
  const data=await api('list');
  catalogue=data.items;targets=data.targets;
  const selected=$('page').value;
  $('page').length=1;
  [...new Set(targets.map(x=>x.page))].sort().forEach(p=>option($('page'),p,pages(p)));
  $('page').value=selected;list();
}
function canLeave() { return !busy && (!dirty || confirm('Discard your unsaved changes?')); }
async function openItem(id,force=false) {
  if (!force && !canLeave()) return;
  lock(true);notice('Loading listing…');
  try {
    record=await api('get',{id});
    tab='Listing';setDirty(false);notice('');render();
  } catch(e) { notice(e.message,true); }
  finally { lock(false); }
}
function create() {
  if (!canLeave()) return;
  record={venue:{id:'',name:'',address:'',telephone:'',email:'',website:'',published:true,contact:[],description:[],dog:null},placements:[],hours:[],evidence:[]};
  tab='Listing';notice('');setDirty();render();
}
function render() {
  list();$('heading').replaceChildren(el('h2',record.venue.name||'New listing'));
  const line=el('p');
  for (const p of record.placements) {
    const a=el('a',pages(p.page)+' ↗');a.href='https://discoverhighworth.com/'+p.page;a.target='_blank';a.rel='noopener';
    line.append(a);
  }
  if (!record.placements.length) line.textContent='Choose a page below to place this listing.';
  $('heading').append(line);
  $('tabs').replaceChildren();
  for (const name of ['Listing','Opening hours','Sources','Review']) {
    $('tabs').append(button(name,()=>{tab=name;renderTab();},''));
  }
  document.querySelector('footer').hidden=false;
  renderTab();
}
function renderTab() {
  for (const b of $('tabs').children) b.classList.toggle('active',b.textContent===tab);
  panel.replaceChildren();panel.scrollTop=0;
  ({Listing:listing,'Opening hours':hours,Sources:sources,Review:review})[tab]();
}
function plain(nodes) {
  return (nodes||[]).map(n=>typeof n==='string'?n:plain(n.children)+(['p','li','br'].includes(n.tag)?'\n':'')).join('');
}
function description(parent,obj,label) {
  const raw={text:plain(obj.description).trim()};
  const input=field(parent,label,raw,'text','area',true);
  const original=obj.description, previous=raw.text;
  input.oninput=()=>{
    obj.description=input.value===previous?original:input.value.trim().split(/\n+/).filter(Boolean).map(s=>({tag:'p',attrs:{},children:[s]}));
    setDirty();
  };
  if (JSON.stringify(original).includes('"tag":"a"') || JSON.stringify(original).includes('"tag":"strong"')) {
    parent.append(hint('Editing this paragraph as plain text replaces inline links and emphasis. Use the formatted fields below to preserve them.'));
    const d=detail(parent,'Edit formatted text and links');
    d.className='full';
    richFields(d,original,()=>{input.value=plain(original).trim();obj.description=original;});
    input.addEventListener('input',()=>{d.hidden=input.value!==previous;});
  }
}
function richFields(parent,nodes,onchange) {
  for (const [i,node] of nodes.entries()) {
    if (typeof node==='string') {
      if (!node.trim() || node.trim()==='·' || /^\{\{\w+\}\}$/.test(node.trim())) continue;
      const input=field(parent,'Text',nodes,i,node.length>85?'area':'text',true);
      input.addEventListener('input',onchange);
    } else {
      richFields(parent,node.children,onchange);
      if (node.attrs.href && !node.attrs.href.startsWith('{{')) {
        field(parent,'Link destination',node.attrs,'href','text',true).addEventListener('input',onchange);
      }
    }
  }
}
function addPlacement(parent) {
  const available=targets.filter(t=>!record.placements.some(p=>p.page===t.page));
  if (!available.length) return;
  const box=el('div',undefined,'block');
  const selection={page:'',slot:''};
  const g=grid(box);
  const page=field(g,'Website page',selection,'page','text',false,[['','Choose a page'],...[...new Set(available.map(t=>t.page))].map(p=>[p,pages(p)])]);
  const slot=field(g,'Place after',selection,'slot','text',false,[['','Choose a listing']]);
  page.onchange=()=>{
    slot.length=1;
    available.filter(t=>t.page===page.value).forEach(t=>option(slot,t.slot,t.name));
    if (slot.length===2) slot.selectedIndex=1;
  };
  box.append(button('Add to page',()=>{
    const anchor=available.find(t=>t.page===page.value && t.slot===slot.value);
    if (!anchor) return notice('Choose a page and a neighbouring listing.',true);
    record.placements.push({page:anchor.page,after_slot:anchor.slot,slot:record.venue.id,filtered:anchor.filtered,description:null});
    if (anchor.filtered && !record.venue.dog) record.venue.dog={label:'Dogs: not confirmed',detail:null,colour:'amber',friendly:false};
    notice('');setDirty();render();
  }));
  parent.append(box);
}
function listing() {
  const v=record.venue;
  const g=grid(panel);
  field(g,'Listing name',v,'name','text',true);
  field(g,'Address',v,'address','text',true);
  field(g,'Telephone',v,'telephone','tel');field(g,'Email',v,'email','email');
  field(g,'Website or information link',v,'website','url',true);
  description(g,v,'Shared description');
  panel.append(hint('Fields such as {{name}} and {{telephone}} follow the shared details automatically.'));
  if (v.contact.length) {
    const d=detail(panel,'Additional contacts, link labels and map');
    richFields(d,v.contact,()=>{});
    if (d.children.length===1) d.remove();
  }
  if (v.dog) {
    const dog=v.dog;
    const group=grid(detail(panel,'Dog access · '+dog.label));
    const mode={value:dog.colour+(dog.friendly?'1':'0')};
    const select=field(group,'Access',mode,'value','text',false,[['amber0','Unconfirmed'],['amber1','Selected areas'],['green1','Welcome'],['red0','Restricted']]);
    const badge=field(group,'Badge label',dog,'label');
    const note=field(group,'Access details',dog,'detail','area',true);
    select.onchange=()=>{
      dog.colour=select.value.slice(0,-1);dog.friendly=select.value.endsWith('1');
      dog.label=badge.value=['Dogs: not confirmed','Dogs: selected areas','Dogs welcome','No dogs'][select.selectedIndex];
      if (select.value==='amber0') {dog.detail=null;note.value='';}
    };
  }
  panel.append(el('h3','Where this appears'));
  for (const p of record.placements) {
    const d=detail(panel,pages(p.page)+(p.description?' · Page-specific description':' · Shared description'));
    const box=el('div');d.append(box);
    function draw() {
      box.replaceChildren();
      check(box,'Use shared description',p.description===null,on=>{p.description=on?null:structuredClone(v.description);draw();});
      if (p.description!==null) description(grid(box),p,'Page-specific description');
    }
    draw();
    if (!p.venue_id) d.append(button('Undo addition',()=>{
      if (record.evidence.some(e=>e.origin_page===p.page) || (record.hours.some(s=>s.listing_id===p.slot) &&
          !record.placements.some(other=>other!==p && other.slot===p.slot))) {
        return notice('Move or remove the sources and hours for this page first.',true);
      }
      record.placements.splice(record.placements.indexOf(p),1);setDirty();render();
    },'link danger'));
  }
  addPlacement(panel);
  check(panel,'Published on the website',v.published,on=>{v.published=on;});
  panel.append(hint('Clear to archive this listing on all its pages. You can republish it later.'));
}
function links(parent,item) {
  const values={text:item.source_urls.join('\n')};
  const input=field(parent,'Source URLs · one per line',values,'text','area',true);
  input.oninput=()=>{item.source_urls=[...new Set(input.value.split('\n').map(x=>x.trim()).filter(Boolean))];setDirty();};
}
function dates(g,item) {
  field(g,'Verified on',item,'checked_on','date').max=today();
  field(g,'Review due',item,'review_due','date');
}
function exceptions(parent,s) {
  const box=el('div',undefined,'full');parent.append(box);
  box.append(el('h3','Date exceptions'),hint('A single date overrides a date range. Leave the end blank for a single day.'));
  const entries=el('div');box.append(entries);
  if (!s.dates) s.dates=[...Object.entries(s.exceptions).map(([from,open])=>({from,to:'',open})),...structuredClone(s.exceptions_ranges)];
  function add(row) {
    const line=el('div',undefined,'exception');
    field(line,'From',row,'from','date');field(line,'To',row,'to','date');
    const state={value:String(row.open)};
    const input=field(line,'Status',state,'value','text',false,[['null','Unknown'],['false','Closed'],['true','Open']]);
    input.onchange=()=>{row.open=JSON.parse(input.value);};
    line.append(button('Remove',()=>{s.dates.splice(s.dates.indexOf(row),1);line.remove();setDirty();},'link danger'));
    entries.append(line);
  }
  s.dates.forEach(add);
  box.append(button('＋ Add exception',()=>{const row={from:'',to:'',open:null};s.dates.push(row);add(row);setDirty();},'link'));
}
function hours() {
  panel.append(hint('Use the published timetable for the summary and select the days used by the opening filters. Dates are local to Highworth.'));
  if (!record.placements.length) {panel.append(hint('Add this listing to a website page first.'));return;}
  const slots=new Map();
  for (const p of record.placements) {
    const key=p.slot||record.venue.id;
    if (!slots.has(key)) slots.set(key,[]);
    slots.get(key).push(pages(p.page));
  }
  for (const s of record.hours) {
    const d=detail(panel,slots.get(s.listing_id)?.join(' · ')||s.listing_id,true);
    const g=grid(d);
    field(g,'Published opening hours',s,'summary','area',true);
    const days=el('div',undefined,'days full');
    for (const day of [1,2,3,4,5,6,0]) check(days,['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day],s.weekly_open_days.includes(day),on=>{
      s.weekly_open_days=on?[...s.weekly_open_days,day].sort():s.weekly_open_days.filter(n=>n!==day);
    });
    g.append(days);dates(g,s);links(g,s);
    field(g,'Source date and qualifications',s,'source_date_note','area',true);
    exceptions(g,s);removeButton(d,'Remove schedule',record.hours,s,d);
  }
  for (const [slot,names] of slots) {
    if (record.hours.some(s=>s.listing_id===slot)) continue;
    panel.append(button('＋ Add hours for '+names.join(' / '),()=>{
      record.hours.push({listing_id:slot,summary:'',weekly_open_days:[],checked_on:'',review_due:'',source_urls:[],source_date_note:'',exceptions:{},exceptions_ranges:[]});
      setDirty();renderTab();
    }));
  }
}
function sources() {
  panel.append(hint('Record what you checked and when. Leave verification blank for a lead you still need to confirm.'));
  if (!record.placements.length) {panel.append(hint('Add this listing to a website page first.'));return;}
  panel.append(button('＋ Add source',()=>{
    record.evidence.unshift({origin_page:record.placements[0].page,kind:'editorial review',scope:'',source_urls:[],source_date_note:'',checked_on:'',status:''});
    setDirty();renderTab();
  }));
  const sorted=[...record.evidence].sort((a,b)=>Number(['listing link','published credit'].includes(a.kind))-Number(['listing link','published credit'].includes(b.kind)));
  for (const e of sorted) {
    const title=e.kind==='published credit'?'Imported credit · '+pages(e.origin_page):e.scope||'New source';
    const d=detail(panel,title+' · '+pretty(e.checked_on),!e.id || e===sorted[0]);
    if (e.kind==='published credit') {
      d.append(hint('Historical copy of the original credit'),el('p',e.scope));
      for (const u of e.source_urls) d.append(el('p',u));
      continue;
    }
    const g=grid(d);
    field(g,'What was checked',e,'scope','area',true);
    field(g,'Website page',e,'origin_page','text',false,record.placements.map(p=>[p.page,pages(p.page)]));
    field(g,'Verified on',e,'checked_on','date').max=today();
    field(g,'Evidence status',e,'status','text',true);
    links(g,e);
    field(g,'Source date and qualifications',e,'source_date_note','area',true);
    d.append(hint('Record type · '+e.kind));
    removeButton(d,'Remove source',record.evidence,e,d);
  }
}
function review() {
  const v=record.venue;
  panel.append(el('h3',v.published?'Ready to publish':'Archive on all pages'),hint('Saving updates the live website immediately.'));
  const tokens={...v,website_host:v.website?.split('/')[2]||''};
  const expand=s=>s.replace(/\{\{(\w+)\}\}/g,(_,k)=>tokens[k]||'');
  for (const p of record.placements) {
    const box=el('div',undefined,'block preview');
    box.append(hint(pages(p.page)),el('h3',v.name),el('p',[v.address,v.telephone,v.email,v.website].filter(Boolean).join(' · ')));
    if (p.filtered) box.append(el('p',v.dog.label));
    for (const line of expand(plain(p.description||v.description)).split('\n')) box.append(el('p',line));
    const schedule=record.hours.find(s=>s.listing_id===p.slot);
    if (schedule) box.append(el('p',schedule.summary));
    panel.append(box);
  }
  panel.append(el('h3','Source records'));
  for (const e of record.evidence) panel.append(el('p',pretty(e.checked_on)+' · '+e.scope));
}
async function save() {
  if (busy || !dirty) return;
  const data=structuredClone(record);
  if (!data.version) {
    data.venue.id=data.venue.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    for (const s of data.hours) s.listing_id=data.venue.id;
  }
  if (!data.venue.name.trim() || !data.placements.length) return notice('Enter the listing name and add it to a website page.',true);
  for (const s of data.hours) {
    if (!s.dates) continue;
    s.exceptions={};s.exceptions_ranges=[];
    for (const row of s.dates) {
      if (!row.from) return notice('Enter a start date for each exception.',true);
      if (row.to) s.exceptions_ranges.push(row);
      else if (Object.hasOwn(s.exceptions,row.from)) return notice('Each individual exception date must be unique.',true);
      else s.exceptions[row.from]=row.open;
    }
    delete s.dates;
  }
  if (!data.venue.published && !confirm('Archive this listing across all its pages?')) return;
  lock(true);notice('Saving…');
  try {
    record=await api('save',{record:data});
    setDirty(false);render();notice(record.venue.published?'Saved to the live website.':'Listing archived.');
    await refresh();
  } catch(e) {notice(e.message,true);}
  finally {lock(false);}
}
$('search').oninput=$('page').onchange=$('status').onchange=list;
$('new').onclick=create;$('save').onclick=save;
$('cancel').onclick=()=>openItem(record.version?record.venue.id:catalogue[0].id);
async function start() {
  if (!canLeave()) return;
  lock(true);
  try {
    await refresh();
    await openItem(record?.version?record.venue.id:catalogue[0].id,true);
  } catch(e) {notice(e.message,true);$('count').textContent='Connection unavailable';}
  finally {lock(false);}
}
$('reload').onclick=start;
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue='';}};
if (hosted) {
  document.querySelector('header').append(button('Sign out',async()=>{
    if (!canLeave()) return;
    try {
      const response=await fetch('/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
      if (!response.ok) throw new Error();
      setDirty(false);
      location.replace('/');
    } catch {
      notice('Could not confirm sign-out. Please retry.',true);
    }
  }));
}
start();
