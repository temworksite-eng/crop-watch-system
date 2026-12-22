import { mountStudyReview } from './fieldlens-study-web.js';
import { mountFramingCase } from './fieldlens-framing-web.js';
import { mountRecovery } from './fieldlens-recovery-web.js';
import { personLink, phoneLinks } from './profiles.js';
import { newKey } from './ids.js';
import { api, busy, confirmAction, dateMarkup, dateText, escapeHtml, fieldErrors, icon, loading, notice, roleLabels, rolePaths, statusBadge } from './ui.js';

import { mediaPickerMarkup, mountMediaPicker, mediaCards, bindMediaViewers } from './media-picker.js';
import { farmerGuidance } from './report-guidance.js';
import { mountPermission } from './fieldlens-comparison-web.js';
import { mountMatchStudy } from './fieldlens-match-web.js';
import { mountReview } from './fieldlens-case.js';
import { guidedRound } from './fieldlens-replies.js';
import { mountReplyGuide } from './fieldlens-replies-web.js';
import { mountInvestigation } from './fieldlens-investigations-web.js';
import { mountVisit } from './fieldlens-visits-web.js';
import { mountCaseBrief } from './fieldlens-brief-web.js';
import { showNextSteps } from './fieldlens-next.js';
import { mountNextSteps } from './fieldlens-next-web.js';
import { mountCamera } from './camera.js';
import { tr } from './i18n.js';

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
const decisions = {
  reject: ['Reject this report?', 'The farmer will see the reason for rejection.', 'Reject report'],
  verify: ['Verify this incident?', 'The farmer will see the verification and its reason.', 'Verify incident'],
  resolve: ['Resolve this case?', 'The farmer will see the recorded outcome.', 'Resolve case'],
  close: ['Close this case?', 'The case will be marked Closed and the farmer will see the reason.', 'Close case'],
};

