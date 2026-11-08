import { api, busy, confirmAction, escapeHtml, fieldErrors, icon, loading, skeleton, notice, uploadApi } from './ui.js';
import { loadCaraga, barangayNamePattern, normalizePlace } from './location-data.js';
import { bindLocationPicker, locationFields } from './location-picker.js';
import { resourceCrops } from './resource-catalog.js';
import { translateFarmer, farmerText } from './farmer-copy.js';

const types = ['image/jpeg', 'image/png', 'image/webp'];
const videoTypes = ['video/mp4', 'video/webm'];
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

function writeDraft(storage, key, draft) {
  try { storage.setItem(key, JSON.stringify(draft)); return true; } catch { return false; }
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

function photoError(files, videos = []) {
  if (files.length > 3 || videos.length > 2) return 'Choose up to three photos and two videos.';
  if (files.some((file) => !types.includes(file.type))) return 'Choose JPG, PNG, or WebP images.';
  if (files.some((file) => !file.size || file.size > 5 * 1024 * 1024)) return 'Each photo must be 5 MB or smaller.';
  if (videos.some((file) => !videoTypes.includes(file.type))) return 'Videos must be MP4 or WebM.';
  if (videos.some((file) => !file.size || file.size > 20 * 1024 * 1024)) return 'Each video must be 20 MB or smaller.';
  return '';
}

function validation(values, files, videos, today, step) {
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
    if (values.suspected_choice === 'other' && values.suspected_issue.length < 2) errors.suspected_issue = 'Describe the other issue, or choose Unknown / Not Sure.';
    if (values.description.trim().length < 10) errors.description = 'Describe what you observed in at least 10 characters.';
    const issue = photoError(files, videos);
    if (issue) errors.photo = issue;
  }
  return errors;
}

