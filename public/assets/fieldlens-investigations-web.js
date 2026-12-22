import { investigationSource } from './guide-search.js';
import { attribution, sourcePath } from './knowledge-sources.js';
import { resources } from './resource-catalog.js';
import { api, confirmAction, dateMarkup, dateText, escapeHtml as safe, loading } from './ui.js';
import { getLanguage, tr } from './i18n.js';
import { reportVault } from './report-vault.js';
import { visitStates } from './fieldlens-visits.js';
import { fieldGuide } from './fieldlens-report.js';
import { guideSlug } from './fieldlens.js';
import { mountContext } from './fieldlens-context.js';
import { investigationSummary, checkDays, checkGuidance, checkOptions, checkPayload, dueDays, fieldBrief, fieldCopy as f,
  investigation as c, reminderState, sampleLabel, sampleValid, startCheck, suggestedStep, taskFilters, validCheck } from './fieldlens-investigations.js';

const label=key=>safe(tr(key));
const button=(id,key,style='outline')=>
  `<button class="button ${style}" type="button" data-check="${id}">${label(key)}</button>`;
const fields=Object.keys(checkOptions);
const describe=item=>fields.map(name=>label(checkOptions[name][item[name]])).join(' · ');
const option=(value,text,chosen)=>`<option value="${safe(value)}" ${value===chosen?'selected':''}>${safe(text)}</option>`;
const sample=item=>sampleLabel(item)?`<p>${label(f.ratio)} · <strong>${safe(sampleLabel(item))}</strong></p>`:'';

