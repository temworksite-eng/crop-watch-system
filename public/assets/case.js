import { api, busy, confirmAction, dateText, escapeHtml, fieldErrors, icon, loading, skeleton, notice, roleLabels, rolePaths, statusBadge, uploadApi } from './ui.js';

import { farmerGuidance } from './report-guidance.js';
import { translateFarmer, farmerText } from './farmer-copy.js';

const outcomeLabels = { update: 'Farmer update', outcome: 'Case outcome' };
const actionLabels = { clarify: 'Farmer reply', assessment: 'Technician assessment', review_note: 'Administrator review note', staff_message: 'Staff message', transfer: 'Case reassigned', release_update: 'Update to farmer', request_info: 'Information requested', reject: 'Report rejected', assign: 'Technician assigned', investigate: 'Investigation started', verify: 'Incident verified', resolve: 'Case resolved', close: 'Case closed', review: 'Review started' };
const success = {
  review: 'The report is now Under Review.',
  assign: 'The case was assigned and added to the technician’s queue.',
  reject: 'The case was rejected. The farmer can see the reason.',
  investigate: 'The case is now Under Investigation.',
  assessment: 'The internal assessment was saved for authorized staff.',
  release_update: 'Your update is now visible to the reporting farmer.',
  resolve: 'The case was resolved. The farmer can see the outcome.',
  request_info: 'The clarification request was shared with the farmer.',
  clarify: 'Your response was sent. The case returned to its previous review stage.',
  review_note: 'Your internal review note was saved.',
  staff_message: 'Your message was sent to the authorized case staff.',
  verify: 'The case is verified. The farmer can read the recorded reason.',
  close: 'The resolved case was closed.',
  transfer: 'The case was reassigned.',
};

