import { newKey } from './ids.js';
import { api, busy, confirmAction, dateText, escapeHtml, fieldErrors, icon, loading, notice, roleLabels, rolePaths, statusBadge } from './ui.js';

import { mediaPickerMarkup, mountMediaPicker, mediaCards, bindMediaViewers } from './media-picker.js';
import { farmerGuidance } from './report-guidance.js';

const outcomeLabels = { update: 'Farmer update', outcome: 'Case outcome' };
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
  verify: 'The case is verified. The farmer can read the recorded reason.',
  close: 'The resolved case was closed.',
  transfer: 'The case was reassigned.',
  staff_message: 'Your staff message was saved and the relevant staff were notified.',
  work_request: 'The work request was sent to the assigned technician.',
  work_complete: 'The work response was saved and the administrators were notified.',
};

export async function renderCase(main, profile, id) {
  main.innerHTML = loading('Loading the case record…');
  const base = `/api/incidents/${encodeURIComponent(id)}`;
  const farmer = profile.role === 'farmer';
  const back = farmer ? '/farmer/reports' : rolePaths[profile.role] + '/reports';
  const backLabel = farmer ? 'My Reports' : profile.role === 'technician' ? 'My assignments' : 'Case queue';

  let data;
  let pickers = [];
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
    main.querySelector('button').addEventListener('click', () => renderCase(main, profile, id));
    return;
  }

  function draw(message = '') {
    pickers.forEach(picker => picker.dispose()); pickers = [];
    const { incident, reporter, assignment, photos, history, findings, notes, actions: events = [], attachments = [], contacts = [] } = data;
    document.title = `${incident.reference_number} | CropWatch`;
    const guidance = farmerGuidance(incident.status);
    const question = history.find((entry) => entry.to_status === 'Needs More Information');
    const updates = findings.filter((finding) => finding.kind !== 'assessment');
    const assessments = findings.filter((finding) => finding.kind === 'assessment');
    const reportMedia = attachments.filter(item => !item.action_id);
    const eventMedia = eventId => attachments.filter(item => item.action_id === eventId);
    const replies = [...events.filter(event => event.action_type === 'clarify').map(event => ({ ...event, text: event.message })),
      ...history.filter(entry => !entry.case_action_id && entry.from_status === 'Needs More Information' && entry.actor_role === 'farmer').map(entry => ({ ...entry, text: entry.remarks, actor_name: reporter || 'Reporting farmer' }))];
    const timeline = [...history.filter(entry => !entry.case_action_id), ...events.map(event => ({ ...event, to_status: actionTitles[event.action_type] || event.status_after, remarks: event.message, action_id: event.id, attachments: eventMedia(event.id) })), ...updates.filter(finding => !finding.case_action_id).map((finding) => ({
      to_status: outcomeLabels[finding.kind], created_at: finding.created_at, remarks: finding.farmer_message,
      actor_role: 'technician',
    }))].sort((a, b) => a.created_at.localeCompare(b.created_at));
    main.innerHTML = `
      <div class="work-heading case-heading"><div>
        <a class="back-link" href="${back}">← ${backLabel}</a>
        <p class="eyebrow"><span>${incident.verified_at ? 'Verified incident' : 'Suspected incident'}</span> · <span data-user-content>${escapeHtml(incident.reference_number)}</span></p>
        <h1 data-user-content>${escapeHtml(incident.crop)}</h1><p><span data-user-content>${escapeHtml(incident.location.label)}</span> · <span>${escapeHtml(incident.suspected_type)}</span></p>
        ${incident.location.match === 'pending' ? '<p class="case-location-note">Location needs verification</p>' : ''}
      </div>${statusBadge(incident.status)}</div>
      ${farmer ? `<section class="status-guidance ${incident.status === 'Needs More Information' ? 'attention-urgent' : ''}" aria-label="What happens next">
        <h2>${escapeHtml(guidance.title)}</h2><p>${escapeHtml(guidance.message)}</p>
        ${incident.status === 'Needs More Information' ? `<blockquote class="long-text" data-user-content>${escapeHtml(question?.remarks || 'Read the latest request in the timeline below.')}</blockquote><a class="button primary" href="#case-actions">Reply to MAO ${icon('arrow')}</a>` : ''}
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
              ${incident.suspected_issue ? `<div><dt>Suspected issue</dt><dd data-user-content>${escapeHtml(incident.suspected_issue)}</dd></div>` : ''}
              ${incident.location_notes ? `<div><dt>Approximate area</dt><dd data-user-content>${escapeHtml(incident.location_notes)}</dd></div>` : ''}
              ${reporter ? `<div><dt>Reported by</dt><dd data-user-content>${escapeHtml(reporter)}</dd></div>` : ''}
            </dl>
            ${incident.symptoms ? `<h3>Observed symptoms</h3><p class="long-text" data-user-content>${escapeHtml(incident.symptoms)}</p>` : ''}
            <h3>What the farmer observed</h3>
            <p class="long-text" data-user-content>${escapeHtml(incident.description)}</p>
            ${contactsCard(contacts)}
            ${photos.map((photo) => photoCard(base, photo)).join('')}
            ${mediaCards(reportMedia, base)}
            ${photos.length || reportMedia.length ? '' : '<p class="hint photo-empty">No attachment was added.</p>'}
            <section id="farmer-replies" class="farmer-replies"><h3>Farmer replies</h3>
              ${replies.length ? replies.map(reply => `<article class="farmer-reply"><p><strong data-user-content>${escapeHtml(reply.actor_name || 'Reporting farmer')}</strong> · <time>${dateText(reply.created_at, true)}</time></p><p class="long-text" data-user-content>${escapeHtml(reply.text)}</p>${mediaCards(reply.id ? eventMedia(reply.id) : [], base)}</article>`).join('') : '<p class="muted">No additional reply has been sent.</p>'}</section>
          </section>
          ${farmer ? '' : `<section class="panel padded">
            <div class="heading-with-icon"><span class="panel-icon">${icon('lock')}</span><div><h2>Internal assessments</h2><p class="hint">Visible to authorized staff on this case.</p></div></div>
            ${assessments.length ? assessments.map((finding) => findingCard('Technician assessment', finding.assessment, finding.created_at, finding.recommendations) + mediaCards(eventMedia(finding.case_action_id), base)).join('')
              : '<p class="muted">No internal assessment has been recorded yet.</p>'}
            ${notes.some(note => !note.case_action_id) ? '<h3>Review notes</h3>' + notes.filter(note => !note.case_action_id).map((note) => findingCard('Review note · ' + (note.author_name || 'Authorized staff'), note.message, note.created_at)).join('') : ''}
          </section>`}
        </div>
        <div class="detail-stack">
          ${assignment ? assignmentCard(assignment) : ''}
          ${actions(data, profile, assessments.length > 0)}
          ${farmer ? '' : communication(data, profile, base)}
          <section class="panel padded"><h2>Case timeline</h2>
            ${timeline.length ? `<ol class="timeline">${timeline.map(entry => timelineItem(entry, mediaCards(entry.attachments || (entry.to_status === 'Submitted' ? reportMedia : []), base))).join('')}</ol>` : '<p class="muted">No activity to display.</p>'}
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

    bindMediaViewers(main.querySelector('.detail-layout'));
    const retry = main.querySelector('#retry-directory');
    if (retry) retry.addEventListener('click', () => renderCase(main, profile, id));
    for (const form of main.querySelectorAll('form[data-action]')) {
      const related = form.elements.related_action_id?.value || '';
      const storageKey = `cropwatch:case-action:${profile.id}:${id}:${form.dataset.action}:${related}`;
      let draft;
      try { draft = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* unavailable storage */ }
      draft ||= { key: newKey(), values: {}, media: [] };
      for (const [name, value] of Object.entries(draft.values || {})) {
        if (form.elements[name] && name !== 'media') form.elements[name].value = value;
      }
      const persist = () => {
        draft.values = Object.fromEntries([...form.elements].filter(control => control.name && control.name !== 'media' && !['submit','button'].includes(control.type)).map(control => [control.name, control.value]));
        try { sessionStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* Text remains in this open form. */ }
      };
      const picker = mountMediaPicker(form.querySelector('[data-picker]'), { scopeKey: draft.key, incidentId: id,
        restored: draft.media || [], recover: Boolean(draft.attempted), onChange: media => { draft.media = media; persist(); } });
      pickers.push(picker);
      form.addEventListener('input', persist);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const button = form.querySelector('[type=submit]');
        if (button.disabled) return;
        persist();
        const payload = { action: form.dataset.action, ...draft.values, action_key: draft.key };
        const otherButtons = [...main.querySelectorAll('form[data-action] [type=submit]')].filter(item => item !== button && !item.disabled);
        for (const item of otherButtons) item.disabled = true;
        notice(feedback); fieldErrors(form); busy(button, true, 'Saving case action…');
        let saved = false;
        const fields = form.querySelector('.action-form-fields');
        fields.disabled = true;
        try {
          if (draft.attempted) {
            try {
              await api(`${base}/actions/${draft.key}`);
              saved = true;
            } catch (error) { if (error.status !== 404) throw error; }
          }
          if (!saved) {
            if (['reject', 'close', 'verify'].includes(payload.action)
                && !await confirmAction('Confirm case decision', 'This decision and its explanation will appear in the case timeline.', 'Record decision')) return;
            draft.attempted = true; persist();
            payload.media_ids = await picker.upload();
            await api(`${base}/actions`, { method: 'POST', body: payload });
            saved = true;
          }
          try { sessionStorage.removeItem(storageKey); } catch { /* saved server record remains */ }
          data = await getCase();
          draw(success[payload.action]);
          dispatchEvent(new Event('cropwatch:notifications-read'));
        } catch (error) {
          notice(feedback, saved ? 'Your change was saved. Reload this page to see the updated case.'
            : error.message + ' Your text and uploaded attachments are kept for retry in this browser.', 'error');
          feedback.focus(); fieldErrors(form, error.fields);
        } finally {
          fields.disabled = false;
          if (button.isConnected) busy(button, false);
          for (const item of otherButtons) item.disabled = false;
          if (saved && button.isConnected) for (const item of main.querySelectorAll('form[data-action] [type=submit]')) item.disabled = true;
        }
      });
    }
  }

  draw();
  const target = location.hash.slice(1);
  if (/^(case-actions|action-[a-f0-9-]+)$/.test(target)) document.getElementById(target)?.focus();
}

