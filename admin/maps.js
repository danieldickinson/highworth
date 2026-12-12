'use strict';
const layers = {
  aed:['Defibrillators','residents/defibrillators.html#locations'],
  bin:['Dog waste bins','do/dog-walks.html#dog-bin-map'],
  story:['Ghost stories','town/ghost-stories.html#story-map']
};
const councilMap='https://highworthtowncouncil.gov.uk/wp-content/uploads/2026/07/Defib-Map-23.07.2026.png';
let locations=[], pin, mapTab='Location';

function mapList() {
  const search=$('search').value.toLowerCase().trim();
  const status=$('pinStatus').value;
  const matches=locations.filter(p=>p.layer===$('layer').value &&
    [p.name,p.number,p.note,p.words].join(' ').toLowerCase().includes(search) &&
    (status==='all' || (status==='archived'?!p.published:p.published &&
      (status==='live' || (status==='verified'?p.verified:!p.verified)))));
  $('count').textContent=matches.length+(matches.length===1?' location':' locations');
  $('list').replaceChildren();
  for (const p of matches) {
    const b=button(p.number+'. '+p.name,()=>selectPin(p),'');
    b.setAttribute('aria-current',String(pin?.id===p.id));
    const info=p.verified?'///'+p.words:p.words?'Address awaiting checks':p.kind==='unlocated'?'No pin':p.kind==='area'?'Approximate setting':'No verified address';
    b.append(el('small',(p.published?'':'Archived · ')+info));
    $('list').append(b);
  }
  if (!matches.length) $('list').append(hint('No matching locations.'));
}
function selectPin(item,force=false) {
  if (!force && !canLeave()) return;
  pin=structuredClone(item);
  mapTab='Location';
  notice('');setDirty(false);showPin();
}
function newPin() {
  if (!canLeave()) return;
  const layer=$('layer').value;
  selectPin({layer,kind:{aed:'restricted',bin:'bin',story:'unlocated'}[layer],
    name:'',note:'',source:'',checked_on:'',published:true,verified:false},true);
  setDirty();
}
async function openMaps() {
  if (!canLeave()) return;
  lock(true);
  try {
    const data=await api('maps');
    const previous=mapMode?pin:null;
    locations=data;
    showMode(false,true);
    $('layer').value=previous?.layer || 'aed';
    $('pinStatus').value='all';
    selectPin(data.find(p=>p.id===previous?.id) || data.find(p=>p.layer===$('layer').value),true);
  } catch(e) {notice(e.message,true);}
  finally {lock(false);}
}
function showPin() {
  mapList();
  const a=el('a','View live map ↗');
  a.href='https://discoverhighworth.com/'+layers[pin.layer][1];a.target='_blank';a.rel='noopener';
  const line=el('p');
  line.append(a,layers[pin.layer][0]+(pin.id?' · Marker '+pin.number+' · Version '+pin.version:''));
  $('heading').replaceChildren(el('h2',pin.id?pin.name:'New location'),line);
  $('tabs').replaceChildren();
  for (const name of ['Location','what3words','Review']) {
    $('tabs').append(button(name,()=>{mapTab=name;pinPanel();},''));
  }
  document.querySelector('footer').hidden=false;
  pinPanel();
}
function pinPanel() {
  pageTab(['Location','what3words','Review'].indexOf(mapTab));
  if (mapTab==='what3words') return pinWords();
  if (mapTab==='Review') return pinReview();
  const form=grid(panel);
  const name=field(form,'Location name',pin,'name','text',true);
  name.maxLength=160;
  name.addEventListener('input',resetVerification);
  if (pin.layer==='aed') {
    field(form,'Access listed',pin,'kind','text',true,[['24h','24 hours'],['restricted','Restricted access']]);
  }
  if (pin.layer==='story') {
    const type=field(form,'Setting',pin,'kind','text',false,[['building','Building'],['area','Approximate area'],['unlocated','Unlocated']]);
    type.onchange=()=>{
      if (pin.kind!=='building' && pin.words) {
        if (!confirm('Clear the three-word address for this imprecise setting?')) {
          pin.kind=type.value='building';return;
        }
        pin.words=pin.words_source=pin.words_checked='';
      }
      resetVerification();pinPanel();
    };
    field(form,'Story section',pin,'anchor','text',false,[['','No story link'],['st-michaels','St Michael’s'],['king-and-queen','The King & Queen'],
      ['cricklade-road','Cricklade Road'],['pentylands','Pentylands Lane'],['home-farm','Home Farm']]);
  }
  field(form,'Public location note',pin,'note','area',true);
  if (pin.kind!=='unlocated') positionEditor();
  else panel.append(hint('Unlocated stories appear in the selector without a marker or directions.'));
  if (pin.kind==='area') {
    const d=detail(panel,'Road outlines');
    d.append(hint('Optional JSON array of lines. Each line contains latitude and longitude pairs. Clear to remove the highlight.'));
    const raw={text:pin.outline ?? (pin.lines?JSON.stringify(pin.lines):'')};
    field(d,'Road coordinates',raw,'text','area').addEventListener('input',()=>{pin.outline=raw.text;});
  }
  const evidence=grid(panel);
  field(evidence,'Location source or reference',pin,'source','area',true);
  field(evidence,'Source checked on',pin,'checked_on','date').max=today();
  check(evidence,'Published on map',pin.published,v=>pin.published=v);
}
function resetVerification() {
  pin.reconfirmed=false;
  if (pin.verified) {
    pin.verified=false;
    notice('Location or evidence changed. Confirm the three-word address again before publishing it.');
  }
}
function wordsValue() {
  return (pin.words||'').trim().replace(/^(?:https:\/\/(?:www\.)?what3words\.com\/|\/\/\/)/i,'').toLowerCase();
}
function pinWords() {
  if (['area','unlocated'].includes(pin.kind)) {
    panel.append(hint('Only locations with a confirmed position can have a three-word address. This story describes an approximate or unknown setting.'));
    return;
  }
  const aed=pin.layer==='aed';
  panel.append(hint(aed?
    'Use the address supplied by the council or cabinet guardian. Match the exact cabinet, including indoor and outdoor devices at the same venue. Never convert map pixels into coordinates.':
    'Check the exact square against your source. A recorded map pin alone does not verify a three-word address.'));
  const g=grid(panel);
  const words=field(g,'what3words address',pin,'words','text',true);
  words.placeholder='///word.word.word';
  const link=el('a','Check square on what3words ↗','full');
  link.target='_blank';link.rel='noopener noreferrer';g.append(link);
  const update=()=>{
    link.hidden=!/^\p{L}+(?:\.\p{L}+){2}$/u.test(wordsValue());
    link.href='https://what3words.com/'+encodeURIComponent(wordsValue());
  };
  update();words.addEventListener('input',update);
  if (aed) field(g,'Supplied by',pin,'authority','text',true,[['','Select a source'],['council','Town council'],['guardian','Cabinet guardian']]);
  field(g,'Verification source or reference (private)',pin,'words_source','area',true);
  field(g,'Address checked on',pin,'words_checked','date',true).max=today();
  const box=el('div',undefined,'full');
  check(box,'I have checked the exact square and want to publish this address',pin.verified,v=>{pin.verified=v;pin.reconfirmed=v;});
  g.addEventListener('input',e=>{
    if (e.target.type==='checkbox') return;
    resetVerification();box.querySelector('input').checked=false;
  });
  g.append(box,hint('Leave unchecked to save a private address for later review. Unchecking a published address removes it from the website when you save.'));
}
function pinReview() {
  const box=el('div',undefined,'preview block');
  box.append(el('h3',pin.name || 'New location'),el('p',pin.published?'Published on save':'Archived on save'));
  if (pin.layer==='aed') box.append(el('p',(pin.kind==='24h'?'24 hours':'Restricted access')+' · Council map pixels '+[pin.x,pin.y].join(', ')));
  else box.append(el('p',pin.kind==='unlocated'?'No marker':[pin.latitude,pin.longitude].join(', ')));
  box.append(el('p',pin.note),el('p',pin.verified?'///'+wordsValue():'No confirmed three-word address'));
  panel.append(box,hint('Location source · '+pin.source+' · '+pretty(pin.checked_on)));
  if (pin.words) panel.append(hint('Address verification · '+(pin.words_source || 'Pending')+' · '+pretty(pin.words_checked)));
}
async function savePin() {
  if (busy || !dirty) return;
  const data=structuredClone(pin);
  if (!data.name.trim() || !data.source.trim() || !data.checked_on) return notice('Enter a location name, source and check date.',true);
  if (data.kind!=='unlocated' && (data.layer==='aed'?['x','y']:['latitude','longitude']).some(key=>data[key]==null || data[key]==='')) {
    return notice('Choose a map position or enter both coordinates.',true);
  }
  if (data.kind==='area' && data.outline!==undefined) {
    try {data.lines=data.outline.trim()?JSON.parse(data.outline):null;}
    catch {return notice('Check the road outline format.',true);}
  }
  if (!data.published && !confirm('Archive this location and remove it from the interactive map?')) return;
  if (data.published && data.verified && !confirm('Publish ///'+wordsValue()+' for '+data.name+'?')) return;
  lock(true);notice('Saving…');
  try {
    const result=await api('saveLocation',{location:data});
    locations=result.items;
    $('search').value='';$('pinStatus').value='all';
    selectPin(locations.find(p=>p.id===result.id),true);
    notice(!pin.published?'Location archived.':pin.words && !pin.verified?'Location saved. The address remains private.':'Location saved to the live map.');
  } catch(e) {notice(e.message,true);}
  finally {lock(false);}
}
$('mapsMode').onclick=()=>{if (!mapMode) openMaps();};
$('pinStatus').onchange=mapList;
$('layer').onchange=()=>{
  if (!canLeave()) {$('layer').value=pin.layer;return;}
  $('search').value='';$('pinStatus').value='all';
  selectPin(locations.find(p=>p.layer===$('layer').value),true);
};

