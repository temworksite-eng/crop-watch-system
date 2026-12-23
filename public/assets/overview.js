import { itemActions } from './folders.js';
import { mountPriorities } from './fieldlens-priorities-web.js';
import { mountStudyCenter } from './fieldlens-study-web.js';
import { mountQuestionReview } from './fieldlens-question-web.js';
import { mountFramingCenter } from './fieldlens-framing-web.js';
import { mountRecoveryQueue } from './fieldlens-recovery-web.js';
import { mountGuide } from './support.js';
import { mountInvestigationQueue } from './fieldlens-investigations-web.js';
import { mountVisitSchedule } from './fieldlens-visits-web.js';
import { api, busy, dateMarkup, escapeHtml, icon, loading, loadingRows, notice, retryView, rolePaths, statuses, statusBadge, pagerMarkup } from './ui.js';
import { notificationItems, recentNotifications } from './site.js';
import { loadCaraga, locationGroups } from './location-data.js';
import { farmerGuidance, nextAction, queueChoices } from './report-guidance.js';

const roleView = {
  farmer: {
    label: 'Farmer workspace', headline: 'Farmer dashboard', description: 'Report a suspected crop incident and follow the agriculture office’s response.',
    list: 'Recently updated reports',
    totalLabel: 'Submitted reports', categories: ['awaiting', 'more_info', 'closed'],
  },
  technician: {
    label: 'Technician workspace', headline: 'Technician dashboard', description: 'Review your assigned cases, request details, and record investigation and verification outcomes.',
    list: 'Assigned report activity',
    totalLabel: 'Assigned reports', categories: ['queued', 'more_info', 'verified'],
  },
  administrator: {
    label: 'Administrator workspace', headline: 'Administrator dashboard', description: 'Manage account access and monitor case triage, assignments, and verification activity.',
    list: 'Incoming and recent reports',
    totalLabel: 'Submitted reports', categories: ['awaiting', 'more_info', 'verified'],
  },
};

const categoryLabels = {
  awaiting: 'Awaiting review',
  queued: 'Awaiting investigation',
  more_info: 'Needs information',
  verified: 'Verified incidents',
  closed: 'Completed cases',
};
const filterFields = ['q', 'crop', 'status', 'category', 'barangay', 'from', 'to', 'sort', 'work'];
const areaFields = ['province', 'municipality', 'manual'];
const requestAdminSummary = () => api('/api/admin/summary');

function metricCards(view, summary, role) {
  const symbols = ['reports', 'clock', 'queue', 'check'];
  const reports = rolePaths[role] + '/reports';
  const metrics = [['total', view.totalLabel], ...view.categories.map(key => [key, categoryLabels[key]])];
  return metrics.map(([key, label], index) => {
    const href = key === 'total' ? reports : reports + '?category=' + key;
    return `<a class="metric" href="${href}"><span class="panel-icon">${icon(symbols[index])}</span>
      <div><strong>${escapeHtml(summary[key])}</strong><p>${label}</p></div></a>`;
  }).join('');
}

function chart(title, values, empty, monthly = false) {
  const max = Math.max(1, ...values.map((row) => Number(row.count)));
  return `<article class="panel padded"><h2>${title}</h2>${values.some((row) => row.count) ?
    `<ul class="chart-list">${values.map(({ label, count }) => `<li><span>${monthly ? dateMarkup(label + '-15', 'month') : escapeHtml(label)}</span>
      <meter min="0" max="${max}" value="${Number(count)}" aria-label="${escapeHtml(label + ': ' + count + ' reports')}"></meter><strong>${escapeHtml(count)}</strong></li>`).join('')}</ul>`
    : `<p class="muted">${empty}</p>`}</article>`;
}

