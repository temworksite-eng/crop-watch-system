import { api, confirmAction, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { checkinCopy, checkinModel, checkinRequest } from './fieldlens-visit-checkin.js';

export function mountVisitCheckin(root,path,visit,role,life,lock) {
  let snapshot,notice,picked=null,timer,request,saving=false;
  const listen={signal:life};
  const live=()=>root.isConnected && !life.aborted;
  const button=(action,text,style='outline',attrs='')=>
    `<button class="button ${style}" type="button" data-checkin="${action}" ${attrs}>${safe(text)}</button>`;
  function draw(focus) {
    if (!live()) return;
    const c=checkinCopy(getLanguage());
    const model=snapshot && checkinModel(snapshot,visit,role,c);
    let content='';
    if (model) {
      const {lines,reschedule,choices,clear}=model;
      content=`<div role="status">${lines.map(line=>'<p><strong>'+safe(line)+'</strong></p>').join('')}</div>
        ${reschedule?'<small>'+safe(c.reschedule)+'</small>':''}
        ${choices.length?`<span>${safe(c.choose)}</span>
          <div class="visit-hours">${choices.map(key=>button(key,c[key],
            picked===key?'primary':'outline','aria-pressed="'+(picked===key)+'"')).join('')}</div>
          ${button('share',c.share,'primary',picked?'':'disabled')}`:''}
        ${clear?button('clear',c.clear,'outline',picked?'disabled':''):''}`;
    } else content=`<p role="status">${safe(c[notice])}</p>`;
    root.innerHTML=`<h3>${safe(c.title)}</h3><small>${safe(c.help)}</small>${content}
      ${['loading','saving','stale'].includes(notice)?'':button('refresh',c.refresh,'quiet')}`;
    if (focus) (root.querySelector('[data-checkin="'+focus+'"]')||root).focus({preventScroll:true});
  }
  async function update(body) {
    if (!live() || saving) return;
    clearTimeout(timer);
    request?.abort();
    request=new AbortController();
    const {signal}=request;
    saving=!!body;
    if (saving) lock(true);
    picked=null;snapshot=null;notice=saving?'saving':'loading';draw();
    try {
      const data=await api(path+'/checkin',{signal,...(body?{method:'PUT',body}:{})});
      if (!live() || signal.aborted) return;
      const model=checkinModel(data,visit,role,checkinCopy(getLanguage()));
      if (model) {
        snapshot=data;notice=null;
        timer=setTimeout(()=>update(),model.refreshIn);
      } else notice='stale';
    } catch (error) {
      if (signal.aborted || !live()) return;
      if ([401,403,404].includes(error.status)) {root.remove();return;}
      notice=error.status===409?'conflict':body?'uncertain':'error';
    } finally {
      if (body) {saving=false;if (!life.aborted) lock(false);}
    }
    draw();
  }
  root.onclick=async event=>{
    const control=event.target.closest('[data-checkin]');
    if (!control || control.disabled || root.disabled || saving) return;
    const action=control.dataset.checkin;
    if (action==='refresh') return update();
    const c=checkinCopy(getLanguage());
    const model=snapshot && checkinModel(snapshot,visit,role,c);
    if (model?.choices.includes(action)) {
      picked=picked===action?null:action;draw(action);return;
    }
    const before=snapshot;
    const body=checkinRequest(model,action==='share'?picked:action);
    if (!body) return;
    if (action==='clear' && !await confirmAction(c.clear,c.clearHelp,c.clear)) return;
    if (before===snapshot && !root.disabled && live()) await update(body);
  };
  window.addEventListener('cropwatch:language',()=>draw(),listen);
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) update();},listen);
  window.addEventListener('pageshow',e=>{if(e.persisted)update();},listen);
  life.addEventListener('abort',()=>{clearTimeout(timer);request?.abort();},{once:true});
  update();
}
