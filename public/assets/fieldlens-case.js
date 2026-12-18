import { caseGuidance } from './fieldlens-comparison.js';
import { mountComparison } from './fieldlens-comparison-web.js';
import { mountContext } from './fieldlens-context.js';
import { mountEvidenceReview } from './fieldlens-coach-web.js';
import { api, confirmAction, dateMarkup, escapeHtml as safe, notice } from './ui.js';
import { tr } from './i18n.js';
import { defaultViews, photoRequest, signs } from './fieldlens-review.js';
import { fieldGuide } from './fieldlens-report.js';
import { guideSlug, reportedAnswer } from './fieldlens.js';
import { observations } from './fieldlens-followups.js';

const label = text => safe(tr(text));

export function mountReview(root, data, profile, onComparison) {
  const { views, review, unavailable } = data.fieldlens;
  const { incident, assignment } = data;
  const answer = reportedAnswer(incident.description);
  const base = '/api/incidents/' + encodeURIComponent(incident.id);
  const assigned = profile.role === 'technician' && assignment?.technician_id === profile.id;
  const canRecord = assigned && !review && !unavailable && views.length &&
    ['Under Investigation', 'Verified'].includes(incident.status);
  const request = assigned && root.closest('main')?.querySelector('form[data-action="request_info"]');
  let selected = review?.views || defaultViews(views);
  const name = item => label(item.reply ? 'Reply photo' : 'Report photo') + ' ' + (views.indexOf(item) + 1);
  const options = index => views.map(item => `<option value="${safe(item.ref)}"
    ${item.ref === selected[index] ? 'selected' : ''} ${index === 1 && item.ref === selected[0] ? 'disabled' : ''}>${name(item)}</option>`).join('');
  root.innerHTML = `<section class="panel padded lens-review">
    <div><p class="eyebrow">${label('Staff only')}</p><h2>${label('FieldLens · Photo review')}</h2>
    <p class="hint">${label('Record only what is visible. Diagnosis and case verification stay separate.')}</p></div>
    ${(data.fieldlens.advisories || []).map(x=>`<div class="lens-answer">
      <strong>${label('Farmer’s advisory response')}</strong>
      <span data-user-content>${safe(x.title)}</span><span>${label(observations[x.observation])}</span>
    </div>`).join('')}
    ${answer ? `<div class="lens-answer" data-user-content><strong>${safe(answer.question)}</strong>
      <p class="long-text">${safe(answer.answer)}</p></div>` : ''}
    ${fieldGuide(guideSlug(incident.crop, answer?.question, review?.sign))}
    <div data-area-panel></div>
    ${unavailable ? `<p role="status">${label('Photo review is temporarily unavailable.')}</p>` : ''}
    ${!views.length ? `<p class="muted">${label('No farmer photos are available yet.')}</p>` : ''}
    ${review ? `<div role="status"><strong>${label('Review recorded')} · ${label(signs[review.sign])}</strong>
      <p><span data-user-content>${safe(review.reviewer || tr('Technician'))}</span> · ${dateMarkup(review.created_at,true)}</p></div>` : ''}
    ${request && !review ? `<button type="button" class="button outline" data-ask-view>${label('Request another photo')}</button>` : ''}
    ${views.length > 1 && !review ? `<div class="lens-pair">
      <label class="field">${label('First photo')}<select data-view="0">${options(0)}</select></label>
      <label class="field">${label('Compare with')}<select data-view="1"><option value="">${label('One photo only')}</option>${options(1)}</select></label>
    </div>` : ''}
    <div class="lens-pair" data-pictures></div>
    ${data.fieldlens.comparison && assigned && views.length ? '<section class="lens-compare" data-comparison></section>' : ''}
    ${canRecord ? `<form class="field-form">
      <label class="field">${label('Visible sign')}<select name="sign" required><option value="">${label('Choose a sign')}</option>
        ${Object.entries(signs).map(([key,value]) => `<option value="${key}">${label(value)}</option>`).join('')}</select></label>
      <button type="submit" class="button primary" disabled>${label('Record photo review')}</button>
      <p role="status" class="notice" hidden></p></form>` : ''}
    </section>`;
  mountContext(root.querySelector('[data-area-panel]'), incident.location?.municipalityCode);
  mountEvidenceReview(root,data,profile,request);
  root.querySelector('[data-ask-view]')?.addEventListener('click', () => {
    const field = request.elements.message;
    request.closest('details').open = true;
    if (!field.value.trim() && !field.matches(':disabled')) {
      field.value = tr(photoRequest);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    field.focus();
  });
  const pictures = root.querySelector('[data-pictures]');
  const form = root.querySelector('form');
  const submit = form?.querySelector('button');
  let saving = false;
  function check() {
    if (!submit) return;
    const images = [...pictures.querySelectorAll('img')];
    submit.disabled = saving || !form.elements.sign.value || images.length !== selected.length ||
      !images.every(image => image.complete && image.naturalWidth > 0);
  }
  function show() {
    onComparison?.(null);
    const compare = root.querySelector('[data-comparison]');
    if (compare) {
      // Replace the node to discard pending results when the selected views change.
      const next = compare.cloneNode(false);
      compare.replaceWith(next);
      const items = selected.map(ref => views.find(view => view.ref === ref));
      if (items.every(Boolean)) mountComparison(next,base,selected,items.map(name),caseGuidance(data,profile.id),onComparison);
    }
    pictures.innerHTML = selected.map(ref => {
      const item = views.find(view => view.ref === ref);
      if (!item) return `<p>${label('Photo unavailable')}</p>`;
      const reply = data.actions.find(action => action.id === item.actionId);
      const url = base + '/' + ref;
      return `<figure><a href="${safe(url)}" target="_blank" rel="noopener">
        <img src="${safe(url)}" alt="${name(item)}"></a>
        <button class="button outline" type="button" hidden>${label('Retry photo preview')}</button>
        <figcaption><strong>${name(item)}</strong> · ${dateMarkup(item.created_at,true)}
        ${reply?.message ? `<p class="long-text" data-user-content>${safe(reply.message)}</p>` : ''}</figcaption></figure>`;
    }).join('');
    for (const image of pictures.querySelectorAll('img')) {
      const retry = image.closest('figure').querySelector('button');
      const changed = () => { retry.hidden = !(image.complete && !image.naturalWidth); check(); };
      image.onload = image.onerror = changed;
      retry.onclick = () => { retry.hidden = true; image.src = image.src.split('?')[0] + '?retry=' + Date.now(); };
      changed();
    }
    check();
  }
  const selectors = [...root.querySelectorAll('select[data-view]')];
  selectors.forEach(select => select.onchange = () => {
    const [first, second] = selectors;
    const other = first.value === second.value ? selected[0] : second.value;
    selected = [first.value,other].filter(Boolean);
    second.innerHTML = `<option value="">${label('One photo only')}</option>` + options(1);
    if (form) form.elements.sign.value = '';
    show();
  });
  show();
  if (!form) return;
  form.onchange = check;
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled || !await confirmAction(tr('Record this photo review?'),
        tr('This saves one final staff review for this case. You can request another photo before saving.'), tr('Record photo review'))) return;
    const feedback = form.querySelector('[role="status"]');
    saving = true;
    check();
    for (const field of [...selectors,form.elements.sign]) field.disabled = true;
    try {
      const result = await api(base + '/fieldlens', { method:'POST', body:{ sign:form.elements.sign.value, views:selected } });
      data.fieldlens.review = { ...result.review, reviewer:profile.full_name };
      if (root.isConnected) mountReview(root, data, profile, onComparison);
    } catch (error) {
      saving = false;
      for (const field of [...selectors,form.elements.sign]) field.disabled = false;
      notice(feedback,error.message,'error');
      check();
    }
  };
}