async function renderInsights(main, profile, view, loadAdminSummary = requestAdminSummary, refreshAlerts = false) {
  const metrics = main.querySelector('#metrics');
  const insight = main.querySelector('#reporting-insights');
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  metrics.innerHTML = loading('Loading case totals…', 'tiles');
  try {
    const summary = await api('/api/overview');
    metrics.innerHTML = metricCards(view, summary, profile.role);
    if (farmer) {
      insight.innerHTML = `<article class="panel padded"><h2>Recent notifications</h2><div id="dashboard-notifications">${loading()}</div>
        <a class="text-link" href="/notifications">View all notifications</a></article>
        <article class="panel padded"><p class="eyebrow">Field knowledge</p><h2>Get ready to report</h2><p class="muted">Find guides on visible symptoms and preparing a clear report.</p>
        <a class="text-link" href="/knowledge">Browse crop resources ${icon('arrow')}</a></article>`;
      const recent = insight.querySelector('#dashboard-notifications');
      const loadRecent = async (refresh = false) => {
        recent.innerHTML = loading('Loading notifications…');
        try { recent.innerHTML = notificationItems((await recentNotifications(refresh)).items, true); }
        catch (error) { retryView(recent, error, () => loadRecent(true)); }
      };
      void loadRecent(refreshAlerts);
      return;
    }

    insight.innerHTML =
      (admin ? '' : chart('Reports by status', summary.by_status, 'Statuses appear as reports are received.'))
      + chart('Reports submitted per month', summary.by_month, 'No reports were submitted in the last six months.', true)
      + chart('Reports by crop', summary.by_crop, 'No crop reports in your current scope.')
      + `<article class="panel padded"><p class="eyebrow">Geographic monitoring</p><h2>Monitoring Map</h2>
        <p class="muted">Compare barangay totals, filter by crop and status, and open the related report list.</p>
        <a class="button outline" href="/monitoring">Open monitoring map ${icon('map')}</a></article>`
      + (admin ? `<article class="panel padded"><h2>Registered accounts</h2><div id="user-stats">${loading()}</div>
        <a class="text-link" href="/administrator/users">Open user management</a></article>
        <article class="panel padded"><h2>Security and activity</h2><p class="muted">Review the actor, reason, and timestamp of account and reporting area changes.</p>
        <div id="recent-audit">${loading()}</div><a class="text-link" href="/administrator/audit">Open audit log</a></article>` : '');
    if (admin) {
      const people = insight.querySelector('#user-stats');
      const activity = insight.querySelector('#recent-audit');
      const labels = { farmer: 'Farmers', technician: 'Technicians', administrator: 'Administrators' };
      const loadPeople = async (loadSummary) => {
        people.innerHTML = loading('Loading accounts…');
        try {
          const { roles } = await loadSummary();
          people.innerHTML = `<p><strong>${roles.reduce((total, row) => total + Number(row.count), 0)}</strong> accounts</p><ul>${roles.map((row) =>
            '<li>' + escapeHtml(labels[row.role]) + ': ' + escapeHtml(row.count) + '</li>').join('')}</ul>`;
        } catch (error) { retryView(people, error, () => loadPeople(requestAdminSummary)); }
      };
      const loadActivity = async () => {
        activity.innerHTML = loading('Loading staff activity…');
        try {
          const { items } = await api('/api/admin/audit');
          activity.innerHTML = items.length ? '<ul>' + items.slice(0, 3).map((item) =>
            '<li>' + escapeHtml(item.action.replaceAll('_', ' ').replace(/^./, character => character.toUpperCase())) + ' · ' + dateMarkup(item.created_at, true) + '</li>').join('') + '</ul>'
            : '<p class="hint">No administrative changes have been recorded.</p>';
        } catch (error) { retryView(activity, error, loadActivity); }
      };
      void loadPeople(loadAdminSummary);
      void loadActivity();
    }
  } catch (error) {
    insight.replaceChildren();
    retryView(metrics, error, () => renderInsights(main, profile, view), 'Retry totals');
  }
}

