import { api, confirmAction, dateMarkup, dateText, escapeHtml as safe, loading } from './ui.js';
import { getLanguage, tr } from './i18n.js';
import { canTime, visitTimeLabel } from './fieldlens-visit-time.js';
import { canCheckin, checkinLabel } from './fieldlens-visit-checkin.js';
import { canGiveFeedback, feedbackCopy, feedbackLabel } from './fieldlens-visit-feedback.js';
import { mountVisitFeedback } from './fieldlens-visit-feedback-web.js';
import { resolutionCopy, resolutionLabel, resolutionQueue } from './fieldlens-visit-resolution.js';
import { mountVisitCheckin } from './fieldlens-visit-checkin-web.js';
import { mountVisitTime } from './fieldlens-visit-time-web.js';
import { canCompareDates, compareVisitDates, visitGuideCopy, visitLoadLabel } from './fieldlens-visits.js';
import { completionHelp, scheduleHelp, scheduleTitle, visitActions, visitConflict, visitControls, visitDates,
  visitEmpty, visitError, visitFilters, visitHelp, visitStates, visitTitle } from './fieldlens-visits.js';

const label = key => safe(tr(key));
const button = (action, style='outline') =>
  `<button type="button" class="button ${style}" data-visit-action="${action}">${label(visitActions[action])}</button>`;

function mountDateGuide(box,path,visit,role,select,sync,life) {
  let model, notice, request, expiry, all=false, open=false;
  const listen={signal:life};
  const control=(action,text,pressed)=>`<button type="button" class="button outline" data-guide="${action}"
    ${pressed===undefined?'':'aria-pressed="'+pressed+'"'}>${safe(text)}</button>`;
  function draw(focus) {
    if (!box.isConnected) return;
    const c=visitGuideCopy(getLanguage());
    let body='';
    if (open && model) {
      const label=row=>visitLoadLabel(row,c,dateText);
      const selected=model.alternatives.find(row=>row.date===select?.value);
      const option=row=>{
        const content=`<span>${safe(dateText(row.date))}</span><small>${safe(c.confirmed+' '+row.confirmed+' · '+c.proposed+' '+row.proposed)}</small>`;
        return select?`<button type="button" class="button outline visit-option" data-guide="${row.date}" aria-pressed="${row===selected}">${content}</button>`
          :`<div class="visit-option">${content}</div>`;
      };
      body=`<div class="visit-day visit-comparison">
        <strong>${safe(role==='administrator'?c.team:c.mine)}</strong>
        <small>${safe(c.scope)}</small>
        ${model.current?`<p>${safe(c.current+' · '+label(model.current))}</p>`:''}
        ${select?`<p>${safe(c.hint)}</p>`:''}
        <div class="visit-selection" role="status">${selected?safe(c.chosen+' · '+label(selected)):''}</div>
        ${!all && model.preferred?`<b>${safe(c.preferred)}</b>${option(model.preferred)}`:''}
        <b>${safe(all?c.all:c.ideas)}</b>
        ${(all?model.alternatives:model.suggestions).map(option).join('')}
        <div class="button-row">${control('more',all?c.less:c.more)}${control('refresh',c.retry)}</div>
        <small>${safe(dateText(model.asOf,'time'))}</small>
      </div>`;
    } else if (open) {
      body=`<p role="status">${notice?safe(c[notice]):label('Loading visits…')}</p>`+
        (notice==='error'?control('refresh',c.retry):'');
    }
    box.innerHTML=control('toggle',open?c.close:c.open,open)+body;
    sync();
    if (focus) (box.querySelector('[data-guide="'+focus+'"]')||box.firstElementChild).focus();
  }
  function reset() {
    request?.abort();clearTimeout(expiry);model=null;notice=null;all=false;
  }
  function close() {reset();open=false;draw();}
  async function load() {
    reset();
    request=new AbortController();
    const {signal}=request;
    draw('toggle');
    try {
      const data=await api(path+'/dates',{signal});
      if (signal.aborted || !box.isConnected) return;
      model=compareVisitDates(data,visit,role);
      if (model) expiry=setTimeout(()=>{reset();notice='stale';draw();},model.expiresIn);
      else notice='stale';
    } catch (error) {
      if (signal.aborted) return;
      if ([401,403,404].includes(error.status)) {box.remove();return;}
      notice='error';
    }
    draw();
  }
  box.onclick=event=>{
    const button=event.target.closest('button');
    if (!button || button.disabled) return;
    const key=button.dataset.guide;
    if (key==='toggle') {open=!open;if (!open) {reset();draw('toggle');return;}}
    if (key==='toggle' || key==='refresh') return void load();
    if (key==='more') {all=!all;draw(key);return;}
    if (select && model?.alternatives.some(row=>row.date===key)) {
      all=false;
      select.value=key;select.dispatchEvent(new Event('change',{bubbles:true}));
      select.focus();
    }
  };
  select?.addEventListener('change',()=>{if (open) draw();},listen);
  window.addEventListener('cropwatch:language',()=>draw(),listen);
  window.addEventListener('offline',close,listen);
  window.addEventListener('pagehide',close,listen);
  document.addEventListener('visibilitychange',()=>{if (document.hidden) close();},listen);
  life.addEventListener('abort',reset,{once:true});
  draw();
}

