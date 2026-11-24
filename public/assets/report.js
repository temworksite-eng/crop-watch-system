import { api, busy, confirmAction, escapeHtml, fieldErrors, icon, loading, notice } from './ui.js';
import { loadCaraga, barangayNamePattern, normalizePlace } from './location-data.js';
import { bindLocationPicker, locationFields } from './location-picker.js';
import { mountCameraGuide } from './camera-guide.js';
import { mediaPickerMarkup, mountMediaPicker, mediaProblem } from './media-picker.js';
import { resourceCrops } from './resource-catalog.js';
import { newKey } from './ids.js';
import { mountDictation } from './dictation.js';
import { reportVault } from './report-vault.js';
import { flushPhotos, mountReportPhotoSuggestions, photoRequestMarkup, queuePhoto, requestPhoto } from './photo-request.js';

const types = ['image/jpeg', 'image/png', 'image/webp'];
const fields = {
  crop: 'Crop', observed_on: 'Date observed', suspected_type: 'Suspected category',
  suspected_issue: 'Describe the other suspected issue', symptoms: 'Symptoms', description: 'Description', location_notes: 'Location notes',
};
const firstStep = ['province_search', 'municipality_search', 'barangay_name', 'crop', 'observed_on', 'location_notes'];
const draftLifetime = 14 * 24 * 60 * 60 * 1000;
const cropExamples = {
  rice: { 'Possible pest': ['Stem borer', 'Brown planthopper'], 'Possible disease': ['Rice blast', 'Bacterial leaf blight', 'Brown spot'] },
  corn: { 'Possible pest': ['Fall armyworm'] },
  banana: { 'Possible disease': ['Fusarium wilt', 'Banana bunchy top'] },
  coconut: { 'Possible pest': ['Coconut leaf beetle'] },
  cacao: { 'Possible pest': ['Cacao pod borer'], 'Possible disease': ['Black pod rot', 'Stem canker'] },
  sweetpotato: { 'Possible pest': ['Sweetpotato weevil'] },
  tomato: { 'Possible pest': ['Whiteflies', 'Tomato fruitworm'], 'Possible disease': ['Bacterial wilt', 'Leaf curl'] },
};

function issueExamples(crop, category) {
  const name = normalizePlace(crop);
  const aliases = { maize: 'corn', 'sweet potato': 'sweetpotato', kamote: 'sweetpotato', palay: 'rice' };
  return cropExamples[aliases[name] || name]?.[category] || [];
}

function loadDraft(storage, key) {
  try {
    const draft = JSON.parse(storage.getItem(key));
    if (draft?.savedAt && Date.now() - draft.savedAt > draftLifetime) {
      storage.removeItem(key);
      return null;
    }
    return draft?.id && draft.values && typeof draft.values === 'object' ? draft : null;
  } catch { return null; }
}

function removeDraft(storage, key) {
  try { storage.removeItem(key); } catch { /* Storage can be blocked. */ }
}

function inputField(name, options = '') {
  return `<div class="field"><label for="${name}">${fields[name]}</label><input id="${name}" name="${name}" ${options}>
    <p class="field-error" data-error="${name}" id="${name}-error" hidden></p></div>`;
}

function textArea(name, options = '') {
  return `<div class="field"><label for="${name}">${fields[name]}</label><textarea id="${name}" name="${name}" ${options}></textarea>
    <p class="field-error" data-error="${name}" id="${name}-error" hidden></p></div>`;
}

function photoError(files) { return mediaProblem(files); }

function validation(values, files, today, step) {
  const errors = {};
  if (step !== 1) {
    if (!values.barangay_id) {
      if (!values.province_code) errors.province_search = 'Choose a Caraga province or the City of Butuan.';
      if (!values.municipality_code) errors.municipality_search = 'Choose a city or municipality.';
      if (!barangayNamePattern.test(values.barangay_name) || !normalizePlace(values.barangay_name)) {
        errors.barangay_name = 'Enter a barangay name using 2 to 120 characters.';
      }
    }
    if (values.crop.trim().length < 2) errors.crop = 'Enter a crop name.';
    if (!values.observed_on || values.observed_on < '1900-01-01' || values.observed_on > today) errors.observed_on = 'Choose a date on or before today.';
  }
  if (step !== 0) {
    if (!values.suspected_type) errors.suspected_type = 'Choose a category or select Not sure.';
    if ((values.suspected_type === 'Others' || values.suspected_choice === 'other') && values.suspected_issue.length < 2) errors.suspected_issue = 'Describe the other issue, or choose Unknown / Not Sure.';
    if (values.description.trim().length < 10) errors.description = 'Describe what you observed in at least 10 characters.';
    const issue = photoError(files);
    if (issue) errors.media = issue;
  }
  return errors;
}

