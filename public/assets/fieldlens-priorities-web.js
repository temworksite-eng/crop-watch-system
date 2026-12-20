import { farmerActionsPath, priorityCopy, priorityDelay, priorityModel } from './fieldlens-priorities.js';
import { getLanguage } from './i18n.js';
import { api, dateText, escapeHtml as safe, icon } from './ui.js';

export function mountPriorities(panel,farmer=false){
  if(!panel || panel.dataset.mounted)return;
  panel.dataset.mounted='true';
  const saved=history.state?.priorities;
  let filter=saved?.filter==='waiting'?'waiting':'action';
  let page=Number.isSafeInteger(saved?.page) && saved.page>0?saved.page:1;
  let expanded=!!saved?.expanded, controller, timer, snapshot, status;
  const format=(v,style)=>dateText(v,style==='both'?'time':'date');
  const button=(key,text,selected)=>`<button type="button" class="button outline" data-key="${key}"
    ${selected==null?'':`aria-pressed="${selected}"`}>${safe(text)}</button>`;
  function draw(focus){
    const c=priorityCopy(getLanguage(),farmer);
    const model=snapshot && priorityModel(snapshot,filter,page,c,format,farmer);
    panel.hidden=!model && !status;
    if(panel.hidden){panel.replaceChildren();return;}
    let body='';
    if(model){
      const {rows,pages,counts,partial,brief,updated}=model;
      body=`<div class="daily-controls">
        ${['action','waiting'].map(key=>button(key,c[key]+' ('+counts[key]+')',key===filter)).join('')}
        <small role="status">${safe(updated)}</small></div>
        ${farmer?`<p class="muted">${safe(c.hint)}</p>`:''}
        ${partial?`<p class="muted">${safe(c.partial)}</p>`:''}
        ${rows.length?`<ol>${rows.slice(0,expanded?15:3).map(row=>{
          const base='/incidents/'+encodeURIComponent(row.id);
          return `<li class="${row.reasons[0].urgent?'priority-high':''}">
            <div><strong>${safe(row.ref)}</strong>
            <a href="${base}${brief?'#case-brief':''}" class="text-link">${safe(brief?c.brief:c.open)}</a></div>
            <div>${row.reasons.map(r=>`<a href="${base}#${r.source}" class="daily-reason">${safe(r.title)} ${icon('arrow')}</a>`).join('')}</div></li>`;
        }).join('')}</ol>`:`<p role="status">${safe(c.empty)}</p>`}
        <div class="daily-controls">
          ${rows.length>3?button('expand',expanded?c.less:c.more,expanded):''}
          ${page>1?button('previous',c.previous):''}
          ${pages>1?`<span>${page} / ${pages}</span>`:''}
          ${page<pages?button('next',c.next):''}
        </div>`;
    }else body=`<p role="status">${safe(c[status])}</p>`;
    panel.innerHTML=`<div class="daily-controls"><h2 tabindex="-1">${safe(c.title)}</h2>
      ${status==='loading'?'':button('refresh',c.refresh)}</div>${body}`;
    if(focus)(panel.querySelector('[data-key="'+focus+'"]')||panel.querySelector('h2')).focus();
  }
  function clear(){
    controller?.abort();
    clearTimeout(timer);
    snapshot=null;
    panel.replaceChildren();
    panel.hidden=true;
  }
  async function refresh(focus){
    clear();
    if(!panel.isConnected)return;
    if(!navigator.onLine){status='offline';draw();return;}
    controller=new AbortController();
    const {signal}=controller;
    status='loading';draw();
    try{
      const path=farmer?farmerActionsPath:'/fieldlens/priorities';
      const data=await api('/api'+path+'?filter='+filter+'&page='+page,{signal});
      if(signal.aborted || !panel.isConnected)return;
      snapshot=data;
      status=null;
      if(!data?.disabled){
        const pages=priorityModel(data,filter,page,priorityCopy(getLanguage(),farmer),format,farmer).pages;
        if(page>pages){page=pages;return refresh(focus);}
        timer=setTimeout(()=>refresh(),priorityDelay(data.asOf));
      }
      draw(focus);
    }catch(error){
      if(signal.aborted)return;
      snapshot=null;status=[401,403,404].includes(error.status)?null:navigator.onLine?'error':'offline';
      draw(focus);
    }
  }
  panel.addEventListener('click',event=>{
    if(event.target.closest('a')){
      history.replaceState({...history.state,priorities:{page,filter,expanded}},'');
      return;
    }
    const key=event.target.closest('button')?.dataset.key;
    if(!key)return;
    if(key==='expand'){expanded=!expanded;draw(key);return;}
    if(key==='action'||key==='waiting'){filter=key;page=1;}
    if(key==='previous')page--;
    if(key==='next')page++;
    if(key!=='refresh')expanded=false;
    refresh(key);
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
  window.addEventListener('online',()=>refresh());
  window.addEventListener('offline',()=>refresh());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('cropwatch:language',()=>draw());
  refresh();
}