function timelineItem(entry, media = '') {
  return `<li ${entry.action_id ? `id="action-${escapeHtml(entry.action_id)}" tabindex="-1"` : ''}><span class="timeline-dot" aria-hidden="true"></span><div>
    <strong>${escapeHtml(entry.to_status)}</strong><time datetime="${escapeHtml(entry.created_at)}">${dateText(entry.created_at, true)}</time>
    ${entry.actor_name || entry.actor_role ? `<p class="hint"><span data-user-content>${escapeHtml(entry.actor_name || roleLabels[entry.actor_role])}</span></p>` : ''}
    ${entry.rejection_reason || entry.remarks ? `<p class="long-text" data-user-content>${escapeHtml(entry.rejection_reason || entry.remarks)}</p>` : ''}${media}</div></li>`;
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
  return `<article class="finding"><div><h3>${escapeHtml(label)}</h3><time datetime="${escapeHtml(timestamp)}">${dateText(timestamp, true)}</time></div>
    <p class="long-text" data-user-content>${escapeHtml(message)}</p>
    ${recommendation ? `<h4>Recommendations</h4><p class="long-text" data-user-content>${escapeHtml(recommendation)}</p>` : ''}</article>`;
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
  return content ? `<section class="panel padded case-actions" id="case-actions" tabindex="-1"><h2>Case actions</h2>${content}</section>` : '';
}

