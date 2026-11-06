import { api, busy, dateText, escapeHtml, fieldErrors, icon, loading, notice, rolePaths, statusBadge } from './ui.js';

const outcomeLabels = { update: 'Farmer update', outcome: 'Case outcome' };
const success = {
  review: 'The report is now Under Review.',
  assign: 'The case was assigned and added to the technician’s queue.',
  reject: 'The case was rejected. The farmer can see the reason.',
  investigate: 'The case is now Under Investigation.',
  assessment: 'The internal assessment was saved for authorized staff.',
  release_update: 'Your update is now visible to the reporting farmer.',
  resolve: 'The case was resolved. The farmer can see the outcome.',
};

export async function renderCase(main, profile, id) {
  main.innerHTML = loading('Loading the case record…');
  const base = `/api/incidents/${encodeURIComponent(id)}`;
  const farmer = profile.role === 'farmer';
  const back = farmer ? '/farmer/reports' : rolePaths[profile.role];
  const backLabel = farmer ? 'My Reports' : profile.role === 'technician' ? 'My assignments' : 'Case queue';

  let data;
  async function getCase() {
    const current = await api(base);
    let technicians = [];
    let directoryError = '';
    if (profile.role === 'administrator' && current.incident.status === 'Under Review') {
      try {
        ({ technicians } = await api('/api/technicians'));
      } catch (error) {
        directoryError = error.message;
      }
    }
    return { ...current, technicians, directoryError };
  }

  try {
    data = await getCase();
  } catch (error) {
    main.innerHTML = `<div class="panel padded"><h1>Case unavailable</h1>
      <p class="notice error" role="status">${escapeHtml(error.message)}</p>
      <div class="button-row"><button class="button primary" type="button">Retry loading the case</button>
      <a class="button outline" href="${back}">Return to ${backLabel}</a></div></div>`;
    main.querySelector('button').addEventListener('click', () => renderCase(main, profile, id));
    return;
  }

  function draw(message = '') {
    const { incident, reporter, assignment, photos, history, findings } = data;
    document.title = `${incident.reference_number} | CropWatch`;
    const updates = findings.filter((finding) => finding.kind !== 'assessment');
    const assessments = findings.filter((finding) => finding.kind === 'assessment');
    main.innerHTML = `
      <div class="work-heading case-heading"><div>
        <a class="back-link" href="${back}">← ${backLabel}</a>
        <p class="eyebrow"><span class="dash"></span> Suspected incident · ${escapeHtml(incident.reference_number)}</p>
        <h1>${escapeHtml(incident.crop)}</h1><p>${escapeHtml(incident.barangay?.name)} · ${escapeHtml(incident.suspected_type)}</p>
      </div>${statusBadge(incident.status)}</div>
      <div id="case-feedback" class="notice" role="status" tabindex="-1" hidden></div>
      <div class="detail-layout">
        <div class="detail-stack">
          <section class="panel padded">
            <h2>Report details</h2>
            <dl class="detail-facts">
              <div><dt>Date observed</dt><dd>${dateText(incident.observed_on)}</dd></div>
              <div><dt>Submitted</dt><dd>${dateText(incident.created_at, true)}</dd></div>
              ${reporter ? `<div><dt>Reported by</dt><dd>${escapeHtml(reporter)}</dd></div>` : ''}
            </dl>
            <h3>What the farmer observed</h3>
            <p class="long-text">${escapeHtml(incident.description)}</p>
            ${photos.map((photo) => photoCard(base, photo)).join('')}
            ${photos.length ? '' : '<p class="hint photo-empty">No photo was attached.</p>'}
          </section>
          <section class="panel padded">
            <h2>Updates for the farmer</h2>
            ${updates.length ? updates.map((finding) => findingCard(outcomeLabels[finding.kind], finding.farmer_message, finding.created_at)).join('')
              : '<p class="muted">No farmer updates have been released for this case yet.</p>'}
          </section>
          ${farmer ? '' : `<section class="panel padded">
            <div class="heading-with-icon"><span class="panel-icon">${icon('lock')}</span><div><h2>Internal assessments</h2><p class="hint">Visible to authorized staff on this case.</p></div></div>
            ${assessments.length ? assessments.map((finding) => findingCard('Technician assessment', finding.assessment, finding.created_at, finding.recommendations)).join('')
              : '<p class="muted">No internal assessment has been recorded yet.</p>'}
          </section>`}
        </div>
        <div class="detail-stack">
          ${assignment ? assignmentCard(assignment) : ''}
          ${actions(data, profile, assessments.length > 0)}
          <section class="panel padded"><h2>Status history</h2>
            ${history.length ? `<ol class="timeline">${history.map(timelineItem).join('')}</ol>` : '<p class="muted">No status changes to display.</p>'}
          </section>
        </div>
      </div>`;

    const feedback = main.querySelector('#case-feedback');
    if (message) {
      notice(feedback, message);
      feedback.focus();
    }

    for (const photo of main.querySelectorAll('.case-photo')) {
      const image = photo.querySelector('img');
      const button = photo.querySelector('button');
      const onError = () => {
        image.hidden = true;
        button.hidden = false;
        button.textContent = 'Retry photo preview';
      };
      image.addEventListener('error', onError);
      if (image.complete && image.naturalWidth === 0) onError();
      button.addEventListener('click', () => {
        button.hidden = true;
        image.hidden = false;
        image.src = `${photo.dataset.source}?retry=${Date.now()}`;
      });
    }

    const retry = main.querySelector('#retry-directory');
    if (retry) retry.addEventListener('click', () => renderCase(main, profile, id));
    for (const form of main.querySelectorAll('form[data-action]')) {
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        if (button.disabled) return;
        const payload = { action: form.dataset.action, ...Object.fromEntries(new FormData(form)) };
        const otherButtons = [...main.querySelectorAll('form[data-action] [type=submit]')].filter((item) => item !== button && !item.disabled);
        for (const item of otherButtons) item.disabled = true;
        notice(feedback);
        fieldErrors(form);
        busy(button, true, 'Saving…');
        let saved = false;
        try {
          await api(`${base}/actions`, { method: 'POST', body: payload });
          saved = true;
          data = await getCase();
          draw(success[payload.action]);
        } catch (error) {
          notice(feedback, saved ? 'Your change was saved. Reload this page to see the updated case.' : error.message, 'error');
          if (saved || error.status === 409) feedback.focus();
          fieldErrors(form, error.fields);
        } finally {
          busy(button, false);
          for (const item of otherButtons) item.disabled = false;
          if (saved && button.isConnected) {
            for (const item of main.querySelectorAll('form[data-action] [type=submit]')) item.disabled = true;
          }
        }
      });
    }
  }

  draw();
}

