import { jiggicons } from './jiggicons.js';
import { formatInterfaceDate } from './i18n.js';
import { label } from './locale.js';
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
  menu: '<path d="M3 5h18M3 12h18M3 19h18" />',
  phone: '<rect x="5" y="2" width="14" height="20" rx="3"/><path d="M10 18h4"/>',
  logout: '<path d="M11 4H4v16h7m-1-8h11m-4-4 4 4-4 4"/>',
  pushpin: '<path d="M8 3h8l-1 6 4 4v2H5v-2l4-4-1-6ZM12 15v6" stroke-width="1.9"/>',
  reactFace: '<path d="M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM8.5 9h.1m6.8 0h.1M8 14q4 5 8 0" stroke-width="1.9"/>',
  replyArrow: '<path d="M10 5 3 12l7 7v-4c5 0 8 1 11 5-1-7-4-10-11-11Z" stroke-width="1.9"/>',
  verticalMenu: '<path d="M12 5v.5M12 12v.5M12 19v.5" stroke-width="3"/>',
  archive: '<path d="M3 4h18v4H3zM5 8v12h14V8m-10 5h6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  restore: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 2"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  microphone: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/>',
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
  message: '<path d="M20 11a7 7 0 0 1-7 7H8l-4 3v-6a7 7 0 0 1 6-11h3a7 7 0 0 1 7 7Z"/><path d="M8 10h8m-8 4h5"/>',
  settings: '<path d="M4 7h16m-16 10h16"/><circle cx="9" cy="7" r="2.5"/><circle cx="15" cy="17" r="2.5"/>',
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8m-4-4h8"/>',
  reports: '<path d="M7 3h7l5 5v13H5V3h2Zm6 0v6h6M8 13h8m-8 4h6"/>',
  queue: '<path d="M5 6h14v14H5zM9 3v6m6-6v6M8 13h8m-8 4h5"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  photo: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.5"/><path d="m5 18 5-5 3 3 3-5 4 7"/>',
  addPhoto: '<path d="M12 4H6a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3v-6M4 18l5-5 3 3 4-5 5 6M18 2v6m-3-3h6"/><circle cx="8" cy="9" r="1.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
};

export function icon(name) {
  if (Object.hasOwn(jiggicons,name)) return jiggicons[name].replace('<svg ', '<svg class="app-icon jiggicon" ');
  return `<svg class="app-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[name] || ''}</svg>`;
}

export function loading(text = 'Loading…', variant = 'detail') {
  const count = variant === 'tiles' ? 3 : variant === 'list' ? 2 : 1;
  return `<div class="loading-preview" role="status"><p class="loading-caption">${escapeHtml(text)}</p>
    <div class="loading-preview-grid" aria-hidden="true">${'<div class="loading-skeleton"><span></span><span></span><span></span></div>'.repeat(count)}</div></div>`;
}

// On refresh, keep the actual row heights, including wrapped translations.
export function loadingRows(node, message) {
  if (node.querySelector('.rows-pending')) return;
  if (!node.querySelector('tbody tr')) {
    node.innerHTML = loading(message, 'list');
    return;
  }
  const pending = document.createElement('div');
  pending.className = 'rows-pending';
  pending.inert = true;
  pending.setAttribute('aria-hidden', 'true');
  pending.append(...node.childNodes);
  node.innerHTML = '<span class="visually-hidden" role="status">' + escapeHtml(message) + '</span>';
  node.append(pending);
}