export function mountVisit(root, id, role, onVisit, onBriefVisit, guide=false, time=false, checkin=false, feedback=false) {
  let life;
  const path='/api/incidents/'+encodeURIComponent(id)+'/visit';
  const title=`<h2>${label(visitTitle)}</h2>`;
  const refresh=`<button type="button" class="button quiet" data-refresh-visit>${label('Refresh visit')}</button>`;
  async function load() {
    life?.abort();
    onBriefVisit?.(undefined);
    root.innerHTML=loading(tr('Loading visit…'),'line');
    try {
      const {visit}=await api(path);
      if (root.isConnected) draw(visit);
    } catch {
      if (!root.isConnected) return;
      onBriefVisit?.('error');
      root.innerHTML=`<section class="panel padded lens-visit">${title}<p role="alert">${label(visitError)}</p>${refresh}</section>`;
      root.querySelector('[data-refresh-visit]').onclick=load;
    }
  }
  function draw(visit,saved=false) {
    life?.abort();
    onVisit?.(visit);
    onBriefVisit?.(visit);
    root.hidden=!visit;
    if (!visit) {root.replaceChildren();return;}
    const {state,day,preferred}=visit;
    const can=visitControls(visit,role);
    const dates=visitDates(visit);
    const picker=(propose)=>`<label class="field">${label(propose?'Visit date':'Preferred date (optional)')}
      <select name="visit-day">
        <option value="">${label(propose?'Choose a date':'No preference')}</option>
        ${dates.map(d=>`<option value="${d}" ${propose && d===preferred?'selected':''}>${safe(dateText(d))}</option>`).join('')}
      </select></label>`;
    root.innerHTML=`<section class="panel padded lens-visit">
      ${title}
      ${state ? `<div class="visit-day"><strong>${dateMarkup(day)}</strong>
        <span>${label(visitStates[state])}</span>
        ${can.overdue?`<b>${label('Past due')}</b>`:''}
        ${preferred?`<span>${label('Farmer’s preferred date')} · ${dateMarkup(preferred)}</span>`:''}</div>` : ''}
      ${can.confirm?button('confirm','primary'):''}
      ${can.complete?`<p class="hint">${label(completionHelp)}</p>${button('complete','primary')}`:''}
      ${!visit.active || state==='completed' ? '' : `<p class="hint">${label(visitHelp)}</p>`}
      ${feedback && canGiveFeedback(visit)?'<fieldset class="visit-time" tabindex="-1" data-visit-feedback></fieldset>':''}
      ${checkin && canCheckin(visit)?'<fieldset class="visit-time" tabindex="-1" data-visit-checkin></fieldset>':''}
      ${time && canTime(visit)?'<fieldset class="visit-time" tabindex="-1" data-visit-time></fieldset>':''}
      ${guide && canCompareDates(visit,role)?'<div class="visit-pick" data-visit-guide></div>':''}
      ${can.propose?`<div class="visit-pick">${picker(true)}${button('propose',can.complete?'outline':'primary')}</div>`:''}
      ${can.reschedule?`<div class="visit-pick">${picker(false)}${button('reschedule')}</div>`:''}
      <p class="notice" role="status" ${saved?'':'hidden'}>${saved?label('Visit updated.'):''}</p>
      <div class="button-row">${can.cancel?button('cancel'):''}${refresh}</div>
    </section>`;
    const select=root.querySelector('[name="visit-day"]');
    const status=root.querySelector('[role=status]');
    const reload=root.querySelector('[data-refresh-visit]');
    reload.onclick=load;
    const clock=root.querySelector('[data-visit-time]');
    const updates=root.querySelector('[data-visit-checkin],[data-visit-feedback]');
    let busy=false, conflict=false, timing=false, sharing=false;
    function sync() {
      if (clock) clock.disabled=busy || conflict || sharing;
      if (updates) updates.disabled=busy || conflict || timing;
      for (const control of root.querySelectorAll('select,button')) {
        if (clock?.contains(control) || updates?.contains(control)) continue;
        control.disabled=busy || timing || sharing || (conflict && control!==reload) ||
          (control.dataset.visitAction==='confirm' && !!select.value) ||
          (control.dataset.visitAction==='propose' && !select.value);
      }
    }
    if (select) select.onchange=()=>{status.hidden=true;sync();};
    const box=root.querySelector('[data-visit-guide]');
    if (box || clock || updates) life=new AbortController();
    if (box) mountDateGuide(box,path,visit,role,select,sync,life.signal);
    if (updates) {
      const mount=updates.hasAttribute('data-visit-feedback')?mountVisitFeedback:mountVisitCheckin;
      mount(updates,path,visit,role,life.signal,value=>{sharing=value;sync();});
    }
    if (clock) mountVisitTime(clock,path,visit,role,life.signal,value=>{timing=value;sync();});
    sync();
    for (const control of root.querySelectorAll('[data-visit-action]')) control.onclick=async()=>{
      if (busy || control.disabled) return;
      const action=control.dataset.visitAction;
      const day=['propose','reschedule'].includes(action) ? select.value || null : null;
      busy=true; sync(); status.hidden=true;
      try {
        if (['cancel','complete'].includes(action) && !await confirmAction(tr(visitActions[action]),
          dateText(visit.day)+' · '+tr('The farmer will receive an update.'),tr(visitActions[action]))) return;
        const result=await api(path,{method:'PUT',body:{action,day,revision:visit.revision}});
        if (root.isConnected) draw(result.visit,true);
      } catch (error) {
        conflict=error.status===409;
        if (error.status!==422) {life?.abort();box?.remove();clock?.remove();updates?.remove();}
        if (error.status!==422 && root.isConnected) onBriefVisit?.('error');
        status.hidden=false; status.className='notice error';
        status.textContent=tr(conflict?visitConflict:error.message);
      } finally {busy=false;if (reload.isConnected) sync();}
    };
  }
  void load();
}

