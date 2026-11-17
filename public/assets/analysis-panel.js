import { api, busy, confirmAction, dateText, escapeHtml, notice } from './ui.js';
import { qualityLabels } from './plant-frame.js';
import { tr } from './i18n.js';
import { newKey } from './ids.js';
import { flushPhotos, pendingPhotos, queuePhoto, removeQueuedPhotos, requestPhoto } from './photo-request.js';

export const analysisLabels = {
  queued: 'Waiting for analysis', running: 'Analyzing photo…', failed: 'Analysis could not finish',
  cancelled: 'Analysis cancelled', complete: 'Analysis complete', abstained: 'Unable to determine',
  image_quality: 'The photo did not pass the quality checks.', low_confidence: 'The model could not distinguish a match.',
  validation_gate: 'This research model has not passed validation for suggestions.',
  unreadable: 'The image could not be decoded.',
  agree: 'Agree', correct: 'Correct', reject: 'Reject', inconclusive: 'Inconclusive',
  leaf_blight_pattern: 'Leaf blight pattern', brown_spot_pattern: 'Brown spot pattern', leaf_smut_pattern: 'Leaf smut pattern',
};
const t = label => escapeHtml(tr(label));
const labelFor = key => t(analysisLabels[key] || 'Unavailable');

export async function fillAnalysisPanel(root, base, profile, photos, crop, refresh) {
  if (!root) return;
  let snapshot;
  async function draw() {
    const current = await api(base + '/analysis');
    const pending = profile.role === 'farmer' ? await pendingPhotos(profile.id, base).catch(() => []) : [];
    if (!root.isConnected) return;
    snapshot = current;
    const available = profile.role === 'farmer' && current.available && photos.length;
    root.innerHTML = `<p class="hint">${t('Check photo analysis in this report. Only a Technician can verify findings.')}</p>
      ${profile.role === 'farmer' && !current.available ? `<p class="notice">${t(crop.trim().toLowerCase() === 'rice'
        ? 'Photo analysis is temporarily unavailable.' : 'Photo analysis currently supports rice leaves only.')}</p>` : ''}
      ${pending.length ? `<p>${t(pending.every(row => row.failed) ? 'Open the submitted report to review and retry photo analysis.'
        : 'Photo analysis request saved for retry on this device.')}</p>
        <button type="button" class="button quiet" data-remove-local>${t('Remove analysis request')}</button>` : ''}
      ${available ? `<p>${t('Research pilot for rice leaves')}: <strong>${escapeHtml(current.model.version)}</strong></p>
        ${current.model.suggestions_available ? '' : `<p class="notice warning">${t('This research model has not passed validation for suggestions.')}</p>`}
        <form data-analysis-request class="field-form"><div class="field"><label for="analysis-photo">${t('Select report photo')}</label>
        <select id="analysis-photo" name="image_id">${photos.map(([id, label]) =>
          `<option value="${escapeHtml(id)}">${escapeHtml(label)}</option>`).join('')}</select></div>
        <button class="button outline">${t('Request photo analysis')}</button></form>` : ''}
      ${current.jobs.map(job => `<div class="field-research-entry">
        <h3 data-user-content>${escapeHtml(photos.find(([id]) => id === job.image_id)?.[1] || tr('Report photo'))}</h3>
        <p><strong>${job.outcome?.state === 'abstained' ? labelFor('abstained') : labelFor(job.state)}</strong>
          · ${escapeHtml(job.model_version)} · ${dateText(job.finished_at || job.created_at,true)}</p>
        ${job.outcome?.reason ? '<p>' + labelFor(job.outcome.reason) + '</p>' : ''}
        ${(job.outcome?.quality || []).map(key => `<p>${t(qualityLabels[key] || 'Photo quality warning')}</p>`).join('')}
        ${(job.outcome?.suggestions || []).map(row => `<p>${labelFor(row.label)} · ${Math.round(row.confidence*100)}% ${t('model confidence')}</p>`).join('')}
        ${job.reviews.map(row => `<p>${labelFor(row.decision)} · ${dateText(row.created_at,true)}
          ${row.note ? '<span data-user-content>' + escapeHtml(row.note) + '</span>' : ''}</p>`).join('')}
        ${profile.role === 'farmer' && (['queued','running'].includes(job.state) || current.available && ['failed','cancelled'].includes(job.state))
          ? `<button type="button" class="button quiet" data-job="${escapeHtml(job.id)}" data-job-action="${['queued','running'].includes(job.state) ? 'cancel' : 'retry'}">
          ${t(['queued','running'].includes(job.state) ? 'Cancel analysis' : 'Retry analysis')}</button>` : ''}
        ${profile.role === 'technician' && job.outcome ? `<form class="field-form" data-analysis-review="${escapeHtml(job.id)}">
          <div class="field"><label for="decision-${escapeHtml(job.id)}">${t('Technician review')}</label>
          <select id="decision-${escapeHtml(job.id)}" name="decision">
          ${(job.outcome.state === 'suggestions' ? ['agree','correct','reject','inconclusive'] : ['inconclusive','reject','correct'])
            .map(key => `<option value="${key}">${labelFor(key)}</option>`).join('')}</select></div>
          <div class="field"><label for="note-${escapeHtml(job.id)}">${t('Review note')}</label>
          <textarea id="note-${escapeHtml(job.id)}" name="note" maxlength="500" rows="2"></textarea></div>
          <button class="button outline">${t('Save review')}</button></form>` : ''}
        </div>`).join('')}
      ${current.jobs.some(job => ['queued','running'].includes(job.state)) ? `<button class="button outline" data-analysis-refresh>${t('Refresh analysis')}</button>` : ''}
      <p class="notice" role="status" hidden></p>`;
    const message = root.querySelector('[role=status]');
    async function action(button, operation) {
      busy(button, true, tr('Saving…'));
      try { await operation(); }
      catch (error) { if (message.isConnected) notice(message,error.message,'error'); }
      finally { busy(button, false); }
    }
    root.querySelector('form[data-analysis-request]')?.addEventListener('submit', async event => {
      event.preventDefault();
      const form = event.currentTarget, image_id = form.elements.image_id.value;
      if (!await confirmAction(tr('Optional photo research consent'), tr('Allow analysis of this photo for this report. Training requires separate consent.'))) return;
      await action(form.querySelector('button'), async () => {
        const id = newKey();
        try { await requestPhoto(base, image_id, id, current.model.version); }
        catch (error) {
          if (error.status && error.status !== 429 && error.status < 500) throw error;
          await queuePhoto(profile.id, base, image_id, id, current.model.version);
        }
        await refresh();
      });
    });
    root.querySelector('[data-remove-local]')?.addEventListener('click', event => {
      void action(event.currentTarget, async () => { await removeQueuedPhotos(profile.id, base); await draw(); });
    });
    root.querySelectorAll('[data-job-action]').forEach(button => button.addEventListener('click', () => {
      void action(button, async () => {
        await api(base + '/analysis/' + encodeURIComponent(button.dataset.job), { method:'PATCH', body:{ action:button.dataset.jobAction } });
        await draw();
      });
    }));
    root.querySelector('[data-analysis-refresh]')?.addEventListener('click', event => {
      void action(event.currentTarget, async () => { await flushPhotos(profile.id).catch(() => undefined); await draw(); });
    });
    root.querySelectorAll('form[data-analysis-review]').forEach(form => form.addEventListener('submit', event => {
      event.preventDefault();
      void action(form.querySelector('button'), async () => {
        await api(base + '/analysis/' + encodeURIComponent(form.dataset.analysisReview) + '/review',{
          method:'POST', body: Object.fromEntries(new FormData(form)),
        });
        await draw();
      });
    }));
  }
  try { await draw(); }
  catch { if (root.isConnected && !snapshot) {
    root.innerHTML = `<p class="notice" role="status">${t('Analysis is currently unavailable.')}</p>`;
  } }
}