function reportTable(rows, role) {
  return `<table class="case-table"><thead><tr><th scope="col">Report</th><th scope="col">Status</th><th scope="col">Submitted</th><th scope="col">Next action</th></tr></thead>
    <tbody>${rows.map((incident) => {
      const reply = role === 'farmer' && incident.status === 'Needs More Information';
      const href = '/incidents/' + encodeURIComponent(incident.id) + (reply ? '#case-actions' : '');
      const guidance = role === 'farmer' ? farmerGuidance(incident.status) : null;
      return `<tr class="${reply ? 'reply-needed' : ''}"><td><span class="case-ref">${escapeHtml(incident.reference_number)}</span>
      <a class="case-link" data-user-content href="${href}">${escapeHtml(incident.crop)}</a>
      <span class="case-place" data-user-content>${escapeHtml(incident.location.label)}</span>
      <span class="case-place">${incident.verified_at ? 'Staff verification recorded' : 'Suspected incident'}</span></td>
      <td>${statusBadge(incident.status)}${guidance ? `<p class="case-status-meaning">${escapeHtml(guidance.title)}</p>` : ''}</td>
      <td><span class="mobile-cell-label">Submitted </span>${dateMarkup(incident.created_at)}<small class="case-place">Updated ${dateMarkup(incident.updated_at)}</small></td>
      <td><a class="button ${reply ? 'primary' : 'outline'}" href="${href}" aria-label="${escapeHtml(nextAction(incident.status, role) + ' — ' + incident.reference_number)}">${escapeHtml(nextAction(incident.status, role))} ${icon('arrow')}</a>${itemActions('report',incident.id,incident.id,'active',incident.pinned_at)}</td></tr>`;
    }).join('')}</tbody></table>`;
}

async function workAttention(main, role, loadAdminSummary = requestAdminSummary) {
  const area = main.querySelector('#work-attention');
  const root = role === 'administrator' ? '/administrator' : role === 'technician' ? '/technician' : '/farmer';
  area.innerHTML = loading('Checking next actions…', 'tiles');
  try {
    const { totals, fieldlensPriorities, fieldlensFarmerActions, fieldlensAdminDesk, fieldlensWeek, fieldlensVisitTasks, fieldlensVisitDeadlines, fieldlensDateInbox, fieldlensDateSuggestions, fieldlensDeclinedDates, fieldlensReplacementRequests, fieldlensDateReview } = await api('/api/work-summary');
    if((role==='farmer' && fieldlensFarmerActions) || (role==='technician' && fieldlensPriorities) ||
        (role==='administrator' && fieldlensAdminDesk)) mountPriorities(main.querySelector('#priorities'),role,fieldlensWeek===true,fieldlensVisitTasks===true,fieldlensVisitDeadlines===true,fieldlensDateInbox===true,fieldlensDateSuggestions===true,fieldlensDeclinedDates===true,fieldlensReplacementRequests===true,fieldlensDateReview===true);
    const entries = role === 'farmer'
      ? [['needs-info', 'Your reply needed', 'Read the office’s question and send a response.']]
      : role === 'administrator'
        ? [['unassigned', 'Unassigned reports', 'Start review or assign a technician.'], ['unmatched', 'Reports needing location review', 'Review the unmatched reporting area.'], ['follow-up', 'May need follow-up', 'Open reports with no update in 7 days.']]
        : [['action', 'Ready for staff action', 'Investigate, document findings, or record an outcome.'], ['follow-up', 'May need follow-up', 'Open cases with no update in 7 days.']];
    // Keep the keyboard order aligned with the visible queues. Active work comes first.
    entries.sort(([a], [b]) => Number(totals[b] > 0) - Number(totals[a] > 0));
    area.innerHTML = entries.map(([work, title, message]) => `<a class="attention-card ${totals[work] > 0 ? 'attention-urgent' : ''}" href="${root}/reports?work=${work}">
      <span class="attention-count">${escapeHtml(totals[work])}</span><span><strong>${title}</strong><small>${message}</small></span>${icon('arrow')}</a>`).join('');
    if (role === 'administrator') {
      const { inactive, recent } = await loadAdminSummary();
      area.insertAdjacentHTML('beforeend', `<a class="attention-card" href="/administrator/users?access=inactive"><span class="attention-count">${escapeHtml(inactive)}</span><span><strong>Inactive accounts</strong><small>Review account access and its recorded reason.</small></span>${icon('arrow')}</a>
        <a class="attention-card" href="/administrator/users?joined=recent"><span class="attention-count">${escapeHtml(recent)}</span><span><strong>New accounts</strong><small>Joined in the last 7 days. Public signups are Farmers.</small></span>${icon('arrow')}</a>`);
    }
  } catch (error) {
    retryView(area, error, () => workAttention(main, role), 'Retry work summary');
  }
}