// The council image has its own pixel grid, including an inset. Never project it to GPS.
function positionEditor() {
  const aed=pin.layer==='aed';
  panel.append(hint(aed?'Select the marker centre on the July 2026 council image, or enter its pixel position. These numbers are not GPS coordinates.':
    'Select the location on the map or enter latitude and longitude. Zoom in to check the position before saving.'));
  const form=grid(panel);
  const keys=aed?['x','y']:['latitude','longitude'];
  const inputs=keys.map((key,i)=>{
    const label=(aed?['Horizontal pixel (X)','Vertical pixel (Y)']:['Latitude','Longitude'])[i];
    const input=field(form,label,pin,key,'number');
    input.step=aed?'1':'any';
    input.addEventListener('input',resetVerification);
    return input;
  });
  const map=el('div',undefined,'pin-map');
  const mark=el('div',undefined,'pin');
  const tools=el('div',undefined,'pin-tools');
  const credit=el('a',aed?'Highworth Town Council ↗':'© OpenStreetMap contributors ↗');
  credit.href=aed?councilMap:'https://www.openstreetmap.org/copyright';
  credit.target='_blank';credit.rel='noopener noreferrer';
  tools.append(credit);panel.append(map,tools);
  function position(x,y) {
    mark.style.left=x+'%';mark.style.top=y+'%';
    mark.hidden=inputs.some(input=>!input.value) || !Number.isFinite(x+y) || x<0 || y<0 || x>100 || y>100;
  }
  function setValues(a,b) {
    [a,b].forEach((v,i)=>{pin[keys[i]]=v;inputs[i].value=v;});
    resetVerification();setDirty();
  }
  function fail() {
    if (map.isConnected && !tools.querySelector('.hint')) tools.append(hint('Map image unavailable. Check the source before entering a position.'));
  }
  if (aed) {
    const img=el('img',undefined,'sheet');
    img.alt='Council map of Highworth and Sevenhampton';
    img.onerror=fail;img.src=councilMap;
    map.style.maxWidth='668px';map.append(img,mark);
    const draw=()=>position(100*Number(pin.x)/668,100*Number(pin.y)/939);
    inputs.forEach(input=>input.addEventListener('input',draw));
    map.onclick=e=>{
      if (!img.naturalWidth) return;
      setValues(Math.floor(e.offsetX*668/map.clientWidth),Math.floor(e.offsetY*939/map.clientHeight));draw();
    };
    draw();return;
  }
  let zoom=pin.id?17:14, cx,cy,size,drawWidth;
  const observer=new ResizeObserver(()=>{
    if (!map.isConnected) observer.disconnect();
    else if (drawWidth!==map.clientWidth) draw();
  });
  observer.observe(map);
  map.style.height='320px';
  const actions=el('div',undefined,'actions');
  tools.append(actions);
  function draw() {
    if (!map.isConnected || !map.clientWidth) return;
    drawWidth=map.clientWidth;
    const lat=Number(inputs[0].value),lon=Number(inputs[1].value);
    const valid=inputs.every(i=>i.value) && Math.abs(lat)<=85 && Math.abs(lon)<=180;
    size=256*(2**zoom);
    cx=((valid?lon:-1.711)+180)/360*size;
    cy=(1-Math.asinh(Math.tan((valid?lat:51.63)*Math.PI/180))/Math.PI)*size/2;
    const left=cx-map.clientWidth/2,top=cy-map.clientHeight/2;
    map.replaceChildren();
    for (let x=Math.floor(left/256);x*256<left+map.clientWidth;x++) {
      for (let y=Math.floor(top/256);y*256<top+map.clientHeight;y++) {
        const tile=el('img',undefined,'tile');
        tile.alt='';tile.referrerPolicy='origin';tile.onerror=fail;
        tile.style.left=(x*256-left)+'px';tile.style.top=(y*256-top)+'px';
        tile.src='https://tile.openstreetmap.org/'+zoom+'/'+x+'/'+y+'.png';
        map.append(tile);
      }
    }
    map.append(mark);position(50,50);mark.hidden=!valid;
  }
  inputs.forEach(input=>input.addEventListener('change',draw));
  map.onclick=e=>{
    if (size===undefined) return;
    const a=cy+e.offsetY-map.clientHeight/2,b=cx+e.offsetX-map.clientWidth/2;
    setValues(+(Math.atan(Math.sinh(Math.PI*(1-2*a/size)))*180/Math.PI).toFixed(7),
              +(b/size*360-180).toFixed(7));draw();
  };
  for (const [label,step] of [['Zoom out',-1],['Zoom in',1]]) {
    actions.append(button(label,()=>{zoom=Math.min(19,Math.max(12,zoom+step));draw();}));
  }
  draw();
}