function actionForm(action, label, content = '', style = 'primary', related = '') {
  const pickerId = 'media-' + action + (related ? '-' + related : '');
  return `<form method="post" data-action="${action}">${related ? `<input type="hidden" name="related_action_id" value="${escapeHtml(related)}">` : ''}<fieldset class="action-form-fields">${content}${mediaPickerMarkup(pickerId)}</fieldset><button type="submit" class="button ${style}">${label}</button></form>`;
}

function textField(action, label, max, required = true, name = 'message') {
  const id = `${action}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label>
    <textarea id="${id}" name="${name}" maxlength="${max}" ${required ? 'required minlength="3"' : ''}></textarea>
    <p class="field-error" id="${id}-error" data-error="${name}" hidden></p></div>`;
}

const actionTitles = {
  review: 'Review started', assign: 'Technician assigned', transfer: 'Technician reassigned', reject: 'Report rejected',
  investigate: 'Investigation started', assessment: 'Internal assessment', release_update: 'Farmer update',
  request_info: 'More information requested', clarify: 'Farmer reply', verify: 'Verification recorded',
  resolve: 'Case outcome', close: 'Case closed', review_note: 'Internal review note',
  staff_message: 'Staff message', work_request: 'Work request', work_complete: 'Work response',
};
function contactsCard(contacts) {
  if (!contacts.length) return '';
  return `<section class="case-contacts"><h3>Case contacts</h3><p class="hint">For case follow-up. Call or text opens your device’s normal app; CropWatch does not send SMS.</p>
    ${contacts.map(person => `<article class="contact-card"><p><strong>${escapeHtml(roleLabels[person.role])}</strong><br><span data-user-content>${escapeHtml(person.full_name)}</span></p>
      ${person.phone ? `<p class="contact-number" data-user-content>${escapeHtml(person.phone)}</p><div class="button-row"><a class="button outline" href="tel:${escapeHtml(person.phone)}">Call</a><a class="button outline" href="sms:${escapeHtml(person.phone)}">Text</a></div>` : '<p class="hint">Contact number has not been added yet.</p>'}</article>`).join('')}</section>`;
}
function communication(data, profile, base) {
  const events = data.actions || [], attachments = data.attachments || [];
  const messages = events.filter(event => ['staff_message','work_request','work_complete'].includes(event.action_type));
  const requestChoices = messages.filter(event => event.action_type !== 'work_complete');
  const reply = `<div class="field"><label for="staff-message-related">Reply to (optional)</label><select id="staff-message-related" name="related_action_id"><option value="">New message</option>
    ${requestChoices.map(event => `<option value="${event.id}" data-user-content>${escapeHtml(event.actor_name)} · ${dateText(event.created_at, true)}</option>`).join('')}</select></div>`;
  return `<section class="panel padded staff-communication" aria-labelledby="staff-communication-title"><h2 id="staff-communication-title">Staff communication</h2><p class="hint">Internal messages and work requests are visible only to authorized staff on this case.</p>
    ${actionDetails('Send a staff message', actionForm('staff_message','Send staff message',reply + textField('staff_message','Message for staff',2000)))}
    ${profile.role === 'administrator' && data.assignment ? actionDetails('Request work from the technician',actionForm('work_request','Send work request',textField('work_request','Work requested',2000))) : ''}
    ${messages.length ? messages.map(event => {
      const completed = events.some(row => row.action_type === 'work_complete' && row.related_action_id === event.id);
      const canComplete = profile.role === 'technician' && event.action_type === 'work_request' && event.target_id === profile.id && !completed;
      return `<article class="staff-message"><h3>${actionTitles[event.action_type]}</h3><p class="hint"><span data-user-content>${escapeHtml(event.actor_name)}</span> · <time>${dateText(event.created_at,true)}</time></p>
        ${event.related_action_id ? `<a class="text-link" href="#action-${event.related_action_id}">View related message</a>` : ''}
        <p class="long-text" data-user-content>${escapeHtml(event.message)}</p>${mediaCards(attachments.filter(item => item.action_id === event.id),base)}
        ${event.action_type === 'work_request' ? `<p class="status-badge">${completed ? 'Work response received' : 'Waiting for a work response'}</p>` : ''}
        ${canComplete ? actionDetails('Respond to this work request',actionForm('work_complete','Mark work complete',textField('work_complete-'+event.id,'Work response',2000),'primary',event.id)) : ''}</article>`;
    }).join('') : '<p class="muted">No staff messages yet.</p>'}</section>`;
}
