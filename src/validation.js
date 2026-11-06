import { HttpError } from './errors.js';

export const statuses = ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Resolved', 'Rejected'];
export const suspectedTypes = ['Possible pest', 'Possible disease', 'Not sure'];
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && uuidPattern.test(value);

const trim = (value) => typeof value === 'string' ? value.trim() : '';
const length = (value) => Array.from(value).length;

export function validateReport(body = {}) {
  const input = {
    submission_key: trim(body.submission_key).toLowerCase(),
    barangay_id: Number(trim(body.barangay_id)),
    crop: trim(body.crop),
    observed_on: trim(body.observed_on),
    suspected_type: trim(body.suspected_type),
    description: trim(body.description),
  };
  const fields = {};
  if (!isUuid(input.submission_key)) fields.submission_key = 'Reload the form before submitting.';
  if (!Number.isInteger(input.barangay_id) || input.barangay_id < 1 || input.barangay_id > 32767) fields.barangay_id = 'Select a barangay.';
  if (length(input.crop) < 2 || length(input.crop) > 80) fields.crop = 'Enter a crop name between 2 and 80 characters.';
  const date = new Date(`${input.observed_on}T00:00:00Z`);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.observed_on) || Number.isNaN(date.valueOf())
      || date.toISOString().slice(0, 10) !== input.observed_on || input.observed_on < '1900-01-01'
      || input.observed_on > today) {
    fields.observed_on = 'Enter a valid date on or before today.';
  }
  if (!suspectedTypes.includes(input.suspected_type)) fields.suspected_type = 'Choose the closest option, or select Not sure.';
  if (length(input.description) < 10 || length(input.description) > 2000) fields.description = 'Describe what you observed in 10 to 2,000 characters.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Check the marked fields and try again.', fields);
  return input;
}

const actionRoles = {
  review: 'administrator', assign: 'administrator', reject: 'administrator',
  investigate: 'technician', assessment: 'technician', release_update: 'technician', resolve: 'technician',
};

export function validateAction(body, role) {
  const action = trim(body?.action);
  if (!Object.hasOwn(actionRoles, action)) throw new HttpError(422, 'Choose a valid case action.');
  if (actionRoles[action] !== role) throw new HttpError(403, 'Your role cannot take this action.');

  const message = trim(body.message);
  const recommendations = trim(body.recommendations);
  const technician = trim(body.technician_id);
  const fields = {};
  if (action === 'assign' && !isUuid(technician)) fields.technician_id = 'Select a technician.';
  const max = ['assign', 'reject'].includes(action) ? 1000 : 2000;
  const requiresMessage = ['reject', 'assessment', 'release_update', 'resolve'].includes(action);
  if ((requiresMessage && length(message) < 3) || length(message) > max) {
    fields.message = requiresMessage ? `Enter 3 to ${max.toLocaleString('en-US')} characters.` : 'Use 1,000 characters or fewer.';
  }
  if (length(recommendations) > 2000) fields.recommendations = 'Use 2,000 characters or fewer.';
  if (Object.keys(fields).length) throw new HttpError(422, 'Check the marked fields and try again.', fields);
  return {
    p_action: action,
    p_technician: action === 'assign' ? technician : null,
    p_message: message || null,
    p_recommendations: action === 'assessment' ? recommendations || null : null,
  };
}
