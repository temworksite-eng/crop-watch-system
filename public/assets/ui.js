export const statuses = ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Resolved', 'Rejected'];
export const roleLabels = { farmer: 'Farmer', administrator: 'MAO administrator', technician: 'Agricultural technician' };
export const rolePaths = { farmer: '/farmer', administrator: '/administrator', technician: '/technician' };

const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => characters[character]);
}

export function statusBadge(status) {
  const classes = { Submitted: 'submitted', 'Under Review': 'review', Assigned: 'assigned',
    'Under Investigation': 'investigation', Resolved: 'resolved', Rejected: 'rejected' };
  return `<span class="status-badge ${classes[status] || ''}"><span aria-hidden="true"></span>${escapeHtml(status)}</span>`;
}

const paths = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8m-4-4h8"/>',
  reports: '<path d="M7 3h7l5 5v13H5V3h2Zm6 0v6h6M8 13h8m-8 4h6"/>',
  queue: '<path d="M5 6h14v14H5zM9 3v6m6-6v6M8 13h8m-8 4h5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m5 18 5-5 3 3 3-5 4 7"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[name] || ''}</svg>`;
}

export function loading(text = 'Loading…') {
  return `<p class="loading-state" role="status"><span class="spinner" aria-hidden="true"></span> ${escapeHtml(text)}</p>`;
}

export function notice(node, text = '', kind = '') {
  node.className = `notice ${kind}`.trim();
  node.textContent = text;
  node.hidden = !text;
}

export function fieldErrors(form, errors = {}) {
  let firstField = null;
  for (const error of form.querySelectorAll('[data-error]')) {
    const control = form.elements.namedItem(error.dataset.error);
    if (!control) continue;
    const message = errors[error.dataset.error];
    error.textContent = message || '';
    error.hidden = !message;
    const hints = (control.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== error.id);
    if (message) {
      hints.push(error.id);
      control.setAttribute('aria-invalid', 'true');
      firstField ||= control;
    } else {
      control.removeAttribute('aria-invalid');
    }
    if (hints.length) control.setAttribute('aria-describedby', hints.join(' '));
    else control.removeAttribute('aria-describedby');
  }
  if (firstField) firstField.focus();
}

export function busy(button, waiting, waitingLabel) {
  if (waiting) {
    button.dataset.originalLabel = button.innerHTML;
    button.textContent = waitingLabel;
  } else {
    button.innerHTML = button.dataset.originalLabel;
  }
  button.disabled = waiting;
}

export async function api(path, options = {}) {
  const { method = 'GET', body, redirectOnAuth = true } = options;
  const isForm = body instanceof FormData;
  let response;
  try {
    response = await fetch(path, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined,
      body: body && !isForm ? JSON.stringify(body) : body,
      signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new Error('CropWatch could not connect. Check your connection and try again.');
  }
  if (response.status === 204) return null;
  if (response.status === 401 && redirectOnAuth) {
    location.assign(`/sign-in?reason=session${location.pathname === '/farmer/report' ? '&next=report' : ''}`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'CropWatch could not finish this request. Please try again.');
    error.status = response.status;
    error.fields = data.fields;
    throw error;
  }
  return data;
}

const dateLabel = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
const timeLabel = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' });
export function dateText(value, withTime = false) {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00+08:00` : value);
  if (Number.isNaN(date.valueOf())) return '—';
  return (withTime ? timeLabel : dateLabel).format(date);
}
