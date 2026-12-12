'use strict';

let library=[], photo, mediaMode=false, selectedFile, localPreview;
const thumbnails=new Map();
let thumbQueue=new Map(), pendingThumbs=false;
const mediaById=id=>library.find(item=>item.id===id);
const managedPhoto=(section,index)=>section.photoSlots?.some(slot=>slot.includes(index));

function photoImage(item,large=false) {
  const image=el('img',undefined,large?'large-photo':'thumbnail');
  image.alt=item.alt;
  image.loading='lazy';image.referrerPolicy='no-referrer';
  const box=el('div',undefined,'photo-frame');
  box.append(image);
  const failed=()=>{
    box.replaceChildren(el('span',large?'Preview unavailable':'Photo','hint'));
  };
  image.onerror=failed;
  if (item.external_url) image.src=item.external_url;
  else if (large) {
    api('mediaPreview',{ids:[item.id],detail:true}).then(rows=>{
      if (rows.length) image.src='data:image/webp;base64,'+rows[0].image;
      else failed();
    }).catch(failed);
  } else if (thumbnails.has(item.id)) image.src=thumbnails.get(item.id);
  else {
    if (!thumbQueue.has(item.id)) thumbQueue.set(item.id,[]);
    thumbQueue.get(item.id).push(image);
    if (!pendingThumbs) {pendingThumbs=true;queueMicrotask(loadThumbs);}
  }
  return box;
}
async function loadThumbs() {
  while (thumbQueue.size) {
    const ids=Array.from(thumbQueue.keys()).slice(0,12);
    try {
      const batch=await api('mediaPreview',{ids});
      for (const row of batch) {
        const url='data:image/webp;base64,'+row.image;
        thumbnails.set(row.id,url);
        for (const image of thumbQueue.get(row.id)) image.src=url;
      }
    } catch { if (mediaMode) notice('Could not load all thumbnails. Refresh the library to retry.',true); }
    for (const id of ids) thumbQueue.delete(id);
  }
  pendingThumbs=false;
}
function matchingPhotos(term,filter='active') {
  return library.filter(p=>(filter==='archived'?p.archived:!p.archived) &&
    (filter!=='external' || p.external_url) && (filter!=='uploads'||!p.external_url) &&
    (filter!=='unused'||!p.uses.length) &&
    [p.title,p.credit,p.caption,p.alt,...p.uses.map(u=>u.label)].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
}
function photoList() {
  const matches=matchingPhotos($('search').value,$('mediaFilter').value);
  $('count').textContent=matches.length+(matches.length===1?' photograph':' photographs');
  $('list').replaceChildren();
  for (const p of matches) {
    const b=button('',()=>choosePhoto(p),'photo-row');
    const name=el('span',p.title);
    const usage=p.uses.length?p.uses.length+(p.uses.length===1?' placement':' placements'):'Unused';
    name.append(el('small',(p.external_url?'Wikimedia':'Upload')+' · '+usage));
    b.setAttribute('aria-current',String(p.id===photo?.id));
    b.append(photoImage(p),name);$('list').append(b);
  }
  if (!matches.length) $('list').append(hint('No matching photographs.'));
}
async function openMedia() {
  if (!canLeave()) return;
  lock(true);
  try {
    const result=await api('media');
    const id=mediaMode?photo?.id:null;
    library=result;
    showMode(false,false,true);
    const initial=mediaById(id) || library.find(p=>!p.archived);
    $('mediaFilter').value=initial?.archived?'archived':'active';
    choosePhoto(initial,true);
  } catch(e) {notice(e.message,true);}
  finally {lock(false);}
}
function clearPreview() {
  if (localPreview) URL.revokeObjectURL(localPreview);
  localPreview=null;selectedFile=null;
}
function choosePhoto(item,force=false) {
  if (!force && !canLeave()) return;
  clearPreview();
  photo=item?structuredClone(item):{title:'',alt:'',caption:'',credit:'',source:'',permission:false,uses:[]};
  notice('');setDirty(false);
  photoList();panel.replaceChildren();panel.scrollTop=0;
  $('tabs').replaceChildren();$('tabs').hidden=true;
  $('save').textContent=item?'Save details':'Upload photo';
  document.querySelector('footer').hidden=false;
  const summary=item? (item.external_url?'Wikimedia Commons':'Uploaded WebP')+' · '+item.width+' × '+item.height+
    (item.archived?' · Archived':item.uses.some(u=>u.visible)?' · In use':item.external_url?' · Linked':' · Private'):
    'Choose a JPEG, PNG, WebP or HEIC file up to 20 MB and 52 megapixels.';
  $('heading').replaceChildren(el('h2',item?item.title:'Upload photograph'),el('p',summary));
  const layout=el('div',undefined,'photo-detail');
  const preview=el('div',undefined,'photo-preview');
  const right=el('div');
  layout.append(preview,right);panel.append(layout);
  const form=grid(right);
  const title=field(form,'Library title',photo,'title','text',true);
  field(form,'Image description (alt text)',photo,'alt','area',true);
  field(form,'Default caption',photo,'caption','area',true);
  field(form,'Photographer and licence',photo,'credit','text',true);
  field(form,'Source link',photo,'source','url',true);
  if (item) {
    preview.append(photoImage(item,true));
    if (item.source) {
      const source=el('a','View source ↗');
      source.href=item.source;source.target='_blank';source.rel='noopener noreferrer';preview.append(source);
    }
    preview.append(el('h3','Where it appears'));
    if (!item.uses.length) {
      preview.append(hint('Unused. Choose this photograph in Pages or Listings to publish it.'));
      check(form,'Archived',item.archived,value=>photo.archived=value);
    } else {
      for (const u of item.uses) {
        const label=u.page?(u.page==='index.html'?'Home':pages(u.page))+' · '+u.label:'Listing · '+u.label;
        if (u.page) {
          const link=el('a',label+' ↗');link.href='https://discoverhighworth.com/'+u.page;
          link.target='_blank';link.rel='noopener';preview.append(link);
        } else preview.append(hint(label+(u.visible?'':' (archived)')));
      }
      preview.append(hint('Remove all placements before archiving. Changes to shared details apply wherever this photo is used.'));
    }
  } else {
    const picker=el('input');picker.type='file';picker.accept='image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
    picker.setAttribute('aria-label','Choose photograph');
    const drop=el('label',undefined,'photo-drop');
    const sample=el('div');
    drop.append(el('strong','Choose a photograph or drop it here'),picker);
    preview.append(drop,sample,hint('The library saves optimised web copies up to 2,048 pixels and removes embedded metadata. Keep your original file. Uploads stay private until placed on a published page or listing.'));
    check(form,'I have permission to publish this photograph',false,v=>photo.permission=v);
    function select(file) {
      if (!file) return;
      sample.replaceChildren();clearPreview();notice('');
      if (file.size>20971520 || !file.size) return notice('Choose a file up to 20 MB.',true);
      selectedFile=file;
      if (!title.value) photo.title=title.value=file.name.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ');
      const img=el('img',undefined,'large-photo');
      img.alt='Selected photo';
      img.onerror=()=>{if (img.isConnected) sample.replaceChildren(hint('Your browser cannot preview this file. The server will check the format on upload.'));};
      localPreview=URL.createObjectURL(file);img.src=localPreview;
      sample.append(img,hint(file.name+' · '+(file.size/1048576).toFixed(2)+' MB'));
      setDirty();
    }
    picker.onchange=()=>select(picker.files[0]);
    drop.ondragover=e=>{e.preventDefault();drop.classList.add('over');};
    drop.ondragleave=()=>drop.classList.remove('over');
    drop.ondrop=e=>{
      e.preventDefault();drop.classList.remove('over');
      if (e.dataTransfer.files.length!==1) return notice('Choose one photograph at a time.',true);
      picker.value='';select(e.dataTransfer.files[0]);
    };
  }
}
function readUpload(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',')[1]);
    reader.onerror=()=>reject(new Error('Could not read this photograph.'));
    reader.readAsDataURL(file);
  });
}
async function savePhoto() {
  if (busy || !dirty) return;
  if (!photo.id && !selectedFile) return notice('Choose a photograph first.',true);
  if (![photo.title,photo.alt,photo.credit].every(v=>v.trim())) return notice('Enter a title, image description and credit.',true);
  if (!photo.id && !photo.permission) return notice('Confirm permission before uploading.',true);
  if (photo.uses.length && !confirm('Update shared details for this photograph across the website?')) return;
  lock(true);notice(photo.id?'Saving…':'Uploading and preparing web copies…');
  try {
    const payload={...photo};
    if (!photo.id) payload.file=await readUpload(selectedFile);
    const result=await api('saveMedia',{photo:payload});
    library=result.items;
    const saved=mediaById(result.id);
    $('search').value='';$('mediaFilter').value=saved.archived?'archived':'active';
    const fresh=!photo.id;
    choosePhoto(saved,true);
    notice(fresh?'Uploaded privately. Choose this photo in Pages or Listings to publish it.':saved.archived?'Photograph archived.':'Photo details saved.');
  } catch(e) {notice(e.message,true);}
  finally {lock(false);}
}
async function pickPhoto(onPick) {
  const modal=el('dialog',undefined,'chooser');
  const row=el('div',undefined,'row');
  row.append(el('h2','Choose a photograph'),button('Close',()=>modal.close()));
  const search=el('input');search.type='search';search.placeholder='Search by title, description or credit';
  search.setAttribute('aria-label','Search library');
  const gallery=el('div',undefined,'gallery');
  gallery.append(hint('Loading photographs…'));
  modal.append(row,search,gallery);document.body.append(modal);
  modal.onclose=()=>modal.remove();
  modal.showModal();search.focus();
  function listPhotos() {
    gallery.replaceChildren();
    for (const p of matchingPhotos(search.value)) {
      const b=button('',()=>{modal.close();onPick(p);setDirty();},'secondary');
      b.append(photoImage(p),el('span',p.title));gallery.append(b);
    }
    if (!gallery.children.length) gallery.append(hint('No matches. Upload new photographs in Media.'));
  }
  try {library=await api('media');search.oninput=listPhotos;listPhotos();}
  catch(e) {gallery.replaceChildren(hint(e.message));}
}
function listingPhoto(parent,readOnly=false) {
  const v=record.venue;
  const box=el('div',undefined,'block full');
  parent.append(box);
  const draw=()=>{
    const p=mediaById(v.photo_id);
    box.replaceChildren(el('h3','Listing photograph'));
    if (p) box.append(photoImage(p),el('p',p.title),hint([p.caption,p.credit].filter(Boolean).join(' · ')));
    if (readOnly) return;
    const actions=el('div',undefined,'actions');
    actions.append(button(p?'Replace photo':'Choose photo',()=>pickPhoto(item=>{v.photo_id=item.id;draw();})));
    if (p) actions.append(button('Remove photo',()=>{v.photo_id=null;draw();setDirty();},'link danger'));
    box.append(hint('This photo follows the listing across all its pages.'),actions);
  };
  draw();
}
function sectionPhotos(part) {
  const photos=part.photos??=[];
  const count=part.photoSlots?.length||0;
  const group=el('div',undefined,'section-photos');
  panel.append(group);
  function draw() {
    group.replaceChildren(el('h3','Photographs'));
    const slots=[...Array(count).keys(),...photos.map(p=>p.slot).filter(i=>i>=count).sort((a,b)=>a-b)];
    for (const slot of slots) {
      const placement=photos.find(p=>p.slot===slot);
      const asset=mediaById(placement?.asset_id);
      const box=el('div',undefined,'block');
      const actions=el('div',undefined,'actions');
      const choose=item=>{
        if (placement) Object.assign(placement,{asset_id:item.id,alt:'',caption:''});
        else photos.push({slot,asset_id:item.id,alt:'',caption:''});
        draw();
      };
      if (asset) {
        const row=el('div',undefined,'photo-row');
        const label=el('div');label.append(el('strong',asset.title),hint(asset.credit));
        row.append(photoImage(asset),label);box.append(row);
        actions.append(button('Replace photo',()=>pickPhoto(choose)),button('Remove photo',()=>{
          photos.splice(photos.indexOf(placement),1);draw();setDirty();
        },'link danger'));
        const g=grid(box);
        field(g,'Image description on this page',placement,'alt','text',true).placeholder=asset.alt;
        field(g,'Caption on this page',placement,'caption','area',true).placeholder=asset.caption;
        box.append(hint('Leave blank to use the library details.'));
      } else actions.append(button('Choose photo for original position '+(slot+1),()=>pickPhoto(choose)));
      box.append(actions);group.append(box);
    }
    group.append(button('＋ Add photo',()=>pickPhoto(item=>{
      let slot=count;while (photos.some(p=>p.slot===slot)) slot++;
      photos.push({slot,asset_id:item.id,alt:'',caption:''});draw();
    })));
  }
  draw();
}
$('mediaMode').onclick=()=>{if(!mediaMode) openMedia();};
$('mediaFilter').onchange=photoList;