export function mountVisitSchedule(root) {
  if (root.childElementCount) return;
  root.innerHTML=`<details class="panel padded field-panel lens-visit-board">
    <summary>${label(scheduleTitle)}</summary>
    <p class="hint">${label(scheduleHelp)}</p>
    <div data-schedule aria-live="polite"></div>
  </details>`;
  const details=root.querySelector('details'), list=root.querySelector('[data-schedule]');
  let filter='all', page=1, request=0;
  async function load() {
    const current=++request;
    list.innerHTML=loading(tr('Loading visits…'),'list');
    try {
      const result=await api('/api/fieldlens/visits?'+new URLSearchParams({filter,page}));
      if (current!==request || !list.isConnected) return;
      const {items,counts,total,feedbackPending,resolutionCount,resolutionLate}=result;
      const followups=Number.isInteger(resolutionCount)?`<button type="button" class="button outline" data-filter="resolution"
        aria-pressed="${filter==='resolution'}">${safe(resolutionQueue(resolutionCount,resolutionLate,getLanguage()))}</button>`:'';
      const pending=Number.isInteger(feedbackPending)?`<button type="button" class="button outline" data-filter="feedback"
        aria-pressed="${filter==='feedback'}">${safe(feedbackCopy(getLanguage()).pending)} (${feedbackPending})</button>`:'';
      if (!items.length && page>1) {page=1;return load();}
      list.innerHTML=`<div class="visit-totals">${['confirmed','requested','overdue','completed'].map(key=>
        `<button type="button" data-filter="${key}" aria-pressed="${filter===key}"><strong>${counts[key]}</strong>${label(visitFilters[key])}</button>`).join('')}</div>
        <div class="button-row">${pending}${followups}</div>
        <label class="field">${label('Visit status')}<select>
          ${filter==='feedback'?'<option value="feedback" selected>'+safe(feedbackCopy(getLanguage()).pending)+'</option>':''}
          ${filter==='resolution'?'<option value="resolution" selected>'+safe(resolutionCopy(getLanguage()).queue)+'</option>':''}
          ${Object.entries(visitFilters).map(([key,name])=>
          `<option value="${key}" ${key===filter?'selected':''}>${label(name)} (${counts[key]})</option>`).join('')}</select></label>
        ${items.length?items.map(row=>`<a class="visit-row" href="/incidents/${encodeURIComponent(row.id)}">
          <strong>${dateMarkup(row.day)}</strong>
          <span><b data-user-content>${safe(row.ref)}</b> · ${label(row.crop)}</span>
          <span>${label(visitStates[row.state])}${row.overdue?' · '+label('Past due'):''}
            ${row.visitTime?' · '+safe(visitTimeLabel(row.visitTime,getLanguage())):''}</span>
          ${row.visitCheckin?'<span>'+safe(checkinLabel(row.visitCheckin,getLanguage()))+'</span>':''}
          ${row.visitFeedback?'<span>'+safe(feedbackLabel(row.visitFeedback,getLanguage()))+'</span>':''}
          ${row.visitResolution?'<strong>'+safe(resolutionLabel(row.visitResolution,getLanguage(),dateText))+'</strong>':''}</a>`).join('')
          : `<p>${label(visitEmpty)}</p>`}
        <div class="button-row">
          ${page>1?`<button class="button outline" data-turn="-1">${label('Previous')}</button>`:''}
          ${page*15<total?`<button class="button outline" data-turn="1">${label('Next')}</button>`:''}
          <button class="button quiet" data-reload>${label('Refresh visits')}</button>
        </div>`;
      function choose(value){filter=['feedback','resolution'].includes(value) && filter===value?'all':value;page=1;void load();}
      list.querySelector('select').onchange=event=>choose(event.target.value);
      for (const el of list.querySelectorAll('[data-filter]')) el.onclick=()=>choose(el.dataset.filter);
      for (const el of list.querySelectorAll('[data-turn]')) el.onclick=()=>{page+=Number(el.dataset.turn);void load();};
    } catch {
      if(current!==request) return;
      list.innerHTML=`<p role="alert">${label(visitError)}</p><button class="button quiet" data-reload>${label('Refresh visits')}</button>`;
      if (filter==='feedback' || filter==='resolution') {filter='all';page=1;}
    }
    list.querySelector('[data-reload]').onclick=load;
  }
  details.ontoggle=()=>{if(details.open) void load();};
}
