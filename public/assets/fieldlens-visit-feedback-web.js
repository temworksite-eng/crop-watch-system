import { api, confirmAction, dateText, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { feedbackController, feedbackCopy } from './fieldlens-visit-feedback.js';

export function mountVisitFeedback(root,path,visit,role,life,lock) {
  const listen={signal:life};
  let state;
  const controller=feedbackController(visit,role,
    (signal,body)=>api(path+'/feedback',{signal,...(body?{method:'PUT',body}:{})}),
    next=>{state=next;draw();},lock);
  const button=(action,text,style='outline',attrs='')=>
    `<button class="button ${style}" type="button" data-feedback="${action}" ${attrs}>${safe(text)}</button>`;
  function draw() {
    if (!root.isConnected || life.aborted || !state) return;
    const c=feedbackCopy(getLanguage());
    const {model:m,picked,notice}=state;
    if (notice==='hidden') {root.remove();return;}
    const summary=m?.active?c.farmer+' · '+c[m.response]:c.empty;
    const status=m?.acknowledged?c.seen+' · '+dateText(m.acknowledged,'time'):c.pending;
    const body=m?`<strong role="status">${safe(summary)}</strong>
      ${m.active?'<small>'+safe(dateText(m.submitted,'time'))+'</small>':''}
      ${m.requested?'<b>'+safe(status)+'</b><small>'+safe(c.meaning)+'</small>':''}
      ${m.choices.length?`<span>${safe(m.active?c.change:c.choose)}</span>
        <div class="visit-hours">${m.choices.map(key=>button(key,c[key==='follow_up'?'request':key],
          picked===key?'primary':'outline','aria-pressed="'+(picked===key)+'"')).join('')}</div>
        ${button('send',c.send,'primary',picked?'':'disabled')}`:''}
      ${m.withdraw?button('withdraw',c.withdraw,'outline',picked?'disabled':''):''}
      ${m.acknowledge?button('acknowledge',c.acknowledge,'primary'):''}`:
      '<p role="status">'+safe(c[notice])+'</p>';
    root.innerHTML=`<h3>${safe(c.title)}</h3><small>${safe(c.help)}</small>${body}
      ${['loading','saving','stale'].includes(notice)?'':button('refresh',c.refresh,'quiet')}`;
  }
  root.onclick=async event=>{
    const target=event.target.closest('[data-feedback]');
    if (!target || target.disabled || root.disabled) return;
    const action=target.dataset.feedback;
    if (action==='refresh') return controller.refresh();
    if (state.model?.choices.includes(action)) {
      controller.choose(action);
      root.querySelector('[data-feedback="'+action+'"]')?.focus({preventScroll:true});return;
    }
    const send=controller.prepare(action);
    if (!send) return;
    const c=feedbackCopy(getLanguage());
    const message=action==='send'?c[state.picked]+' · '+c.confirm:action==='acknowledge'?c.meaning:c.confirm;
    if (await confirmAction(c[action],message,c[action]) && root.isConnected && !root.disabled) await send();
  };
  const refresh=()=>{if (root.isConnected && !document.hidden) void controller.refresh();};
  window.addEventListener('cropwatch:language',draw,listen);
  document.addEventListener('visibilitychange',refresh,listen);
  window.addEventListener('pageshow',e=>{if (e.persisted) refresh();},listen);
  life.addEventListener('abort',controller.dispose,{once:true});
  void controller.refresh();
}
