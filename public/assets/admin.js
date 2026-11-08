import { api, busy, dateText, escapeHtml, loading, notice, roleLabels } from './ui.js';
import { pageControls, workHeading } from './settings.js';

const roleChoices = [['farmer', 'Farmer'], ['technician', 'Agricultural technician']];
const options = (entries) => entries.map(([id, name]) => '<option value="' + id + '">' + name + '</option>').join('');

function adminPanel(main, title, intro, tools = '') {
  main.innerHTML = workHeading(title, intro, 'Administration') + `<section class="panel padded">${tools}
    <p class="notice" id="admin-message" role="status" tabindex="-1" hidden></p><div id="admin-data" aria-live="polite"></div></section>`;
  return { data: main.querySelector('#admin-data'), feedback: main.querySelector('#admin-message') };
}

function editDialog(title, fields, commit, success) {
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `<form><h2>${escapeHtml(title)}</h2><p class="notice error" role="status" hidden></p>${fields}
    <div class="button-row"><button type="button" class="button outline" id="dialog-cancel">Cancel</button>
    <button type="submit" class="button primary">Confirm and save</button></div></form>`;
  const form = dialog.querySelector('form');
  const feedback = form.querySelector('.notice');
  form.querySelector('#dialog-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    busy(button, true, 'Saving…');
    notice(feedback);
    try {
      await commit(form, Object.fromEntries(new FormData(form)));
      dialog.close();
      success();
    } catch (error) { notice(feedback, error.message, 'error'); }
    finally { if (button.isConnected) busy(button, false); }
  });
  document.body.append(dialog);
  dialog.showModal();
  return form;
}

export function renderUsers(main) {
  const { data, feedback } = adminPanel(main, 'Manage Users', 'Assign allowed roles, manage account access, and record why it changed.',
    `<form class="filters" id="user-filters"><div class="field"><label for="user-q">Search by name</label>
    <input id="user-q" name="q" type="search" maxlength="60"></div>
    <div class="field"><label for="user-role">Role</label><select id="user-role" name="role"><option value="">All roles</option>
    ${options([...roleChoices, ['administrator', 'Administrator']])}</select></div>
    <div class="field"><label for="user-access">Account access</label><select id="user-access" name="access"><option value="">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
    <div class="field"><label for="user-joined">Joined</label><select id="user-joined" name="joined"><option value="">Any date</option><option value="recent">Last 7 days</option></select></div><button class="button primary" type="submit">Search</button></form>`);
  const filters = main.querySelector('#user-filters');
  const initial = new URLSearchParams(location.search);
  for (const key of ['q', 'role', 'access', 'joined']) if (initial.has(key)) filters.elements[key].value = initial.get(key);
  let page = 1;
  let rows = [];
  let version = 0;
  async function load() {
    const request = ++version;
    const params = new URLSearchParams(new FormData(filters));
    params.set('page', page);
    data.innerHTML = loading('Loading accounts…');
    try {
      const result = await api('/api/admin/users?' + params);
      if (request !== version) return;
      if (page > result.pages) { page = 1; return load(); }
      rows = result.items;
      data.innerHTML = (rows.length ? `<div class="table-wrap"><table class="workspace-table"><thead><tr><th scope="col">Name</th><th scope="col">Role</th>
        <th scope="col">Access</th><th scope="col">Joined</th><th scope="col">Actions</th></tr></thead><tbody>
        ${rows.map((user) => `<tr><td><strong>${escapeHtml(user.full_name)}</strong></td><td data-label="Role">${escapeHtml(roleLabels[user.role])}</td>
        <td data-label="Access">${user.active ? 'Active' : 'Inactive'}</td><td data-label="Joined">${dateText(user.created_at)}</td>
        <td data-label="Actions">${user.role === 'administrator' ? '<span class="hint">Protected</span>' : `<button class="button outline" type="button" data-user="${escapeHtml(user.id)}" aria-label="Manage ${escapeHtml(user.full_name)}">Manage</button>`}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">No accounts match these filters.</p>')
        + pageControls(result.page, result.pages, result.total);
    } catch (error) {
      if (request !== version) return;
      notice(feedback, error.message, 'error');
      data.innerHTML = '<button class="button outline" type="button" data-page="1">Retry directory</button>';
    }
  }
  filters.addEventListener('submit', (event) => { event.preventDefault(); page = 1; notice(feedback); load(); });
  data.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.page) { page = Number(button.dataset.page); load(); }
    const user = rows.find(({ id }) => id === button?.dataset.user);
    if (!user) return;
    const form = editDialog('Manage ' + user.full_name,
      `<div class="field"><label for="edit-role">Role</label><select id="edit-role" name="role">${options(roleChoices)}</select></div>
      <div class="field"><label for="edit-phone">Contact phone number</label><input id="edit-phone" name="phone" type="tel" autocomplete="tel" required maxlength="40" value="${escapeHtml(user.phone)}"></div>
      <label class="checkbox-line"><input name="active" type="checkbox" ${user.active ? 'checked' : ''}> Account is active</label>
      <p class="hint">Deactivating the account ends its current sessions. Reports and audit records are retained.</p>
      <div class="field"><label for="edit-reason">Reason for change</label><textarea id="edit-reason" name="reason" minlength="3" maxlength="500" required></textarea></div>
      <label class="checkbox-line"><input name="confirmed" type="checkbox" required> I confirm this access change</label>`,
      (form, values) => api('/api/admin/users/' + encodeURIComponent(user.id), {
        method: 'PATCH', body: { role: values.role, phone: values.phone, reason: values.reason, active: form.elements.active.checked, confirmed: form.elements.confirmed.checked },
      }),
      () => { notice(feedback, 'Account changes saved and recorded in the audit log.'); load(); });
    form.elements.role.value = user.role;
  });
  load();
}