export async function renderCase(main, profile, id, language = 'en') {
  main.innerHTML = skeleton('detail', 'Loading the case record…');
  const base = `/api/incidents/${encodeURIComponent(id)}`;
  const farmer = profile.role === 'farmer';
  const localNotice = (node, message = '', kind = '') => notice(node, farmer ? farmerText(message, language) : message, kind);
  const back = farmer ? '/farmer/reports' : rolePaths[profile.role] + '/reports';
  const backLabel = farmer ? 'My Reports' : profile.role === 'technician' ? 'My assignments' : 'Case queue';

  let data;
  async function getCase() {
    const current = await api(base);
    let technicians = [];
    let directoryError = '';
    if (profile.role === 'administrator' && (current.incident.status === 'Under Review' || (current.assignment && openAssignment(current.incident.status)))) {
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
    main.querySelector('button').addEventListener('click', () => renderCase(main, profile, id, language));
    return;
  }

  function draw(message = '') {
    const { incident, reporter, contacts, assignment, photos, media, events, history, findings, notes } = data;
    document.title = `${incident.reference_number} | CropWatch`;
    const guidance = farmerGuidance(incident.status);
    const question = history.find((entry) => entry.to_status === 'Needs More Information');
    const updates = findings.filter((finding) => finding.kind !== 'assessment');
    const assessments = findings.filter((finding) => finding.kind === 'assessment');
    const replies = events.filter((entry) => entry.action === 'clarify');
    const timeline = [...history.filter((entry) => entry.actor_role !== 'farmer' || entry.to_status === 'Submitted'),
      ...events.map((entry) => ({ ...entry, to_status: actionLabels[entry.action] || entry.action, remarks: entry.message,
        actor_role: entry.action === 'clarify' ? 'farmer' : undefined, attachments: media.filter((item) => item.event_id === entry.id) })),
      ...updates.map((finding) => ({
      to_status: outcomeLabels[finding.kind], created_at: finding.created_at, remarks: finding.farmer_message,
      actor_role: 'technician',
    }))].sort((a, b) => a.created_at.localeCompare(b.created_at));
    main.innerHTML = `
      <div class="work-heading case-heading"><div>
        <a class="back-link" href="${back}">← ${backLabel}</a>
        <p class="eyebrow">${incident.verified_at ? 'Verified incident' : 'Suspected incident'} · ${escapeHtml(incident.reference_number)}</p>
        <h1>${escapeHtml(incident.crop)}</h1><p>${escapeHtml(incident.location.label)} · ${escapeHtml(incident.suspected_type)}</p>
        ${incident.location.match === 'pending' ? '<p class="case-location-note">Location needs verification</p>' : ''}
      </div>${statusBadge(incident.status)}</div>
      ${farmer ? `<section class="status-guidance ${incident.status === 'Needs More Information' ? 'attention-urgent' : ''}" aria-label="What happens next">
        <h2>${escapeHtml(guidance.title)}</h2><p>${escapeHtml(guidance.message)}</p>
        ${incident.status === 'Needs More Information' ? `<blockquote class="long-text">${escapeHtml(question?.remarks || 'Read the latest request in the timeline below.')}</blockquote><a class="button primary" href="#case-actions">Reply to MAO ${icon('arrow')}</a>` : ''}
      </section>` : ''}
      <div id="case-feedback" class="notice" role="status" tabindex="-1" hidden></div>
      <div class="detail-layout">
        <div class="detail-stack">
          <section class="panel padded">
            <h2>Report details</h2>
            <dl class="detail-facts">
              <div><dt>Date observed</dt><dd>${dateText(incident.observed_on)}</dd></div>
              <div><dt>Submitted</dt><dd>${dateText(incident.created_at, true)}</dd></div>
              ${incident.verified_at ? `<div><dt>Verified</dt><dd>${dateText(incident.verified_at, true)}</dd></div>` : ''}
              ${incident.suspected_issue ? `<div><dt>Suspected issue</dt><dd>${escapeHtml(incident.suspected_issue)}</dd></div>` : ''}
              ${incident.location_notes ? `<div><dt>Approximate area</dt><dd>${escapeHtml(incident.location_notes)}</dd></div>` : ''}
              ${reporter ? `<div><dt>Reported by</dt><dd>${escapeHtml(reporter)}</dd></div>` : ''}
              ${!farmer && contacts?.farmer ? `<div><dt>Farmer contact</dt><dd class="contact-links"><strong>${escapeHtml(contacts.farmer)}</strong> <a href="tel:${escapeHtml(contacts.farmer)}">Call</a> <a href="sms:${escapeHtml(contacts.farmer)}">Text</a></dd></div>` : ''}
            </dl>
            ${incident.symptoms ? `<h3>Observed symptoms</h3><p class="long-text">${escapeHtml(incident.symptoms)}</p>` : ''}
            <h3>What the farmer observed</h3>
            <p class="long-text">${escapeHtml(incident.description)}</p>
            <div class="case-media-grid">${photos.map((photo) => photoCard(base, photo)).join('')}
              ${media.filter((item) => !item.event_id).map((item) => mediaCard(base, item)).join('')}</div>
            ${photos.length || media.some((item) => !item.event_id) ? '' : '<p class="hint photo-empty">No images or videos attached.</p>'}
            ${replies.length ? `<section class="reply-highlights" aria-labelledby="recent-replies"><h3 id="recent-replies">Farmer replies to information requests</h3>
              ${replies.map((reply) => `<article class="reply-highlight"><p class="hint"><strong>${escapeHtml(reply.author_name || 'Farmer')}</strong> · ${dateText(reply.created_at, true)}</p>
                <p class="long-text">${escapeHtml(reply.message)}</p>
                <div class="case-media-grid">${media.filter((item) => item.event_id === reply.id).map((item) => mediaCard(base, item)).join('')}</div></article>`).join('')}
              </section>` : ''}
          </section>
          ${farmer ? '' : `<section class="panel padded">
            <div class="heading-with-icon"><span class="panel-icon">${icon('lock')}</span><div><h2>Internal assessments</h2><p class="hint">Visible to authorized staff on this case.</p></div></div>
            ${assessments.length ? assessments.map((finding) => findingCard('Technician assessment', finding.assessment, finding.created_at, finding.recommendations)).join('')
              : '<p class="muted">No internal assessment has been recorded yet.</p>'}
            ${notes.length ? '<h3>Review notes</h3>' + notes.map((note) => findingCard('Review note · ' + (note.author_name || 'Authorized staff'), note.message, note.created_at)).join('') : ''}
          </section>`}
        </div>
        <div class="detail-stack">
          ${assignment ? assignmentCard(assignment, contacts?.technician) : ''}
          ${actions(data, profile, assessments.length > 0)}
          <section class="panel padded"><h2>Case timeline</h2>
            ${timeline.length ? `<ol class="timeline">${timeline.map((item) => timelineItem(item, base)).join('')}</ol>` : '<p class="muted">No activity to display.</p>'}
          </section>
        </div>
      </div>`;

    if (farmer) translateFarmer(main, language);
    const feedback = main.querySelector('#case-feedback');
    if (message) {
      localNotice(feedback, message);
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
    if (retry) retry.addEventListener('click', () => renderCase(main, profile, id, language));
    for (const form of main.querySelectorAll('form[data-action]')) {
      form.dataset.actionKey = crypto.randomUUID();
      attachEvidencePreview(form);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        if (button.disabled) return;
        const payload = new FormData(form);
        payload.set('action', form.dataset.action);
        payload.set('action_key', form.dataset.actionKey);
        const selectedFiles = [...(form.querySelector('input[name=evidence]')?.files || [])];
        if (selectedFiles.length > 5 || selectedFiles.filter((file) => file.type.startsWith('image/')).length > 5 || selectedFiles.some((file) => !file.size || file.size > (file.type.startsWith('image/') ? 5 : 20) * 1024 * 1024 || !['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(file.type))) {
          localNotice(feedback, 'Attach at most five JPG/PNG/WebP images (5 MB each) or MP4/WebM videos (20 MB each).', 'error');
          feedback.focus(); return;
        }
        const otherButtons = [...main.querySelectorAll('form[data-action] [type=submit]')].filter((item) => item !== button && !item.disabled);
        for (const item of otherButtons) item.disabled = true;
        notice(feedback);
        fieldErrors(form);
        busy(button, true, 'Saving action…');
        let saved = false;
        try {
          if (['reject', 'close', 'verify'].includes(form.dataset.action)
              && !await confirmAction('Confirm case decision', 'This decision and its explanation will appear in the case timeline.', 'Record decision')) return;
          const progress = form.querySelector('progress');
          progress.parentElement.hidden = false;
          const progressLabel = form.querySelector('.action-progress-label');
          const result = await uploadApi(`${base}/actions`, payload, (percent) => {
            progress.value = percent; progressLabel.textContent = percent === 100 ? 'Upload sent; saving action…' : `${percent}% sent`;
          });
          saved = true;
          data = await getCase();
          draw(success[form.dataset.action]);
        } catch (error) {
          localNotice(feedback, saved ? 'Your change was saved. Reload this page to see the updated case.' : error.message, 'error');
          if (saved || error.status === 409) feedback.focus();
          fieldErrors(form, error.fields);
        } finally {
          busy(button, false);
          if (form.isConnected) form.querySelector('.upload-progress').hidden = true;
          for (const item of otherButtons) item.disabled = false;
          if (saved && button.isConnected) {
            for (const item of main.querySelectorAll('form[data-action] [type=submit]')) item.disabled = true;
          }
        }
      });
    }
  }

  draw();
  if (location.hash === '#case-actions') main.querySelector('#case-actions')?.focus();
}

function timelineItem(entry, base) {
  return `<li><span class="timeline-dot" aria-hidden="true"></span><div>
    <strong>${escapeHtml(entry.to_status)}</strong><time datetime="${escapeHtml(entry.created_at)}">${dateText(entry.created_at, true)}</time>
    ${entry.actor_name || entry.actor_role ? `<p class="hint">${escapeHtml(entry.actor_name || roleLabels[entry.actor_role])}</p>` : ''}
    ${entry.rejection_reason || entry.remarks ? `<p class="long-text">${escapeHtml(entry.rejection_reason || entry.remarks)}</p>` : ''}
    ${entry.attachments?.length ? `<div class="case-media-grid">${entry.attachments.map((item) => mediaCard(base, item)).join('')}</div>` : ''}</div></li>`;
}

function photoCard(base, photo) {
  const url = `${base}/photos/${encodeURIComponent(photo.id)}`;
  return `<figure class="case-photo" data-source="${url}"><img src="${url}" alt="Photo attached to the suspected incident report">
    <figcaption><span>Report photo</span><a class="text-link" href="${url}" target="_blank" rel="noopener">Open photo <span aria-hidden="true">↗</span></a>
    <button type="button" class="button outline" hidden>Retry photo preview</button></figcaption></figure>`;
}

function assignmentCard(assignment, phone) {
  return `<section class="panel padded"><h2>Assignment</h2><p><strong>${escapeHtml(assignment.technician_name)}</strong></p>
    <p class="hint">Assigned by ${escapeHtml(assignment.administrator_name)} · ${dateText(assignment.assigned_at, true)}</p>
    ${assignment.remarks ? `<p class="long-text">${escapeHtml(assignment.remarks)}</p>` : ''}
    ${phone ? `<p class="contact-links"><strong>${escapeHtml(phone)}</strong> <a href="tel:${escapeHtml(phone)}">Call technician</a> <a href="sms:${escapeHtml(phone)}">Text</a></p>` : ''}</section>`;
}

function findingCard(label, message, timestamp, recommendation) {
  return `<article class="finding"><div><h3>${escapeHtml(label)}</h3><time datetime="${escapeHtml(timestamp)}">${dateText(timestamp, true)}</time></div>
    <p class="long-text">${escapeHtml(message)}</p>
    ${recommendation ? `<h4>Recommendations</h4><p class="long-text">${escapeHtml(recommendation)}</p>` : ''}</article>`;
}

function openAssignment(status) {
  return ['Assigned', 'Under Investigation', 'Needs More Information', 'Verified'].includes(status);
}

function actionDetails(title, content) {
  return `<details class="action-details"><summary>${title}</summary>${content}</details>`;
}

function technicianDirectory(data, action) {
  const choices = data.technicians.filter(({ id }) => id !== data.assignment?.technician_id);
  if (data.directoryError) return `<p class="notice error">${escapeHtml(data.directoryError)}</p><button class="button outline" id="retry-directory" type="button">Retry technician list</button>`;
  if (!choices.length) return '<p class="muted">No other active technicians are available.</p>';
  const transfer = action === 'transfer';
  const directory = `<div class="field"><label for="${action}-technician">Agricultural technician</label>
    <select id="${action}-technician" name="technician_id" required><option value="">Select a technician</option>
    ${choices.map(({ id, full_name }) => `<option value="${escapeHtml(id)}">${escapeHtml(full_name)}</option>`).join('')}</select>
    <p class="field-error" data-error="technician_id" id="${action}-technician-error" hidden></p></div>`;
  return actionForm(action, transfer ? 'Reassign technician' : 'Assign technician',
    directory + textField(action, transfer ? 'Reason for reassignment' : 'Internal assignment remarks (optional)', 1000, transfer));
}

function actions(data, profile, assessed) {
  const { status } = data.incident;
  const reject = () => actionDetails('Reject this report', '<p class="hint">The farmer can see the reason.</p>'
    + actionForm('reject', 'Reject report', textField('reject', 'Reason for rejection', 1000), 'danger'));
  const request = () => actionDetails('Request more information',
    actionForm('request_info', 'Send request', textField('request_info', 'What details should the farmer add?', 2000)));
  let content = '';

  if (profile.role === 'farmer' && status === 'Needs More Information') {
    content = '<p>Read the clarification request in the case timeline and reply below.</p>'
      + actionForm('clarify', 'Send additional information', textField('clarify', 'Your response', 2000));
  } else if (profile.role === 'administrator') {
    if (status === 'Submitted') content = '<p>Mark the report Under Review to begin triage.</p>' + actionForm('review', 'Start review');
    if (status === 'Under Review') content = '<h3>Assign this case</h3>' + technicianDirectory(data, 'assign') + request() + reject();
    if (['Under Review', 'Needs More Information'].includes(status)) content += actionDetails('Add internal review note',
      actionForm('review_note', 'Save note', textField('review_note', 'Staff-only note', 2000)));
    if (data.assignment && openAssignment(status)) content += actionDetails('Reassign this case', technicianDirectory(data, 'transfer'));
    if (status === 'Resolved') content = actionDetails('Close resolved case',
      actionForm('close', 'Close case', textField('close', 'Reason for closure', 2000)));
  } else if (profile.role === 'technician') {
    if (status === 'Assigned') content = '<p>Start investigating to add an assessment and share updates.</p>' + actionForm('investigate', 'Start investigation');
    if (['Under Investigation', 'Verified'].includes(status)) {
      content = '<h3>Record an internal assessment</h3><p class="hint">Authorized staff can read these notes.</p>'
        + actionForm('assessment', 'Save assessment', textField('assessment', 'Assessment', 2000)
          + textField('assessment', 'Recommendations (optional)', 2000, false, 'recommendations'))
        + actionDetails('Release a farmer update', actionForm('release_update', 'Release update', textField('release_update', 'Update for the farmer', 2000)));
      if (status === 'Under Investigation') {
        content += request() + reject() + actionDetails('Verify this incident', assessed
          ? actionForm('verify', 'Verify incident', textField('verify', 'Evidence and reason for verification', 2000))
          : '<p class="muted">Record an internal assessment before verifying.</p>');
      }
      content += actionDetails('Resolve this case', assessed
        ? actionForm('resolve', 'Resolve case', textField('resolve', 'Documented outcome for the farmer', 2000))
        : '<p class="muted">Record an internal assessment before resolving.</p>');
    }
  }
  if (data.assignment && ['administrator','technician'].includes(profile.role) && !['Rejected','Closed'].includes(status)) {
    const admin = profile.role === 'administrator';
    content += actionDetails(admin ? 'Message or request work from technician' : 'Message the administrator',
      actionForm('staff_message', 'Send staff message',
        textField('staff_message', admin ? 'Instructions or message to technician' : 'Reply or request to administrator', 2000)));
  }
  return content ? `<section class="panel padded case-actions" id="case-actions" tabindex="-1"><h2>Case actions</h2>${content}</section>` : '';
}

function actionForm(action, label, content = '', style = 'primary') {
  return `<form method="post" enctype="multipart/form-data" data-action="${action}">${content}
    <div class="field"><label for="evidence-${action}">Evidence: images or videos (optional)</label>
    <input id="evidence-${action}" type="file" name="evidence" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple>
    <p class="hint">Up to 5 files. Images 5 MB each; MP4/WebM videos 20 MB each.</p>
    <div class="action-file-preview" aria-live="polite"></div></div>
    <div class="upload-progress" role="status" hidden><progress max="100" value="0"></progress><span class="action-progress-label"></span></div>
    <button type="submit" class="button ${style}">${label}</button></form>`;
}

function textField(action, label, max, required = true, name = 'message') {
  const id = `${action}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label>
    <textarea id="${id}" name="${name}" maxlength="${max}" ${required ? 'required minlength="3"' : ''}></textarea>
    <p class="field-error" id="${id}-error" data-error="${name}" hidden></p></div>`;
}


function mediaCard(base, item) {
  const source = `${base}/media/${encodeURIComponent(item.id)}`;
  const video = item.content_type.startsWith('video/');
  return `<figure class="case-media-card">${video
    ? `<video controls playsinline preload="metadata" aria-label="Case video evidence"><source src="${source}" type="${escapeHtml(item.content_type)}">Video playback is unavailable in this browser.</video>`
    : `<a href="${source}" target="_blank" rel="noopener" aria-label="View case image"><img src="${source}" loading="lazy" alt="Image evidence attached to this report or action"></a>`}
    <figcaption>${video ? 'Video evidence' : 'Image evidence'} · ${dateText(item.created_at, true)}</figcaption></figure>`;
}

function attachEvidencePreview(form) {
  const input = form.querySelector('input[name=evidence]');
  const container = form.querySelector('.action-file-preview');
  const show = () => {
    container.replaceChildren();
    [...input.files].forEach((file, index) => {
      const line = document.createElement('p');
      const name = document.createElement('span');
      name.textContent = `${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} MB)`;
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'button quiet'; remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${file.name}`);
      remove.addEventListener('click', () => {
        const transfer = new DataTransfer();
        [...input.files].forEach((item, i) => { if (i !== index) transfer.items.add(item); });
        input.files = transfer.files;
        show();
      });
      line.append(name, remove); container.append(line);
    });
  };
  input.addEventListener('change', show);
}
