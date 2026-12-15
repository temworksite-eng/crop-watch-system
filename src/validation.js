import { HttpError } from './errors.js';
import { validateLocation } from './geography.js';

export const statuses = ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Needs More Information', 'Verified', 'Resolved', 'Rejected', 'Closed'];
export const suspectedTypes = ['Possible pest', 'Possible disease', 'Not sure', 'Others'];
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && uuidPattern.test(value);

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

const trim = (value) => typeof value === 'string' ? value.trim() : '';
const length = (value) => Array.from(value).length;

export function validateReport(body = {}) {
  const input = {
    submission_key: trim(body.submission_key).toLowerCase(),
    barangay_id: Number(trim(body.barangay_id)),
    crop: trim(body.crop),
    observed_on: trim(body.observed_on),
    suspected_type: trim(body.suspected_type) || 'Not sure',
    description: trim(body.description),
  };
  const optional = { suspected_issue: 120, symptoms: 500, location_notes: 300 };
  const fields = {};
  for (const [key, max] of Object.entries(optional)) {
    const value = trim(body[key]);
    if (length(value) > max) fields[key] = 'Use ' + max + ' characters or fewer.';
    if (value) input[key] = value;
  }
  if (!isUuid(input.submission_key)) fields.submission_key = 'Reload the form before submitting.';
  validateLocation(body, input, fields);
  if (length(input.crop) < 2 || length(input.crop) > 80) fields.crop = 'Enter a crop name between 2 and 80 characters.';
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  if (!isCalendarDate(input.observed_on) || input.observed_on < '1900-01-01'
      || input.observed_on > today) {
    fields.observed_on = 'Enter a valid date on or before today.';
  }
  const observedTo = trim(body.observed_to);
  if ((body.observed_to != null && typeof body.observed_to !== 'string')
      || (observedTo && (!isCalendarDate(observedTo) || observedTo < input.observed_on || observedTo > today))) {
    fields.observed_to = 'Choose an end date between the start date and today.';
  } else if (observedTo) {
    input.observed_to = observedTo;
  }
  if (!suspectedTypes.includes(input.suspected_type)) fields.suspected_type = 'Choose the closest option, or select Not sure.';
  if (input.suspected_type === 'Others' && length(input.suspected_issue || '') < 2) input.suspected_type = 'Not sure';
  if (length(input.description) < 10 || length(input.description) > 2000) fields.description = 'Describe what you observed in 10 to 2,000 characters.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Check the marked fields and try again.', fields);
  return input;
}

const actionRoles = {
  review: ['administrator'], assign: ['administrator'], transfer: ['administrator'],
  reject: ['administrator', 'technician'], request_info: ['administrator', 'technician'],
  review_note: ['administrator'], staff_message: ['administrator', 'technician'], work_request: ['administrator'], work_complete: ['technician'], close: ['administrator'], clarify: ['farmer'],
  investigate: ['technician'], assessment: ['technician'], release_update: ['technician'], resolve: ['technician'], verify: ['technician'],
};

export function validateAction(body, role) {
  const action = trim(body?.action);
  if (!Object.hasOwn(actionRoles, action)) throw new HttpError(422, 'Choose a valid case action.');
  if (!actionRoles[action].includes(role)) throw new HttpError(403, 'Your role cannot take this action.');

  const message = trim(body.message);
  const recommendations = trim(body.recommendations);
  const technician = trim(body.technician_id);
  const fields = {};
  const assignment = ['assign', 'transfer'].includes(action);
  if (assignment && !isUuid(technician)) fields.technician_id = 'Select a technician.';
  const max = ['assign', 'transfer', 'reject'].includes(action) ? 1000 : 2000;
  const requiresMessage = ['reject', 'transfer', 'assessment', 'release_update', 'resolve', 'request_info', 'clarify', 'review_note', 'verify', 'close', 'staff_message', 'work_request', 'work_complete'].includes(action);
  if ((requiresMessage && length(message) < 3) || length(message) > max) {
    fields.message = requiresMessage ? `Enter 3 to ${max.toLocaleString('en-US')} characters.` : 'Use 1,000 characters or fewer.';
  }
  if (body.related_action_id && !isUuid(body.related_action_id)) fields.related_action_id = 'Choose an available staff message.';
  if (action === 'work_complete' && !isUuid(body.related_action_id)) fields.related_action_id = 'Choose the work request to complete.';
  if (length(recommendations) > 2000) fields.recommendations = 'Use 2,000 characters or fewer.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Check the marked fields and try again.', fields);
  return {
    p_action: action,
    p_technician: assignment ? technician : null,
    p_message: message || null,
    p_recommendations: action === 'assessment' ? recommendations || null : null,
  };
}
