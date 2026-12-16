import { api, dateMarkup, escapeHtml as safe } from './ui.js';
import { tr } from './i18n.js';
import { mountContext } from './fieldlens-context.js';
import { checkTitle, closedHelp, matchHelp, noReport, observations, outcomesTitle, progress, responseHelp,
  summaryHelp, unavailable } from './fieldlens-followups.js';

const label = key => safe(tr(key));
const error = () => `<p class="notice">${label(unavailable)}</p>`;

export function mountFieldCheck(root, item, initial) {
  if (!initial) return;
  if (initial.unavailable) { root.innerHTML = error(); return; }
  function draw(record, saved = false) {
    const reports = record.reports;
    const current = reports.some(x=>x.id===record.report) ? record.report : '';
    root.innerHTML = `<section class="lens-check">
      <h2>${label(checkTitle)}</h2>
      ${record.revision ? `<p class="lens-result"><strong>${label(observations[record.observation])}</strong>
        · ${dateMarkup(record.updatedAt,true)} ${record.report ? `<a class="text-link" href="/incidents/${encodeURIComponent(record.report)}">${label('View linked report')}</a>` : ''}</p>` : ''}
      ${record.closed ? `<p class="hint">${label(closedHelp)}</p>` : `
      <form class="field-form">
        <fieldset class="lens-choices"><legend>${label('What did you observe?')}</legend>
          ${Object.entries(observations).map(([key,title])=>`<label><input type="radio" required name="observation"
            value="${key}" ${record.observation===key?'checked':''}>${label(title)}</label>`).join('')}
        </fieldset>
        <p class="hint">${label(responseHelp)}</p>
        <div data-evidence>
          <label>${label('Link a report (optional)')}<select name="report">
            <option value="">${label(noReport)}</option>
            ${reports.map(r=>`<option value="${safe(r.id)}" ${r.id===current?'selected':''}>${safe(r.reference_number)} · ${safe(r.observed_on)}</option>`).join('')}
          </select></label>
          <p class="hint">${label(matchHelp)}</p>
          <a class="text-link" href="/farmer/report?advisory=${encodeURIComponent(item.id)}">${label('Open report form')}</a>
        </div>
        <div class="button-row">
          <button type="submit" class="button primary">${label('Save field check')}</button>
          <button type="button" class="button quiet" data-refresh-check>${label('Refresh field check')}</button>
        </div>
        <p role="status" class="notice" ${saved?'':'hidden'}>${saved?label('Field check saved.'):''}</p>
      </form>`}
    </section>`;
    if (record.closed) return;
    const form = root.querySelector('form');
    const status = form.querySelector('[role=status]');
    const save = form.querySelector('[type=submit]');
    const refresh = form.querySelector('[data-refresh-check]');
    const report = form.elements.report;
    const choice = form.elements.observation;
    let conflict = false;
    function change() {
      const attach = ['seen','unsure'].includes(choice.value);
      form.querySelector('[data-evidence]').hidden = !attach;
      if (!attach) report.value = '';
      save.disabled = conflict || !choice.value || (choice.value===record.observation && (report.value || null)===record.report);
    }
    change();
    form.onchange = () => {if (!conflict) status.hidden = true; change();};
    refresh.onclick = () => location.reload();
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.disabled) return;
      const body = {observation:choice.value,report:report.value || null,revision:record.revision};
      const controls = [form.querySelector('fieldset'),save,report,refresh];
      for (const control of controls) control.disabled = true;
      try {
        const {followup} = await api('/api/field-tools/advisories/'+encodeURIComponent(item.id)+'/follow-up',{method:'PUT',body});
        if (root.isConnected) draw(followup,true);
      } catch (problem) {
        for (const control of controls) control.disabled = false;
        conflict = problem.status===409;
        status.hidden = false;
        status.className = 'notice error';
        status.textContent = tr(problem.message);
        change();
      }
    };
  }
  draw(initial);
}

export function mountOutcomes(root, rows, names, admin) {
  if (rows===undefined) return;
  if (!rows) { root.innerHTML = error(); return; }
  const name = row => [names.get(row.area),tr(row.crop),row.title].join(' · ');
  root.innerHTML = `<details class="panel padded field-panel lens-outcomes">
    <summary>${label(admin?outcomesTitle:'FieldLens · Assigned follow-ups')}</summary>
    ${rows.length ? `<label class="field" ${rows.length===1?'hidden':''}>${label('Published advisory')}
      <select>${rows.map((row,i)=>`<option value="${i}">${safe(name(row))}</option>`).join('')}</select>
    </label><div data-results></div>` : `<p>${label(admin?'No published FieldLens advisories yet.':'No linked reports are assigned to you.')}</p>`}
    <button type="button" class="button quiet" data-outcome-refresh>${label('Refresh outcomes')}</button>
  </details>`;
  root.querySelector('[data-outcome-refresh]').onclick = () => location.reload();
  if (!rows.length) return;
  const select = root.querySelector('select');
  const results = root.querySelector('[data-results]');
  function show() {
    const row = rows[select.selectedIndex];
    results.innerHTML = `<h3 data-user-content>${safe(row.title)}</h3>
      <p class="muted"><span data-user-content>${safe(names.get(row.area))}</span> · ${label(row.crop)} ·
        ${label(row.closed?'Closed':'Published')} · ${dateMarkup(row.publishedAt,true)}</p>
      ${admin ? `<p><strong>${label('Farmers who responded')} · ${row.responses ?? label('Withheld')}</strong></p>
        ${row.breakdown ? Object.entries(observations).map(([k,v])=>`<p>${label(v)} · ${row.breakdown[k]}</p>`).join('') : ''}
        <p class="hint">${label(summaryHelp)}</p>` : ''}
      <div class="lens-counts">${progress(row.cases).map(([title,total])=>`<div><strong>${total}</strong><span>${label(title)}</span></div>`).join('')}</div>
      <div data-current-area></div>
      ${row.cases.map(c=>`<a class="text-link" href="/incidents/${encodeURIComponent(c.id)}"><span data-user-content>${safe(c.reference)}</span>
        · ${label(c.status)} · ${label(c.reviewed?'Photo reviewed':'No photo review yet')}</a>`).join('')}`;
    mountContext(results.querySelector('[data-current-area]'),row.area);
  }
  select.onchange = show;
  show();
}