export function retryView(node, error, retry, label = 'Retry') {
  node.innerHTML = `<div class="load-failure"><p class="notice error" role="status">${escapeHtml(error.message)}</p>
    <button class="button outline" type="button">${escapeHtml(label)}</button></div>`;
  node.querySelector('button').addEventListener('click', retry, { once: true });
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
    const controls = control instanceof RadioNodeList ? [...control] : [control];
    for (const item of controls) {
      const hints = (item.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== error.id);
      if (message) { hints.push(error.id); item.setAttribute('aria-invalid','true'); firstField ||= item; }
      else item.removeAttribute('aria-invalid');
      if (hints.length) item.setAttribute('aria-describedby',hints.join(' ')); else item.removeAttribute('aria-describedby');
    }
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
  const { method = 'GET', body, redirectOnAuth = true, signal } = options;
  const isForm = body instanceof FormData;
  const isBinary = body instanceof Blob || body instanceof ArrayBuffer || ArrayBuffer.isView(body);
  const timeout = AbortSignal.timeout(method === 'GET' ? 12000 : 60000);
  let response;
  let data;
  try {
    response = await fetch(path, {
      method, credentials: 'same-origin', cache: 'no-store',
      headers: body && !isForm ? { 'Content-Type': isBinary ? 'application/octet-stream' : 'application/json' } : undefined,
      body: body && !isForm && !isBinary ? JSON.stringify(body) : body,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (response.status === 204) return null;
    data = await response.json().catch(error => {
      if (timeout.aborted || signal?.aborted) throw error;
      if (response.ok) throw new Error('Invalid server response.');
      return {};
    });
  } catch (error) {
    if (!navigator.onLine) throw new Error('You are offline. Reconnect and try again.');
    if (timeout.aborted) throw new Error('CropWatch took too long to respond. Try again.');
    if (error.message === 'Invalid server response.') throw new Error('CropWatch returned an unreadable response. Try again.');
    throw new Error('CropWatch could not connect. Check your connection and try again.');
  }
  if (response.status === 401 && redirectOnAuth) {
    location.assign(`/sign-in?reason=session${location.pathname === '/farmer/report' ? '&next=report' : ''}`);
  }
  if (!response.ok) {
    const error = new Error(data?.error || 'CropWatch could not finish this request. Please try again.');
    error.status = response.status;
    error.fields = data?.fields;
    throw error;
  }
  return data;
}

export const dateText = formatInterfaceDate;

export function dateMarkup(value, withTime = false) {
  if (!value) return '—';
  const style = withTime === 'month' ? 'month' : withTime ? 'time' : 'date';
  return `<time datetime="${escapeHtml(value)}" data-interface-date="${style}">${escapeHtml(dateText(value, style))}</time>`;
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

export function primaryWorkLinks(role) {
  return role === 'farmer'
    ? [[rolePaths[role], label('dashboard'), 'dashboard'], ['/farmer/report', label('reportShort'), 'plus'], ['/farmer/reports', label('reports'), 'reports']]
    : [[rolePaths[role], label('dashboard'), 'dashboard'], [rolePaths[role] + '/reports', label('queue'), 'queue'],
      role === 'administrator' ? ['/administrator/users', label('users'), 'user'] : ['/monitoring', label('map'), 'map']];
}

export function mobileWorkLinks(role) {
  const compact = { dashboard: 'Start', plus: 'Report', reports: 'Cases', queue: 'Cases', map: 'Map', user: 'Users' };
  return [...primaryWorkLinks(role).map(([href, name, symbol]) => [href, compact[symbol] || name, symbol]),
    ['/conversations', 'Chat', 'message'], ['/notifications', 'Alerts', 'bell']];
}

export function workspaceLinks(role, advisories) {
  const dashboard = rolePaths[role];
  const farmer = role === 'farmer';
  return [
    ['/', label('home'), 'home'], [dashboard, label('dashboard'), 'dashboard'],
    ...(farmer ? [['/farmer/report', label('report'), 'plus']] : []),
    [dashboard + '/reports', label(farmer ? 'reports' : 'review'), farmer ? 'reports' : 'queue'],
    ...(!farmer ? [['/monitoring', label('map'), 'map'], ['/analytics', 'Report analytics', 'chart']] : []),
    ...(advisories ? [['/advisories', 'Agricultural advisories', 'book']] : []),
    ...(role === 'administrator' ? [
      ['/administrator/users', label('users'), 'user'], ['/administrator/audit', label('audit'), 'lock'],
    ] : []),
    ['/conversations', 'Conversations', 'message'], ['/notifications', label('notifications'), 'bell'],
    ['/folders', 'Archive and trash', 'archive'], ['/knowledge', label('knowledge'), 'book'], ['/support', 'Help and feedback', 'book'], ['/profile', label('account'), 'user'],
  ];
}


export function workLinksMarkup(links, active) {
  return links.map(([href,name,symbol])=>`<a href="${href}" ${active===href?'aria-current="page"':''}>${icon(symbol)}<span>${escapeHtml(name)}</span></a>`).join('');
}


export function workHeading(title, description, label = 'Workspace') {
  document.title = title + ' | CropWatch';
  return `<div class="work-heading"><div><p class="eyebrow">${label}</p><h1>${title}</h1><p>${description}</p></div></div>`;
}

export function pagerMarkup(page, pages, total, noun = 'records', current = page) {
  return `<p>${total} ${noun} · Page ${page} of ${pages}</p><div class="button-row">
    <button type="button" class="button outline" data-page="${current - 1}" ${current <= 1 ? 'disabled' : ''}>Previous</button>
    <button type="button" class="button outline" data-page="${current + 1}" ${current >= pages ? 'disabled' : ''}>Next</button></div>`;
}

export function pageControls(page, pages, total) {
  if (pages <= 1) return '';
  return '<div class="pager">' + pagerMarkup(page, pages, total) + '</div>';
}