export function mountInvestigation(root,data,owner,onRecorded) {
  const id=data.incident.id;
  const path='/api/incidents/'+encodeURIComponent(id)+'/investigations';
  const key='investigation:'+id;
  const refresh=button('refresh',c.reload,'quiet');
  const title=`<h2>${label(c.title)}</h2>`;
  const get=name=>root.querySelector('[data-check="'+name+'"]');
  let match, appointment, redrawBrief;
  // Fetch only the public catalog. Crop, selected sign and case stay on device.
  let sources=[];
  function officeNote(editor) {
    const slot=editor.querySelector('[data-office-note]');
    const sign=editor.querySelector('[name=sign]').value;
    const note=investigationSource(sources,data.incident.crop,sign,getLanguage());
    slot.innerHTML=note?`<aside data-user-content class="lens-result">
      <strong>${label('Reviewed source')}</strong><p>${safe(note.summary)}</p>
      <a target="_blank" rel="noopener noreferrer" href="/knowledge?source=${safe(note.id)}">${safe(attribution(note))}</a></aside>`:'';
  }
  if (data.fieldlens?.knowledge) void api('/api'+sourcePath).then(({items})=>{
    sources=items;
    const editor=root.querySelector('[data-editor]');
    if (editor && root.isConnected) officeNote(editor);
  }).catch(()=>{});
  async function load() {
    redrawBrief=null;
    root.innerHTML=loading(tr(c.title),'line');
    try {
      const log=await api(path);
      const draft=log.assignment ? await reportVault(owner).then(db=>db.get(key)).catch(()=>null) : null;
      if (root.isConnected) draw(log,draft);
    } catch {
      root.innerHTML=`<section class="panel padded lens-visit">${title}<p role="alert">${label(c.unavailable)}</p>${refresh}</section>`;
      get('refresh').onclick=load;
    }
  }
  function draw(log,draft,message='',unsaved=false) {
    const days=checkDays(log);
    const current=startCheck(log,draft);
    const folder=current===draft && current.folder;
    let opened=current===draft && !folder;
    const select=(name,options)=>`<label class="field">${label(c[name])}
      <select name="${name}"><option value="">${label(c.choose)}</option>
        ${Object.entries(options).map(([value,text])=>option(value,tr(text),current[name])).join('')}
      </select></label>`;
    const counts=['inspected','affected'].map(name=>`<label class="field">${label(f[name])}
      <input name="${name}" inputmode="numeric" maxlength="5" value="${safe(current[name]??'')}"></label>`).join('');
    const history=log.items.map(item=>{
      const status=reminderState(item,log.today);
      return `<article class="visit-day">
        <strong>${dateMarkup(item.day)}</strong>
        ${!item.current?`<span>${label(f.priorTeam)}</span>`:''}
        ${item.visit?`<span>${label(c.visit)}</span>`:''}
        <span>${describe(item)}</span>${sample(item)}
        <p data-user-content>${safe(item.notes)}</p>
        ${status?`<p class="field-due ${status}">${label(f.dueLabel)} · ${dateMarkup(item.due)}${item.finished?'':' · '+label(taskFilters[status])}</p>`:''}
        ${item.finished?`<p>${label(f.doneLabel)} · ${dateMarkup(item.finished,true)}</p><p data-user-content>${safe(item.outcome)}</p>`:''}
        ${log.assignment && item.current && status && !item.finished ? `<details data-task="${safe(item.day)}">
          <summary>${label(f.finish)}</summary>
          <label class="field">${label(f.outcome)}<textarea data-user-content rows="3" maxlength="400"></textarea></label>
          ${button('finish',f.finish,'primary')}<p role="alert" hidden></p></details>`:''}
        </article>`;
    }).join('');
    root.innerHTML=`<section class="panel padded lens-visit">
      ${title}
      <div data-appointment></div>
      ${folder?`<p>${label('Draft on this device')} · ${label(folder==='trash'?'Trash':'Archive')}</p>
        <div class="button-row">${button('restore','Restore')}
          ${folder==='trash'?button('erase','Delete permanently','quiet'):button('trash','Move to trash','quiet')}</div>`
        :days.length?`<details class="lens-check" ${opened?'open':''}><summary>${label(c.submit)}</summary>
        <p class="hint">${label(c.help)}</p>
        <div data-brief></div>
        <div data-field-area></div>
        <div data-editor>
          ${select('day',Object.fromEntries(days.map(d=>[d,dateText(d)])))}
          <div data-prior></div>
          ${select('sign',checkOptions.sign)}${select('extent',checkOptions.extent)}
          <div class="field-counts">${counts}</div>
          <p class="hint" data-ratio aria-live="polite"></p>
          ${select('evidence',checkOptions.evidence)}
          <div data-hints aria-live="polite"></div>
          <div data-investigation-guide></div><div data-office-note></div>
          <button type="button" class="button outline" data-summary hidden>${label('Draft case summary')}</button>
          <label class="field">${label(c.notes)}<textarea data-user-content rows="4" name="notes" maxlength="600">${safe(current.notes)}</textarea></label>
          <div data-suggestion></div>
          ${select('followup',checkOptions.followup)}
          <label class="field">${label(f.due)}<select name="due"></select></label>
          <p class="hint">${label(f.timing)}</p>
          <div class="button-row">${button('draft',c.draft)}${button('archive','Archive','quiet')}${button('discard','Move to trash','quiet')}</div>
          ${button('record',c.submit,'primary')}
        </div>
      </details>`:''}
      <p class="notice" role="status" data-feedback hidden></p>
      ${history?`<details open><summary>${label(c.history)} (${log.items.length})</summary>${history}</details>`:
        `<p class="hint">${label(c.empty)}</p>`}
      ${refresh}
    </section>`;
    const status=root.querySelector('[data-feedback]');
    const tell=(text,error=false)=>{
      status.hidden=!text;status.className=error?'notice error':'notice';status.textContent=tr(text);
    };
    tell(message || (opened ? c.local : ''));
    const editor=root.querySelector('[data-editor]');
    const inputs=editor?[...editor.querySelectorAll('[name]')]:[];
    const value=()=>Object.fromEntries([['assignment',log.assignment],...inputs.map(el=>[el.name,el.value])]);
    const cache=entry=>reportVault(owner).then(db=>db.put(key,entry));
    const tasks=[...root.querySelectorAll('[data-task]')];
    let busy=false,dirty=unsaved;
    if (folder) {
      for (const action of ['restore','erase','trash']) {
        const control=get(action);
        if (!control) continue;
        control.onclick=async()=>{
          if (busy) return;
          busy=true;controls();
          try {
            if (action==='erase') {
              if (!await confirmAction(tr('Delete permanently'),tr(f.discard),tr('Delete permanently'))) return;
              await (await reportVault(owner)).remove(key);
              draw(log,null);
            } else {
              const next={...current,folder:action==='trash'?'trash':undefined};
              await cache(next);
              draw(log,next);
            }
          } catch {tell(c.failed,true);}
          finally {busy=false;if(status.isConnected) controls();}
        };
      }
    }
    function controls() {
      for(const el of [...inputs,...root.querySelectorAll('[data-check], [data-task] textarea')]) el.disabled=busy;
      if (editor) {
        const entry=value();
        get('record').disabled=busy || !validCheck(entry,log);
        const slug=guideSlug(data.incident.crop,'',entry.sign);
        const summary=investigationSummary(entry,log.items,data.fieldlens.review?.sign,resources.find(row=>row.slug===slug),tr);
        const draft=editor.querySelector('[data-summary]');
        draft.hidden=!summary;
        draft.disabled=busy;
        draft.onclick=()=>{
          const notes=editor.querySelector('[name=notes]');
          if (busy || notes.value.trim()) return;
          notes.value=summary;
          notes.dispatchEvent(new Event('input',{bubbles:true}));
          notes.focus();
        };
      }
      for(const task of tasks) task.querySelector('button').disabled=busy || !task.querySelector('textarea').value.trim();
    }
    function update() {
      if (!editor) return;
      const entry=value();
      const prior=log.items.find(item=>item.day<entry.day);
      editor.querySelector('[data-prior]').innerHTML=prior?`<div class="lens-result">
        <strong>${label(f.prior)} · ${dateMarkup(prior.day)}</strong><p>${describe(prior)}</p>${sample(prior)}</div>`:'';
      const ratio=editor.querySelector('[data-ratio]');
      ratio.textContent=!sampleValid(entry)?tr(f.invalid):[sampleLabel(entry),tr(f.sample)].filter(Boolean).join(' · ');
      ratio.className=sampleValid(entry)?'hint':'notice error';
      const hint=suggestedStep(entry,log.items,data.fieldlens.review?.sign);
      const help=editor.querySelector('[data-suggestion]');
      help.innerHTML=hint?`<div class="lens-result"><strong>${label(f.suggestion)} · ${label(checkOptions.followup[hint.step])}</strong>
        <p>${label(hint.reason)}</p>${entry.followup===hint.step?'':button('suggest',f.use)}</div>`:'';
      const suggest=get('suggest');
      if (suggest) suggest.onclick=()=>{
        const select=editor.querySelector('[name=followup]');
        select.value=hint.step;select.dispatchEvent(new Event('input',{bubbles:true}));select.focus();
      };
      officeNote(editor);
      const guide = editor.querySelector('[data-investigation-guide]');
      const slug = entry.sign && guideSlug(data.incident.crop,'',entry.sign);
      if (slug !== (guide.firstElementChild?.dataset.article || '')) guide.innerHTML=slug ? fieldGuide(slug) : '';
      editor.querySelector('[data-hints]').innerHTML=checkGuidance(entry,log.items,getLanguage(),data.fieldlens.review?.sign)
        .map(note=>`<p class="hint">${label(note)}</p>`).join('');
      controls();
    }
    redrawBrief=()=>{
      const visit=appointment===undefined ? log.appointment : appointment;
      root.querySelector('[data-appointment]').innerHTML=visit?`<strong>${label(visitStates[visit.state])} · ${dateMarkup(visit.day)}</strong>`:'';
      if (!editor) return;
      const rows=fieldBrief(data,owner,match,getLanguage());
      root.querySelector('[data-brief]').innerHTML=rows.length?`<div class="lens-result"><strong>${label(f.brief)}</strong>
        ${rows.map(row=>`<p><b>${label(row.label)}</b>${row.value?' · '+label(row.value):''}
          ${row.text?`<span data-user-content>${safe(row.text)}</span>`:''}</p>`).join('')}</div>`:'';
      update();
    };
    get('refresh').onclick=async()=>{
      if (busy) return;
      if (dirty) {
        busy=true;controls();
        try {await cache(value());} catch {busy=false;controls();tell(c.failed,true);return;}
      }
      appointment=undefined;
      await load();
    };
    function failure(error) {
      return [401,403,404,409,422].includes(error.status)?c.stale:c.unavailable;
    }
    for (const task of tasks) {
      const field=task.querySelector('textarea'), error=task.querySelector('[role=alert]');
      field.oninput=controls;
      task.querySelector('button').onclick=async()=>{
        if (busy || !field.value.trim()) return;
        busy=true;controls();error.hidden=true;
        try {
          if (!await confirmAction(tr(f.finish),dateText(task.dataset.task)+' · '+tr(f.finishHelp),tr(f.finish))) return;
          const next=await api(path+'/outcome',{method:'PUT',body:{assignment:log.assignment,day:task.dataset.task,outcome:field.value.trim()}});
          appointment=undefined;
          if (root.isConnected) draw(next,folder ? current : editor && (dirty || opened) ? value() : null,f.finished,dirty);
        } catch (problem) {error.textContent=tr(failure(problem));error.hidden=false;}
        finally {busy=false;if(status.isConnected) controls();}
      };
    }
    if (editor) {
      mountContext(root.querySelector('[data-field-area]'),data.incident.location?.municipalityCode);
      function dates(selected) {
        editor.querySelector('[name=due]').innerHTML=option('',tr(f.noDue),selected)+
          dueDays(log,value().day).map(day=>option(day,dateText(day),selected)).join('');
      }
      dates(current.due);
      inputs.forEach(el=>el.oninput=()=>{
        dirty=true;status.hidden=true;
        if(el.name==='day') dates(value().due);
        if (el.name==='notes') controls(); else update();
      });
      async function act(action) {
        if (busy) return;
        const entry=value();
        busy=true;controls();
        try {
          if (action==='draft') {
            await cache(entry);opened=true;dirty=false;tell(c.local);
          } else if (action==='discard' || action==='archive') {
            const parked={...entry,folder:action==='discard'?'trash':'archive'};
            await cache(parked);
            draw(log,parked);
          } else {
            if (!validCheck(entry,log) || !await confirmAction(tr(c.submit),dateText(entry.day)+' · '+tr(c.confirm),tr(c.submit))) return;
            const next=await api(path,{method:'POST',body:checkPayload(entry)});
            appointment=undefined;
            await reportVault(owner).then(db=>db.remove(key)).catch(()=>{});
            if (root.isConnected) { draw(next,null,c.saved);onRecorded?.(next); }
          }
        } catch (error) {
          if (action==='record' && (!error.status || error.status>=500)) {
            try {await cache(entry);opened=true;dirty=false;tell(f.retry,true);} catch {tell(f.unsaved,true);}
          } else tell(action==='record'?failure(error):c.failed,true);
        } finally {busy=false;if(status.isConnected) controls();}
      }
      for (const name of ['draft','archive','discard','record']) get(name).onclick=()=>act(name);
    }
    controls();redrawBrief();
  }
  void load();
  return {
    comparison(sign) { match=sign;redrawBrief?.(); },
    visit(visit) { appointment=['confirmed','completed'].includes(visit?.state)?visit:null;redrawBrief?.(); },
  };
}

