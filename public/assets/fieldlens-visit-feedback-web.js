import { api, confirmAction, dateText, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { deadlineCopy, deadlineOption, deadlineSummary } from './fieldlens-deadline-guide.js';
import { feedbackController, feedbackCopy } from './fieldlens-visit-feedback.js';
import { resolutionCopy, resolutionLabel, resolutionPrompt, resolutionRequest, resolutionSteps } from './fieldlens-visit-resolution.js';

function guideMarkup({guide,guideNotice:notice,followup:m,due},c,role) {
  if (!m.deadlineGuide || notice==='hidden') return '';
  if (notice==='stale' || notice==='loading') return '<small role="status">'+safe(c[notice])+'</small>';
  const action=guide?c.refresh:m.plan?c.compare:c.show;
  const button='<button type="button" class="button outline" data-compare>'+safe(action)+'</button>';
  if (!guide) return (notice?'<small role="status">'+safe(c[notice])+'</small>':'')+button;
  const {best,days,asOf}=guide;
  const selected=best && days.find(day=>day.date===due && day!==best);
  const row=(day,title)=>`<strong>${safe([title,dateText(day.date)].filter(Boolean).join(' · '))}</strong>
    <span>${safe(deadlineSummary(c,day))}</span>`;
  return `<div class="deadline-guide" role="group" aria-label="${safe(m.plan?c.compare:c.show)}">
    <small>${safe(c[role])}</small>
    <div role="status">${row(best || days[0],best?(due===best.date?c.selected:c.best):'')}
      ${selected?row(selected,c.selected):''}</div>
    ${best && best.date!==due?'<button type="button" class="button outline" data-suggested>'+safe(c.use+' '+dateText(best.date))+'</button>':''}
    <small>${safe(c.updated+' · '+dateText(asOf,'time'))}</small>${button}
  </div>`;
}

function followupMarkup(state,role) {
  const lang=getLanguage(),c=resolutionCopy(lang),g=deadlineCopy(lang);
  const {followup:m,followupNotice,step,due,picked}=state;
  if (!m) return followupNotice?'<small role="status">'+safe(c[followupNotice])+'</small>':'';
  const button=(key,enabled,primary=false)=>
    `<button class="button ${primary?'primary':'outline'}" type="button" data-resolution="${key}" ${enabled?'':'disabled'}>${safe(c[key])}</button>`;
  return `<div class="visit-day"><h3>${safe(c.title)}</h3>
    <strong role="status">${safe(resolutionLabel(m,lang,dateText))}</strong>
    ${m.step?'<span>'+safe((m.stage==='reopened'?c.previous+' · ':'')+c[m.step])+'</span>':''}
    <small>${safe(dateText(m.updated,'time'))}</small>
    <small>${safe(m.resolve?c.reply:c.help)}</small>
    ${m.report?button('report',!step && !due,true):''}
    ${!m.plan?guideMarkup(state,g,role):''}
    ${m.plan?`<b>${safe(c.choose)}</b>
      <div class="visit-hours">${resolutionSteps.map(key=>
        `<button class="button ${step===key?'primary':'outline'}" type="button" data-step="${key}" aria-pressed="${step===key}">${safe(c[key])}</button>`).join('')}</div>
      ${guideMarkup(state,g,role)}
      <label class="field">${safe(c.due+(state.guide?' ('+g.tasks+')':''))}<select data-deadline>
        <option value="">${safe(c.date)}</option>
        ${m.dates.map((day,i)=>`<option value="${day}" ${due===day?'selected':''}>${safe(deadlineOption(state.guide,i,dateText(day)))}</option>`).join('')}
      </select></label>
      ${button('plan',!!resolutionRequest(m,'plan',step,due),true)}`:''}
    ${m.resolve?button('resolve',!picked,true):''}
    ${m.reopen?button('reopen',!picked):''}
  </div>`;
}

export function mountVisitFeedback(root,path,visit,role,life,lock) {
  const listen={signal:life};
  let state;
  const controller=feedbackController(visit,role,
    (signal,body,kind)=>api(path+'/'+kind,{signal,...(body?{method:'PUT',body}:{})}),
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
      ${m.requested?'<b>'+safe(status)+'</b>'+(state.followup?'':'<small>'+safe(c.meaning)+'</small>'):''}
      ${followupMarkup(state,role)}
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
  root.onchange=event=>{
    if (!event.target.matches('[data-deadline]') || root.disabled) return;
    controller.selectDue(event.target.value);
    root.querySelector('[data-deadline]')?.focus({preventScroll:true});
  };
  root.onclick=async event=>{
    if (root.disabled) return;
    if (event.target.closest('[data-compare]')) {
      await controller.compareDates();
      if (root.isConnected && !life.aborted && document.activeElement===document.body)
        root.querySelector('[data-suggested],[data-compare]')?.focus({preventScroll:true});
      return;
    }
    if (event.target.closest('[data-suggested]') && state.guide?.best) {
      controller.selectDue(state.guide.best.date);
      root.querySelector('[data-deadline]')?.focus();return;
    }
    const control=event.target.closest('[data-step],[data-resolution]');
    if (control) {
      if (root.disabled || control.disabled) return;
      const {step,resolution}=control.dataset;
      if (step) {
        controller.selectStep(step);
        root.querySelector('[data-step="'+step+'"]')?.focus({preventScroll:true});return;
      }
      const send=controller.prepareFollowup(resolution);
      if (!send) return;
      const c=resolutionCopy(getLanguage());
      const message=resolutionPrompt(c,resolution,state.followup,state.step,state.due,dateText);
      if (await confirmAction(c[resolution],message,c[resolution]) && root.isConnected && !root.disabled) await send();
      return;
    }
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