export async function renderReport(main, profile, { offline = false } = {}) {
  document.title = 'Report a suspected incident | CropWatch';
  main.innerHTML = loading('Getting the report form ready…');
  const key = 'cropwatch:draft:' + profile.id;
  let vault, draft;
  try {
    if (globalThis.indexedDB && globalThis.crypto?.subtle) {
      vault = await reportVault(profile.id);
      draft = await vault.get('report');
    }
  } catch {
    main.innerHTML = '<section class="panel"><h1>Saved draft could not be opened</h1><p>CropWatch kept the saved copy. Retry to open it.</p><button class="button primary" type="button">Retry</button></section>';
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile, { offline }), { once: true });
    return;
  }
  const legacy = !draft && (loadDraft(sessionStorage, key) || loadDraft(localStorage, key));
  if (legacy) draft = { ...legacy };
  let savedToDevice = Boolean(draft), saving = Promise.resolve(true);
  function save() {
    if (!savedToDevice && !draft.attempted && !draft.queued && !draft.analysis) return Promise.resolve(true);
    const current = { ...draft };
    saving = saving.then(async () => {
      if (!vault) return false;
      try {
        await vault.put('report', current);
        removeDraft(localStorage, key);
        removeDraft(sessionStorage, key);
        return true;
      } catch { return false; }
    });
    return saving;
  }
  if (legacy) await save();

  async function receipt(report) {
    const selection = draft.analysis;
    const attachment = draft.media?.find(file => file.localId === selection?.fileId)?.id;
    const intent = draft.photoIntent || (selection && attachment ? { ...selection, imageId: attachment } : undefined);
    draft = { id: draft.id, values: {}, receipt: report, attempted: true, photoIntent: intent };
    await save();
    main.innerHTML = `<section class="panel receipt">
      <span class="panel-icon">${icon('check')}</span><p class="eyebrow">Submission confirmed</p>
      <h1 tabindex="-1">Your report was received</h1><p>Keep the reference number to follow this suspected incident in My Reports.</p>
      <div class="reference-slip"><span>Reference number</span><strong>${escapeHtml(report.reference_number)}</strong></div>
      <p class="notice" data-photo-feedback role="status" hidden></p>
      <div class="button-row"><a class="button primary" href="/incidents/${encodeURIComponent(report.id)}">View report ${icon('arrow')}</a>
        <a class="button outline" href="/farmer/reports">My Reports</a>
        <button type="button" class="button quiet" id="another-report">Report another incident</button></div></section>`;
    main.querySelector('h1').focus();
    const another = main.querySelector('#another-report');
    another.disabled = Boolean(intent);
    another.addEventListener('click', async () => {
      await saving;
      await vault?.remove('report');
      removeDraft(localStorage, key);
      removeDraft(sessionStorage, key);
      await renderReport(main, profile);
    });
    if (intent) {
      const feedback = main.querySelector('[data-photo-feedback]');
      const base = '/api/incidents/' + encodeURIComponent(report.id);
      try {
        if (vault) {
          await queuePhoto(profile.id, base, intent.imageId, intent.requestId, intent.modelVersion);
          notice(feedback, 'Photo analysis request saved for retry on this device.');
          void flushPhotos(profile.id).catch(() => undefined);
        } else {
          await requestPhoto(base, intent.imageId, intent.requestId, intent.modelVersion);
          notice(feedback, 'Waiting for analysis');
        }
        draft.photoIntent = undefined;
        await save();
      } catch { notice(feedback, 'Open the submitted report to review and retry photo analysis.', 'warning'); }
      finally { another.disabled = false; }
    }
    dispatchEvent(new Event('cropwatch:notifications-read'));
  }

  let draftMessage = '';
  if (draft?.receipt) return receipt(draft.receipt);
  if (draft?.attempted && !offline && navigator.onLine) {
    try {
      const sent = await api('/api/submissions/' + encodeURIComponent(draft.id));
      if (draft.sentPayload) {
        const replay = await api('/api/incidents', { method: 'POST', body: draft.sentPayload });
        return receipt(replay.report);
      }
      if (legacy) return receipt(sent.report);
    }
    catch (error) {
      draftMessage = error.status !== 404
        ? 'The last attempt could not be checked. Keep the same details and retry, or open My Reports.'
        : 'Your previous submission has no receipt yet. Retry with this saved draft.';
    }
  } else if (draft) draftMessage = draft.queued ? 'This report will wait until CropWatch reconnects.' : 'Your encrypted draft is ready.';

  let catalog;
  let legacyArea;
  try {
    const [result, geography] = await Promise.all([
      offline || !navigator.onLine ? null : api('/api/barangays').catch(error => {
        if (!error.status || error.status === 503) return null;
        throw error;
      }), loadCaraga(),
    ]);
    catalog = geography;
    draft ??= { id: result?.submissionKey || newKey(), values: {} };
    legacyArea = result?.barangays.find((area) => String(area.id) === draft.values.barangay_id && !draft.values.municipality_code);
  } catch (error) {
    main.innerHTML = `<section class="panel padded"><h1>Report form unavailable</h1><p class="notice error">${escapeHtml(error.message)}</p>
      <button class="button primary" type="button">Retry loading the form</button></section>`;
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile));
    return;
  }

  main.innerHTML = `<div class="work-heading"><div><a class="back-link" href="/farmer">← Dashboard</a>
      <p class="eyebrow">Farmer reporting</p><h1>Report a suspected incident</h1><p>Tell the agriculture office what you observed.</p></div></div>
    <div class="form-layout"><section class="panel form-panel">
      <ol class="report-steps" aria-label="Form progress"><li>1 · Crop &amp; area</li><li>2 · Observations</li><li>3 · Review</li></ol>
      <div id="report-message" class="notice" role="status" hidden></div>
      <button class="button quiet" id="unqueue-report" type="button" hidden>Cancel queued report</button>
      <form id="report-form" enctype="multipart/form-data" novalidate>
        <input type="hidden" name="submission_key" value="${escapeHtml(draft.id)}">
        <fieldset class="report-step"><legend tabindex="-1">Crop and location</legend>
          <div class="two-fields">
            ${inputField('crop', 'maxlength="80" list="crop-examples" required placeholder="e.g. Rice or eggplant"')}
            ${inputField('observed_on', 'type="date" min="1900-01-01" required')}
          </div>
          <datalist id="crop-examples">${resourceCrops.map((crop) => '<option value="' + escapeHtml(crop) + '"></option>').join('')}</datalist>
          ${locationFields(legacyArea)}
          ${inputField('location_notes', 'maxlength="300" placeholder="Optional landmark or general area"')}
          <p class="hint">Keep location notes approximate. CropWatch does not need your farm’s exact coordinates.</p>
        </fieldset>
        <fieldset class="report-step" hidden><legend tabindex="-1">Symptoms and evidence</legend>
          <div class="two-fields">
            <div class="field"><label for="suspected_type">What do you suspect?</label>
              <select id="suspected_type" name="suspected_type" required><option value="">Select a category</option>
              ${['Possible pest','Possible disease','Not sure','Others'].map(value => `<option value="${value}">${value === 'Not sure' ? 'Unknown / Not Sure' : value}</option>`).join('')}</select>
              <p class="field-error" data-error="suspected_type" id="suspected_type-error" hidden></p></div>
            <div class="field"><label for="suspected_choice">Suspected issue <span class="hint">(optional)</span></label>
              <select id="suspected_choice" name="suspected_choice"></select>
              <p class="hint">Choose an example only if you suspect it.</p></div>
          </div>
          <div id="other-suspected-issue" hidden>${inputField('suspected_issue', 'maxlength="120" placeholder="Describe the other issue"')}</div>
          ${inputField('symptoms', 'maxlength="500" placeholder="Optional, e.g. spots or wilting"')}
          ${textArea('description', 'maxlength="2000" minlength="10" required placeholder="What changed, when did you notice it, and how much of the crop was affected?"')}<div data-dictation class="hint"></div>
          <details class="report-photo-guidance"><summary>Crop photography guide</summary>
            <p>Take a clear whole-plant photo and a close-up of the affected area. Photograph the affected leaf surface or underside, stem, fruit or grain where the signs appear.</p>
            <p>Use indirect light, steady your camera, and add a clean size reference where safe. Include a wider view if nearby plants are affected.</p>
          </details>
          <button type="button" class="button outline" id="show-camera-guide">Open crop camera guide</button>
          ${mediaPickerMarkup('report-media')}
          ${photoRequestMarkup()}
        </fieldset>
        <fieldset class="report-step" hidden><legend tabindex="-1">Review your report</legend>
          <p class="muted">Check the information the agriculture office will receive.</p><div class="report-review" id="report-review"></div>
        </fieldset>
        <div class="form-footer">
          <button type="button" class="button outline" id="step-back" hidden>Back</button>
          <button type="submit" class="button primary" id="step-next">Continue</button>
          <button type="button" class="button quiet" id="save-draft">Save draft</button>
          <button type="button" class="button quiet" id="discard-draft" hidden>Discard draft</button>
        </div>
      </form>
    </section><aside class="panel report-aside"><span class="panel-icon">${icon('reports')}</span><h2>Before you send</h2>
      <ul><li>Describe symptoms as you saw them.</li><li>Choose Unknown / Not Sure if you don’t know the cause.</li>
      <li>Keep the reference number after submission.</li></ul>
      <p><a class="text-link" href="/knowledge">Browse reporting and crop guides</a></p>
    </aside></div>`;

  const form = main.querySelector('#report-form');
  mountDictation(form.querySelector('[data-dictation]'), form.elements.description);
  const feedback = main.querySelector('#report-message');
  const photo = mountReportPhotoSuggestions(main.querySelector('[data-photo-request]'), async value => {
    draft.analysis = value;
    if (!await save() && value) notice(feedback, 'Encrypted draft storage is unavailable in this browser.', 'warning');
    updatePhoto();
  });
  function updatePhoto() {
    if (draft.values.crop?.trim().toLowerCase() !== 'rice' || !draft.media?.some(item => item.localId === draft.analysis?.fileId)) {
      draft.analysis = undefined;
    }
    photo.update({ crop: draft.values.crop, media: draft.media, analysis: draft.analysis });
  }
  const mediaPicker = mountMediaPicker(main.querySelector('[data-picker]'), { scopeKey: draft.id, restored: draft.media || [],
    recover: Boolean(draft.attempted), versioned: true,
    onChange: items => { draft.media = items; updatePhoto(); return save(); } });
  if (!document.querySelector('link[href="/assets/camera-guide.css"]')) {
    document.head.insertAdjacentHTML('beforeend','<link rel="stylesheet" href="/assets/camera-guide.css">');
  }
  mountCameraGuide(form.querySelector('#show-camera-guide'), mediaPicker.add, mediaPicker.choose);
  const button = form.querySelector('#step-next');
  const discard = form.querySelector('#discard-draft');
  const unqueue = main.querySelector('#unqueue-report');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  const sections = [...form.querySelectorAll('.report-step')];
  const picker = bindLocationPicker(form, catalog, draft.values, legacyArea);
  const issueSelect = form.elements.suspected_choice;
  const otherIssue = form.querySelector('#other-suspected-issue');
  let step = 0;
  let submitting = false;
  form.elements.observed_on.max = today;
  form.elements.observed_on.value = today;
  for (const name of Object.keys(fields)) if (typeof draft.values[name] === 'string') form.elements[name].value = draft.values[name];
  function showOtherIssue() {
    const other = form.elements.suspected_type.value === 'Others' || issueSelect.value === 'other';
    otherIssue.hidden = !other;
    form.elements.suspected_issue.required = other;
    if (!other) form.elements.suspected_issue.value = '';
    issueSelect.closest('.field').hidden = form.elements.suspected_type.value === 'Others';
    form.elements.suspected_issue.disabled = otherIssue.hidden;
  }
  function refreshIssues(initial = false) {
    const options = issueExamples(form.elements.crop.value, form.elements.suspected_type.value);
    const savedIssue = draft.values.suspected_issue;
    let choice = initial ? draft.values.suspected_choice || (savedIssue && (options.includes(savedIssue) ? savedIssue : 'other')) : issueSelect.value;
    if (form.elements.suspected_type.value === 'Others') choice = 'other';
    issueSelect.replaceChildren(new Option('Unknown / Not Sure', ''),
      ...options.map((issue) => new Option(issue, issue)), new Option('Others', 'other'));
    issueSelect.value = choice === 'other' || options.includes(choice) ? choice : '';
    showOtherIssue();
  }
  refreshIssues(true);
  discard.hidden = !savedToDevice && !Object.keys(draft.values).length;
  if (draftMessage) notice(feedback, draftMessage, 'warning');

  function updateDraft() {
    const choice = issueSelect.value;
    draft.values = {
      ...Object.fromEntries(Object.keys(fields).map((name) => [name, form.elements[name].value])),
      ...picker.values(),
      suspected_choice: choice,
      suspected_issue: choice === 'other' ? form.elements.suspected_issue.value.trim() : choice,
    };
    updatePhoto();
    return save();
  }

  function revokePreviews() { mediaPicker.dispose(); photo.dispose(); removeEventListener('online', resumeQueued); }

  function showStep(next, focus = true) {
    step = next;
    sections.forEach((section, index) => { section.hidden = index !== next; });
    main.querySelectorAll('.report-steps li').forEach((item, index) => {
      if (next === index) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
    form.querySelector('#step-back').hidden = step === 0 || Boolean(draft.queued);
    unqueue.hidden = !draft.queued;
    sections.forEach(section => { section.disabled = Boolean(draft.queued); });
    button.textContent = step === 2 ? (navigator.onLine ? 'Submit report' : 'Queue report') : 'Continue';
    if (step === 2) {
      const facts = [['Location', picker.label()], ['Suspected issue', draft.values.suspected_issue || 'Unknown / Not Sure'],
        ...Object.entries(fields).filter(([key]) => key !== 'suspected_issue').map(([key, label]) => [label, draft.values[key]]),
        ['Attachments', mediaPicker.names.join(', ') || 'No attachments'],
        ...(draft.analysis ? [['AI Photo Suggestions', 'Analysis starts after the report reaches CropWatch.']] : [])];
      form.querySelector('#report-review').innerHTML = '<dl>' + facts.filter(([,value]) => value)
        .map(([label,value]) => '<div><dt>' + escapeHtml(label) + '</dt><dd' + (label === 'Suspected category' || value === 'Unknown / Not Sure' || value === 'No attachments' ? '' : ' data-user-content') + '>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>';
    }
    if (focus) sections[step].querySelector('legend').focus();
  }

  unqueue.addEventListener('click', async () => {
    if (submitting) return;
    draft.queued = false;
    if (!draft.attempted) draft.sentPayload = undefined;
    await save();
    showStep(step, false);
    notice(feedback, 'Draft saved on this device.');
  });

  form.addEventListener('input', () => { updateDraft(); discard.hidden = false; });
  form.addEventListener('locationchange', () => { updateDraft(); discard.hidden = false; });
  form.elements.crop.addEventListener('input', () => refreshIssues());
  form.addEventListener('change', event => { if (event.target.name === 'suspected_type') { issueSelect.value = ''; refreshIssues(); updateDraft(); } });
  issueSelect.addEventListener('change', () => { showOtherIssue(); updateDraft(); });
  form.querySelector('#step-back').addEventListener('click', () => { notice(feedback); showStep(step - 1); });
  form.querySelector('#save-draft').addEventListener('click', async () => {
    if (!savedToDevice && !await confirmAction('Save a draft on this device?', 'This browser can restore the encrypted draft and attachments for 14 days.', 'Save draft')) return;
    savedToDevice = true;
    const saved = await updateDraft();
    discard.hidden = false;
    notice(feedback, saved ? 'Draft saved on this device.' : 'This browser could not save the draft on this device.', saved ? '' : 'error');
  });
  discard.addEventListener('click', async () => {
    if (draft.attempted) {
      try {
        await api('/api/submissions/' + encodeURIComponent(draft.id));
        notice(feedback, 'A report with this reference already exists. Open My Reports to check the submitted record.', 'warning');
        return;
      }
      catch (error) {
        if (error.status !== 404) {
          notice(feedback, 'CropWatch could not check your previous submission. Keep the draft and check My Reports before discarding it.', 'warning');
          return;
        }
      }
    }
    if (!await confirmAction('Discard this draft?', 'This clears the unsent text and selected attachments from the form.', 'Discard draft')) return;
    removeDraft(localStorage, key);
    removeDraft(sessionStorage, key);
    try {
      if (draft.version) await api('/api/drafts/' + draft.id,{method:'PUT', body:{version:draft.version,snapshot:null}});
      await saving;
      await vault?.remove('report');
    } catch (error) { notice(feedback,error.message,'error'); return; }
    revokePreviews();
    renderReport(main, profile);
  });

  const fieldNames = [...Object.keys(fields), 'barangay_id', 'province_code', 'municipality_code', 'barangay_code', 'barangay_name'];
  async function syncRevision() {
    const snapshot = { fields: Object.fromEntries(fieldNames.filter(name => draft.values[name]).map(name => [name, draft.values[name]])),
      files: mediaPicker.staged.map(item => ({
        id: item.localId, name: item.original_name.slice(0,120), type:item.content_type, size:item.size_bytes,
        ...(item.id ? { stageId:item.id } : {}),
      })) };
    const { version } = await api('/api/drafts/' + draft.id, { method:'PUT',body:{version:draft.version || 0,snapshot} });
    draft.version = version;
    await save();
  }
  async function sendReport() {
    if (submitting || !navigator.onLine) return;
    submitting = true;
    busy(button, true, 'Submitting report…');
    notice(feedback, 'Sending the report. Keep this page open until the reference number appears.');
    const disabledSections = sections.map(section => section.disabled);
    sections.forEach(section => { section.disabled = true; });
    unqueue.disabled = true;
    try {
      const identity = (await api('/api/session',{redirectOnAuth:false})).profile;
      if (identity?.id !== profile.id || identity.role !== 'farmer') {
        const error = new Error('Sign in to the account that owns this saved draft.'); error.status = 403; throw error;
      }
      let data;
      if (draft.sentPayload) {
        try { data = await api('/api/incidents', { method:'POST', body:draft.sentPayload }); }
        catch (error) { if (error.status !== 404) throw error; }
      }
      if (!data) {
        await syncRevision();
        const mediaIds = await mediaPicker.upload();
        await syncRevision();
        const body = Object.fromEntries(fieldNames.map(name => [name, draft.values[name] || '']));
        Object.assign(body, { submission_key:draft.id, draft_version:draft.version, media_ids:mediaIds });
        draft.attempted = true;
        draft.sentPayload = body;
        await save();
        data = await api('/api/incidents', { method: 'POST', body });
      }
      revokePreviews();
      await receipt(data.report);
    } catch (error) {
      if ((!error.status || error.status === 503) && draft.sentPayload && navigator.onLine) {
        try {
          await api('/api/submissions/' + encodeURIComponent(draft.id));
          const result = await api('/api/incidents', { method:'POST', body:draft.sentPayload });
          revokePreviews();
          return receipt(result.report);
        } catch { /* Keep the submission key and inputs for a retry. */ }
      }
      if (error.status && error.status !== 503 && error.status !== 429) {
        draft.queued = false;
        if (error.status === 422) draft.sentPayload = undefined;
        await save();
      }
      if (error.fields) showStep(firstStep.includes(Object.keys(error.fields)[0]) ? 0 : 1, false);
      notice(feedback, error.message || 'The draft is ready to retry.', 'error');
      fieldErrors(form, error.fields);
    } finally {
      submitting = false;
      unqueue.disabled = false;
      sections.forEach((section,index) => { section.disabled = disabledSections[index]; });
      if (button.isConnected) { busy(button, false); showStep(step, false); }
    }
  }
  const resumeQueued = () => {
    if (!form.isConnected) return;
    if (draft.queued) void sendReport();
    else void mediaPicker.refresh();
  };
  addEventListener('online', resumeQueued);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    notice(feedback);
    await updateDraft();
    const errors = validation(draft.values, mediaPicker.files, today, step);
    if (Object.keys(errors).length) {
      if (step === 2) showStep(firstStep.includes(Object.keys(errors)[0]) ? 0 : 1, false);
      fieldErrors(form, errors); notice(feedback, 'Check the marked fields.', 'error'); return;
    }
    if (step < 2) return showStep(step + 1);
    const queued = !navigator.onLine;
    if (!await confirmAction('Submit this suspected incident?', 'The agriculture office can review the report after you send it.',
      queued ? 'Queue report' : 'Submit report')) return;
    draft.queued = true;
    if (!await save() && queued) {
      draft.queued = false;
      notice(feedback, 'Encrypted draft storage is unavailable in this browser.', 'error');
      return;
    }
    if (queued) { showStep(2,false); notice(feedback, 'This report will wait until CropWatch reconnects.'); }
    else await sendReport();
  });
  updatePhoto();
  showStep(draft.queued ? 2 : 0, false);
  if (draft.queued) void sendReport();
}
