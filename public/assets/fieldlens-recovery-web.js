import { api, confirmAction, dateMarkup, dateText, escapeHtml as safe, loading } from './ui.js';
import { tr, getLanguage } from './i18n.js';
import { fieldBrief, fieldCopy as f, investigation } from './fieldlens-investigations.js';
import { guideSlug, reportedAnswer } from './fieldlens.js';
import { fieldGuide } from './fieldlens-report.js';
import { signs } from './fieldlens-review.js';
import { actions, entries, filters, latestBaseline, recoveryCheck, planCopy as c, planHighlights, progress, recovery as r, recoveryBody,
  recoveryControls, recoveryDates, recoverySample, recoverySummary, summaryCopy as h, sampleInput, states, suggestTask, tasks } from './fieldlens-recovery.js';

const label=key=>safe(tr(key));
const button=(key,caption,style='outline')=>
  `<button type="button" class="button ${style}" data-recovery="${key}">${label(caption)}</button>`;
const select=(key,title,choices,selected='')=>`<label class="field">${label(title)}
  <select name="${key}" required>${selected?'':'<option value="">'+label('Choose an option')+'</option>'}
  ${Object.entries(choices).map(([k,v])=>`<option value="${safe(k)}" ${selected===k?'selected':''}>${label(v)}</option>`).join('')}</select></label>`;
const sample=row=>row?.inspected ? `<p>${label(f.ratio)} · <b>${recoverySample(row)}</b></p>` : '';
const entry=row=>`<article class="recovery-entry"><strong>${label(entries[row.action])}</strong>
  <small>${dateMarkup(row.recorded,true)}</small>
  ${row.action==='share'?`<p>${label(tasks[row.task])} · ${label(r.due)} ${dateMarkup(row.due)}</p>`:''}
  ${row.change?`<p><b>${label(progress[row.change])}</b></p>`:''}
  <p class="long-text" data-user-content>${safe(row.message)}</p>${sample(row)}</article>`;

function summary(plan) {
  const model=recoverySummary(plan);
  if(!model) return '';
  const {count,next,due,rows,delta,different}=model;
  return `<details class="recovery-summary">
    <summary>${label(h.title)}</summary>
    <div class="recovery-next">
      <strong>${label('Next step')}</strong><p>${label(next)}</p>
      ${due?`<b>${label(r.due)} · ${dateMarkup(due)}</b>`:''}
    </div>
    <h3>${label(h.updates)} · ${count}</h3>
    ${count>rows.length?`<small>${label(h.latest)}</small>`:''}
    ${rows.length?`<ol>${rows.map(row=>`<li>
      <div><b>${label(progress[row.change])}</b><small>${dateMarkup(row.recorded,true)}</small></div>
      ${row.sample?`<div>${label(f.ratio)} <strong>${safe(row.sample)}</strong></div>
        <meter aria-hidden="true" min="0" max="100" value="${row.percent}"></meter>`:`<small>${label(h.missing)}</small>`}
    </li>`).join('')}</ol>`:''}
    ${delta?`<p class="recovery-delta">${label(h.affected)} <b>${safe(delta)}</b></p>`:''}
    ${different?`<p>${label(h.different)}</p>`:''}
    ${rows.length>1?`<p class="hint">${label(h.caution)}</p>`:''}
  </details>`;
}

function context(plan,data,owner,match) {
  const check=plan.baseline;
  const brief=fieldBrief(data,owner,match,getLanguage());
  return `<details class="recovery-context"><summary>${label(c.context)} · ${label('Staff only')}</summary>
    ${check?`<p><strong>${label(c.check)}</strong> · ${dateMarkup(check.day)} · ${label(signs[check.sign])}</p>
      ${check.visit?`<p>${label(investigation.visit)}</p>`:''}${sample(check)}
      <p>${label(c.suggestion)} · <strong>${label(tasks[suggestTask(check)])}</strong></p>`:''}
    ${brief.map(item=>`<p><b>${label(item.label)}</b> ${item.value?label(item.value):''}
      <span data-user-content>${safe(item.text || '')}</span></p>`).join('')}
    <p class="hint">${label(c.reviewHelp)}</p></details>`;
}

