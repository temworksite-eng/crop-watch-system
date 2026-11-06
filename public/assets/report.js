import { api, busy, escapeHtml, fieldErrors, icon, loading, notice } from './ui.js';

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxPhotoSize = 5 * 1024 * 1024;
const fields = ['barangay_id', 'crop', 'observed_on', 'suspected_type', 'description'];

export async function renderReport(main, profile) {
  document.title = 'Report a suspected incident | CropWatch';
  main.innerHTML = loading('Getting the report form ready…');
  const key = `cropwatch:draft:${profile.id}`;
  let draft = loadDraft(key);
  const save = () => {
    try { sessionStorage.setItem(key, JSON.stringify(draft)); } catch { /* This tab can still submit. */ }
  };

  function receipt(report) {
    draft = { id: draft.id, values: {}, attempted: true };
    save();
    main.innerHTML = `
      <div class="panel receipt">
        <span class="panel-icon">${icon('check')}</span>
        <p class="eyebrow">Submission confirmed</p>
        <h1 tabindex="-1">Your report was received</h1>
        <p>Your suspected incident was submitted. Keep the reference number to find it in My Reports.</p>
        <div class="reference-slip"><span>Reference number</span><strong>${escapeHtml(report.reference_number)}</strong></div>
        <div class="button-row">
          <a class="button primary" href="/incidents/${encodeURIComponent(report.id)}">View this report <span aria-hidden="true">→</span></a>
          <a class="button outline" href="/farmer/reports">Open My Reports</a>
          <button type="button" class="button quiet" id="another-report">Report another incident</button>
        </div>
      </div>`;
    main.querySelector('h1').focus();
    main.querySelector('#another-report').addEventListener('click', () => {
      try { sessionStorage.removeItem(key); } catch { /* Start with a new in-memory draft. */ }
      renderReport(main, profile);
    });
  }

  let draftMessage = '';
  if (draft?.attempted) {
    try {
      const saved = await api(`/api/submissions/${encodeURIComponent(draft.id)}`);
      return receipt(saved.report);
    } catch (error) {
      draftMessage = error.status !== 404
        ? 'CropWatch could not check the previous attempt. Keep the same details and retry, or check My Reports.'
        : draft.hadPhoto ? 'Your draft details are still here. Attach the photo again before retrying.' : '';
    }
  }

  let barangays;
  try {
    const result = await api('/api/barangays');
    barangays = result.barangays;
    draft ??= { id: result.submissionKey, values: {} };
  } catch (error) {
    main.innerHTML = `<div class="panel padded"><h1>Report form unavailable</h1><p class="notice error">${escapeHtml(error.message)}</p>
      <button class="button primary" type="button">Retry loading the form</button></div>`;
    main.querySelector('button').addEventListener('click', () => renderReport(main, profile));
    return;
  }

  main.innerHTML = `
    <div class="work-heading"><div>
      <a class="back-link" href="/farmer">← Overview</a>
      <p class="eyebrow"><span class="dash"></span> Farmer reporting</p>
      <h1>Report a suspected incident</h1>
      <p>Tell the agriculture office what you observed. Fields are required unless marked optional.</p>
    </div></div>
    <div class="form-layout">
      <section class="panel form-panel" aria-labelledby="report-fields">
        <h2 id="report-fields">Crop and observation</h2>
        <p class="muted">Use a fictional barangay and sample observations for the capstone.</p>
        <div id="report-message" class="notice" role="status" hidden></div>
        <form id="report-form" method="post" action="/api/incidents" enctype="multipart/form-data" novalidate>
          <input type="hidden" name="submission_key" value="${escapeHtml(draft.id)}">
          <div class="two-fields">
            <div class="field">
              <label for="barangay_id">Barangay</label>
              <select id="barangay_id" name="barangay_id" required><option value="">Select a barangay</option>
                ${barangays.map(({ id, name }) => `<option value="${id}">${escapeHtml(name)}</option>`).join('')}</select>
              <p class="field-error" data-error="barangay_id" id="barangay_id-error" hidden></p>
            </div>
            <div class="field">
              <label for="crop">Crop name</label>
              <input id="crop" name="crop" placeholder="e.g. Rice or eggplant" minlength="2" maxlength="80" required>
              <p class="field-error" data-error="crop" id="crop-error" hidden></p>
            </div>
          </div>
          <div class="two-fields">
            <div class="field">
              <label for="observed_on">Date observed</label>
              <input id="observed_on" name="observed_on" type="date" min="1900-01-01" required>
              <p class="field-error" data-error="observed_on" id="observed_on-error" hidden></p>
            </div>
            <div class="field">
              <label for="suspected_type">What do you suspect?</label>
              <select id="suspected_type" name="suspected_type" required><option value="">Choose an option</option>
                <option>Possible pest</option><option>Possible disease</option><option>Not sure</option></select>
              <p class="field-error" data-error="suspected_type" id="suspected_type-error" hidden></p>
            </div>
          </div>
          <div class="field">
            <label for="description">What did you see?</label>
            <textarea id="description" name="description" placeholder="e.g. Some rice leaves had brown spots that spread over three days." maxlength="2000" required aria-describedby="description-help"></textarea>
            <p class="hint" id="description-help">Describe what changed and how much of the crop was affected. Use 10–2,000 characters.</p>
            <p class="field-error" data-error="description" id="description-error" hidden></p>
          </div>
          <div class="field">
            <div class="photo-picker">
              <input id="photo" name="photo" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help">
              <label for="photo"><span class="panel-icon">${icon('photo')}</span><span><strong>Choose a photo</strong><small>Optional</small></span></label>
            </div>
            <p class="hint" id="photo-help">One JPG, PNG, or WebP photo up to 5 MB. Choose a sample crop photo without people or private information.</p>
            <p class="field-error" data-error="photo" id="photo-error" hidden></p>
            <figure id="preview" class="photo-preview" hidden>
              <img alt="Selected crop photo preview">
              <figcaption><span></span><button class="button outline" type="button">Remove photo</button></figcaption>
            </figure>
          </div>
          <div class="form-footer">
            <button class="button primary" type="submit">Submit suspected incident <span aria-hidden="true">→</span></button>
            <a class="text-link" href="/farmer/reports">Go to My Reports</a>
          </div>
        </form>
      </section>
      <aside class="panel report-aside">
        <span class="panel-icon">${icon('reports')}</span>
        <h2>Before you send</h2>
        <ul><li>Describe symptoms as you saw them.</li><li>Include the first date you noticed the change.</li><li>Keep your reference number after submission.</li></ul>
        <p>An assigned agricultural technician can record an assessment after reviewing the case.</p>
      </aside>
    </div>`;

  const form = main.querySelector('#report-form');
  const feedback = main.querySelector('#report-message');
  const photo = form.elements.photo;
  const preview = main.querySelector('#preview');
  const previewImage = preview.querySelector('img');
  const button = form.querySelector('[type=submit]');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  form.elements.observed_on.max = today;
  form.elements.observed_on.value = today;
  for (const name of fields) {
    if (Object.hasOwn(draft.values, name)) form.elements.namedItem(name).value = draft.values[name];
  }
  if (draftMessage) notice(feedback, draftMessage, 'warning');
  let previewUrl;

  function updateDraft() {
    draft.values = Object.fromEntries(fields.map((name) => [name, form.elements.namedItem(name).value]));
    save();
  }

  function showPhoto() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    preview.hidden = true;
    previewImage.removeAttribute('src');
    const file = photo.files[0];
    if (!file) return;
    const message = photoError(file);
    if (message) return fieldErrors(form, { photo: message });
    previewUrl = URL.createObjectURL(file);
    previewImage.src = previewUrl;
    preview.querySelector('figcaption span').textContent = file.name;
    preview.hidden = false;
  }

  form.addEventListener('input', updateDraft);
  photo.addEventListener('change', () => {
    fieldErrors(form);
    showPhoto();
  });
  preview.querySelector('button').addEventListener('click', () => {
    photo.value = '';
    fieldErrors(form);
    showPhoto();
    photo.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    updateDraft();
    const errors = validate(draft.values, photo.files[0], today);
    fieldErrors(form, errors);
    if (Object.keys(errors).length) {
      notice(feedback, 'Check the marked fields and try again.', 'error');
      return;
    }
    draft.attempted = true;
    draft.hadPhoto = Boolean(photo.files[0]);
    save();
    const formData = new FormData(form);
    if (!photo.files.length) formData.delete('photo');
    notice(feedback, 'Sending your report. Keep this page open until the reference number appears.');
    busy(button, true, 'Submitting…');
    try {
      const data = await api('/api/incidents', { method: 'POST', body: formData });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      receipt(data.report);
    } catch (error) {
      if (!error.status || error.status === 409 || error.status === 503) {
        try {
          const saved = await api(`/api/submissions/${encodeURIComponent(draft.id)}`);
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          return receipt(saved.report);
        } catch { /* Leave the draft and submission key available to retry. */ }
      }
      notice(feedback, error.message, 'error');
      fieldErrors(form, error.fields);
    } finally {
      busy(button, false);
    }
  });
}

function loadDraft(key) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key));
    return draft?.id && draft.values && typeof draft.values === 'object' ? draft : null;
  } catch {
    return null;
  }
}

function photoError(file) {
  if (!file) return '';
  if (!photoTypes.includes(file.type)) return 'Choose a JPG, PNG or WebP image.';
  if (!file.size || file.size > maxPhotoSize) return 'Choose a photo that is 5 MB or smaller.';
  return '';
}

function validate(values, file, today) {
  const errors = {};
  if (!values.barangay_id) errors.barangay_id = 'Select a barangay.';
  if (values.crop.trim().length < 2) errors.crop = 'Enter at least 2 characters.';
  if (!values.observed_on || values.observed_on < '1900-01-01' || values.observed_on > today) errors.observed_on = 'Enter a date on or before today.';
  if (!values.suspected_type) errors.suspected_type = 'Choose an option. Select Not sure if needed.';
  if (values.description.trim().length < 10) errors.description = 'Describe what you observed in at least 10 characters.';
  if (photoError(file)) errors.photo = photoError(file);
  return errors;
}
