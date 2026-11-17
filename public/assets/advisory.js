import { api, busy, confirmAction, escapeHtml, notice } from './ui.js';
import { newKey } from './ids.js';
import { tr } from './i18n.js';

export function mountAdvisory(root) {
  const t = text => escapeHtml(tr(text));
  root.innerHTML = `<h2>${t('MAO advisory')}</h2><p>${t('Write a public advisory for all active CropWatch accounts.')}</p>
    <form class="field-form">
      <div class="field"><label for="advisory-title">${t('Advisory title')}</label><input id="advisory-title" name="title" minlength="3" maxlength="100" required></div>
      <div class="field"><label for="advisory-message">${t('Advisory message')}</label>
      <textarea id="advisory-message" name="message" minlength="10" maxlength="1200" rows="4" required></textarea></div>
      <button class="button primary">${t('Publish advisory')}</button>
    </form><p class="notice" role="status" hidden></p>`;
  const form = root.querySelector('form'), feedback = root.querySelector('[role=status]');
  let id;
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form)), button = form.querySelector('button');
    if (!await confirmAction(tr('Publish this advisory?'),tr('All active accounts will receive it in the Activity Inbox.'))) return;
    busy(button,true,tr('Publishing…'));
    try {
      id ||= newKey();
      await api('/api/field-tools/advisories',{ method:'POST',body:{ ...data,id,confirmed:true } });
      id=null; form.reset(); notice(feedback,tr('MAO advisory published.'));
    } catch (error) { notice(feedback,error.message,'error'); } finally { busy(button,false); }
  });
}