function timelineItem(entry) {
  return `<li><span class="timeline-dot" aria-hidden="true"></span><div>
    <strong>${escapeHtml(entry.to_status)}</strong><time datetime="${escapeHtml(entry.created_at)}">${dateText(entry.created_at, true)}</time>
    ${entry.rejection_reason ? `<p class="long-text">${escapeHtml(entry.rejection_reason)}</p>` : ''}</div></li>`;
}

function photoCard(base, photo) {
  const url = `${base}/photos/${encodeURIComponent(photo.id)}`;
  return `<figure class="case-photo" data-source="${url}"><img src="${url}" alt="Photo attached to the suspected incident report">
    <figcaption><span>Report photo</span><a class="text-link" href="${url}" target="_blank" rel="noopener">Open photo <span aria-hidden="true">↗</span></a>
    <button type="button" class="button outline" hidden>Retry photo preview</button></figcaption></figure>`;
}

function assignmentCard(assignment) {
  return `<section class="panel padded"><h2>Assignment</h2><p><strong>${escapeHtml(assignment.technician_name)}</strong></p>
    <p class="hint">Assigned by ${escapeHtml(assignment.administrator_name)} · ${dateText(assignment.assigned_at, true)}</p>
    ${assignment.remarks ? `<p class="long-text">${escapeHtml(assignment.remarks)}</p>` : ''}</section>`;
}

