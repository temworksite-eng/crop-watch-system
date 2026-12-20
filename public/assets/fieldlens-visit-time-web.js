import { api, confirmAction, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { timeCopy, timeModel, timeRequest } from './fieldlens-visit-time.js';

export function mountVisitTime(root,path,visit,role,life,lock) {
  let snapshot,notice,picked=null,timer,request,saving=false;
  const listen={signal:life};
  const live=()=>root.isConnected && !life.aborted;
  const button=(action,text,style='outline',attrs='')=>
    `<button class="button ${style}" type="button" data-time="${action}" ${attrs}>${safe(text)}</button>`;
  function draw(focus) {
    if (!live()) return;
    const c=timeCopy(getLanguage());
    const model=snapshot && timeModel(snapshot,visit,role,c);
    let content='';
    if (model) {
      const {summary,hint,choices,offered,accept,clear}=model;
      content=`<strong role="status">${safe(summary)}</strong>
        ${hint?`<p>${safe(hint)}</p>`:''}
        ${accept?button('agree',c.agree,'primary',picked?'disabled':''):''}
        ${choices.length?`<span>${safe(offered?c.other:c.choose)}</span>
          <div class="visit-hours">${choices.map(({hour,label})=>button(hour,label,
            picked===hour?'primary':'outline','aria-pressed="'+(picked===hour)+'"')).join('')}</div>
          ${button('offer',c.offer,'primary',picked?'':'disabled')}`:''}
        ${clear?button('clear',c.clear):''}`;
    } else content=`<p role="status">${safe(c[notice])}</p>`;
    root.innerHTML=`<h3>${safe(c.title)}</h3><small>${safe(c.help)}</small>${content}
      ${['loading','saving','stale'].includes(notice)?'':button('refresh',c.refresh,'quiet')}`;
    if (focus) (root.querySelector('[data-time="'+focus+'"]')||root).focus({preventScroll:true});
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
      const data=await api(path+'/time',{signal,...(body?{method:'PUT',body}:{})});
      if (!live() || signal.aborted) return;
      const model=timeModel(data,visit,role,timeCopy(getLanguage()));
      if (model) {
        snapshot=data;notice=null;
        timer=setTimeout(()=>update(),model.refreshIn);
      } else notice='stale';
    } catch (error) {
      if (signal.aborted || !live()) return;
      if ([401,403,404].includes(error.status)) {root.remove();return;}
      notice=error.status===409?'conflict':body?'uncertain':'error';
    } finally {
      if (body) {saving=false;if (live() || !life.aborted) lock(false);}
    }
    draw();
  }
  root.onclick=async event=>{
    const control=event.target.closest('[data-time]');
    if (!control || control.disabled || root.disabled || saving) return;
    const action=control.dataset.time;
    if (action==='refresh') return update();
    const c=timeCopy(getLanguage());
    const model=snapshot && timeModel(snapshot,visit,role,c);
    if (model?.choices.some(x=>x.hour===Number(action))) {
      picked=picked===Number(action)?null:Number(action);draw(action);return;
    }
    const body=timeRequest(model,action,picked);
    if (!body) return;
    if (action==='clear' && !await confirmAction(c.clear,c.clearHelp,c.clear)) return;
    if (!root.disabled && live()) await update(body);
  };
  window.addEventListener('cropwatch:language',()=>draw(),listen);
  document.addEventListener('visibilitychange',()=>{if (!document.hidden) update();},listen);
  window.addEventListener('pageshow',e=>{if(e.persisted)update();},listen);
  life.addEventListener('abort',()=>{clearTimeout(timer);request?.abort();},{once:true});
  update();
}
