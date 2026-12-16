import { api, dateMarkup, escapeHtml as safe } from './ui.js';
import { tr, getLanguage } from './i18n.js';
import { newKey } from './ids.js';
import { signs } from './fieldlens-review.js';
import { mountContext } from './fieldlens-context.js';
import { draftHelp, evidenceHelp, languages, localDraft, states } from './fieldlens-advisories.js';

const label = key => safe(tr(key));

export function mountBriefs(root, board, labels, role, item) {
  const entries = board.fieldlens;
  if (role === 'farmer' || entries === undefined) return;
  if (!entries) {
    root.innerHTML = `<p class="notice">${label('Advisory requests are temporarily unavailable.')}</p>`;
    return;
  }
  const rows = item ? entries.filter(b => b.advisoryId === item.id) : entries;
  if (item && !rows.length) return;
  const name = b => [labels.get(b.area),tr(b.crop),tr(signs[b.sign]),tr(states[b.state])].join(' · ');
  root.innerHTML = `<section class="panel padded field-panel lens-brief">
    <h2>${label('FieldLens · Local advisories')}</h2>
    ${!rows.length ? `<p>${label('No local advisory requests yet.')}</p>` : `
      ${!item ? `<label class="field" ${rows.length === 1 ? 'hidden' : ''}>${label('Advisory request')}<select data-brief>
        ${rows.map((b,i)=>`<option value="${i}">${safe(name(b))}</option>`).join('')}
      </select></label>` : ''}
      <div data-source></div>`}
    ${!item ? `<button type="button" class="button quiet" data-reload-briefs>${label('Refresh requests')}</button>` : ''}
  </section>`;
  const reload = root.querySelector('[data-reload-briefs]');
  if (reload) reload.onclick = () => location.reload();
  if (!rows.length) return;
  const select = root.querySelector('[data-brief]');
  const section = root.querySelector('[data-source]');
  const ids = new Map();
  function show() {
    const b = rows[select?.selectedIndex ?? 0];
    const canDraft = role === 'technician' && b.state === 'requested' && !item;
    section.innerHTML = `<h3>${safe(name(b))}</h3>
      <p class="muted">${label('Review months')} · ${safe(b.earlier)} → ${safe(b.recent)}</p>
      <p class="hint">${label('Requested')} · ${dateMarkup(b.requestedAt,true)}</p>
      <p>${label(evidenceHelp)}</p><div data-local-conditions></div>
      ${!item && b.advisoryId ? `<a class="button outline" href="/advisories?id=${encodeURIComponent(b.advisoryId)}">${label('Open advisory')}</a>` : ''}
      ${canDraft ? `<label class="field">${label('Message language')}
        <select data-language>${languages.map(x=>`<option value="${x.value}">${x.label}</option>`).join('')}</select></label>
        <div class="lens-preview" data-preview data-user-content aria-live="polite"></div>
        <label class="field">${label('Category')}<select data-category>
          <option value="">${label('Choose a category')}</option>
          ${board.categories.map(x=>`<option value="${safe(x)}">${label(x)}</option>`).join('')}
        </select></label>
        <p class="hint">${label(draftHelp)}</p>
        <button type="button" class="button primary" data-create-local>${label('Save local draft')}</button>
        <p role="alert" class="notice error" hidden></p>` : ''}`;
    mountContext(section.querySelector('[data-local-conditions]'),b.area);
    if (!canDraft) return;
    const language = section.querySelector('[data-language]');
    const category = section.querySelector('[data-category]');
    const preview = section.querySelector('[data-preview]');
    const create = section.querySelector('[data-create-local]');
    const problem = section.querySelector('[role=alert]');
    language.value = getLanguage();
    const draft = () => localDraft(b,labels.get(b.area),language.value,board.categories);
    category.value = draft()?.category || '';
    function update() {
      const d = draft();
      preview.innerHTML = d ? `<strong>${safe(d.title)}</strong><p>${safe(d.message)}</p>` : '';
      create.disabled = !d || !category.value;
    }
    language.onchange = category.onchange = update;
    update();
    create.onclick = async () => {
      if (create.disabled) return;
      if (!ids.has(b.id)) ids.set(b.id,newKey());
      const body = {...draft(),id:ids.get(b.id),category:category.value};
      create.disabled = select.disabled = language.disabled = category.disabled = reload.disabled = problem.hidden = true;
      try {
        const {id} = await api('/api/field-tools/advisories',{method:'POST',body});
        location.assign('/advisories?id='+encodeURIComponent(id));
      } catch(error) {
        problem.textContent = tr(error.message);
        create.disabled = error.status === 409;
        select.disabled = language.disabled = category.disabled = reload.disabled = problem.hidden = false;
      }
    };
  }
  if (select) select.onchange = show;
  show();
}