export function mountInvestigationQueue(root) {
  if (root.childElementCount) return;
  root.innerHTML=`<details class="panel padded field-panel lens-visit-board">
    <summary>${label(f.queue)}</summary><p class="hint">${label(f.scope)}</p>
    <div data-schedule aria-live="polite"></div></details>`;
  const section=root.firstElementChild, list=root.querySelector('[data-schedule]');
  let page=1,filter='open',sequence=0;
  async function load(){
    const request=++sequence;
    list.innerHTML=loading(tr(f.queue),'list');
    try {
      const result=await api('/api/fieldlens/investigations?'+new URLSearchParams({filter,page}));
      if (request!==sequence || !root.isConnected) return;
      if (!result.items.length && page>1) {page=1;return load();}
      const rows=result.items.map(item=>`<a class="visit-row" href="/incidents/${encodeURIComponent(item.id)}#case-investigation">
        <span><b data-user-content>${safe(item.ref)}</b> · ${label(item.crop)}</span>
        <strong>${label(taskFilters[item.state])} · ${dateMarkup(item.due)}</strong>
        <span>${label(item.followup==='visit'?f.visit:checkOptions.followup[item.followup])}
        ${item.day?' · '+dateMarkup(item.day):''}</span></a>`).join('');
      list.innerHTML=`<label class="field">${label(f.filter)}<select>
        ${Object.entries(taskFilters).map(([k,v])=>option(k,tr(v)+' ('+result.counts[k]+')',filter)).join('')}
        </select></label>${rows||`<p>${label(f.empty)}</p>`}
        <div class="button-row">${page>1?button('back','Previous'):''}
        ${page*15<result.total?button('next','Next'):''}${button('reload',f.refresh,'quiet')}</div>`;
      list.querySelector('select').onchange=e=>{filter=e.target.value;page=1;void load();};
      for(const control of list.querySelectorAll('[data-check]')) control.onclick=()=>{
        page+=({next:1,back:-1,reload:0})[control.dataset.check];void load();
      };
    } catch {
      if(request!==sequence) return;
      list.innerHTML=`<p role="alert">${label(c.unavailable)}</p>${button('reload',f.refresh)}`;
      list.querySelector('button').onclick=load;
    }
  }
  section.ontoggle=()=>{if (section.open) void load();};
}