function editor(action,plan) {
  const dates=Object.fromEntries(recoveryDates(plan.today).map(day=>[day,dateText(day)]));
  const title={share:r.message,update:r.detail,finish:r.outcome,withdraw:c.reason}[action];
  return `<form class="recovery-editor" data-action-plan="${action}">
    ${action==='share'?`<p class="hint">${label(r.private)}</p>${select('task',r.task,tasks,suggestTask(plan.baseline))}
      ${select('due',r.due,dates)}<small>${label(r.days)}</small>`:''}
    ${action==='update'?`${select('change',r.progress,progress)}
      <p class="hint">${label(r.helpNeeded)}</p>
      <p>${label(c.sample)}</p><div class="lens-pair">
      ${['inspected','affected'].map(key=>`<label class="field">${label(f[key])}
        <input name="${key}" inputmode="numeric" maxlength="5" pattern="[0-9]*"></label>`).join('')}</div>
      <small>${label(f.invalid)}</small>`:''}
    <label class="field">${label(title)}<textarea name="message" rows="3" minlength="3" maxlength="400" required></textarea></label>
    <small>${label(c.note)}</small>
    <div class="button-row"><button class="button primary" type="submit">${label(actions[action])}</button>
      ${button('cancel','Cancel','quiet')}</div>
    <p role="alert" class="notice error" hidden></p></form>`;
}

export function mountRecovery(root,data,profile,onPlan) {
  const path='/api/incidents/'+encodeURIComponent(data.incident.id)+'/recovery';
  const reload=button('reload',r.reload,'quiet');
  let match=null,activePlan,check,blocked=false;
  const guide=plan=>fieldGuide(guideSlug(data.incident.crop,
    reportedAnswer(data.incident.description || '')?.question,plan.baseline?.sign));
  function showContext(){
    const box=root.querySelector('[data-plan-context]');
    if (!box) return;
    const open=box.querySelector('details')?.open;
    box.innerHTML=context(activePlan,data,profile.id,match);
    if (open) box.querySelector('details').open=true;
  }
  async function load(){
    onPlan?.(undefined);
    root.hidden=false;
    root.innerHTML=loading(tr(r.title),'line');
    try {const result=await api(path); if (root.isConnected) draw(result);}
    catch {
      if (!root.isConnected) return;
      onPlan?.('error');
      root.innerHTML=`<section class="panel padded"><h2>${label(r.title)}</h2>
        <p role="alert">${label(r.failed)}</p>${reload}</section>`;
      root.querySelector('button').onclick=load;
    }
  }
  function draw(plan,saved=false) {
    onPlan?.(plan);
    if (profile.role==='technician') plan.baseline=latestBaseline(plan,check);
    activePlan=plan;
    blocked=false;
    const {latest,task,previous,overdue,urgent}=planHighlights(plan);
    const controls=recoveryControls(plan,profile.role);
    if(!latest && !controls.share){root.hidden=true;root.replaceChildren();return;}
    const caption=plan.state==='review'?r.next:profile.role==='farmer'?r.helpNeeded:r.help;
    const shown=task && latest!==task ? 2 : 1;
    root.innerHTML=`<section class="panel padded lens-visit recovery-card">
      <h2>${label(r.title)}</h2>${saved?`<p class="notice" role="status">${label(r.saved)}</p>`:''}
      ${latest?`<div class="recovery-state ${overdue||urgent?'attention':''}">
        <strong>${label(states[plan.state])}</strong>
        ${overdue?`<b>${label('Past due')}</b>`:urgent?`<b>${label(filters.urgent)}</b>`:''}
        </div>`:''}
      <p class="hint">${label(r.help)}</p>
      ${plan.state==='inactive'?`<p>${label(r.inactive)}</p>`:''}
      ${task && task!==latest?entry(task):''}${latest?entry(latest):`<p>${label(r.empty)}</p>`}
      ${previous?`<p>${label(c.previous)} · ${dateMarkup(previous.recorded)} · ${recoverySample(previous)}</p>
        <small>${label(f.sampleHelp)}</small>`:''}
      ${latest?.change?`<small>${label(c.hint)}</small>`:''}
      ${summary(plan)}
      ${plan.active && profile.role==='technician'?'<div data-plan-context></div>':''}
      ${controls.finish?`<p class="hint">${label(caption)}</p>`:''}
      <div data-plan-guide>${guide(plan)}</div>
      <div data-plan-buttons class="button-row">
        ${Object.keys(actions).filter(a=>controls[a]).map(a=>button(a,a==='share'&&!latest?r.start:actions[a],
          a==='withdraw'?'quiet':a==='share'||a==='update'?'primary':'outline')).join('')}
      </div>
      <div data-editor></div>
      ${plan.items.length>shown?`<details><summary>${label(c.more)} (${plan.items.length-shown})</summary>
        ${plan.items.slice(shown).map(entry).join('')}</details>`:''}
      ${reload}</section>`;
    showContext();
    const buttons=root.querySelector('[data-plan-buttons]'),area=root.querySelector('[data-editor]');
    const refresh=root.querySelector('[data-recovery=reload]');
    refresh.onclick=load;
    for(const el of buttons.querySelectorAll('button')) el.onclick=()=>{
      const action=el.dataset.recovery;
      buttons.hidden=true;
      refresh.hidden=true;
      area.innerHTML=editor(action,plan);
      const form=area.querySelector('form'),alert=form.querySelector('[role=alert]');
      form.querySelector('select,textarea').focus();
      form.querySelector('[data-recovery=cancel]').onclick=()=>{
        area.replaceChildren();refresh.hidden=false;buttons.hidden=false;el.focus();
      };
      form.oninput=()=>{if(!form.dataset.stale) alert.hidden=true;};
      form.onsubmit=async event=>{
        event.preventDefault();
        if(blocked || form.dataset.stale) return;
        const values=Object.fromEntries(new FormData(form));
        const body=recoveryBody({...values,assignment:plan.assignment,revision:plan.revision,action,
          inspected:sampleInput(values.inspected || ''),affected:sampleInput(values.affected || '')});
        alert.hidden=true;
        if(!body){alert.hidden=false;alert.textContent=tr(action==='update' && values.message.trim().length>=3?f.invalid:r.invalid);return;}
        blocked=true;
        for(const input of form.elements) input.disabled=true;
        try {
          if (!await confirmAction(tr(actions[action]),tr(r.confirm),tr(actions[action])) || !form.isConnected) return;
          const result=await api(path,{method:'PUT',body});
          if(root.isConnected) draw(result,true);
        } catch(error) {
          if(!form.isConnected) return;
          if([401,403,404].includes(error.status)){void load();return;}
          if(error.status!==422)onPlan?.('error');
          if(error.status===409){form.dataset.stale='true';refresh.hidden=false;}
          alert.hidden=false;alert.textContent=tr(error.status===409?r.stale:error.message);
        } finally {
          blocked=false;
          if(form.isConnected) for(const input of form.elements) input.disabled=!!form.dataset.stale && input.type==='submit';
        }
      };
    };
    if (location.hash==='#case-recovery' && !saved) root.scrollIntoView({block:'start'});
  }
  void load();
  return {
    comparison(choice) {match=choice;showContext();},
    recorded(log) {
      if (profile.role!=='technician') return;
      check=recoveryCheck(log);
      if (!activePlan || !root.querySelector('[data-plan-context]')) return;
      activePlan.baseline=latestBaseline(activePlan,check);
      showContext();
      root.querySelector('[data-plan-guide]').innerHTML=guide(activePlan);
    },
  };
}