export async function renderCase(main, profile, id) {
  main.innerHTML = loading('Loading the case record…');
  const base = `/api/incidents/${encodeURIComponent(id)}`;
  const farmer = profile.role === 'farmer';
  const back = farmer ? '/farmer/reports' : rolePaths[profile.role] + '/reports';
  const backLabel = farmer ? 'My Reports' : profile.role === 'technician' ? 'My assignments' : 'Case queue';

  let data;
  let pickers = [];
  let matchStudy;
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
    const { incident, reporter, assignment, photos, history, findings, notes, actions: events = [], attachments = [], contacts = [], people = [] } = data;
    const reportingPerson = people.find(person => person.id === incident.farmer_id);
    document.title = `${incident.reference_number} | CropWatch`;
    const guidance = farmerGuidance(incident.status);
    const nextSteps = showNextSteps(data,profile);
    const question = history.find((entry) => entry.to_status === 'Needs More Information');
    const updates = findings.filter((finding) => finding.kind !== 'assessment');
    const assessments = findings.filter((finding) => finding.kind === 'assessment');
    const reportMedia = attachments.filter(item => !item.action_id);
    const eventMedia = eventId => attachments.filter(item => item.action_id === eventId);
    const replies = [...events.filter(event => event.action_type === 'clarify').map(event => ({ ...event, text: event.message })),
      ...history.filter(entry => !entry.case_action_id && entry.from_status === 'Needs More Information' && entry.actor_role === 'farmer').map(entry => ({ ...entry, text: entry.remarks, actor_name: reporter || 'Reporting farmer' }))];
    const legacy = history.flatMap((entry,index)=>entry.case_action_id?[]:[{...entry,source:'history-'+index}]);
    const caseActions = actions(data, profile, assessments.length > 0);
    const timeline = [...legacy, ...events.map(event => ({ ...event, to_status: actionTitles[event.action_type] || event.status_after, remarks: event.message, action_id: event.id, attachments: eventMedia(event.id) })), ...updates.filter(finding => !finding.case_action_id).map((finding) => ({
      to_status: outcomeLabels[finding.kind], created_at: finding.created_at, remarks: finding.farmer_message,
      actor_role: 'technician',
    }))].sort((a, b) => a.created_at.localeCompare(b.created_at));
    main.innerHTML = `
      <div class="work-heading case-heading"><div>
        <a class="back-link" href="${back}">← ${backLabel}</a>
        <p class="eyebrow"><span>${incident.verified_at ? 'Verified incident' : 'Suspected incident'}</span> · <span data-user-content>${escapeHtml(incident.reference_number)}</span></p>
        <h1 data-user-content>${escapeHtml(incident.crop)}</h1><p><span data-user-content>${escapeHtml(incident.location.label)}</span></p>
        ${incident.location.match === 'pending' ? '<p class="case-location-note">Location needs verification</p>' : ''}
      </div><div class="case-heading-status">${statusBadge(incident.status)}
        ${!farmer && caseActions ? '<a class="button primary" href="#case-actions">Go to case actions</a>' : ''}
        ${data.fieldlens?.visits ? '<a class="button outline visit-link" href="#case-visit">Open visit</a>' : ''}
        <a class="text-link case-actions-link" href="/conversations?case=${encodeURIComponent(id)}">Report conversations</a></div></div>
      ${farmer && !(nextSteps && incident.status==='Needs More Information') ? `<section class="status-guidance ${incident.status === 'Needs More Information' ? 'attention-urgent' : ''}" aria-label="What happens next">
        <h2>${escapeHtml(guidance.title)}</h2><p>${escapeHtml(guidance.message)}</p>
        ${incident.status === 'Needs More Information' ? `<blockquote class="long-text" data-user-content>${escapeHtml(question?.remarks || 'Read the latest request in the timeline below.')}</blockquote><a class="button primary" href="#case-actions">Reply to MAO ${icon('arrow')}</a>` : ''}
      </section>` : ''}
      ${nextSteps?'<section class="panel farmer-next" translate="no" aria-live="polite" hidden></section>':''}
      <div class="detail-layout case-layout">
        <div class="detail-stack">
          <section class="panel padded" id="case-report" tabindex="-1">
            <h2>Report details</h2>
            <dl class="detail-facts">
              <div><dt>Date observed</dt><dd>${dateMarkup(incident.observed_on)}${incident.observed_to && incident.observed_to !== incident.observed_on ? ' – ' + dateMarkup(incident.observed_to) : ''}</dd></div>
              <div><dt>Submitted</dt><dd>${dateMarkup(incident.created_at, true)}</dd></div>
              ${incident.verified_at ? `<div><dt>Verified</dt><dd>${dateMarkup(incident.verified_at, true)}</dd></div>` : ''}
              <div><dt>Reported by</dt><dd>${personLink(reportingPerson, reporter || 'Reporting farmer')}</dd></div>
              <div><dt>Farmer phone number</dt><dd>${phoneLinks(reportingPerson?.phone)}</dd></div>
            </dl>
            <h3>Farmer’s observation</h3>
            <p class="long-text" data-user-content>${escapeHtml(incident.description)}</p>
            ${photos.map((photo) => photoCard(base, photo)).join('')}
            ${mediaCards(reportMedia, base)}
            ${photos.length || reportMedia.length ? '' : '<p class="hint photo-empty">No attachment was added.</p>'}
            <section id="farmer-replies" class="farmer-replies"><h3>Farmer replies</h3>
              ${replies.length ? replies.map(reply => `<article class="farmer-reply"><p><strong data-user-content>${escapeHtml(reply.actor_name || 'Reporting farmer')}</strong> · ${dateMarkup(reply.created_at, true)}</p><p class="long-text" data-user-content>${escapeHtml(reply.text)}</p>${mediaCards(reply.id ? eventMedia(reply.id) : [], base)}</article>`).join('') : '<p class="muted">No additional reply has been sent.</p>'}</section>
          </section>
        </div>
        <div class="detail-stack">
          <div id="case-feedback" class="notice" role="status" tabindex="-1" hidden></div>
          ${caseActions}
          ${assignment ? assignmentCard(assignment, people) : ''}
        </div>
        <div class="case-fieldwork">
          ${data.fieldlens?.visits ? '<div id="case-visit" tabindex="-1"></div>' : ''}
          ${!farmer && data.fieldlens?.investigations ? '<div id="case-investigation"></div>' : ''}
          ${data.fieldlens?.recovery ? '<div id="case-recovery" tabindex="-1"></div>' : ''}
          ${farmer && data.fieldlens?.comparison ? '<div id="case-comparison-permission"></div>' : ''}
          ${!farmer && data.fieldlens?.enabled ? '<div id="case-fieldlens"></div>' : ''}
          ${data.fieldlens?.matchStudy && (farmer || profile.role==='technician') ? '<details data-match-study></details>' : ''}
          ${data.fieldlens?.framing ? '<div id="case-framing"></div>' : ''}
          ${data.fieldlens?.study ? '<div id="case-study"></div>' : ''}
          <div id="case-field-tools"></div>
        </div>
        <div class="detail-stack case-assessments">
          ${farmer ? '' : `<section class="panel padded">
            <div class="heading-with-icon"><span class="panel-icon">${icon('lock')}</span><div><h2>Internal assessments</h2><p class="hint">Visible to authorized staff on this case.</p></div></div>
            ${assessments.length ? assessments.map((finding) => findingCard('Technician assessment', finding.assessment, finding.created_at, finding.recommendations) + mediaCards(eventMedia(finding.case_action_id), base)).join('')
              : '<p class="muted">No internal assessment has been recorded yet.</p>'}
            ${notes.some(note => !note.case_action_id) ? '<h3>Review notes</h3>' + notes.filter(note => !note.case_action_id).map((note) => findingCard('Review note · ' + (note.author_name || 'Authorized staff'), note.message, note.created_at)).join('') : ''}
          </section>`}
        </div>
        <div class="detail-stack case-history">
          <section class="panel padded"><h2>Case timeline</h2>
            ${timeline.length ? `<ol class="timeline">${timeline.map(entry => timelineItem(entry, mediaCards(entry.attachments || (entry.to_status === 'Submitted' ? reportMedia : []), base))).join('')}</ol>` : '<p class="muted">No activity to display.</p>'}
          </section>
        </div>
      </div>`;

    const fieldToolsRoot = main.querySelector('#case-field-tools');
    const reviewRoot = main.querySelector('#case-fieldlens');
    const visitRoot = main.querySelector('#case-visit');
    const consentRoot = main.querySelector('#case-comparison-permission');
    matchStudy?.destroy();
    const matchRoot=main.querySelector('[data-match-study]');
    matchStudy=matchRoot?mountMatchStudy(matchRoot,profile.role,incident.id):undefined;
    if (consentRoot) mountPermission(consentRoot, incident.id,()=>matchStudy?.close());
    const investigationRoot = main.querySelector('#case-investigation');
    const studyRoot = main.querySelector('#case-study');
    if (studyRoot) mountStudyReview(studyRoot,incident.id);
    const framingRoot = main.querySelector('#case-framing');
    if (framingRoot) mountFramingCase(framingRoot,incident.id);
    const planRoot = main.querySelector('#case-recovery');
    const next = nextSteps && mountNextSteps(main.querySelector('.farmer-next'),data,profile);
    if (next) pickers.push(next);
    const plan = planRoot && mountRecovery(planRoot, data, profile, next?.plan);
    const log = investigationRoot && mountInvestigation(investigationRoot, data, profile.id, plan?.recorded);
    const brief = mountCaseBrief(main, data, profile);
    if (brief) pickers.push(brief);
    if (visitRoot) mountVisit(visitRoot, incident.id, profile.role, log?.visit, brief?.visit || next?.visit, data.fieldlens?.visitGuide, data.fieldlens?.visitTime, data.fieldlens?.visitCheckin, data.fieldlens?.visitFeedback);
    if (reviewRoot) mountReview(reviewRoot, data, profile, sign => { log?.comparison?.(sign); plan?.comparison(sign); });
    if ((profile.role==='administrator' && ['#case-investigation','#case-visit','#case-recovery'].includes(location.hash)) ||
        (nextSteps && ['#case-visit','#case-recovery'].includes(location.hash)) ||
        (profile.role==='technician' && ['#case-investigation','#case-visit','#case-recovery','#case-brief'].includes(location.hash))) {
      const target=main.querySelector(location.hash==='#case-brief'?'.case-brief':location.hash);
      if(target){target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start'});}
    } else if (investigationRoot && location.hash==='#case-investigation') investigationRoot.scrollIntoView({block:'start'});
    void import('./field-tools.js').then(({ renderCaseFieldTools }) => renderCaseFieldTools(fieldToolsRoot, data, profile)).catch(() => undefined);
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
    const round=guidedRound(data,profile);
    const actionPanel=main.querySelector('#case-actions');
    if(round?.reply && actionPanel)pickers.push(mountReplyGuide(actionPanel,round));
    let draftEditor;
    let recoveryEditor;
    for (const form of main.querySelectorAll('form[data-action]')) {
      const related = form.elements.related_action_id?.value || '';
      const storageKey = `cropwatch:case-action:${profile.id}:${id}:${form.dataset.action}:${related}`;
      let draft;
      try { draft = JSON.parse(sessionStorage.getItem(storageKey)); } catch { /* unavailable storage */ }
      const guidedReply=round && form.dataset.action==='clarify';
      // Never restore a previous request's reply into a new guided round.
      if(guidedReply && draft?.requestId && draft.requestId!==round.request.id)draft=null;
      draft ||= { key: newKey(), values: {}, media: [] };
      if(guidedReply)draft.requestId=round.request.id;
      const editor = form.closest('.action-details');
      const attachments = form.querySelector('.case-attachments');
      if (draft.attempted) {
        recoveryEditor ??= editor;
        form.dataset.pending='true';
      }
      if (draft.media?.length || Object.entries(draft.values || {}).some(([name, value]) => name !== 'related_action_id' && value)) {
        draftEditor ??= editor;
      }
      if (draft.media?.length) attachments.open = true;
      for (const [name, value] of Object.entries(draft.values || {})) {
        if (form.elements[name] && name !== 'media') form.elements[name].value = value;
      }
      const persist = () => {
        draft.values = Object.fromEntries([...form.elements].filter(control => control.name && control.name !== 'media' && !['submit','button'].includes(control.type)).map(control => [control.name, control.value]));
        try { sessionStorage.setItem(storageKey, JSON.stringify(draft)); } catch { /* Text remains in this open form. */ }
      };
      const replyPhotos = data.fieldlens?.enabled && form.dataset.action === 'clarify';
      let guide;
      const picker = mountMediaPicker(form.querySelector('[data-picker]'), { scopeKey: draft.key, incidentId: id, photoHints: replyPhotos,
        restored: draft.media || [], recover: Boolean(draft.attempted), onPhotoCheck:()=>guide?.refresh(),
        onChange: media => {
          draft.media = media; persist();
          if(guide)queueMicrotask(guide.refresh);
        } });
      pickers.push(picker);
      if (replyPhotos) {
        const camera = document.createElement('button');
        camera.type = 'button';
        camera.className = 'button outline';
        camera.textContent = tr('Take a photo');
        attachments.querySelector('summary').after(camera);
        pickers.push({ dispose: mountCamera(camera, picker.add, picker.choose) });
        if(guidedReply && !draft.attempted){
          guide=mountReplyGuide(form,round,picker);
          pickers.push(guide);
        }
      }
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
            const decision = decisions[payload.action];
            if (decision && !await confirmAction(...decision)) return;
            draft.attempted = true; form.dataset.pending='true'; persist();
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
    const resumed = recoveryEditor || draftEditor;
    if (resumed) resumed.open = true;
  }

  draw();
  const target = location.hash.slice(1);
  if (/^(case-actions|action-[a-f0-9-]+)$/.test(target)) document.getElementById(target)?.focus();
}

function timelineItem(entry, media = '') {
  const source = entry.action_id ? 'action-'+entry.action_id : entry.source;
  return `<li ${source ? `id="${escapeHtml(source)}" tabindex="-1"` : ''}><span class="timeline-dot" aria-hidden="true"></span><div>
    <strong>${escapeHtml(entry.to_status)}</strong>${dateMarkup(entry.created_at, true)}
    ${entry.actor_name || entry.actor_role ? `<p class="hint"><span data-user-content>${escapeHtml(entry.actor_name || roleLabels[entry.actor_role])}</span></p>` : ''}
    ${entry.rejection_reason || entry.remarks ? `<p class="long-text" data-user-content>${escapeHtml(entry.rejection_reason || entry.remarks)}</p>` : ''}${media}</div></li>`;
}

function photoCard(base, photo) {
  const url = `${base}/photos/${encodeURIComponent(photo.id)}`;
  return `<figure class="case-photo" data-source="${url}"><img src="${url}" alt="Photo attached to the suspected incident report">
    <figcaption><span>Report photo</span><a class="text-link" href="${url}" target="_blank" rel="noopener">Open photo <span aria-hidden="true">↗</span></a>
    <button type="button" class="button outline" hidden>Retry photo preview</button></figcaption></figure>`;
}

function assignmentCard(assignment, people) {
  const technician = people.find(person=>person.id===assignment.technician_id);
  const administrator = people.find(person=>person.id===assignment.assigned_by);
  return `<section class="panel padded"><h2>Assignment</h2><div class="assignment-person">${personLink(technician, assignment.technician_name)}${phoneLinks(technician?.phone)}</div>
    <div class="assignment-person"><span class="hint">Assigned by:</span>${personLink(administrator, assignment.administrator_name)}${phoneLinks(administrator?.phone)}</div><p class="hint">${dateMarkup(assignment.assigned_at, true)}</p>
    ${assignment.remarks ? `<p class="long-text">${escapeHtml(assignment.remarks)}</p>` : ''}</section>`;
}

function findingCard(label, message, timestamp, recommendation) {
  return `<article class="finding"><div><h3>${escapeHtml(label)}</h3>${dateMarkup(timestamp, true)}</div>
    <p class="long-text" data-user-content>${escapeHtml(message)}</p>
    ${recommendation ? `<h4>Recommendations</h4><p class="long-text" data-user-content>${escapeHtml(recommendation)}</p>` : ''}</article>`;
}

function openAssignment(status) {
  return ['Assigned', 'Under Investigation', 'Needs More Information', 'Verified'].includes(status);
}

function actionDetails(title, content, audience = '', open = false) {
  return `<details class="action-details" name="case-action-editor" ${open ? 'open' : ''}>
    <summary><span>${title}</span>${audience ? `<small>${audience}</small>` : ''}</summary>
    <div class="action-editor">${content}</div></details>`;
}

function technicianDirectory(data, action) {
  const choices = data.technicians.filter(({ id }) => id !== data.assignment?.technician_id);
  if (data.directoryError) return `<p class="notice error">${escapeHtml(data.directoryError)}</p><button class="button outline" id="retry-directory" type="button">Retry technician list</button>`;
  const transfer = action === 'transfer';
  if (!choices.length) return `<p class="muted">${transfer ? 'No other active technicians are available.' : 'No active technicians are available.'}</p>`;
  const directory = `<div class="field"><label for="${action}-technician">Agricultural technician</label>
    <select id="${action}-technician" name="technician_id" required><option value="">Select a technician</option>
    ${choices.map(({ id, full_name }) => `<option value="${escapeHtml(id)}">${escapeHtml(full_name)}</option>`).join('')}</select>
    <p class="field-error" data-error="technician_id" id="${action}-technician-error" hidden></p></div>`;
  return actionForm(action, transfer ? 'Reassign technician' : 'Assign technician',
    directory + textField(action, transfer ? 'Reason for reassignment' : 'Assignment note (optional)', 1000, transfer));
}

function actions(data, profile, assessed) {
  const { status } = data.incident;
  const shared = 'Shared with farmer';
  const staffOnly = 'Staff only';
  const reject = () => actionDetails('Reject this report',
    actionForm('reject', 'Reject report', textField('reject', 'Reason for rejection', 1000), 'danger'));
  const request = () => actionDetails('Request more information',
    actionForm('request_info', 'Send request', textField('request_info', 'What details should the farmer add?', 2000)));
  let featured = '';
  let guidance = '';
  const alternatives = [];
  const staff = [];

  if (profile.role === 'farmer') {
    if (status !== 'Needs More Information') return '';
    featured = actionDetails('Reply to MAO',
      actionForm('clarify', 'Send additional information', textField('clarify', 'Your response', 2000)), 'Shared with case staff', true);
  } else if (profile.role === 'administrator') {
    if (status === 'Submitted') {
      featured = actionForm('review', 'Start review');
      guidance = 'Move the report to Under Review so you can assign a technician or ask for details.';
    }
    if (status === 'Under Review') {
      featured = actionDetails('Assign this case', technicianDirectory(data, 'assign'), shared);
      guidance = 'Choose who will investigate this report.';
      alternatives.push(request(), reject());
    }
    if (['Under Review', 'Needs More Information'].includes(status)) staff.push(actionDetails('Add internal review note',
      actionForm('review_note', 'Save note', textField('review_note', 'Staff-only note', 2000))));
    if (data.assignment && openAssignment(status)) {
      staff.push(actionDetails('Request field work',
        actionForm('work_request', 'Send work request', textField('work_request', 'Work request for the assigned technician', 2000))));
      staff.push(actionDetails('Reassign this case', technicianDirectory(data, 'transfer')));
    }
    if (status === 'Resolved') {
      featured = actionDetails('Close resolved case',
        actionForm('close', 'Close case', textField('close', 'Reason for closure', 2000)), shared);
      guidance = 'Read the recorded outcome before closing the case.';
    }
    if (['Assigned', 'Under Investigation', 'Verified'].includes(status)) guidance = 'The assigned technician is handling this case.';
  } else if (profile.role === 'technician') {
    if (status === 'Assigned') {
      featured = actionForm('investigate', 'Start investigation');
      guidance = 'Start investigating to add an assessment and share updates.';
    }
    if (['Under Investigation', 'Verified'].includes(status)) {
      const assessment = actionForm('assessment', 'Save assessment', textField('assessment', 'Assessment', 2000)
        + textField('assessment', 'Recommendations (optional)', 2000, false, 'recommendations'));
      if (assessed) {
        const outcome = actionForm('resolve', 'Resolve case', textField('resolve', 'Documented outcome for the farmer', 2000));
        if (status === 'Verified') {
          featured = actionDetails('Resolve this case', outcome, shared);
          guidance = 'Record the outcome for the farmer when your work is complete.';
        } else {
          featured = actionDetails('Verify this incident',
            actionForm('verify', 'Verify incident', textField('verify', 'Evidence and reason for verification', 2000)), shared);
          guidance = 'Verify the incident if the evidence supports it.';
          alternatives.push(actionDetails('Resolve this case', outcome));
        }
        staff.push(actionDetails('Record an internal assessment', assessment));
      } else {
        featured = actionDetails('Record an internal assessment', assessment, staffOnly);
        guidance = status === 'Verified' ? 'Save an assessment before resolving this case.' : 'Save an assessment before verifying or resolving this case.';
      }
      alternatives.push(actionDetails('Send an update to the farmer',
        actionForm('release_update', 'Send update', textField('release_update', 'Update for the farmer', 2000))));
      if (status === 'Under Investigation') {
        alternatives.push(request(), reject());
      }
    }
  }
  if (profile.role !== 'farmer') {
    if (status === 'Needs More Information') guidance = 'Waiting for the farmer’s reply';
    const messages = (data.actions || []).filter(event => ['staff_message','work_request','work_complete'].includes(event.action_type));
    const related = messages.length ? `<div class="field"><label for="case-message-related">Reply to (optional)</label><select id="case-message-related" name="related_action_id"><option value="">New message</option>${messages.map(event=>`<option value="${escapeHtml(event.id)}" data-user-content>${escapeHtml(event.actor_name)} · ${dateText(event.created_at,true)}</option>`).join('')}</select></div>` : '';
    staff.push(actionDetails('Message case staff', actionForm('staff_message', 'Send message', related + textField('staff_message', 'Message about this report', 2000))));
    for (const item of messages.filter(event => event.action_type === 'work_request' && event.target_id === profile.id)) {
      if (messages.some(event => event.action_type === 'work_complete' && event.related_action_id === item.id)) continue;
      staff.push(actionDetails('Respond to a work request',
        `<a class="text-link" href="#action-${escapeHtml(item.id)}">Read the request in the timeline</a>`
        + actionForm('work_complete', 'Mark work complete', textField('work_complete-' + item.id, 'Work response', 2000), 'primary', item.id)));
    }
  }
  return `<section class="panel padded case-actions" id="case-actions" tabindex="-1"><h2>Case actions</h2>
    ${featured ? `<div class="case-next-action"><h3>Next step</h3>${guidance ? `<p>${guidance}</p>` : ''}${featured}</div>` : guidance ? `<p class="case-action-waiting">${guidance}</p>` : ''}
    ${alternatives.length ? `<div class="case-action-group"><h3>${shared}</h3>${alternatives.join('')}</div>` : ''}
    ${staff.length ? `<div class="case-action-group"><h3>${staffOnly}</h3>${staff.join('')}</div>` : ''}
  </section>`;
}

function actionForm(action, label, content = '', style = 'primary', related = '') {
  const pickerId = 'media-' + action + (related ? '-' + related : '');
  return `<form method="post" data-action="${action}">${related ? `<input type="hidden" name="related_action_id" value="${escapeHtml(related)}">` : ''}
    <fieldset class="action-form-fields">${content}
      <details class="case-attachments"><summary>Attachments (optional)</summary>${mediaPickerMarkup(pickerId)}</details>
    </fieldset><button type="submit" class="button ${style}">${label}</button></form>`;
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
