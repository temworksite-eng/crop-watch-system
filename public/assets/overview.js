import { api, dateText, escapeHtml, icon, loading, notice, statuses, statusBadge } from './ui.js';

const view = {
  farmer: ['Farmer workspace', 'Field dashboard', 'Report a suspected incident and follow the agriculture office’s response.', 'All reports', 'In progress', 'Closed reports'],
  administrator: ['Municipal Agriculture Office', 'Case queue', 'Review submitted reports and assign cases for investigation.', 'All cases', 'Waiting for review', 'Closed cases'],
  technician: ['Municipal Agriculture Office', 'My assignments', 'Open an assigned case to record findings, release a farmer update, or document the outcome.', 'Assigned to me', 'Open assignments', 'Resolved cases'],
};

export function renderOverview(main, profile, reportsOnly) {
  const [eyebrow, title, lead, ...metrics] = view[profile.role];
  const farmer = profile.role === 'farmer';
  const heading = reportsOnly ? 'My Reports' : title;
  document.title = `${heading} | CropWatch`;
  main.innerHTML = `
    <div class="work-heading">
      <div><p class="eyebrow"><span class="dash"></span> ${eyebrow}</p><h1>${heading}</h1>
      <p>${reportsOnly ? 'Find your reference numbers, see the latest status, and read updates from your technician.' : lead}</p></div>
      ${farmer && reportsOnly ? '<a class="button primary" href="/farmer/report">Report an incident <span aria-hidden="true">→</span></a>' : ''}
    </div>
    ${farmer && !reportsOnly ? `<section class="report-banner"><div><p class="eyebrow"><span class="indicator"></span> Farmer reporting</p>
      <h2>Notice a change in your crops?</h2><p>Describe what you saw and add a photo if you have one.</p>
      <a class="button light" href="/farmer/report">Report an incident <span aria-hidden="true">→</span></a></div></section>` : ''}
    ${!reportsOnly ? '<div id="metrics" class="metrics" aria-live="polite">' + loading('Loading case totals…') + '</div>' : ''}
    <section class="panel list-panel" aria-labelledby="list-title">
      <div class="list-heading"><div><h2 id="list-title">${farmer ? 'Reported incidents' : 'Work queue'}</h2>
        <p class="muted">${farmer ? 'Search by crop or reference number.' : 'Open a case to see its status and available actions.'}</p></div></div>
      <form id="case-filters" class="filters">
        <div class="field"><label for="search">Search reports</label><input id="search" name="q" type="search" maxlength="60" placeholder="e.g. rice or CW-1001"></div>
        <div class="field"><label for="status">Status</label><select id="status" name="status"><option value="">All statuses</option>
          ${statuses.map((status) => `<option>${status}</option>`).join('')}</select></div>
        <div class="filter-buttons"><button class="button primary" type="submit">Apply filters</button>
          <button class="button quiet" id="clear-filters" type="button">Clear</button></div>
      </form>
      <p id="queue-message" class="notice" role="status" hidden></p>
      <div id="case-list" aria-live="polite"></div>
      <div id="pager" class="pager" hidden></div>
    </section>`;

  if (!reportsOnly) loadMetrics(metrics);
  const form = document.querySelector('#case-filters');
  const list = document.querySelector('#case-list');
  const feedback = document.querySelector('#queue-message');
  const pager = document.querySelector('#pager');
  let filters = new URLSearchParams(location.search);
  let page = Number(filters.get('page')) || 1;
  let fetchNumber = 0;
  form.elements.q.value = filters.get('q') || '';
  form.elements.status.value = filters.get('status') || '';

  async function loadList() {
    const request = ++fetchNumber;
    pager.hidden = true;
    notice(feedback);
    list.innerHTML = loading('Loading reports…');
    filters.set('page', String(page));
    try {
      const data = await api(`/api/incidents?${filters}`);
      if (request !== fetchNumber) return;
      if (!data.incidents.length && page > 1) {
        page = 1;
        return loadList();
      }
      if (!data.incidents.length) {
        const filtered = Boolean(filters.get('status') || filters.get('q'));
        list.innerHTML = `<div class="empty-state"><span class="panel-icon">${icon('reports')}</span>
          <h3>${filtered ? 'No matching reports' : farmer ? 'No reports yet' : 'No cases in your queue'}</h3>
          <p>${filtered ? 'Try a different crop, reference number, or status.' : farmer
            ? 'When you send a suspected incident report, it will appear here.'
            : 'Cases you have access to will appear here when they are available.'}</p>
          ${!filtered && farmer ? '<a class="button outline" href="/farmer/report">Start a report</a>' : ''}</div>`;
        return;
      }
      list.innerHTML = `<ul class="case-list">${data.incidents.map(caseRow).join('')}</ul>`;
      pager.hidden = false;
      pager.innerHTML = `<p>${data.total} ${data.total === 1 ? 'case' : 'cases'} · Page ${data.page} of ${data.pages}</p>
        <div class="button-row">
          <button class="button outline" type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
          <button class="button outline" type="button" data-page="${page + 1}" ${page >= data.pages ? 'disabled' : ''}>Next</button>
        </div>`;
    } catch (error) {
      if (request !== fetchNumber) return;
      list.innerHTML = '<button class="button outline" type="button">Retry loading reports</button>';
      list.querySelector('button').addEventListener('click', loadList);
      notice(feedback, error.message, 'error');
    }
  }

  function updateUrl() {
    const params = new URLSearchParams(filters);
    if (page > 1) params.set('page', page);
    else params.delete('page');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : ''));
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    filters = new URLSearchParams();
    for (const [key, value] of new FormData(form)) {
      if (value.trim()) filters.set(key, value.trim());
    }
    page = 1;
    updateUrl();
    loadList();
  });

  document.querySelector('#clear-filters').addEventListener('click', () => {
    form.reset();
    filters = new URLSearchParams();
    page = 1;
    updateUrl();
    loadList();
  });

  pager.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-page]');
    if (!button || button.disabled) return;
    page = Number(button.dataset.page);
    updateUrl();
    loadList();
  });

  loadList();
}

async function loadMetrics(labels) {
  const container = document.querySelector('#metrics');
  try {
    const { total, active, closed } = await api('/api/overview');
    const symbols = ['reports', 'clock', 'check'];
    container.innerHTML = [total, active, closed].map((number, index) => `
      <div class="metric"><span class="panel-icon">${icon(symbols[index])}</span>
      <div><strong>${number ?? 0}</strong><p>${labels[index]}</p></div></div>`).join('');
  } catch (error) {
    container.innerHTML = `<div class="metric"><p>${escapeHtml(error.message)}</p><button class="button outline" type="button">Retry totals</button></div>`;
    container.querySelector('button').addEventListener('click', () => loadMetrics(labels));
  }
}

function caseRow(incident) {
  const href = `/incidents/${encodeURIComponent(incident.id)}`;
  return `<li class="case-row">
    <div class="case-name"><span class="case-ref">${escapeHtml(incident.reference_number)}</span>
      <a class="case-link" href="${href}">${escapeHtml(incident.crop)}</a>
      <span class="case-place">${escapeHtml(incident.barangay?.name)} · ${escapeHtml(incident.suspected_type)}</span></div>
    <div class="case-row-status">${statusBadge(incident.status)}</div>
    <div class="case-updated"><small>Updated</small><span>${dateText(incident.updated_at)}</span></div>
    <a class="button outline case-open" href="${href}" aria-label="Open report ${escapeHtml(incident.reference_number)}">Open <span aria-hidden="true">→</span></a>
  </li>`;
}