export function mountRecoveryQueue(root) {
  if (root.childElementCount) return;
  root.innerHTML=`<details class="panel padded field-panel lens-visit-board">
    <summary>${label(r.queue)}</summary><p class="hint">${label(c.view)}</p>
    <div data-schedule aria-live="polite"></div></details>`;
  const list=root.querySelector('[data-schedule]'),details=root.querySelector('details');
  let page=1,filter='open',sequence=0;
  async function load() {
    const version=++sequence;
    list.innerHTML=loading(tr(r.queue),'list');
    try {
      const result=await api('/api/fieldlens/recovery?'+new URLSearchParams({page,filter}));
      if(version!==sequence || !list.isConnected) return;
      const {items,total,counts}=result;
      if(!items.length && page>1){page=1;return load();}
      list.innerHTML=`<div class="visit-totals">${['waiting','review','overdue','urgent'].map(key=>
        `<button type="button" data-filter="${key}" aria-pressed="${key===filter}"><strong>${counts[key]}</strong>${label(filters[key])}</button>`).join('')}</div>
        ${select('filter',c.filter,filters,filter)}
        ${items.map(row=>`<a class="visit-row" href="/incidents/${encodeURIComponent(row.id)}#case-recovery">
          <span><b data-user-content>${safe(row.ref)}</b> · ${label(row.crop)}</span>
          <span>${label(states[row.state])}${row.progress?' · '+label(progress[row.progress]):''}</span>
          <strong>${dateMarkup(row.due)}${row.overdue?' · '+label('Past due'):''}</strong></a>`).join('') || '<p>'+label(r.none)+'</p>'}
        <div class="button-row">${page>1?button('prev','Previous'):''}${page*15<total?button('next','Next'):''}
          ${button('refresh',c.refresh,'quiet')}</div>`;
      const choose=value=>{filter=value;page=1;void load();};
      list.querySelector('select').onchange=e=>choose(e.target.value);
      for(const el of list.querySelectorAll('[data-filter]')) el.onclick=()=>choose(el.dataset.filter);
      for(const el of list.querySelectorAll('[data-recovery]')) el.onclick=()=>{
        page+=({prev:-1,next:1,refresh:0})[el.dataset.recovery];void load();
      };
    } catch {
      if(version!==sequence) return;
      list.innerHTML=`<p role="alert">${label(r.failed)}</p>${button('retry','Retry')}`;
      list.querySelector('button').onclick=load;
    }
  }
  details.ontoggle=()=>{if(details.open) void load();};
}
