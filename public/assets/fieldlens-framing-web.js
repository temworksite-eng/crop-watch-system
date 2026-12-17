import { api, dateText, dateMarkup, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { mountCamera } from './camera.js';
import { enrollment, framingCards, framingCopy, framingRoot, instruction, photoUrl, ratings,
  seconds, sequence, shot, submission } from './fieldlens-framing.js';

const copy=()=>framingCopy(getLanguage());
const button=(key,label,tone='outline')=>'<button type="button" class="button '+tone+'" data-frame="'+key+'">'+safe(label)+'</button>';
const p=value=>'<p>'+safe(value)+'</p>';
const note=value=>'<p class="hint">'+safe(value)+'</p>';
const image=(photo,label)=>'<figure><figcaption>'+safe(label)+'</figcaption><img alt="'+safe(label)+'" src="'+photoUrl(safe(photo))+'"></figure>';
const panel=body=>'<section class="panel padded trial-panel framing-panel" translate="no">'+body+'</section>';
const marker=c=>'<details><summary>'+safe(c.marker)+'</summary><div><img width="180" height="180" src="/assets/fieldlens-marker.svg" alt="'+safe(c.marker)+'">'+
  p(c.print)+'<a class="text-link" href="/assets/fieldlens-marker.svg" download="CropWatch-Marker-23.svg">'+safe(c.download)+'</a></div></details>';

function capture(c,order,shots){
  const index=order.findIndex(mode=>!shots[mode]);
  const photos=order.filter(mode=>shots[mode]).map(mode=>image(shots[mode].photo,
    c[mode]+(mode==='reference'?'':' · '+seconds(shots[mode].ms)))).join('');
  const mode=order[index];
  return p(c.setup)+marker(c)+note(c.local)+(photos?'<div class="frame-photos">'+photos+'</div>':'')+
    (mode?'<h3>'+(index+1)+' / 3 · '+safe(c[mode])+'</h3>'+p(instruction(c,mode))+button('take',c.take,'primary'):
      button('submit',c.submit,'primary'))+(photos?button('again',c.again):'');
}

function review(c,data,answers,large){
  return p(c.review)+button('size',large?c.side:c.large)+note(c.expires+' · '+dateText(data.expires,true))+
    ['a','b'].map((key,index)=>{
      const label=c.pair+' '+key.toUpperCase();
      return '<section class="frame-pair'+(large?' frame-large':'')+'"><div class="frame-photos">'+image(data.images[0],c.reference)+image(data.images[index+1],label)+
        '</div><label class="field">'+safe(label)+'<select data-rating="'+key+'"><option value="">—</option>'+
        ratings.map(code=>'<option value="'+code+'"'+(answers[key]===code?' selected':'')+'>'+safe(c[code])+'</option>').join('')+
        '</select></label></section>';
    }).join('')+button('rate',c.save,'primary');
}

export function mountFramingCase(root,id){
  let data,shots={},answers={},large=false,confirm=false,busy=false,error='',timer,dismiss,disposed=false;
  function render(){
    if(disposed || !root.isConnected) return;
    const c=copy(), state=data?.state;
    if((!state || state==='hidden') && !error){root.replaceChildren();return;}
    let body='<h2>'+safe(c.title)+'</h2>';
    if(error) body+='<p role="alert">'+safe(c[error])+'</p>';
    if(state==='ready') body+='<details><summary>'+safe(c.about)+'</summary><div>'+p(c.invite)+p(c.privacy)+p(c.setup)+
      marker(c)+button('start',c.join,'primary')+'</div></details>';
    if(state==='capture') body+=capture(c,sequence(data.guidedFirst),shots);
    if(state==='review') body+=review(c,data,answers,large);
    if(['waiting','done','inactive','expired'].includes(state)) body+=p(c[state]);
    if(state==='waiting') body+=note(data.aligned?c.fit:c.miss)+note(c.expires+' · '+dateText(data.expires,true));
    if(data?.trial && state!=='review') body+=confirm?p(c.sure)+'<div class="button-row">'+button('cancel',c.cancel)+
      button('withdraw',c.erase,'danger')+'</div>':button('ask',c.withdraw,'quiet');
    if(error || state==='waiting' || state==='review') body+=button('refresh',c.refresh,'quiet');
    root.innerHTML=panel(body);
    const take=root.querySelector('[data-frame=take]');
    if(take){
      const mode=sequence(data.guidedFirst).find(key=>!shots[key]);
      dismiss=mountCamera(take,null,null,{title:c[mode],hint:instruction(c,mode),guided:mode==='guided',error:c.camera,
        save(photo,ms){shots[mode]=shot(photo,ms);error='';render();}});
    }
    const save=root.querySelector('[data-frame=rate]');
    if(save) save.disabled=!(answers.a && answers.b);
  }
  async function request(body){
    if(busy) return;
    busy=true;
    error='';
    confirm=false;
    root.setAttribute('aria-busy','true');
    root.querySelectorAll('button,select').forEach(el=>el.disabled=true);
    try {
      const next=await api('/api/incidents/'+id+'/framing',{
        body,method:body instanceof FormData?'POST':body?'PUT':'GET',redirectOnAuth:false});
      if(disposed || !root.isConnected) return;
      if(next.trial!==data?.trial || next.state!=='capture') shots={};
      if(next.trial!==data?.trial || next.state!=='review') answers={};
      data=next;
      clearTimeout(timer);
      if(next.state==='review') timer=setTimeout(()=>{data=null;answers={};error='error';render();},
        Math.max(0,Date.parse(next.expires)-Date.now()));
    } catch(e) {
      error=e.status===422 && body instanceof FormData?'distinct':'error';
      if([401,403,404,409].includes(e.status)){data=null;shots={};answers={};clearTimeout(timer);}
    } finally {
      busy=false;
      root.removeAttribute('aria-busy');
      render();
    }
  }
  root.onchange=event=>{
    const key=event.target.dataset.rating;
    if(!key) return;
    answers[key]=event.target.value;
    root.querySelector('[data-frame=rate]').disabled=!(answers.a && answers.b);
  };
  root.onclick=event=>{
    const action=event.target.closest('button')?.dataset.frame;
    if(!action || action==='take' || busy) return;
    if(action==='start') return void request(enrollment);
    if(action==='submit') return void request(submission(data.trial,shots));
    if(action==='rate') return void request({action,trial:data.trial,...answers});
    if(action==='withdraw') return void request({action,trial:data.trial});
    if(action==='refresh') return void request();
    confirm=action==='ask';
    if(action==='size') large=!large;
    if(action==='again'){shots={};error='';}
    render();
  };
  const cleanup=event=>{
    disposed=true;
    if(event?.persisted) window.addEventListener('pageshow',()=>{
      if(root.isConnected) mountFramingCase(root,id);
    },{once:true});
    clearTimeout(timer);
    dismiss?.();
    shots={};data=null;answers={};
    root.replaceChildren();
    window.removeEventListener('cropwatch:language',change);
    window.removeEventListener('pagehide',cleanup);
    observer.disconnect();
  };
  const change=()=>{if(!busy) render();};
  const observer=new MutationObserver(()=>{if(!root.isConnected) cleanup();});
  observer.observe(root.closest('main') || document.body,{childList:true,subtree:true});
  window.addEventListener('cropwatch:language',change);
  window.addEventListener('pagehide',cleanup);
  void request().then(()=>{if(location.hash==='#case-framing' && root.firstChild) root.scrollIntoView({block:'start'});});
}

export function mountFramingCenter(root){
  if(root.firstChild) return;
  root.innerHTML=panel('<details><summary></summary><div aria-live="polite"></div></details>');
  const details=root.querySelector('details'), content=details.querySelector('div');
  let data,busy=false,failed=false;
  function render(){
    if(!root.isConnected){window.removeEventListener('cropwatch:language',render);return;}
    const c=copy();
    details.querySelector('summary').textContent=c.title;
    if(busy){content.textContent='…';return;}
    let html='';
    if(failed) html=p(c.error);
    else if(data?.items) html='<h3>'+safe(c.queue)+'</h3>'+(data.items.length?data.items.map(item=>
      '<a class="text-link" href="/incidents/'+encodeURIComponent(item.id)+'#case-framing">'+safe(item.ref)+'</a>'+
      '<p class="hint">'+safe(c.expires)+' · '+dateMarkup(item.expires,true)+'</p>').join(''):p(c.empty));
    else if(data) html=framingCards(data,c).map(card=>'<section class="fieldlens-note"><h3>'+safe(card.title)+'</h3>'+
      card.lines.map(p).join('')+'</section>').join('');
    content.innerHTML=html+button('refresh',c.refresh);
  }
  async function load(){
    if(busy) return;
    busy=true;
    render();
    try{data=await api('/api'+framingRoot,{redirectOnAuth:false});failed=false;}
    catch{failed=true;}
    finally{busy=false;render();}
  }
  details.ontoggle=()=>{if(details.open) void load();};
  content.onclick=event=>{if(event.target.closest('button')) void load();};
  window.addEventListener('cropwatch:language',render);
  render();
}