export async function renderReport(main, profile, language = 'en') {
  document.title = 'Report a suspected incident | CropWatch';
  main.innerHTML = skeleton('form', 'Getting the report form ready…');
  const key = 'cropwatch:draft:' + profile.id;
  let draft = loadDraft(sessionStorage, key) || loadDraft(localStorage, key);
  let savedToDevice = Boolean(loadDraft(localStorage, key));

  function save() {
    draft.savedAt = Date.now();
    writeDraft(sessionStorage, key, draft);
    return savedToDevice ? writeDraft(localStorage, key, draft) : true;
  }

  function receipt(report) {
    draft = { id: draft.id, values: {}, attempted: true };
    savedToDevice = false;
    removeDraft(localStorage, key);
    save();
    main.innerHTML = `<section class="panel receipt">
      <span class="panel-icon">${icon('check')}</span><p class="eyebrow">Submission confirmed</p>
      <h1 tabindex="-1">Your report was received</h1><p>Keep the reference number to follow this suspected incident in My Reports.</p>
      <div class="reference-slip"><span>Reference number</span><strong>${escapeHtml(report.reference_number)}</strong></div>
      <div class="button-row"><a class="button primary" href="/incidents/${encodeURIComponent(report.id)}">View report ${icon('arrow')}</a>
        <a class="button outline" href="/farmer/reports">My Reports</a>
        <button type="button" class="button quiet" id="another-report">Report another incident</button></div></section>`;
    translateFarmer(main, language);
    main.querySelector('h1').focus();
    main.querySelector('#another-report').addEventListener('click', () => {
      removeDraft(sessionStorage, key);
      renderReport(main, profile, language);
    });
    dispatchEvent(new Event('cropwatch:notifications-read'));
  }

  let draftMessage = '';
  if (draft?.attempted) {
    try { return receipt((await api('/api/submissions/' + encodeURIComponent(draft.id))).report); }
    catch (error) {
      draftMessage = error.status !== 404
        ? 'The last attempt could not be checked. Keep the same details and retry, or open My Reports.'
        : draft.hadPhoto ? 'Reattach the same photos before retrying your previous submission.' : '';
    }
  } else if (draft) draftMessage = 'Your saved draft is ready. Reattach any photos before submitting.';

  let catalog;
  let legacyArea;
  try {
    const [result, geography] = await Promise.all([api('/api/barangays'), loadCaraga()]);
    catalog = geography;
    draft ??= { id: result.submissionKey, values: {} };
    legacyArea = result.barangays.find((area) => String(area.id) === draft.values.barangay_id && !draft.values.municipality_code);
  } catch (error) {
    main.innerHTML = `<section class="panel padded"><h1>Report form unavailable</h1><p class="notice error">${escapeHtml(error.message)}</p>
      <button class="button primary" type="button">Retry loading the form</button></section>`;
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile, language));
    return;
  }

  main.innerHTML = `<div class="work-heading"><div><a class="back-link" href="/farmer">← Dashboard</a>
      <p class="eyebrow">Farmer reporting</p><h1>Report a suspected incident</h1><p>Tell the agriculture office what you observed.</p></div></div>
    <div class="form-layout"><section class="panel form-panel">
      <ol class="report-steps" aria-label="Form progress"><li>1 · Crop &amp; area</li><li>2 · Observations</li><li>3 · Review</li></ol>
      <div id="report-message" class="notice" role="status" hidden></div>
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
              <select id="suspected_type" name="suspected_type" required><option value="">Choose a category</option>
                <option>Possible pest</option><option>Possible disease</option><option value="Not sure">Unknown / Not Sure</option></select>
              <p class="field-error" data-error="suspected_type" id="suspected_type-error" hidden></p></div>
            <div class="field"><label for="suspected_choice">Suspected issue <span class="hint">(optional)</span></label>
              <select id="suspected_choice" name="suspected_choice"></select>
              <p class="hint">Choose an example only if you suspect it.</p></div>
          </div>
          <div id="other-suspected-issue" hidden>${inputField('suspected_issue', 'maxlength="120" placeholder="Describe the other issue"')}</div>
          ${inputField('symptoms', 'maxlength="500" placeholder="Optional, e.g. spots or wilting"')}
          ${textArea('description', 'maxlength="2000" minlength="10" required placeholder="What changed, when did you notice it, and how much of the crop was affected?"')}
          <div class="field">
            <div class="photo-picker"><input id="photo" name="photo" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-describedby="photo-help">
            <label for="photo"><span class="panel-icon">${icon('photo')}</span><span><strong>Choose photos</strong><small>Optional</small></span></label></div>
            <p class="hint" id="photo-help">Up to 3 JPG, PNG or WebP photos, each up to 5 MB. Focus on the affected crop.</p>
            <p class="field-error" data-error="photo" id="photo-error" hidden></p>
            <div class="report-preview-grid" id="preview"></div>
            <button id="remove-photos" class="button outline" type="button" hidden>Remove photos</button>
          </div>
          <div class="field">
            <label for="video">Optional crop videos</label>
            <input id="video" name="video" type="file" accept="video/mp4,video/webm" multiple aria-describedby="video-help">
            <p class="hint" id="video-help">Up to two MP4/WebM videos (20 MB each). Videos upload without compression, so shorter clips work best on mobile data.</p>
            <p class="field-error" data-error="video" id="video-error" hidden></p>
            <div class="report-preview-grid" id="video-preview"></div>
          </div>
        </fieldset>
        <fieldset class="report-step" hidden><legend tabindex="-1">Review your report</legend>
          <p class="muted">Check the information the agriculture office will receive.</p><div class="report-review" id="report-review"></div>
        </fieldset>
        <div class="upload-progress" id="report-progress" role="status" hidden>
          <label for="report-progress-bar">Sending report attachments</label>
          <progress id="report-progress-bar" max="100" value="0"></progress><span id="report-progress-text">0% sent</span>
        </div>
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

  translateFarmer(main, language);
  const localNotice = (node, message = '', kind = '') => notice(node, farmerText(message, language), kind);
  const localErrors = (form, errors = {}) => fieldErrors(form, Object.fromEntries(Object.entries(errors || {}).map(([key, value]) => [key, farmerText(value, language)])));
  const form = main.querySelector('#report-form');
  const feedback = main.querySelector('#report-message');
  const photos = form.elements.photo;
  const videos = form.elements.video;
  const preview = main.querySelector('#preview');
  const videoPreview = main.querySelector('#video-preview');
  const button = form.querySelector('#step-next');
  const discard = form.querySelector('#discard-draft');
  const remove = form.querySelector('#remove-photos');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  const sections = [...form.querySelectorAll('.report-step')];
  const picker = bindLocationPicker(form, catalog, draft.values, legacyArea);
  const issueSelect = form.elements.suspected_choice;
  const otherIssue = form.querySelector('#other-suspected-issue');
  let step = 0;
  let submitting = false;
  let previewUrls = [];
  form.elements.observed_on.max = today;
  form.elements.observed_on.value = today;
  for (const name of Object.keys(fields)) if (typeof draft.values[name] === 'string') form.elements[name].value = draft.values[name];
  function showOtherIssue() {
    otherIssue.hidden = issueSelect.value !== 'other';
    form.elements.suspected_issue.disabled = otherIssue.hidden;
  }
  function refreshIssues(initial = false) {
    const options = issueExamples(form.elements.crop.value, form.elements.suspected_type.value);
    const savedIssue = draft.values.suspected_issue;
    const choice = initial ? draft.values.suspected_choice || (savedIssue && (options.includes(savedIssue) ? savedIssue : 'other')) : issueSelect.value;
    issueSelect.replaceChildren(new Option('Unknown / Not Sure', ''),
      ...options.map((issue) => new Option(issue, issue)), new Option('Others', 'other'));
    issueSelect.value = choice === 'other' || options.includes(choice) ? choice : '';
    showOtherIssue();
  }
  refreshIssues(true);
  discard.hidden = !savedToDevice && !Object.keys(draft.values).length;
  if (draftMessage) localNotice(feedback, draftMessage, 'warning');

  function updateDraft() {
    const choice = issueSelect.value;
    draft.values = {
      ...Object.fromEntries(Object.keys(fields).map((name) => [name, form.elements[name].value])),
      ...picker.values(),
      suspected_choice: choice,
      suspected_issue: choice === 'other' ? form.elements.suspected_issue.value.trim() : choice,
    };
    return save();
  }

  function revokePreviews() {
    previewUrls.forEach((url) => URL.revokeObjectURL(url));
    previewUrls = [];
  }

  function showPhotos() {
    revokePreviews();
    preview.replaceChildren();
    videoPreview.replaceChildren();
    const images = [...photos.files];
    const clips = [...videos.files];
    const error = photoError(images, clips);
    remove.hidden = !images.length;
    localErrors(form, error ? { photo: error } : {});
    for (const [input, files, target] of [[photos, images, preview], [videos, clips, videoPreview]]) {
      files.forEach((file, index) => {
        const url = URL.createObjectURL(file);
        previewUrls.push(url);
        const card = document.createElement('figure');
        const media = document.createElement(input === videos ? 'video' : 'img');
        media.src = url;
        if (input === videos) {
          media.controls = true;
          media.preload = 'metadata';
          media.setAttribute('aria-label', file.name);
        } else media.alt = 'Selected crop photo';
        const caption = document.createElement('figcaption');
        caption.textContent = file.name;
        const removeFile = document.createElement('button');
        removeFile.type = 'button';
        removeFile.className = 'button quiet';
        removeFile.textContent = 'Remove';
        removeFile.setAttribute('aria-label', 'Remove ' + file.name);
        removeFile.addEventListener('click', () => {
          const selected = new DataTransfer();
          [...input.files].forEach((entry, i) => { if (i !== index) selected.items.add(entry); });
          input.files = selected.files;
          showPhotos();
        });
        card.append(media, caption, removeFile);
        target.append(card);
      });
    }
  }

  function showStep(next, focus = true) {
    step = next;
    sections.forEach((section, index) => { section.hidden = index !== next; });
    main.querySelectorAll('.report-steps li').forEach((item, index) => {
      if (next === index) item.setAttribute('aria-current', 'step'); else item.removeAttribute('aria-current');
    });
    form.querySelector('#step-back').hidden = step === 0;
    button.textContent = farmerText(step === 2 ? 'Submit report' : 'Continue', language);
    if (step === 2) {
      const facts = [['Location', picker.label()], ['Suspected issue', draft.values.suspected_issue || 'Unknown / Not Sure'],
        ...Object.entries(fields).filter(([key]) => key !== 'suspected_issue').map(([key, label]) => [label, draft.values[key]]),
        ['Photos and videos', [...photos.files, ...videos.files].map((file) => file.name).join(', ') || 'No attachments']];
      form.querySelector('#report-review').innerHTML = '<dl>' + facts.filter(([,value]) => value)
        .map(([label,value]) => '<div><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value) + '</dd></div>').join('') + '</dl>';
      translateFarmer(form.querySelector('#report-review'), language);
    }
    if (focus) sections[step].querySelector('legend').focus();
  }

  form.addEventListener('input', () => { updateDraft(); discard.hidden = false; });
  form.addEventListener('locationchange', () => { updateDraft(); discard.hidden = false; });
  form.elements.crop.addEventListener('input', () => refreshIssues());
  form.elements.suspected_type.addEventListener('input', () => refreshIssues());
  issueSelect.addEventListener('input', showOtherIssue);
  photos.addEventListener('change', showPhotos);
  videos.addEventListener('change', showPhotos);
  remove.addEventListener('click', () => { photos.value = ''; showPhotos(); photos.focus(); });
  form.querySelector('#step-back').addEventListener('click', () => { notice(feedback); showStep(step - 1); });
  form.querySelector('#save-draft').addEventListener('click', async () => {
    if (!savedToDevice && !await confirmAction('Save a draft on this device?', 'CropWatch can restore the text in this browser for 14 days. Save on a device where you can keep the draft private.', 'Save draft')) return;
    savedToDevice = true;
    const saved = updateDraft();
    discard.hidden = false;
    localNotice(feedback, saved ? 'Draft saved on this device. You’ll need to reattach any photos or videos.' : 'This browser could not save the draft on this device.', saved ? '' : 'error');
  });
  discard.addEventListener('click', async () => {
    if (draft.attempted) {
      try { return receipt((await api('/api/submissions/' + encodeURIComponent(draft.id))).report); }
      catch (error) {
        if (error.status !== 404) {
          localNotice(feedback, 'CropWatch could not check your previous submission. Keep the draft and check My Reports before discarding it.', 'warning');
          return;
        }
      }
    }
    if (!await confirmAction('Discard this draft?', 'This clears the unsent text and selected photos from the form.', 'Discard draft')) return;
    removeDraft(localStorage, key);
    removeDraft(sessionStorage, key);
    revokePreviews();
    renderReport(main, profile, language);
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting) return;
    notice(feedback);
    updateDraft();
    const files = [...photos.files];
    const videoFiles = [...videos.files];
    const errors = validation(draft.values, files, videoFiles, today, step);
    if (Object.keys(errors).length) {
      if (step === 2) showStep(firstStep.includes(Object.keys(errors)[0]) ? 0 : 1, false);
      localErrors(form, errors);
      localNotice(feedback, 'Check the marked fields.', 'error');
      return;
    }
    if (step < 2) return showStep(step + 1);
    submitting = true;
    if (!await confirmAction('Submit this suspected incident?', 'The agriculture office can review the report after you send it.', 'Submit report')) {
      submitting = false;
      return;
    }
    draft.attempted = true;
    draft.hadPhoto = Boolean(files.length || videoFiles.length);
    save();
    const body = new FormData();
    body.set('submission_key', draft.id);
    for (const name of [...Object.keys(fields), 'barangay_id', 'province_code', 'municipality_code', 'barangay_code', 'barangay_name']) {
      if (draft.values[name]) body.set(name, draft.values[name]);
    }
    for (const photo of files) body.append('photo', photo);
    for (const video of videoFiles) body.append('video', video);
    busy(button, true, 'Submitting report…');
    const progress = main.querySelector('#report-progress');
    const progressBar = main.querySelector('#report-progress-bar');
    const progressText = main.querySelector('#report-progress-text');
    progress.hidden = false; progressBar.value = 0; progressText.textContent = 'Preparing upload…';
    localNotice(feedback, 'Sending the report. Keep this page open until the reference number appears.');
    try {
      const data = await uploadApi('/api/incidents', body, (percent) => {
        progressBar.value = percent;
        progressText.textContent = percent === 100 ? 'Upload sent; saving the report…' : `${percent}% sent`;
      });
      revokePreviews();
      receipt(data.report);
    } catch (error) {
      if (!error.status || [409, 503].includes(error.status)) {
        try {
          const result = await api('/api/submissions/' + encodeURIComponent(draft.id));
          revokePreviews();
          return receipt(result.report);
        } catch { /* Keep the submission key and inputs for a retry. */ }
      }
      if (error.fields) showStep(firstStep.includes(Object.keys(error.fields)[0]) ? 0 : 1, false);
      localNotice(feedback, error.message + ' Your entries are still here. Retry from this form with the same draft. If you reopen a saved draft, reattach your attachments when asked. Check My Reports if you are unsure whether it was sent.', 'error');
      localErrors(form, error.fields);
    } finally {
      submitting = false;
      progress.hidden = true;
      if (button.isConnected) { busy(button, false); button.textContent = farmerText(step === 2 ? 'Submit report' : 'Continue', language); }
    }
  });
  showStep(0, false);
}