const auditLabels = { contact_updated: 'Contact information updated', account_changed: 'Account access changed', case_reassigned: 'Case reassigned', reporting_area_saved: 'Reporting area saved' };
function auditDetails(item) {
  const { action, details: d } = item;
  if (action === 'account_changed') return (roleLabels[d.old_role] || d.old_role) + ' → ' + (roleLabels[d.new_role] || d.new_role)
    + ' · ' + (d.active ? 'Active' : 'Inactive') + ' · ' + d.reason;
  if (action === 'contact_updated') return d.reason;
  if (action === 'case_reassigned') return d.case + ' · ' + d.reason;
  if (action === 'reporting_area_saved') return d.name + ' · ' + (d.active ? 'Open for reporting' : 'Inactive') + ' · ' + (d.mapped ? 'Mapped' : 'No coordinates');
  return '';
}

export function renderAudit(main) {
  const { data, feedback } = adminPanel(main, 'Audit Log', 'Review recorded account, reassignment, and reporting area changes.');
  let page = 1;
  async function load() {
    data.innerHTML = loading('Loading audit events…');
    try {
      const result = await api('/api/admin/audit?page=' + page);
      if (page > result.pages) { page = 1; return load(); }
      data.innerHTML = (result.items.length ? `<ol class="timeline">${result.items.map((item) => `<li><span class="timeline-dot" aria-hidden="true"></span><div>
        <strong>${escapeHtml(auditLabels[item.action] || item.action)}</strong><time datetime="${escapeHtml(item.created_at)}">${dateText(item.created_at, true)}</time>
        <p class="hint">${escapeHtml(item.actor?.full_name || 'Account unavailable')}${item.subject ? ' · ' + escapeHtml(item.subject.full_name) : ''}</p>
        <p class="long-text">${escapeHtml(auditDetails(item))}</p></div></li>`).join('')}</ol>`
        : '<p class="muted">No administrative changes have been recorded.</p>')
        + pageControls(result.page, result.pages, result.total);
    } catch (error) {
      notice(feedback, error.message, 'error');
      data.innerHTML = '<button class="button outline" type="button" data-page="1">Retry audit log</button>';
    }
  }
  data.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-page]');
    if (button) { page = Number(button.dataset.page); notice(feedback); load(); }
  });
  load();
}

export function renderAdminSettings(main) {
  const { data, feedback } = adminPanel(main, 'Reporting Areas', 'Manage areas used by earlier reports. The current reporting form uses the Caraga location directory.',
    '<div class="list-heading"><h2>Earlier area settings</h2><button class="button primary" type="button" id="new-area">Add legacy area</button></div>');
  let areas = [];
  async function load() {
    data.innerHTML = loading('Loading reporting areas…');
    try {
      ({ areas } = await api('/api/report-areas'));
      data.innerHTML = areas.length ? `<div class="table-wrap"><table class="workspace-table"><thead><tr><th scope="col">Barangay</th>
        <th scope="col">Reporting</th><th scope="col">Saved center</th><th scope="col">Actions</th></tr></thead><tbody>
        ${areas.map((area) => `<tr><td>${escapeHtml(area.name)}</td><td data-label="Reporting">${area.active ? 'Open' : 'Inactive'}</td>
        <td data-label="Saved center">${area.latitude == null ? 'Not set' : escapeHtml(area.latitude + ', ' + area.longitude)}</td>
        <td data-label="Actions"><button class="button outline" type="button" data-area="${area.id}" aria-label="Edit ${escapeHtml(area.name)}">Edit</button></td></tr>`).join('')}</tbody></table></div>`
        : '<p class="muted">No earlier reporting areas are configured.</p>';
    } catch (error) { notice(feedback, error.message, 'error'); data.innerHTML = '<button class="button outline" data-retry type="button">Retry</button>'; }
  }

  function edit(area = {}) {
    editDialog(area.id ? 'Edit reporting area' : 'Add legacy area',
      `<div class="field"><label for="area-name">Barangay name</label><input id="area-name" name="name" value="${escapeHtml(area.name)}" minlength="2" maxlength="80" required></div>
      <label class="checkbox-line"><input type="checkbox" name="active" ${area.active !== false ? 'checked' : ''}> Available to earlier report forms</label>
      <p class="hint">Use a verified public barangay center. Leave both coordinates blank for an area without a verified location.</p>
      <div class="two-fields"><div class="field"><label for="area-lat">Latitude</label><input id="area-lat" name="latitude" type="number" step="any" min="4" max="22" value="${escapeHtml(area.latitude)}"></div>
      <div class="field"><label for="area-lon">Longitude</label><input id="area-lon" name="longitude" type="number" step="any" min="116" max="128" value="${escapeHtml(area.longitude)}"></div></div>`,
      (form, values) => api('/api/admin/areas', { method: 'POST', body: { id: area.id || null, name: values.name,
        active: form.elements.active.checked, latitude: values.latitude === '' ? null : Number(values.latitude),
        longitude: values.longitude === '' ? null : Number(values.longitude) } }),
      () => { notice(feedback, 'Reporting area saved.'); load(); });
  }

  main.querySelector('#new-area').addEventListener('click', () => edit());
  data.addEventListener('click', (event) => {
    if (event.target.closest('[data-retry]')) return load();
    const area = areas.find(({ id }) => id === Number(event.target.closest('[data-area]')?.dataset.area));
    if (area) edit(area);
  });
  load();
}