export async function fillAnalysisSettings(root) {
  if (!root) return;
  try {
    const value = await api('/api/field-tools/analysis');
    if (!root.isConnected) return;
    root.innerHTML = `<h2>${t('Rice leaf research model')}</h2><p>${escapeHtml(value.model.version)}</p>
      <p>${t('This research model has not passed validation for suggestions.')}</p>
      ${value.setting ? `<p>${t(value.setting.enabled ? 'Enabled' : 'Paused')}</p>` : `<p>${t('Model registration required')}</p>`}
      ${value.configured && value.setting ? `<form class="field-form"><div class="field"><label for="rollout">${t('Research rollout (%)')}</label>
        <input id="rollout" name="rollout" type="number" min="1" max="100" value="${value.setting.rollout || 10}" required></div>
        <button class="button outline" name="mode" value="enable">${t('Set research rollout')}</button>
        ${value.setting.enabled ? `<button class="button quiet" name="mode" value="pause" formnovalidate>${t('Pause analysis')}</button>` : ''}
        </form>` : ''}
      <p class="notice" role="status" hidden></p>`;
    root.querySelector('form')?.addEventListener('submit', async event => {
      event.preventDefault();
      const button = event.submitter;
      const enabled = button?.value !== 'pause', message = root.querySelector('[role=status]');
      const rollout = enabled ? Number(event.currentTarget.elements.rollout.value) : 0;
      if (!await confirmAction(tr('Confirm module setting'),tr(enabled ? 'Set research rollout' : 'Pause analysis'))) return;
      busy(button,true,tr('Saving…'));
      try {
        await api('/api/field-tools/analysis', { method:'PATCH',body:{ enabled,rollout,confirmed:true } });
        await fillAnalysisSettings(root);
      } catch (error) { notice(message,error.message,'error'); }
      finally { busy(button,false); }
    });
  } catch { if (root.isConnected) root.textContent = tr('Analysis is currently unavailable.'); }
}
