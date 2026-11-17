import { api, confirmAction, escapeHtml, notice } from './ui.js';
import { reportVault } from './report-vault.js';
import { newKey } from './ids.js';
import { tr } from './i18n.js';

const queueKey = 'photo-requests';
const localQueues = new Map();
const makeSerial = (owner, work) => {
  if (navigator.locks) return navigator.locks.request('cropwatch-photo-requests:' + owner, work);
  const previous = localQueues.get(owner) || Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  localQueues.set(owner, next);
  return next.finally(() => { if (localQueues.get(owner) === next) localQueues.delete(owner); });
};

export function requestPhoto(base, imageId, requestId, version) {
  return api(base + '/analysis/requests', { method: 'POST', redirectOnAuth: false, signal: AbortSignal.timeout(15_000),
    body: { image_id: imageId, request_id: requestId, model_version: version, consent: true } });
}

export async function queuePhoto(owner, base, imageId, requestId, version) {
  return makeSerial(owner, async () => {
    const vault = await reportVault(owner);
    const intents = ((await vault.get(queueKey))?.intents || []).filter(row => row.requestId !== requestId);
    if (intents.length >= 12) throw new Error('Finish or cancel pending analysis requests first.');
    await vault.put(queueKey, { intents: [...intents, { base, imageId, requestId, version, created: Date.now() }] });
  });
}

export async function pendingPhotos(owner, base) {
  const vault = await reportVault(owner);
  const { intents = [] } = (await vault.get(queueKey)) || {};
  return intents.filter(row => row.base === base);
}

export async function removeQueuedPhotos(owner, base, imageId) {
  return makeSerial(owner, async () => {
    const vault = await reportVault(owner);
    const existing = (await vault.get(queueKey))?.intents || [];
    await vault.put(queueKey, { intents: existing.filter(row => row.base !== base || (imageId && row.imageId !== imageId)) });
  });
}

export function flushPhotos(owner) {
  return makeSerial(owner, async () => {
    if (!navigator.onLine) return;
    const vault = await reportVault(owner);
    const items = (await vault.get(queueKey))?.intents || [];
    const kept = [];
    for (const item of items) {
      if (item.failed || Date.now() - item.created > 14 * 24 * 60 * 60 * 1000) { if (item.failed) kept.push(item); continue; }
      try { await requestPhoto(item.base, item.imageId, item.requestId, item.version); }
      catch (error) { kept.push([400,403,404,409,422].includes(error.status) ? { ...item, failed: true } : item); }
    }
    if (items.length) await vault.put(queueKey, { intents: kept });
  });
}

export function mountReportPhotoSuggestions(root, change) {
  let offer, failed = false, loading = true, current = {};
  const selector = root.querySelector('select'), choose = root.querySelector('[data-consent]');
  const remove = root.querySelector('[data-remove-consent]'), feedback = root.querySelector('[role=status]');
  const commands = root.querySelector('[data-commands]');
  const supported = () => current.crop?.trim().toLowerCase() === 'rice';
  const photos = () => (current.media || []).filter(item => item.content_type.startsWith('image/'));
  function draw() {
    const selected = current.analysis?.fileId || selector.value;
    selector.replaceChildren(new Option(tr('Select report photo'), ''), ...photos().map(item => {
      const option = new Option(item.original_name,item.localId);
      option.dataset.userContent = '';
      return option;
    }));
    selector.value = selected;
    selector.disabled = Boolean(current.analysis);
    choose.hidden = Boolean(current.analysis);
    choose.disabled = !selector.value;
    remove.hidden = !current.analysis;
    commands.hidden = !supported() || (!current.analysis && (!offer?.available || !photos().length));
    const text = !supported() ? 'Photo analysis currently supports rice leaves only.'
      : current.analysis ? 'Analysis starts after the report reaches CropWatch.'
      : !navigator.onLine ? 'Connect to check photo analysis availability.'
      : loading ? 'Checking photo analysis availability…'
      : failed || !offer?.available ? 'Photo analysis is temporarily unavailable.'
      : !photos().length ? 'Take or add a photo above to prepare analysis.'
      : offer.model?.suggestions_available ? 'Analysis starts after the report reaches CropWatch.'
      : 'This research model has not passed validation for suggestions.';
    notice(feedback, tr(text));
  }
  async function check() {
    loading = true; draw();
    try { offer = await api('/api/photo-suggestions', { redirectOnAuth: false, signal: AbortSignal.timeout(10_000) }); failed = false; }
    catch { failed = true; offer = undefined; }
    finally { loading = false; if (root.isConnected) draw(); }
  }
  selector.addEventListener('change', () => { choose.disabled = !selector.value; });
  choose.addEventListener('click', async () => {
    const fileId = selector.value;
    if (!supported() || !offer?.model || !photos().some(row => row.localId === fileId)) return;
    if (!await confirmAction(tr('Optional photo research consent'),
      tr('Allow analysis of this photo for this report. Training requires separate consent.'))) return;
    if (supported() && photos().some(row => row.localId === fileId)) {
      await change({ fileId, modelVersion: offer.model.version, requestId: newKey() });
    }
  });
  remove.addEventListener('click', () => { void change(undefined); });
  addEventListener('online', check);
  void check();
  return {
    update(value) { current = value; draw(); },
    dispose() { removeEventListener('online', check); },
  };
}

export const photoRequestMarkup = () => `<section class="report-photo-guidance" data-photo-request>
  <h3>AI Photo Suggestions</h3><p>Any possible match is unverified until a Technician reviews the report.</p>
  <p class="notice" role="status" hidden></p>
  <div data-commands hidden><div class="field"><label for="prepared-photo">Select report photo</label>
  <select id="prepared-photo"></select></div><div class="button-row">
  <button type="button" class="button outline" data-consent>Review photo consent</button>
  <button type="button" class="button quiet" data-remove-consent hidden>Remove analysis request</button></div></div>
</section>`;
