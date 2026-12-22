import { mountContext } from './fieldlens-context.js';
import { api, busy, confirmAction, escapeHtml, fieldErrors, icon, loading, notice } from './ui.js';
import { loadCaraga } from './location-data.js';
import { bindLocationPicker, locationFields } from './location-picker.js';
import { mountCamera } from './camera.js';
import { mountFieldLens } from './fieldlens-report.js';
import { mountEvidenceCoach } from './fieldlens-coach-web.js';
import { reportDefaults } from './fieldlens-followups.js';
import { mediaPickerMarkup, mountMediaPicker, mediaProblem } from './media-picker.js';
import { resourceCrops } from './resource-catalog.js';
import { newKey } from './ids.js';
import { mountDictation } from './dictation.js';
import { tr } from './i18n.js';
import { reportVault } from './report-vault.js';

const fields = {
  crop: 'Crop', observed_on: 'Date observed from', observed_to: 'Date observed to', description: 'What did you observe?',
};
const firstStep = ['province_search', 'municipality_search', 'barangay_name', 'crop', 'observed_on', 'observed_to'];
const draftLifetime = 14 * 24 * 60 * 60 * 1000;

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
  return `<div class="field"><label for="${name}">${fields[name]}</label><div class="dictation-input"><textarea id="${name}" name="${name}" ${options}></textarea><span data-dictation-button></span></div><div data-dictation role="status" class="hint"></div>
    <p class="field-error" data-error="${name}" id="${name}-error" hidden></p></div>`;
}

function photoError(files) { return mediaProblem(files); }

function validation(values, files, today, step, picker) {
  const errors = {};
  if (step !== 1) {
    if (!values.barangay_id) {
      if (!values.province_code) errors.province_search = 'Choose a Caraga province or the City of Butuan.';
      if (!values.municipality_code) errors.municipality_search = 'Choose a city or municipality.';
      const addressError = picker.error();
      if (addressError) errors.barangay_name = addressError;
    }
    if (values.crop.trim().length < 2) errors.crop = 'Enter a crop name.';
    if (!values.observed_on || values.observed_on < '1900-01-01' || values.observed_on > today) errors.observed_on = 'Choose a date on or before today.';
    if (values.observed_to && (values.observed_to < values.observed_on || values.observed_to > today)) {
      errors.observed_to = 'Choose an end date between the start date and today.';
    }
  }
  if (step !== 0) {
    if (values.description.trim().length < 10) errors.description = 'Describe what you observed in at least 10 characters.';
    const issue = photoError(files);
    if (issue) errors.media = issue;
  }
  return errors;
}

