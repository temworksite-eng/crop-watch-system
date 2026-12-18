import { api, confirmAction, dateMarkup, dateText, escapeHtml as safe, loading } from './ui.js';
import { tr } from './i18n.js';
import { completionHelp, scheduleHelp, scheduleTitle, visitActions, visitConflict, visitControls, visitDates,
  visitEmpty, visitError, visitFilters, visitHelp, visitStates, visitTitle } from './fieldlens-visits.js';

const label = key => safe(tr(key));
const button = (action, style='outline') =>
  `<button type="button" class="button ${style}" data-visit-action="${action}">${label(visitActions[action])}</button>`;

export function mountVisit(root, id, role, onVisit, onBriefVisit) {
  const path='/api/incidents/'+encodeURIComponent(id)+'/visit';
  const title=`<h2>${label(visitTitle)}</h2>`;
  const refresh=`<button type="button" class="button quiet" data-refresh-visit>${label('Refresh visit')}</button>`;
  async function load() {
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
      ${!visit.active || state==='completed' ? '' : `<p class="hint">${label(visitHelp)}</p>`}
      ${can.confirm?button('confirm','primary'):''}
      ${can.complete?`<p class="hint">${label(completionHelp)}</p>${button('complete','primary')}`:''}
      ${can.propose?`<div class="visit-pick">${picker(true)}${button('propose',can.complete?'outline':'primary')}</div>`:''}
      ${can.reschedule?`<div class="visit-pick">${picker(false)}${button('reschedule')}</div>`:''}
      <p class="notice" role="status" ${saved?'':'hidden'}>${saved?label('Visit updated.'):''}</p>
      <div class="button-row">${can.cancel?button('cancel'):''}${refresh}</div>
    </section>`;
    const select=root.querySelector('select');
    const status=root.querySelector('[role=status]');
    const reload=root.querySelector('[data-refresh-visit]');
    reload.onclick=load;
    let busy=false, conflict=false;
    function sync() {
      for (const control of root.querySelectorAll('select,button')) {
        control.disabled=busy || (conflict && control!==reload) ||
          (control.dataset.visitAction==='confirm' && !!select.value) ||
          (control.dataset.visitAction==='propose' && !select.value);
      }
    }
    if (select) select.onchange=()=>{status.hidden=true;sync();};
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
      const {items,counts,total}=result;
      if (!items.length && page>1) {page=1;return load();}
      list.innerHTML=`<div class="visit-totals">${['confirmed','requested','overdue','completed'].map(key=>
        `<button type="button" data-filter="${key}" aria-pressed="${filter===key}"><strong>${counts[key]}</strong>${label(visitFilters[key])}</button>`).join('')}</div>
        <label class="field">${label('Visit status')}<select>${Object.entries(visitFilters).map(([key,name])=>
          `<option value="${key}" ${key===filter?'selected':''}>${label(name)} (${counts[key]})</option>`).join('')}</select></label>
        ${items.length?items.map(row=>`<a class="visit-row" href="/incidents/${encodeURIComponent(row.id)}">
          <strong>${dateMarkup(row.day)}</strong>
          <span><b data-user-content>${safe(row.ref)}</b> · ${label(row.crop)}</span>
          <span>${label(visitStates[row.state])}${row.overdue?' · '+label('Past due'):''}</span></a>`).join('')
          : `<p>${label(visitEmpty)}</p>`}
        <div class="button-row">
          ${page>1?`<button class="button outline" data-turn="-1">${label('Previous')}</button>`:''}
          ${page*15<total?`<button class="button outline" data-turn="1">${label('Next')}</button>`:''}
          <button class="button quiet" data-reload>${label('Refresh visits')}</button>
        </div>`;
      function choose(value){filter=value;page=1;void load();}
      list.querySelector('select').onchange=event=>choose(event.target.value);
      for (const el of list.querySelectorAll('[data-filter]')) el.onclick=()=>choose(el.dataset.filter);
      for (const el of list.querySelectorAll('[data-turn]')) el.onclick=()=>{page+=Number(el.dataset.turn);void load();};
    } catch {
      if(current!==request) return;
      list.innerHTML=`<p role="alert">${label(visitError)}</p><button class="button quiet" data-reload>${label('Refresh visits')}</button>`;
    }
    list.querySelector('[data-reload]').onclick=load;
  }
  details.ontoggle=()=>{if(details.open) void load();};
}
