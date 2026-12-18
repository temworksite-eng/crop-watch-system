import { studyPrompt } from './fieldlens-study.js';
import { mountDraftStudy } from './fieldlens-study-web.js';
import { referenceOnline } from './guide-search.js';
import { getLanguage, tr } from './i18n.js';
import { resources } from './resource-catalog.js';
import { escapeHtml as safe } from './ui.js';
import { guideSlug, reportedAnswer, suggestQuestion, withAnswer, photoEdge, photoHint } from './fieldlens.js';

// All text and links are from the bundled catalog. Keep reports and drafts on the page.
export function fieldGuide(slug) {
  const resource = resources.find(item => item.slug === slug);
  if (!resource) return '';
  const label = text => safe(tr(text));
  return `<details class="report-photo-guidance" data-article="${safe(slug)}">
    <summary>${label('FieldLens · Field guide')}</summary>
    <h3>${label(resource.title)}</h3>
    ${resource.sections.map(([title,text]) => `<h4>${label(title)}</h4><p>${label(text)}</p>`).join('')}
    <p><a class="text-link" href="/knowledge/${safe(slug)}" target="_blank" rel="noopener noreferrer">${label('Read resource')}</a></p>
    <h4>${label('References')}</h4>
    ${resource.sources.map(([title,url]) => !referenceOnline(url)
      ? `<p>${label(title)} · ${label('Link unavailable')}</p>` : `<p><a class="text-link" href="${safe(url)}" target="_blank" rel="noopener noreferrer">${label(title)}</a></p>`).join('')}
  </details>`;
}

export function mountFieldLens(form,studyKey=null) {
  const note = form.elements.description;
  const box = form.querySelector('[data-fieldlens]');
  const prompt = box.querySelector('strong');
  const answer = box.querySelector('input');
  const add = box.querySelector('button');
  const error = box.querySelector('[role=alert]');
  const guide = form.querySelector('[data-lens-guide]');
  let question;
  function refreshGuide() {
    const slug = guideSlug(form.elements.crop.value, question || reportedAnswer(note.value)?.question);
    if (guide.firstElementChild?.dataset.article !== slug) guide.innerHTML = fieldGuide(slug);
  }
  form.elements.crop.addEventListener('input', refreshGuide);
  function refresh() {
    const next = study ? studyPrompt(study.get(),note.value,getLanguage()) : suggestQuestion(note.value, getLanguage());
    if (next !== question) answer.value = '';
    question = next;
    refreshGuide();
    box.hidden = !question;
    prompt.textContent = question || '';
    checkLength();
  }
  function checkLength() {
    add.disabled = !withAnswer(note.value, question, answer.value);
    error.hidden = !answer.value.trim() || !add.disabled;
  }
  note.addEventListener('input', refresh);
  answer.addEventListener('input', event => {
    // This scratch answer is not a draft field until the farmer adds it.
    event.stopPropagation();
    checkLength();
  });
  answer.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      if (!add.disabled) add.click();
    }
  });
  add.onclick = () => {
    const next = withAnswer(note.value, question, answer.value);
    if (!next) return;
    note.value = next;
    note.dispatchEvent(new Event('input', { bubbles: true }));
    note.focus();
    note.setSelectionRange(next.length, next.length);
  };
  const study=studyKey ? mountDraftStudy(form,studyKey,refresh) : null;
  window.addEventListener('cropwatch:language', refresh);
  refresh();
  return () => {
    study?.dispose();
    form.elements.crop.removeEventListener('input', refreshGuide);
    window.removeEventListener('cropwatch:language', refresh);
  };
}

export function checkPhoto(image,raw=false) {
  try {
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    const ratio = Math.min(1, photoEdge / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const message = photoHint(ctx.getImageData(0, 0, canvas.width, canvas.height));
    return raw ? message : message && tr(message);
  } catch {
    // Unsupported or unreadable previews never prevent a normal upload.
    return '';
  }
}
