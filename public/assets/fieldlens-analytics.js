import { api, confirmAction, dateMarkup, escapeHtml as safe } from './ui.js';
import { requestHelp, sent, supportsAdvisory } from './fieldlens-advisories.js';
import { tr } from './i18n.js';
import { signs } from './fieldlens-review.js';
import { comparisonHelp, noComparisons, plans, planHelp } from './fieldlens-plans.js';

const label = text => safe(tr(text));
const groupName = item => [item.area, tr(item.crop), tr(signs[item.sign])].join(' · ');
const optionText = item => groupName(item) + (item.flagged ? ' · ' + tr('Review rise') : '');

export function mountPatterns(root, groups, refresh, area, advisories = false) {
  root.innerHTML = `<h2>${label('FieldLens · Monthly comparisons')}</h2>
    <p class="muted">${label(comparisonHelp)}</p>
    ${groups?.length ? `<div class="lens-pattern-grid">
      <div class="lens-trend">
        <label class="field">${label('Review group')}
          <select data-group>${groups.map((item,i) => `<option value="${i}">${safe(optionText(item))}</option>`).join('')}</select>
        </label>
        <div data-counts></div>
      </div>
      <form class="field-form">
        <div data-decision></div>
        <label>${label('Office follow-up')}
          <select name="choice" required>
            <option value="">${label('Choose a follow-up')}</option>
            ${Object.entries(plans).map(([key,plan]) => `<option value="${key}">${label(plan.label)}</option>`).join('')}
          </select>
        </label>
        <p class="hint">${label(planHelp)}</p>
        <div class="button-row">
          <button class="button primary" type="submit" disabled>${label('Save follow-up')}</button>
          <button class="button outline" type="button" data-refresh hidden>${label('Refresh analytics')}</button>
        </div>
        <div role="status" hidden></div>
        <div data-local-request hidden>
          <p class="hint">${label(requestHelp)}</p>
          <button class="button outline" type="button" data-request>${label('Request local advisory')}</button>
          <a class="text-link" href="/advisories">${label('Agricultural advisories')}</a>
        </div>
      </form>
    </div>` : `<p>${label(groups ? noComparisons : 'Monthly comparisons are temporarily unavailable.')}</p>
      <button type="button" class="button outline" data-refresh>${label('Refresh analytics')}</button>`}`;
  const reload = root.querySelector('[data-refresh]');
  reload.onclick = refresh;
  if (!groups?.length) return;
  const selector = root.querySelector('[data-group]');
  const form = root.querySelector('form');
  const choice = form.elements.choice;
  const submit = form.querySelector('[type=submit]');
  const feedback = form.querySelector('[role=status]');
  const current = () => groups[selector.selectedIndex];
  const request = root.querySelector('[data-request]');
  const requested = new Set();
  function check() {
    submit.disabled = choice.disabled || !choice.value || choice.value === current().choice;
    request.parentElement.hidden = !advisories || !current().choice || !supportsAdvisory(current().crop);
    request.disabled = choice.disabled || choice.value !== current().choice || requested.has(current().key);
  }
  request.onclick = async () => {
    const item = current();
    if (request.disabled || !await confirmAction(tr('Request local advisory'),tr(requestHelp)) || current() !== item || request.disabled) return;
    selector.disabled = choice.disabled = feedback.hidden = true;
    check();
    try {
      await api('/api/analytics/fieldlens/' + item.key + '/advisory', {
        method:'POST', body:{ revision:item.revision, confirmed:true },
      });
      requested.add(item.key);
      feedback.textContent = tr(sent);
      feedback.className = 'notice';
      choice.disabled = false;
    } catch (error) {
      feedback.textContent = tr(error.message);
      feedback.className = 'notice error';
      choice.disabled = error.status === 409;
      reload.hidden = false;
    } finally {
      selector.disabled = feedback.hidden = false;
      check();
    }
  };
  function show() {
    const item = current();
    const ceiling = Math.max(item.previous,item.current);
    const plan = plans[item.choice];
    choice.disabled = false;
    choice.value = item.choice || '';
    feedback.hidden = reload.hidden = true;
    root.querySelector('[data-counts]').innerHTML = `
      <h3 data-user-content data-group-title>${safe(groupName(item))}</h3>
      <strong class="lens-signal ${item.flagged ? 'rise' : ''}">${label(item.flagged ? 'Review rise' : 'Below doubling threshold')}</strong>
      <p>${label('Distinct farmers by review month')}</p>
      <ul class="field-measures">${[[item.earlier,item.previous],[item.recent,item.current]].map(([month,total]) =>
        `<li><span>${safe(month)}</span><strong>${safe(total)}</strong>
        <meter min="0" max="${ceiling}" value="${Number(total)}" aria-hidden="true"></meter></li>`).join('')}</ul>`;
    root.querySelector('[data-decision]').innerHTML = plan ? `
      <h3><span>${label('Saved follow-up')}</span> · <span>${label(plan.label)}</span></h3>
      <p class="hint">${dateMarkup(item.decided_at,true)}</p>
      <p>${label(plan.hint)}</p>
      ${item.choice === 'visit' ? `<div class="lens-cases"><strong>${label('Recent open cases')}</strong>
        ${item.cases.length ? item.cases.map(c => `<a class="text-link" href="/incidents/${encodeURIComponent(c.id)}"><span data-user-content>${safe(c.reference_number)}</span> · <span>${label(c.status)}</span></a>`).join('')
          : label('No matching cases are currently open and assigned.')}</div>` : ''}` : '';
    check();
  }
  selector.onchange = () => { show(); area(current().areaCode); };
  choice.onchange = () => { feedback.hidden = true; check(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const item = current();
    selector.disabled = choice.disabled = submit.disabled = request.disabled = feedback.hidden = true;
    try {
      const { pattern } = await api('/api/analytics/fieldlens/' + item.key, {
        method:'PUT', body:{ choice:choice.value, revision:item.revision },
      });
      groups[selector.selectedIndex] = pattern;
      requested.delete(item.key);
      show();
      feedback.className = 'notice';
      feedback.textContent = tr('Follow-up saved.');
    } catch (error) {
      feedback.className = 'notice error';
      feedback.textContent = tr(error.message);
      choice.disabled = error.status === 409;
      reload.hidden = false;
    } finally {
      selector.disabled = feedback.hidden = false;
      check();
    }
  };
  show();
  // Composite captions include user data. Update them without resetting an unsaved choice.
  return () => {
    for (const option of selector.options) option.textContent = optionText(groups[option.index]);
    root.querySelector('[data-group-title]').textContent = groupName(current());
  };
}
