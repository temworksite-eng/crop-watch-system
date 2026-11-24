import { api, busy, confirmAction, escapeHtml, notice } from './ui.js';
import { newKey } from './ids.js';
import { areaFields,bindArea } from './bulletins.js';
import { loadCaraga } from './location-data.js';
import { tr } from './i18n.js';

export function mountAdvisory(root) {
  const t = text => escapeHtml(tr(text));
  root.innerHTML = `<h2>${t('MAO advisory')}</h2><p>${t('Publish an official notice for a role and reporting area.')}</p>
    <form class="field-form">
      <div class="field"><label for="advisory-title">${t('Advisory title')}</label><input id="advisory-title" name="title" minlength="3" maxlength="100" required></div>
      <div class="field"><label for="advisory-message">${t('Advisory message')}</label>
      <textarea id="advisory-message" name="message" minlength="10" maxlength="1200" rows="4" required></textarea></div>
      <label>Audience<select name="audience"><option value="all">All roles</option><option value="farmer">Farmers</option><option value="technician">Technicians</option><option value="administrator">Administrators</option></select></label>
      ${areaFields}<label>Priority<select name="priority"><option>normal</option><option>important</option><option>urgent</option></select></label>
      <label>Official supporting document or image (optional)<input type="url" name="reference" maxlength="500" placeholder="https://www.da.gov.ph/"></label><label>Expires on (optional)<input type="date" name="expires"></label>
      <button disabled class="button primary">${t('Publish advisory')}</button>
    </form><p class="notice" role="status" hidden></p>`;
  const form = root.querySelector('form'), feedback = root.querySelector('[role=status]');
  let id, readArea;
  async function loadAreas() {
    try { readArea = bindArea(form,await loadCaraga()); form.querySelector('button').disabled=false; }
    catch { notice(feedback,'The location directory could not load.','error'); const retry=document.createElement('button');
      retry.textContent='Retry'; retry.onclick=()=>{retry.remove();loadAreas();}; feedback.append(retry); }
  }
  loadAreas();
  form.addEventListener('submit',async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form)), button = form.querySelector('button');
    const {city,village}=readArea(); data.area=village || city || '';
    if (!await confirmAction(tr('Publish this advisory?'),tr('Matching active accounts will receive this notice.'))) return;
    busy(button,true,tr('Publishing…'));
    try {
      id ||= newKey();
      await api('/api/field-tools/advisories',{ method:'POST',body:{ ...data,id,confirmed:true } });
      id=null; form.reset(); form.querySelector('[data-city]').dispatchEvent(new Event('change')); notice(feedback,tr('MAO advisory published.'));
    } catch (error) { notice(feedback,error.message,'error'); } finally { busy(button,false); }
  });
}
