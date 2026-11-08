export const statuses = ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Needs More Information', 'Verified', 'Resolved', 'Rejected', 'Closed'];
export const roleLabels = { farmer: 'Farmer', administrator: 'MAO administrator', technician: 'Agricultural technician' };
export const rolePaths = { farmer: '/farmer', administrator: '/administrator', technician: '/technician' };

const characters = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => characters[character]);
}

export function statusBadge(status) {
  const classes = { Submitted: 'submitted', 'Under Review': 'review', Assigned: 'assigned',
    'Under Investigation': 'investigation', 'Needs More Information': 'needs-info', Verified: 'verified', Resolved: 'resolved', Rejected: 'rejected', Closed: 'closed' };
  return `<span class="status-badge ${classes[status] || ''}"><span aria-hidden="true"></span>${escapeHtml(status)}</span>`;
}

const paths = {
  home: '<path d="m3 11 9-8 9 8v9H6v-9m3 9v-6h6v6"/>',
  book: '<path d="M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3zm9 2v14"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 6-3 7-3 9h18c0-2-3-3-3-9m-9 12a3 3 0 0 0 6 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15"/>',
  pin: '<path d="M20 10c0 5-8 10-8 10s-8-5-8-10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  leaf: '<path d="M20 4c-9 0-15 4-15 11a4 4 0 0 0 4 4c7 0 11-6 11-15ZM4 21l9-9"/>',
  chart: '<path d="M4 3v17h17M8 16v-4m5 4V8m5 8V5"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  settings: '<path d="M4 7h16m-16 10h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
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
  return `<svg class="app-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[name] || ''}</svg>`;
}

export function skeleton(kind = 'list', text = 'Loading records…') {
  const count = kind === 'metrics' ? 4 : kind === 'form' ? 3 : 2;
  return `<div class="skeleton-shell" role="status"><p class="muted">${escapeHtml(text)}</p>
    <div class="skeleton-grid" aria-hidden="true">${Array.from({ length: count }, () => '<div class="skeleton-tile"></div>').join('')}</div></div>`;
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

export async function confirmAction(title, message, label = 'Confirm') {
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = '<form method="dialog"><h2>' + escapeHtml(title) + '</h2><p>' + escapeHtml(message)
    + '</p><div class="button-row"><button class="button outline" value="cancel" autofocus>Cancel</button>'
    + '<button class="button primary" value="confirm">' + escapeHtml(label) + '</button></div></form>';
  document.body.append(dialog);
  const done = new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue === 'confirm'), { once: true }));
  dialog.showModal();
  const accepted = await done;
  dialog.remove();
  return accepted;
}

// Multipart form uploads need browser upload-progress events; fetch does not
// expose these portably. This reports bytes sent to Express, not confirmation
// that Supabase has committed the report/action afterward.
export function uploadApi(path, form, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    xhr.withCredentials = true;
    xhr.timeout = 180000;
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round(100 * event.loaded / event.total));
    });
    xhr.addEventListener('load', () => {
      let result = {};
      try { result = JSON.parse(xhr.responseText || '{}'); } catch { /* Keep error generic. */ }
      if (xhr.status === 401) {
        location.assign('/sign-in?reason=session');
      }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(result);
      const error = new Error(result.error || 'The upload did not finish. Keep the files selected and retry.');
      error.status = xhr.status;
      error.fields = result.fields;
      reject(error);
    });
    const networkFailure = () => reject(new Error('Upload interrupted. Your form is still here. Retry using the same form.'));
    xhr.addEventListener('error', networkFailure);
    xhr.addEventListener('timeout', networkFailure);
    xhr.addEventListener('abort', networkFailure);
    xhr.send(form);
  });
}