export async function renderReport(main, profile, { offline = false } = {}) {
  document.title = 'Report a suspected incident | CropWatch';
  main.innerHTML = loading('Getting the report form ready…');
  const requestedDraft = new URLSearchParams(location.search).get('draft');
  const advisory = new URLSearchParams(location.search).get('advisory');
  const returnLink = advisory ? `<a class="text-link" href="/advisories?id=${encodeURIComponent(advisory)}">Return to advisory</a>` : '';
  const record = requestedDraft ? 'report:' + requestedDraft : 'report';
  const key = 'cropwatch:draft:' + profile.id;
  function clearLegacy() {
    if (requestedDraft) return;
    removeDraft(localStorage, key);
    removeDraft(sessionStorage, key);
  }
  function leaveDraft() {
    if (requestedDraft) { location.assign('/farmer/report'); return; }
    return renderReport(main, profile);
  }
  let vault, draft;
  try {
    if (globalThis.indexedDB && globalThis.crypto?.subtle) {
      vault = await reportVault(profile.id);
      draft = await vault.get(record);
    }
  } catch {
    main.innerHTML = '<section class="panel"><h1>Saved draft could not be opened</h1><p>CropWatch kept the saved copy. Retry to open it.</p><button class="button primary" type="button">Retry</button></section>';
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile, { offline }), { once: true });
    return;
  }
  if (requestedDraft && !draft) {
    try {
      const parked = vault && (await vault.parked()).find(item=>item.record===record);
      if (parked) {
        main.innerHTML = `<section class="panel padded"><h1>${tr('Drafts on this device')}</h1>
          <p>${tr(parked.folder==='archive'?'Archive':'Trash')} · <span data-user-content>${escapeHtml(parked.crop)}</span></p>
          <button class="button primary" type="button">${tr('Restore')}</button>
          <a class="button outline" href="/farmer/report">${tr('Report an incident')}</a><p role="alert"></p></section>`;
        main.querySelector('button').onclick=async()=>{
          try { await parked.restore(); await renderReport(main,profile,{offline}); }
          catch(error) { main.querySelector('[role=alert]').textContent=error.message; }
        };
        return;
      }
      const { draft: cloud } = await api('/api/drafts/' + encodeURIComponent(requestedDraft));
      draft = { id: cloud.submission_key, version: cloud.version, values: cloud.snapshot?.fields || {},
        receipt: cloud.report,
        media: (cloud.snapshot?.files || []).map(file => ({
          id: file.stageId, localId: file.id, original_name: file.name, content_type: file.type, size_bytes: file.size,
        })),
      };
    } catch (error) {
      main.innerHTML = `<section class="panel padded"><h1>Report draft unavailable</h1><p class="notice error">${escapeHtml(error.message)}</p>
        <div class="button-row"><button class="button primary" type="button">Retry</button>
        <a class="button outline" href="/conversations">Conversations</a></div></section>`;
      main.querySelector('button').addEventListener('click', () => renderReport(main, profile, { offline }), { once: true });
      return;
    }
  }
  const legacy = !requestedDraft && !draft && (loadDraft(sessionStorage, key) || loadDraft(localStorage, key));
  if (legacy) draft = { ...legacy };
  if (draft) delete draft.analysis;
  let savedToDevice = Boolean(draft), saving = Promise.resolve(true);
  function save() {
    if (!savedToDevice && !draft.attempted && !draft.queued) return Promise.resolve(true);
    const current = { ...draft };
    saving = saving.then(async () => {
      if (!vault) return false;
      try {
        await vault.put(record, current);
        clearLegacy();
        return true;
      } catch { return false; }
    });
    return saving;
  }
  if (legacy) await save();

  async function receipt(report) {
    draft = { id: draft.id, values: {}, receipt: report, attempted: true };
    await save();
    main.innerHTML = `<section class="panel receipt">
      <span class="panel-icon">${icon('check')}</span><p class="eyebrow">Submission confirmed</p>
      <h1 tabindex="-1">Your report was received</h1><p>Keep the reference number to follow this suspected incident in My Reports.</p>
      <div class="reference-slip"><span>Reference number</span><strong>${escapeHtml(report.reference_number)}</strong></div>
      <div class="button-row"><a class="button primary" href="/incidents/${encodeURIComponent(report.id)}">View report ${icon('arrow')}</a>
        <a class="button outline" href="/farmer/reports">My Reports</a>
        ${returnLink}
        <button type="button" class="button quiet" id="another-report">Report another incident</button></div></section>`;
    main.querySelector('h1').focus();
    const another = main.querySelector('#another-report');
    another.addEventListener('click', async () => {
      await saving;
      await vault?.remove(record);
      clearLegacy();
      await leaveDraft();
    });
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
      if (legacy || requestedDraft) return receipt(sent.report);
    }
    catch (error) {
      draftMessage = error.status !== 404
        ? 'The last attempt could not be checked. Keep the same details and retry, or open My Reports.'
        : 'Your previous submission has no receipt yet. Retry with this saved draft.';
    }
  } else if (draft) draftMessage = draft.queued ? 'This report will wait until CropWatch reconnects.'
    : requestedDraft ? 'Check the details from the agriculture office and add any missing information before submitting.'
      : 'Your encrypted draft is ready.';

  let catalog;
  let legacyArea;
  let studyEnabled = false;
  try {
    const [result, geography] = await Promise.all([
      offline || !navigator.onLine ? null : api('/api/barangays').catch(error => {
        if (!error.status || error.status === 503) return null;
        throw error;
      }), loadCaraga(),
    ]);
    catalog = geography;
    studyEnabled = Boolean(result?.fieldlensStudy);
    // Seed only a fresh form. A restored or queued draft always takes precedence.
    if (!draft && advisory && !offline && navigator.onLine) {
      const source = await api('/api/field-tools/advisories/'+encodeURIComponent(advisory), { redirectOnAuth:false }).catch(()=>null);
      if (source?.followup?.closed === false && source.item?.state==='published') {
        const city = catalog.municipalities.find(row=>row.code===source.item.area_code);
        draft = { id:result?.submissionKey || newKey(), values:reportDefaults(city,source.item.crop) };
      }
    }
    draft ??= { id: result?.submissionKey || newKey(), values: {} };
    legacyArea = result?.barangays.find((area) => String(area.id) === draft.values.barangay_id && !draft.values.municipality_code);
  } catch (error) {
    main.innerHTML = `<section class="panel padded"><h1>Report form unavailable</h1><p class="notice error">${escapeHtml(error.message)}</p>
      <button class="button primary" type="button">Retry loading the form</button></section>`;
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile));
    return;
  }

  main.innerHTML = `<div class="work-heading"><div><a class="back-link" href="/farmer">← Dashboard</a>
      ${returnLink}
      <p class="eyebrow">Farmer reporting</p><h1>Report a suspected incident</h1><p>Tell the agriculture office what you observed.</p></div></div>
    <div class="form-layout"><section class="panel form-panel">
      <ol class="report-steps" aria-label="Form progress"><li><span>1 · Crop &amp; area</span></li>
        <li><span>2 · Observations</span></li><li><span>3 · Review</span></li></ol>
      <div id="report-message" class="notice" role="status" hidden></div>
      <button class="button quiet" id="unqueue-report" type="button" hidden>Cancel queued report</button>
      <form id="report-form" enctype="multipart/form-data" novalidate>
        <input type="hidden" name="submission_key" value="${escapeHtml(draft.id)}">
        <fieldset class="report-step"><legend tabindex="-1">Crop and location</legend>
          ${inputField('crop', 'maxlength="80" list="crop-examples" required placeholder="e.g. Rice or eggplant"')}
          <datalist id="crop-examples">${resourceCrops.map((crop) => '<option value="' + escapeHtml(crop) + '" label="' + escapeHtml(crop) + '"></option>').join('')}</datalist>
          <div class="observation-dates">
            ${inputField('observed_on', 'type="date" min="1900-01-01" required')}
            ${inputField('observed_to', 'type="date" aria-describedby="observed-to-hint"')}
          </div>
          <p id="observed-to-hint" class="hint">Leave the end date blank for a single day.</p>
          ${locationFields(legacyArea)}
        </fieldset>
        <fieldset class="report-step" hidden><legend tabindex="-1">Observations and evidence</legend>
          <div class="field fieldlens-note" data-study translate="no" aria-live="polite" hidden></div>
          <div class="evidence-coach" data-coach-guide translate="no" hidden></div>
          ${textArea('description', 'maxlength="2000" minlength="10" required placeholder="Describe what you noticed in your crops or farm."')}
          <div class="field fieldlens-note" data-fieldlens hidden>
            <span>FieldLens · Optional question</span>
            <label for="fieldlens-answer"><strong aria-live="polite" translate="no"></strong></label>
            <input type="text" id="fieldlens-answer" maxlength="300" autocomplete="off" placeholder="Your answer">
            <p class="hint">Add your answer to include it in the report. You can edit it before submitting.</p>
            <p role="alert" class="field-error" hidden>Shorten your answer or observation to fit 2,000 characters.</p>
            <button type="button" class="button outline" disabled>Add to observation</button>
          </div>
          <div data-lens-guide></div>
          <div data-area-panel></div>
          <details class="report-photo-guidance"><summary>Crop photography guide</summary>
            <p>Take a clear whole-plant photo and a close-up of the affected area. Photograph the affected leaf surface or underside, stem, fruit or grain where the signs appear.</p>
            <p>Use indirect light, steady your camera, and add a clean size reference where safe. Include a wider view if nearby plants are affected.</p>
          </details>
          <button type="button" class="button outline" id="show-camera-guide">Take a photo</button>
          ${mediaPickerMarkup('report-media')}

        </fieldset>
        <fieldset class="report-step" hidden><legend tabindex="-1">Review your report</legend>
          <p class="muted">Check the information the agriculture office will receive.</p><div class="report-review" id="report-review"></div>
          <section class="evidence-coach" data-coach translate="no" hidden></section>
        </fieldset>
        <div class="form-footer">
          <button type="button" class="button outline" id="step-back" hidden>Back</button>
          <button type="submit" class="button primary" id="step-next">Continue</button>
          <button type="button" class="button quiet" id="save-draft">Save draft</button>
          <button type="button" class="button quiet" id="archive-draft">${icon('archive')} Archive</button>
          <button type="button" class="button quiet" id="discard-draft" hidden>${icon('trash')} Move to trash</button>
        </div>
      </form>
    </section><aside class="panel report-aside"><span class="panel-icon">${icon('reports')}</span><h2>Before you send</h2>
      <ul><li>Describe what changed and when you noticed it.</li>
      <li>Keep the reference number after submission.</li></ul>
      <details data-draft-folders><summary>Drafts on this device</summary><div></div></details>
      <p><a class="text-link" href="/knowledge">Browse reporting and crop guides</a></p>
    </aside></div>`;

  const form = main.querySelector('#report-form');
  const cancelDictation = mountDictation(form.querySelector('[data-dictation-button]'), form.querySelector('[data-dictation]'), form.elements.description);
  const feedback = main.querySelector('#report-message');
  let coach;
  const mediaPicker = mountMediaPicker(main.querySelector('[data-picker]'), { scopeKey: draft.id, restored: draft.media || [],
    recover: Boolean(draft.attempted), versioned: true, onPhotoCheck:()=>coach?.photos(),
    onChange: items => { draft.media = items; return save(); } });
  const closeCamera = mountCamera(form.querySelector('#show-camera-guide'), mediaPicker.add, mediaPicker.choose);
  const button = form.querySelector('#step-next');
  const discard = form.querySelector('#discard-draft');
  const unqueue = main.querySelector('#unqueue-report');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  const sections = [...form.querySelectorAll('.report-step')];
  const picker = bindLocationPicker(form, catalog, draft.values, legacyArea);
  let step = 0;
  let submitting = false;
  const startDate = form.elements.observed_on;
  const endDate = form.elements.observed_to;
  startDate.max = endDate.max = today;
  startDate.value = today;
  for (const name of Object.keys(fields)) if (typeof draft.values[name] === 'string') form.elements[name].value = draft.values[name];
  const disposeLens = mountFieldLens(form, studyEnabled ? draft.id : null);
  if(profile.fieldlensCoach)coach=mountEvidenceCoach(form,profile.fieldlensCoach,studyEnabled,mediaPicker,()=>showStep(1));
  const updateEndMinimum = () => { endDate.min = startDate.value || startDate.min; };
  updateEndMinimum();
  startDate.addEventListener('input', updateEndMinimum);
  discard.hidden = !savedToDevice && !Object.keys(draft.values).length;
  if (draftMessage) notice(feedback, draftMessage, 'warning');

  function updateDraft() {
    draft.values = {
      ...draft.values,
      ...Object.fromEntries(Object.keys(fields).map((name) => [name, form.elements[name].value])),
      ...picker.values(),
    };

    return save();
  }

  function revokePreviews() { cancelDictation(); closeCamera(); disposeLens(); coach?.dispose(); mediaPicker.dispose(); removeEventListener('online', resumeQueued); }

  function showStep(next, focus = true) {
    if (next !== 1) cancelDictation();
    if (next === 1 && step !== 1) mountContext(form.querySelector('[data-area-panel]'), picker.values().municipality_code);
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
      const facts = [['Location', picker.label()],
        ...Object.entries(fields).map(([key, label]) => [label, draft.values[key]]),
        ['Attachments', mediaPicker.names.join(', ') || 'No attachments']];
      const note = draft.values.barangay_id ? '' : picker.verificationNote();
      form.querySelector('#report-review').innerHTML = '<dl>' + facts.filter(([,value]) => value)
        .map(([label,value]) => '<div><dt>' + escapeHtml(label) + '</dt><dd' + (value === 'No attachments' ? '' : ' data-user-content') + '>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>'
        + (note ? '<p class="notice warning">' + escapeHtml(note) + '</p>' : '');
    }
    coach?.show(step,Boolean(draft.queued || submitting || draft.sentPayload));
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
  form.querySelector('#step-back').addEventListener('click', () => { notice(feedback); showStep(step - 1); });
  form.querySelector('#save-draft').addEventListener('click', async () => {
    if (!savedToDevice && !await confirmAction('Save a draft on this device?', 'This browser can restore the encrypted draft and attachments for 14 days.', 'Save draft')) return;
    savedToDevice = true;
    const saved = await updateDraft();
    discard.hidden = false;
    notice(feedback, saved ? 'Draft saved on this device.' : 'This browser could not save the draft on this device.', saved ? '' : 'error');
  });
  const folders = main.querySelector('[data-draft-folders]');
  folders.hidden = !vault;
  const archive = form.querySelector('#archive-draft');
  archive.hidden = !vault;
  async function showFolders() {
    const body = folders.querySelector('div');
    try {
      const items = await vault.parked();
      body.innerHTML = '<p>Archived and trashed drafts stay on this device for 14 days.</p>';
      if (!items.length) body.innerHTML += '<p>This folder is empty.</p>';
      for (const item of items) {
        const row = document.createElement('div');
        const trash = item.folder==='trash';
        row.innerHTML = `<p><strong data-user-content>${escapeHtml(item.crop || tr('Untitled incident'))}</strong>
          · ${tr(trash?'Trash':'Archive')}</p><div class="button-row">
          <button class="button outline" data-restore>${icon('restore')} Restore</button>
          <button class="button quiet" data-remove>${icon('trash')} ${tr(trash?'Delete permanently':'Move to trash')}</button></div>`;
        body.append(row);
        row.onclick = async event => {
          const button = event.target.closest('button');
          if (!button) return;
          button.disabled=true;
          try {
            if (button.hasAttribute('data-restore')) {
              if ((!savedToDevice && (!discard.hidden || draft.media?.length)) || (savedToDevice && item.record===record))
                throw new Error('Save or archive the open draft before restoring another one.');
              await item.restore();
              revokePreviews();
              location.assign('/farmer/report'+(item.record==='report'?'':'?draft='+encodeURIComponent(item.id)));
              return;
            }
            if (trash) {
              if (!await confirmAction(tr('Delete permanently'),tr('Delete this draft, its attachments and any synced draft copy?'),tr('Delete permanently'))) return;
              if (item.version) await api('/api/drafts/'+encodeURIComponent(item.id),{method:'PUT',body:{version:item.version,snapshot:null}});
              await item.erase();
            } else await item.trash();
            await showFolders();
          } catch (error) { notice(feedback,error.message,'error'); }
          finally { button.disabled=false; }
        };
      }
    } catch(error) { body.textContent=error.message; }
  }
  folders.addEventListener('toggle',()=>{ if (folders.open) void showFolders(); });
  archive.addEventListener('click',()=>parkDraft('archive'));
  discard.addEventListener('click',()=>parkDraft('trash'));
  async function parkDraft(folder) {
    if (submitting || draft.queued) { notice(feedback,'Stop the queued upload before moving this draft.','warning'); return; }
    if (!vault) { notice(feedback,'Encrypted draft storage is unavailable in this browser.','error'); return; }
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
    const label = tr(folder==='archive'?'Archive':'Move to trash');
    if (!await confirmAction(label,tr('Archived and trashed drafts stay on this device for 14 days.'),label)) return;
    if (submitting || draft.queued) return;
    form.inert=true;
    try {
      savedToDevice=true;
      if (!await updateDraft()) throw new Error('This browser could not save the draft on this device.');
      await vault.park(record,draft.id,folder);
    } catch (error) { form.inert=false; notice(feedback,error.message,'error'); return; }
    revokePreviews();
    if (requestedDraft) location.assign('/farmer/report');
    else {
      await renderReport(main,profile,{offline});
      const saved = main.querySelector('[data-draft-folders]');
      if (saved) saved.open=true;
    }
  }

  const fieldNames = [...Object.keys(fields), 'barangay_id', 'province_code', 'municipality_code', 'barangay_code', 'barangay_name', 'suspected_type', 'suspected_issue', 'symptoms', 'location_notes'];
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
    const errors = validation(draft.values, mediaPicker.files, today, step, picker);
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

  showStep(draft.queued ? 2 : 0, false);
  if (draft.queued) void sendReport();
}
