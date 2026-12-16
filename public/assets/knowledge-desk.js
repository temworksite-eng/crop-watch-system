import { api, escapeHtml as esc } from './ui.js';
import { newKey } from './ids.js';
import { tr } from './i18n.js';
import { resourceCrops, resourceTopics } from './resource-catalog.js';
import { sourcePath, sourceFields, rightsOptions, sourceLanguages, sourceHelp, checkHelp,
  draftHelp, countHelp, sourceStatus, decisionNames, advisorySeed } from './knowledge-sources.js';

const label=text=>esc(tr(text));
const option=(value,text)=>`<option value="${esc(value)}">${label(text)}</option>`;
const select=(name,title,options)=>`<label class="field">${label(title)}<select name="${name}" required>
  ${option('','Choose an option')}${Object.entries(options).map(([key,text])=>option(key,text)).join('')}</select></label>`;
const names=values=>Object.fromEntries(values.map(value=>[value,value]));
const submit=(action,title)=>`<button type="submit" name="op" value="${action}" class="button outline">${label(title)}</button>`;

export function sourceCard(row) {
  return `<article class="panel padded office-source" data-user-content lang="${esc(row.language)}">
    <p class="eyebrow">${label('Reviewed source')} · ${label(row.crop)} · ${label(row.topic)} · ${label(sourceLanguages[row.language])}</p>
    <h3>${esc(row.title)}</h3><p>${esc(row.summary)}</p>
    <p class="muted">${esc(row.scope)} · ${esc(row.publisher)} · ${esc(row.published)} · ${label(rightsOptions[row.rights])}</p>
    <p class="muted">${label('Review by')} ${esc(row.expires)}</p>
    ${row.url?`<a class="text-link" target="_blank" rel="noopener noreferrer" href="${esc(row.url)}">${label('Official reference')}</a>`:''}
  </article>`;
}

function proposal() {
  return `<details data-proposal><summary>${label('Propose a source')}</summary>
    <form class="office-form" data-id="${newKey()}">
    <p>${label(sourceHelp)}</p>
    ${select('crop','Crop',names(resourceCrops))}${select('topic','Topic',names(resourceTopics))}
    ${select('language','Language',sourceLanguages)}${select('rights','Rights',rightsOptions)}
    ${Object.entries(sourceFields).map(([key,[name,max]])=>`<label class="field">${label(name)}
      ${key==='summary'?`<textarea name="summary" rows="4" required minlength="20" maxlength="${max}"></textarea>`:
        `<input name="${key}" maxlength="${max}" ${key==='url'?'type="url"':'required'} ${max===10?'type="date"':''}>`}</label>`).join('')}
    ${submit('submit','Submit for review')}<span role="alert"></span></form></details>`;
}

function review(row,admin,today) {
  const active=row.state==='approved' && row.expires>=today;
  const pending=row.state==='pending' && !row.mine;
  const status=row.state==='approved' && !active?'Expired':sourceStatus[row.state];
  return `<details><summary data-user-content>${label(status)} · ${esc(row.title)}</summary>
    ${sourceCard(row)}${row.proof?`<p data-user-content>${label('Permission or license record')} · ${esc(row.proof)}</p>`:''}
    <ul>${row.history.map(h=>`<li data-user-content>${esc(h.date.slice(0,10))} · ${label(decisionNames[h.action])} ${h.action==='draft'?'':esc(h.reason)}</li>`).join('')}</ul>
    ${row.mine && row.state!=='pending'?`<button class="button outline" data-reuse="${row.id}">${label('Revise as a new source')}</button>`:''}
    ${active && !admin && row.advisory?`<p data-user-content>${esc(row.advisory)}</p><a href="/advisories">${label('Agricultural advisories')}</a>`:''}
    ${admin && (pending || row.state==='approved') ? `<form class="office-form" data-id="${row.id}" data-revision="${row.revision}">
      ${active?`<label class="field">${label('Staff draft')}<textarea name="advisory" maxlength="900" rows="5" data-user-content>${esc(advisorySeed(row))}</textarea></label>
        <small>${label(draftHelp)}</small>${submit('draft','Save staff draft')}`:''}
      <label class="field">${label('Review reason')}<input name="reason" maxlength="300"></label>
      ${pending?`<label><input type="checkbox" name="checked"> ${label(checkHelp)}</label>
        <div class="button-row">${row.expires>=today?submit('approve','Approve source'):''}${submit('return','Return for changes')}</div>`:
        submit('retire','Retire source')}
      <span role="alert"></span>
    </form>`:''}
    </details>`;
}

function counts(rows) {
  return `<details><summary>${label('Frequent questions and knowledge gaps')}</summary>
    <p>${label(countHelp)}</p><ul>${rows.map(row=>`<li>${label(row.crop)} · ${label(row.subject)} · ${label(sourceLanguages[row.lang])}
       · ${label('Questions')} ${row.questions} · ${label('Gaps')} ${row.gaps}</li>`).join('')}</ul>
    ${rows.length?'':label('No questions yet.')}</details>`;
}

export function mountDesk(host,profile,reload) {
  const admin=profile.role==='administrator';
  const path='/api'+sourcePath+'/desk';
  host.hidden=false;
  host.querySelector('summary').textContent=tr('Knowledge source review');
  const body=host.querySelector('div');
  let items=[],busy=false,started=false;
  async function refresh(saved=false) {
    body.textContent=tr('Loading…');
    try {
      const data=await api(path);
      items=data.items;
      body.innerHTML=(saved?`<p role="status">${label('Saved.')}</p>`:'')+proposal()+(admin?counts(data.counts):'')+
        items.map(row=>review(row,admin,data.today)).join('')+`<button type="button" class="button quiet" data-refresh>${label('Refresh')}</button>`;
    } catch {
      body.innerHTML=`<button class="button outline" data-refresh>${label('Retry')}</button>`;
    }
  }
  host.ontoggle=()=>{ if (host.open && !started) {started=true;void refresh();} };
  body.onclick=event=>{
    if (busy) return;
    if (event.target.hasAttribute('data-refresh')) void refresh();
    const row=items.find(item=>item.id===event.target.dataset.reuse);
    if (!row) return;
    const panel=body.querySelector('[data-proposal]');
    const form=panel.querySelector('form');
    if (panel.open && [...form.elements].some(el=>el.name!=='op' && el.value)) {
      form.elements.title.focus();
      return;
    }
    for (const el of form.elements) if (Object.hasOwn(row,el.name)) el.value=row[el.name];
    form.dataset.id=newKey();
    panel.open=true;
    form.elements.title.focus();
  };
  body.onsubmit=async event=>{
    event.preventDefault();
    if (busy || !event.submitter) return;
    const form=event.target, op=event.submitter.value;
    const fields=Object.fromEntries(new FormData(form));
    const error=form.querySelector('[role=alert]');
    if (op==='approve' && !fields.checked) {error.textContent=tr(checkHelp);return;}
    if (!['submit','draft'].includes(op) && fields.reason.trim().length<3) {form.elements.reason.focus();error.textContent=tr('Review reason');return;}
    busy=true;
    const button=event.submitter;
    button.disabled=true;
    try {
      await api(path,{method:'POST',body:{...fields,id:form.dataset.id,op,revision:Number(form.dataset.revision),checked:!!fields.checked}});
      await Promise.all([refresh(true),reload()]);
    } catch (e) { error.textContent=tr(e.message); }
    finally {busy=false;button.disabled=false;}
  };
}