export function renderOverview(main, profile, reportsOnly = false) {
  let closeQuestionReview;
  const view = roleView[profile.role];
  const farmer = profile.role === 'farmer';
  const defaultHeading = reportsOnly ? farmer ? 'My Reports' : 'Review Reports' : view.headline;
  const initial = new URLSearchParams(location.search);
  const categoryHeading = (category) => reportsOnly && Object.hasOwn(categoryLabels, category) ? categoryLabels[category] : defaultHeading;
  const heading = categoryHeading(initial.get('category'));
  document.title = heading + ' | CropWatch';
  main.innerHTML = `
    ${reportsOnly ? `<div class="work-heading"><div><p class="eyebrow">${view.label}</p><h1 id="reports-heading">${heading}</h1></div>
      ${farmer ? '<a class="button primary" href="/farmer/report">Report an incident</a>' : ''}</div>`
    : `<section class="dashboard-hero"><div class="dashboard-summary"><p class="eyebrow">${view.label}</p>
      <h1>${heading}</h1><p>${view.description}</p>
      </div></section>
      <div id="work-attention" class="attention-grid" aria-label="Work needing attention" aria-live="polite">${loading('Checking next actions…')}</div>
      <div id="metrics" class="metrics" aria-live="polite">${loading('Loading case totals…')}</div>`}
    ${!reportsOnly?'<section id="priorities" class="panel daily" translate="no" hidden></section>':''}
    <section class="panel list-panel" aria-labelledby="list-title">
      <div class="list-heading"><h2 id="list-title" ${reportsOnly ? 'class="visually-hidden"' : ''}>${reportsOnly ? 'Report list' : view.list}</h2>
        <div class="button-row">
          ${farmer && !reportsOnly ? `<a class="button primary" href="/farmer/report">${icon('reports')} Report an incident</a>` : ''}
          <a class="button outline report-tools-link" href="#report-tools-heading">Field tools</a>
        </div>
      </div>
      <div class="case-area-filter" id="case-area-filter" hidden><p><strong>Area filter:</strong> <span></span></p>
        <button class="button outline" type="button">Clear area filter</button></div>
      <nav class="queue-tabs" aria-label="Report queues" ${farmer ? 'hidden' : ''}>${queueChoices(profile.role).map(([value, label]) =>
        `<button class="button outline" type="button" data-work="${value}">${label}</button>`).join('')}</nav>
      <form id="case-filters" role="search">
        <div class="report-search">
          <div class="field"><label for="search">Search reports</label>
            <input id="search" name="q" type="search" maxlength="60" placeholder="Rice, CW-1001" enterkeyhint="search"></div>
          <button class="button primary" type="submit">Search</button>
        </div>
        <details class="filter-disclosure"><summary>Filters <span id="filter-count"></span>${icon('chevron')}</summary>
        <div class="filters advanced-filters">
          <div class="field"><label for="crop-filter">Crop</label><input id="crop-filter" name="crop" maxlength="60" placeholder="e.g. rice"></div>
          <div class="field"><label for="status">Case status</label><select id="status" name="status"><option value="">All statuses</option>
            ${statuses.map((status) => '<option>' + status + '</option>').join('')}</select></div>
          <div class="field"><label for="report-category">Category</label><select id="report-category" name="category"><option value="">All categories</option>
            ${Object.entries(categoryLabels).map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></div>
          <div class="field"><label for="barangay-filter">Barangay</label><select id="barangay-filter" name="barangay"><option value="">All areas</option></select></div>
          <div class="field"><label for="sort-filter">Sort by</label><select id="sort-filter" name="sort"><option value="updated">Recently updated</option>
            <option value="newest">Newest submitted</option><option value="oldest">Oldest submitted</option><option value="crop">Crop name</option></select></div>
          <div class="field"><label for="date-from">Submitted from</label><input id="date-from" name="from" type="date"></div>
          <div class="field"><label for="date-to">Submitted to</label><input id="date-to" name="to" type="date"></div>
          <div class="filter-buttons"><button class="button primary" type="submit">Apply filters</button>
            <button class="button quiet" id="clear-filters" type="button">Clear</button>
            ${farmer ? '' : '<button class="button outline" id="export-reports" type="button">Export CSV</button>'}</div>
        </div></details>
      </form>
      <p id="queue-message" class="notice" role="status" hidden></p>
      <div id="case-list" aria-live="polite"></div>
      <div id="pager" class="pager" hidden></div>
    </section>
    <section class="report-toolbox" aria-labelledby="report-tools-heading">
      <h2 id="report-tools-heading">Field tools</h2>
      <div id="visit-schedule" hidden></div>
      ${farmer?'':'<div id="investigation-queue" hidden></div>'}
      <div id="recovery-queue" hidden></div>
      ${farmer?'':'<details id="question-review" hidden></details>'}
      <div id="framing-center" hidden></div>
      <div id="study-center" hidden></div>
    </section>
    ${!reportsOnly ? `<details class="dashboard-insights"><summary>${farmer ? 'Notifications and field guides' : 'Reporting insights'} ${icon('chevron')}</summary><div id="reporting-insights" class="overview-bento"></div></details>` : ''}`;

  if (!reportsOnly) {
    const guide = document.createElement('section');
    guide.className = 'panel padded';
    main.querySelector('.dashboard-insights').before(guide);
    mountGuide(guide, profile);
    main.querySelector('.dashboard-insights').open = matchMedia('(min-width: 1000px)').matches || location.hash === '#reporting-insights';
    // The initial panels share a snapshot. Their retry handlers request fresh data.
    let initialAdminSummary;
    const loadInitialAdminSummary = () => initialAdminSummary ??= requestAdminSummary();
    main.addEventListener('folderchange', () => {
      initialAdminSummary=undefined;
      void workAttention(main,profile.role,loadInitialAdminSummary);
      void renderInsights(main,profile,view,loadInitialAdminSummary,true);
    });
    workAttention(main, profile.role, loadInitialAdminSummary);
    renderInsights(main, profile, view, loadInitialAdminSummary).then(() => {
      if (location.hash === '#reporting-insights') main.querySelector('#reporting-insights').scrollIntoView();
    });
  }
  const form = main.querySelector('#case-filters');
  const list = main.querySelector('#case-list');
  const feedback = main.querySelector('#queue-message');
  const pager = main.querySelector('#pager');
  const areaFilter = main.querySelector('#case-area-filter');
  const legacyFilter = form.elements.barangay.closest('.field');
  const reportHeading = main.querySelector('#reports-heading');
  if (!farmer && !initial.size) initial.set('sort', 'newest');
  let filters = new URLSearchParams([...initial].filter(([name]) => filterFields.includes(name) || areaFields.includes(name)));
  let page = /^[1-9]\d{0,5}$/.test(initial.get('page')) ? Number(initial.get('page')) : 1;
  let requestNumber = 0;
  for (const name of filterFields) if (filters.has(name) && !['barangay', 'work'].includes(name)) form.elements[name].value = filters.get(name);
  api('/api/report-areas').then(({ areas }) => {
    for (const area of areas) form.elements.barangay.add(new Option(area.name, area.id));
    form.elements.barangay.value = filters.get('barangay') || '';
  }).catch(() => { form.elements.barangay.options[0].textContent = 'Areas unavailable'; });

  const hasCaragaArea = () => areaFields.some((key) => filters.has(key)) || /^16\d{8}$/.test(filters.get('barangay') || '');
  function showAreaFilter() {
    const visible = hasCaragaArea();
    areaFilter.hidden = !visible;
    legacyFilter.hidden = visible;
    if (!visible) return;
    const label = areaFilter.querySelector('span');
    const applied = filters.toString();
    label.textContent = filters.get('manual') || 'Caraga reporting area';
    loadCaraga().then((catalog) => {
      if (applied !== filters.toString()) return;
      const group = locationGroups(catalog).find(({ code }) => code === filters.get('province'));
      const city = catalog.municipalities.find(({ code }) => code === filters.get('municipality'));
      const barangay = catalog.barangays.find(({ code }) => code === filters.get('barangay'));
      label.textContent = [barangay?.name || filters.get('manual'), city?.name, group?.code !== city?.code && group?.name]
        .filter(Boolean).join(' · ') || 'Caraga reporting area';
    }).catch(() => {});
  }
  showAreaFilter();

  function updateUrl() {
    const work = filters.get('work') || '';
    const category = filters.get('category');
    for (const button of main.querySelectorAll('[data-work]')) {
      button.setAttribute('aria-pressed', String(work === button.dataset.work && Boolean(work || !category)));
    }
    const title = categoryHeading(category);
    if (reportHeading && reportHeading.textContent !== title) {
      reportHeading.textContent = title;
      document.title = title + ' | CropWatch';
    }
    const applied = [...filters].filter(([key]) => !['work', 'sort', 'q'].includes(key)).length;
    main.querySelector('#filter-count').textContent = applied ? '(' + applied + ' applied)' : '';
    const params = new URLSearchParams(filters);
    if (page > 1) params.set('page', page);
    history.replaceState(history.state, '', location.pathname + (params.size ? '?' + params : '') + location.hash);
  }

  main.addEventListener('folderchange', () => void load());
  async function load() {
    const request = ++requestNumber;
    const query = new URLSearchParams(filters);
    query.set('page', page);
    loadingRows(list, 'Loading reports…');
    pager.inert = true;
    notice(feedback);
    try {
      const result = await api('/api/incidents?' + query);
      if (request !== requestNumber) return;
      const queue = main.querySelector('#investigation-queue');
      if (queue && result.fieldlensInvestigations) {
        queue.hidden=false;
        mountInvestigationQueue(queue);
      }
      const questionReview=main.querySelector('#question-review');
      if (questionReview) {
        questionReview.hidden=!result.fieldlensQuestionReview;
        if (!questionReview.hidden && !closeQuestionReview)
          closeQuestionReview=mountQuestionReview(questionReview,profile.role==='administrator');
        if (questionReview.hidden && closeQuestionReview) {
          closeQuestionReview();
          closeQuestionReview=undefined;
        }
      }
      if (result.fieldlensFraming) {
        const framing=main.querySelector('#framing-center');
        framing.hidden=false;
        mountFramingCenter(framing);
      }
      if (result.fieldlensStudy) {
        const study=main.querySelector('#study-center');
        study.hidden=false;
        mountStudyCenter(study,farmer);
      }
      const recovery = main.querySelector('#recovery-queue');
      if (recovery && result.fieldlensRecovery) {
        recovery.hidden=false;
        mountRecoveryQueue(recovery);
      }
      const schedule = main.querySelector('#visit-schedule');
      if (schedule && result.fieldlensVisits) {
        schedule.hidden=false;
        mountVisitSchedule(schedule);
      }
      if (!result.incidents.length && page > 1) { page = 1; updateUrl(); return load(); }
      if (!result.incidents.length) {
        pager.hidden = true;
        list.innerHTML = `<div class="empty-state"><span class="panel-icon">${icon('reports')}</span>
          <h3>${filters.size ? 'No matching reports' : 'No reports to show'}</h3>
          <p>${filters.size ? 'Try changing the filters.' : 'Reports you have access to will appear here.'}</p>
          ${farmer && !filters.size ? '<a class="button outline" href="/farmer/report">Start a report</a>' : ''}</div>`;
        return;
      }
      list.innerHTML = '<div class="table-wrap" role="region" aria-label="Reports" tabindex="0">' +
        reportTable(result.incidents, profile.role) + '</div>';
      pager.hidden = result.pages <= 1;
      pager.innerHTML = pagerMarkup(result.page, result.pages, result.total, 'reports', page);
    } catch (error) {
      if (request !== requestNumber) return;
      notice(feedback, error.message, 'error');
      list.innerHTML = '<button class="button outline" type="button">Retry reports</button>';
      pager.hidden = true;
      list.querySelector('button').addEventListener('click', load);
    } finally {
      if (request === requestNumber) pager.inert = false;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const preserveArea = hasCaragaArea();
    const next = new URLSearchParams([...new FormData(form)].filter(([key, value]) => value.trim()
      && (key !== 'sort' || value !== 'updated') && (key !== 'barangay' || !preserveArea)));
    if (filters.get('work')) next.set('work', filters.get('work'));
    if (preserveArea) {
      for (const key of [...areaFields, 'barangay']) if (filters.has(key)) next.set(key, filters.get(key));
    }
    filters = next;
    page = 1;
    updateUrl();
    showAreaFilter();
    load();
    const advanced = form.querySelector('details');
    if (advanced.contains(event.submitter)) {
      advanced.open = false;
      advanced.querySelector('summary').focus();
    }
  });
  form.querySelector('#clear-filters').addEventListener('click', () => {
    form.reset(); filters = new URLSearchParams(); page = 1; updateUrl(); showAreaFilter(); load();
    form.querySelector('details').open = false;
    form.elements.q.focus();
  });
  areaFilter.querySelector('button').addEventListener('click', () => {
    for (const key of [...areaFields, 'barangay']) filters.delete(key);
    form.elements.barangay.value = '';
    page = 1;
    updateUrl();
    showAreaFilter();
    form.elements.q.focus();
    load();
  });
  pager.addEventListener('click', (event) => {
    const button = event.target.closest('[data-page]');
    if (button && !button.disabled) { page = Number(button.dataset.page); updateUrl(); load(); }
  });

  const exportButton = form.querySelector('#export-reports');
  exportButton?.addEventListener('click', async () => {
    busy(exportButton, true, 'Exporting…');
    notice(feedback);
    try {
      const response = await fetch('/api/incidents/export?' + filters, { credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(30000) });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'The reports could not be exported.');
      }
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement('a'), { href: url, download: 'cropwatch-reports.csv' });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { notice(feedback, error.message, 'error'); }
    finally { busy(exportButton, false); }
  });
  main.querySelector('.filter-disclosure').open = [...filters].some(([key]) => !['work', 'sort', 'q'].includes(key));
  main.querySelector('.queue-tabs')?.addEventListener('click', (event) => {
    const button = event.target.closest('[data-work]');
    if (!button) return;
    if (button.dataset.work) filters.set('work', button.dataset.work); else filters.delete('work');
    filters.delete('category');
    form.elements.category.value = '';
    page = 1;
    updateUrl();
    load();
  });
  updateUrl();
  load();
}