function findingCard(label, message, timestamp, recommendation) {
  return `<article class="finding"><div><h3>${label}</h3><time datetime="${escapeHtml(timestamp)}">${dateText(timestamp, true)}</time></div>
    <p class="long-text">${escapeHtml(message)}</p>
    ${recommendation ? `<h4>Recommendations</h4><p class="long-text">${escapeHtml(recommendation)}</p>` : ''}</article>`;
}

function actions(data, profile, assessed) {
  const status = data.incident.status;
  let content = '';
  if (profile.role === 'administrator' && status === 'Submitted') {
    content = `<p>Mark the report Under Review before assigning it or recording a rejection.</p>
      ${actionForm('review', 'Start review')}`;
  } else if (profile.role === 'administrator' && status === 'Under Review') {
    const directory = data.technicians.length ? `
      <div class="field"><label for="technician_id">Agricultural technician</label>
      <select id="technician_id" name="technician_id" required><option value="">Select a technician</option>
      ${data.technicians.map(({ id, full_name }) => `<option value="${escapeHtml(id)}">${escapeHtml(full_name)}</option>`).join('')}</select>
      <p class="field-error" data-error="technician_id" id="technician_id-error" hidden></p></div>` : '';
    content = `
      <h3>Assign this case</h3>
      ${data.directoryError ? `<p class="notice error">${escapeHtml(data.directoryError)}</p><button class="button outline" id="retry-directory" type="button">Retry technician list</button>`
        : data.technicians.length ? actionForm('assign', 'Assign technician', directory + textField('assign', 'Internal assignment remarks (optional)', 1000, false))
          : '<p class="muted">No technicians are available. Ask your project lead to set up a fictional technician account.</p>'}
      <details class="action-details"><summary>Reject this report</summary>
        <p class="hint">The farmer will see the reason. Rejection closes the case.</p>
        ${actionForm('reject', 'Reject report', textField('reject', 'Reason for rejection', 1000), 'danger')}</details>`;
  } else if (profile.role === 'technician' && status === 'Assigned') {
    content = `<p>Start the investigation to add an assessment and share case updates.</p>${actionForm('investigate', 'Start investigation')}`;
  } else if (profile.role === 'technician' && status === 'Under Investigation') {
    content = `
      <h3>Record an internal assessment</h3><p class="hint">Authorized staff can read these notes.</p>
      ${actionForm('assessment', 'Save internal assessment', textField('assessment', 'Assessment', 2000) + textField('assessment', 'Recommendations (optional)', 2000, false, 'recommendations'))}
      <details class="action-details" open><summary>Release a farmer update</summary>
        <p class="hint">Share only the information you want the farmer to see.</p>
        ${actionForm('release_update', 'Release update', textField('release_update', 'Update for the farmer', 2000))}</details>
      <details class="action-details"><summary>Resolve this case</summary>
        <p class="hint">${assessed ? 'The farmer can read the documented outcome after you resolve the case.' : 'Record an internal assessment first, then enter the outcome to close the case.'}</p>
        ${assessed ? actionForm('resolve', 'Resolve case', textField('resolve', 'Documented outcome for the farmer', 2000)) : ''}</details>`;
  }
  return content ? `<section class="panel padded case-actions"><h2>Case actions</h2>${content}</section>` : '';
}

function actionForm(action, label, content = '', style = 'primary') {
  return `<form method="post" data-action="${action}">${content}<button type="submit" class="button ${style}">${label}</button></form>`;
}

function textField(action, label, max, required = true, name = 'message') {
  const id = `${action}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label>
    <textarea id="${id}" name="${name}" maxlength="${max}" ${required ? 'required minlength="3"' : ''}></textarea>
    <p class="field-error" id="${id}-error" data-error="${name}" hidden></p></div>`;
}
