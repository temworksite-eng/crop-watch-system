import { api, busy, confirmAction, dateText, escapeHtml, loading, notice } from './ui.js';
import { fillAnalysisPanel, fillAnalysisSettings } from './analysis-panel.js';
import { mountStationOperations, stationOperationsMarkup, sensorNames } from './station-ops.js';
import { operationGroups,operationLabels } from './operations-labels.js';
import { mountAdvisory } from './advisory.js';
import { tr } from './i18n.js';
import { loadCaraga } from './location-data.js';

const number = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const safe = escapeHtml;
const heading = (title, text) => `<div class="work-heading"><div><h1>${safe(title)}</h1><p>${safe(text)}</p></div></div>`;
const groupTitles = [
  ['period','Reports by submission month'], ['crop','Reports by crop'], ['suspected','Farmer suspected concerns'],
  ['verified','Technician verified categories'], ['conditions','Technician verified findings'], ['status','Current case status'],
  ['workload','Open Technician workloads'],
];
const measures = (items) => {
  const max = Math.max(1, ...items.map(item => item.total));
  if (!items.length) return '<p class="muted">No records to display for this view.</p>';
  return '<ul class="field-measures">' + items.map(item => `<li><span>${safe(item.label)}</span><strong>${number.format(item.total)}</strong>
    <meter min="0" max="${max}" value="${item.total}" aria-hidden="true"></meter></li>`).join('') + '</ul>';
};
const metricPanel = (title, items) => `<section class="panel padded"><h2>${safe(title)}</h2>${measures(items)}</section>`;
const opsPanel = operations => operations ? `
  ${Object.entries(operationGroups).filter(([kind]) => operations.groups.some(row => row.kind===kind)).map(([kind,title]) =>
    metricPanel(tr(title),operations.groups.filter(row => row.kind===kind)
      .map(row => ({...row,label:kind==='barangay'?row.label:tr(operationLabels[row.label] || row.label)})))).join('')}
  ${operations.stations.length ? `<section class="panel padded"><h2>${safe(tr('Gateway contact coverage'))}</h2>
    <p>${safe(tr('Hours with at least one gateway contact in the observation window.'))}</p>
    <ul>${operations.stations.map(row => `<li><span data-user-content>${safe(row.label)}</span> · ${row.observed_hours} / ${row.expected_hours}</li>`).join('')}</ul></section>` : ''}
  <section class="panel padded"><h2>${safe(tr('Rice research benchmark'))}</h2>
    <p>${safe(operations.benchmark.version)} · ${safe(tr('Evaluation images'))}: ${operations.benchmark.count}</p>
    <p>${safe(tr('This research model has not passed validation for suggestions.'))}</p>
    <div class="table-wrap"><table><thead><tr><th>${safe(tr('Possible match'))}</th><th>${safe(tr('Precision'))}</th><th>${safe(tr('Recall'))}</th><th>F1</th></tr></thead>
    <tbody>${operations.benchmark.classes.map(row => `<tr><th scope="row">${safe(tr(operationLabels[row.label] || row.label))}</th>
    <td>${number.format(row.precision)}</td><td>${number.format(row.recall)}</td><td>${number.format(row.f1)}</td></tr>`).join('')}</tbody></table></div>
  </section>` : '';
const hours = (value) => value === null ? 'No recorded sample' : number.format(value) + ' hours';
const styles = '<link rel="stylesheet" href="/assets/field-tools.css">';
function mountStyles() {
  if (!document.querySelector('link[href="/assets/field-tools.css"]')) document.head.insertAdjacentHTML('beforeend', styles);
}

export function renderAnalytics(main, profile) {
  mountStyles();
  document.title = 'Report analytics | CropWatch';
  main.innerHTML = heading('Report analytics', 'Patterns in submitted CropWatch reports. Values reflect current case access.') + `
    <section class="panel padded"><form class="filters" id="analysis-filter">
      <div class="field"><label for="analysis-days">Reporting period</label><select id="analysis-days" name="days">
        <option value="30">Last 30 days</option><option value="90" selected>Last 90 days</option><option value="365">Last 365 days</option>
      </select></div>
      <div class="button-row"><button class="button primary">Refresh</button>
        <a class="button outline" id="analytics-export" href="/api/analytics/export?days=90">Download aggregate CSV</a></div>
    </form></section><div id="analytics-out" aria-live="polite"></div>`;
  const form = main.querySelector('form');
  const output = main.querySelector('#analytics-out');
  const exportLink = main.querySelector('#analytics-export');
  const admin = profile.role === 'administrator';
  let version = 0;
  async function draw() {
    const current = ++version;
    const days = form.elements.days.value;
    exportLink.href = '/api/analytics/export?days=' + days;
    output.innerHTML = loading('Loading report analytics…');
    try {
      const data = await api('/api/analytics?days=' + days);
      if (current !== version) return;
      const { counts, timing } = data;
      output.innerHTML = `<div class="field-tool-grid">
        ${metricPanel('Submission summary', [
          { label: 'Reports submitted', total: counts.total }, { label: 'Awaiting Farmer information', total: counts.waiting },
          { label: 'Technician verification recorded', total: counts.verified_cases },
          { label: 'Reassignment events', total: data.reassignments },
        ])}
        <section class="panel padded"><h2>Response and resolution</h2>
          <dl class="detail-facts"><div><dt>Average first response</dt><dd>${hours(timing.first_average)}</dd></div>
          <div><dt>Median first response</dt><dd>${hours(timing.first_median)}</dd></div>
          <div><dt>Average time to resolve</dt><dd>${hours(timing.resolution_average)}</dd></div>
          <div><dt>Median time to resolve</dt><dd>${hours(timing.resolution_median)}</dd></div></dl>
          <p class="hint">${timing.first_count} first staff status changes · ${timing.resolution_count} cases reached Resolved</p>
        </section>
        ${groupTitles.filter(([kind]) => admin || kind !== 'workload').map(([kind, title]) =>
          metricPanel(title, data.groups.filter(item => item.kind === kind))).join('')}
        ${metricPanel('Report completeness', [
          { label: 'Barangay label recorded', total: counts.has_area }, { label: 'Symptoms recorded', total: counts.has_symptoms },
          { label: 'Observation date recorded', total: counts.has_observed_date },
        ])}
        ${admin ? `<section class="panel padded"><h2>Approximate areas this calendar year</h2>
          <p class="muted">Municipality summaries appear at five distinct reporting Farmers.</p>${measures(data.geography)}</section>` : ''}
        ${opsPanel(data.operations)}
      </div>`;
    } catch (error) {
      if (current === version) output.innerHTML = `<p class="notice error" role="status">${safe(error.message)}</p>`;
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); void draw(); });
  form.elements.days.addEventListener('change', draw);
  void draw();
}

function stationSummary(station) {
  const state = safe(tr(station.state));
  const list = station.latest.map(row => `<li><strong>${sensorNames[row.sensor_type]} · ${number.format(row.value)} ${safe(row.unit)}</strong>
    <span>${safe(row.quality)} · ${dateText(row.measured_at, true)}</span></li>`).join('');
  return `<div class="button-row"><span class="status-badge ${station.state === 'Online' ? 'status-resolved' : 'status-assigned'}">${state}</span>
    <span>${safe(station.location.label)}</span></div>
    <p class="muted">Last contact · ${station.last_contact ? dateText(station.last_contact, true) : 'Awaiting gateway'} · Power ${station.power_percent == null ? 'unavailable' : station.power_percent + '%'}</p>
    ${station.signal_dbm != null ? `<p>${safe(tr('Signal strength'))} · ${station.signal_dbm} dBm</p>` : ''}
    ${station.firmware ? `<p>${safe(tr('Gateway firmware'))} · <span data-user-content>${safe(station.firmware)}</span></p>` : ''}
    ${station.queue_depth != null ? `<p>${safe(tr('Gateway buffer'))} · ${station.queue_depth}</p>` : ''}
    ${station.state !== 'Online' && station.latest.length ? `<p class="notice warning">${safe(tr('Readings may be stale.'))}</p>` : ''}
    ${station.credential_state ? `<p class="muted">Credential · ${safe(station.credential_state)} · Sequence ${station.last_sequence}</p>` : ''}
    ${list ? `<ul class="field-measures">${list}</ul>` : '<p class="muted">Awaiting physical readings.</p>'}`;
}

function readingTrend(rows, type) {
  const recent = rows.filter(reading => reading.sensor_type === type).slice(0, 12).reverse();
  if (!recent.length) return '<p class="muted">No readings available for this sensor.</p>';
  const max = Math.max(1, ...recent.map(row => row.value));
  const min = Math.min(0, ...recent.map(row => row.value));
  return `<ul class="field-measures">${recent.map(row => `<li><span>${dateText(row.measured_at, true)}</span><strong>${number.format(row.value)} ${safe(row.unit)}</strong>
    <meter min="${min}" max="${max}" value="${row.value}" aria-hidden="true"></meter></li>`).join('')}</ul>
    <div class="table-wrap"><table><caption>Recent ${safe(sensorNames[type])} readings</caption>
    <thead><tr><th>Sequence</th><th>Reading</th><th>Measurement time</th><th>Received</th><th>Quality</th></tr></thead>
    <tbody>${recent.map(row => `<tr><td>${row.sequence}</td><td>${number.format(row.value)} ${safe(row.unit)}</td>
      <td>${dateText(row.measured_at,true)}</td><td>${dateText(row.received_at,true)}</td><td>${safe(row.quality)}</td></tr>`).join('')}</tbody></table></div>`;
}

export async function renderStations(main, profile) {
  mountStyles();
  document.title = 'Sensor stations | CropWatch';
  const admin = profile.role === 'administrator';
  const requested = new URLSearchParams(location.search).get('station');
  main.innerHTML = heading('Sensor stations', 'Pilot readings describe the monitored location. Conditions may differ elsewhere in the barangay.') + `
    <p id="station-feedback" class="notice" role="status" hidden></p>
    <div id="station-list" aria-live="polite">${loading('Loading stations…')}</div>`;
  const output = main.querySelector('#station-list');
  const feedback = main.querySelector('#station-feedback');
  async function draw(id) {
    output.innerHTML = loading('Loading stations…');
    try {
      if (id) {
        const { station } = await api('/api/stations/' + encodeURIComponent(id));
        const calibration = Object.entries(station.calibration).map(([kind, value]) =>
          `<li>${safe(sensorNames[kind] || kind)} · ${safe(value || 'Unavailable')}</li>`).join('');
        output.innerHTML = `<a class="button outline" href="/stations">All stations</a>
          <section class="panel padded"><h2>${safe(station.name)}</h2>${stationSummary(station)}
          <p class="muted">Sampling interval · ${station.sample_seconds} seconds</p>${calibration ? '<ul>' + calibration + '</ul>' : ''}
          <div class="field"><label for="reading-type">Sensor trend</label><select id="reading-type">${Object.entries(sensorNames)
            .map(([value,label]) => `<option value="${value}">${label}</option>`).join('')}</select></div><div id="station-trend"></div>
          ${stationOperationsMarkup(station, admin)}
          ${admin ? `<h3>Configuration history</h3><ul>${station.audit.map(item =>
            `<li>${safe(item.event)} · ${dateText(item.created_at,true)}</li>`).join('')}</ul>
          <div class="button-row">${[station.active ? 'deactivate' : 'activate','revoke'].map(action =>
            `<button type="button" class="button outline" data-action="${action}">${safe(action[0].toUpperCase() + action.slice(1))}</button>`).join('')}</div>` : ''}
          </section>`;
        mountStationOperations(output,station,feedback,() => draw(station.id));
        const picker = output.querySelector('#reading-type');
        if (station.latest.length) picker.value = station.latest[0].sensor_type;
        const trend = () => { output.querySelector('#station-trend').innerHTML = readingTrend(station.readings, picker.value); };
        picker.addEventListener('change', trend); trend();
        output.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', async () => {
          const { action } = button.dataset;
          if (!await confirmAction('Confirm station change', action === 'revoke' ? 'This stops uploads from the gateway credential.' : 'Confirm ' + action + ' for ' + station.name + '.')) return;
          busy(button, true, 'Saving…');
          try {
            await api('/api/stations/' + id + '/actions', { method: 'POST', body: { action, confirmed: true } });
            notice(feedback, 'Station updated.'); await draw(id);
          } catch (error) { notice(feedback, error.message, 'error'); } finally { busy(button, false); }
        }));
        return;
      }
      const { stations } = await api('/api/stations');
      output.innerHTML = `<section class="panel padded"><div class="field"><label for="station-state">${safe(tr('Station status'))}</label>
        <select id="station-state"><option value="">${safe(tr('All stations'))}</option>
          ${['Online','Delayed','Offline','Maintenance','Disabled'].map(state => `<option value="${state}">${safe(tr(state))}</option>`).join('')}</select></div></section>
        <div class="field-tool-grid">${stations.map(station => `<section class="panel padded" data-station-state="${safe(station.state)}"><h2 data-user-content>${safe(station.name)}</h2>
        ${stationSummary(station)}<a class="button outline" href="/stations?station=${encodeURIComponent(station.id)}">Open station</a></section>`).join('')}</div>
        ${stations.length ? '' : '<p class="notice">No authorized sensor stations are available.</p>'}`;
      const filter = output.querySelector('#station-state');
      filter.addEventListener('change', () => output.querySelectorAll('[data-station-state]').forEach(card => {
        card.hidden = Boolean(filter.value && filter.value !== card.dataset.stationState);
      }));
      if (!admin) return;
      const catalog = await loadCaraga();
      output.insertAdjacentHTML('afterbegin', `<section class="panel padded"><details><summary>Register pilot station</summary>
        <form id="station-form" class="field-form">
          <div class="field"><label for="station-name">Station name</label><input id="station-name" name="name" required minlength="3" maxlength="80"></div>
          <div class="field"><label for="station-city">Municipality or city</label><select id="station-city" required><option value="">Choose a city or town</option>
            ${catalog.municipalities.map(item => `<option value="${item.code}">${safe(item.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="station-area">Approximate barangay</label><select id="station-area" name="area_code" required></select></div>
          <div class="field"><label for="station-interval">Sampling interval (seconds)</label><input id="station-interval" name="sample_seconds" type="number" min="60" max="86400" value="300" required></div>
          <fieldset><legend>Calibration notes</legend>${Object.entries(sensorNames).map(([key,label]) =>
            `<div class="field"><label for="calibration-${key}">${safe(label)}</label><input id="calibration-${key}" name="${key}" maxlength="220"></div>`).join('')}</fieldset>
          <button class="button primary">Register station</button>
        </form></details></section>`);
      const form = output.querySelector('#station-form');
      const city = output.querySelector('#station-city');
      const area = output.querySelector('#station-area');
      const choices = () => { area.innerHTML = '<option value="">Choose a barangay</option>' + catalog.barangays
        .filter(item => item.municipalityCode === city.value).map(item => `<option value="${item.code}">${safe(item.name)}</option>`).join(''); };
      city.addEventListener('change', choices); choices();
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(form));
        const calibration = Object.fromEntries(Object.keys(sensorNames).filter(key => fields[key]?.trim()).map(key => [key, fields[key].trim()]));
        const button = form.querySelector('button');
        busy(button,true,'Registering…');
        try {
          await api('/api/stations', { method: 'POST', body: { name: fields.name, area_code: fields.area_code,
            sample_seconds: Number(fields.sample_seconds), calibration } });
          notice(feedback, 'Station registered. Configure the gateway and activate the station.'); await draw();
        } catch (error) { notice(feedback,error.message,'error'); } finally { busy(button,false); }
      });
    } catch (error) {
      output.innerHTML = `<p class="notice error">${safe(error.message)}</p><button type="button" class="button outline">Retry</button>`;
      output.querySelector('button').addEventListener('click', () => draw(id));
    }
  }
  await draw(requested);
}

export async function renderCaseFieldTools(root, data, profile) {
  if (!root) return;
  mountStyles();
  const base = '/api/incidents/' + encodeURIComponent(data.incident.id);
  const history = data.actions.find(item => item.action_type === 'verify')?.message ??
    data.history.find(item => item.to_status === 'Verified')?.remarks;
  const support = await Promise.allSettled([api(base + '/verified-finding'), api(base + '/ai-research')]);
  if (!root.isConnected) return;
  const finding = support[0].status === 'fulfilled' ? support[0].value : undefined;
  const research = support[1].status === 'fulfilled' ? support[1].value : undefined;
  const eligible = [...data.attachments.filter(item => item.action_id === null && item.content_type.startsWith('image/'))
    .map(item => [item.id,item.original_name]), ...data.photos.map((item,index) => [item.id,'Report photo ' + (index + 1)])];
  root.innerHTML = `<section class="panel padded"><h2>Technician-verified findings</h2>
    ${data.incident.verified_at ? `<p>Verified ${dateText(data.incident.verified_at,true)}</p>` : '<p>Awaiting Technician verification.</p>'}
    ${history ? `<p class="long-text">${safe(history)}</p>` : ''}
    ${finding?.finding ? `<p><strong>${safe(finding.finding.category)}</strong> · ${safe(finding.finding.condition)}${finding.finding.impact?' · '+safe(tr(finding.finding.impact)):''}</p>` : ''}
    ${finding && !finding.finding && data.incident.verified_at && profile.role === 'technician' ? `<form data-flow="verified" class="field-form">
      <div class="field"><label for="finding-category">Finding category</label><select id="finding-category" name="category">
        ${['Pest','Disease','Abiotic stress','Other','Inconclusive'].map(value => `<option>${value}</option>`).join('')}</select></div>
      <div class="field"><label for="finding-label">Verified condition or finding</label><input id="finding-label" name="condition" minlength="3" maxlength="120" required></div>
      <div class="field"><label for="verified-impact">Verified impact (optional)</label><select id="verified-impact" name="impact">
        <option value="">Unrecorded</option>${['Low','Moderate','High'].map(value => `<option value="${value}">${safe(tr(value))}</option>`).join('')}</select></div>
      <button class="button primary">Record verified finding</button></form>` : ''}
    </section>
    ${research ? `<section class="panel padded"><h2>AI-assisted suggestions</h2>
      <p>Research module · ${research.inferenceAvailable ? 'Model available' : 'Validated model pending'}</p>
      <p>Possible matches require Technician review. Consent is optional for reporting.</p><div data-analysis-panel></div>
      ${research.consentAvailable && profile.role === 'farmer' && eligible.length ? `<form data-flow="consent" class="field-form">
        <div class="field"><label for="research-photo">Photo for research consent</label><select id="research-photo" name="image_id">
        ${eligible.map(([id,label]) => `<option value="${safe(id)}">${safe(label)}</option>`).join('')}</select></div>
        <button class="button outline">Review photo consent</button></form>` : ''}
      ${research.items.map(item => `<div class="field-research-entry"><h3>${safe(eligible.find(([id]) => id === item.image_id)?.[1] || 'Report photo')}</h3>
        <p>${safe(item.state)}</p>
        ${item.model_name ? `<p>${safe(item.model_name)} ${safe(item.model_version)} · ${dateText(item.analyzed_at,true)}</p>` : ''}
        ${item.outcome?.state === 'abstained' ? '<p>Unable to determine</p>' : ''}
        ${Array.isArray(item.outcome?.suggestions) ? '<ul>' + item.outcome.suggestions.slice(0,3).map(candidate =>
          `<li>${safe(candidate.label)} · ${Math.round(candidate.confidence * 100)}% model confidence</li>`).join('') + '</ul>' : ''}
        <ul>${item.history.map(event => `<li>${safe(event.decision)} · ${dateText(event.created_at,true)}</li>`).join('')}</ul>
        ${profile.role === 'farmer' && !item.revoked_at ? `<button class="button outline" type="button" data-withdraw="${safe(item.image_id)}">Withdraw consent</button>` : ''}
        ${profile.role === 'technician' && item.outcome ? `<form data-review="${safe(item.id)}" class="button-row">
          <label for="decision-${safe(item.id)}">Technician review</label><select id="decision-${safe(item.id)}" name="decision">
          <option value="agree">Agree</option><option value="disagree">Disagree</option><option value="inconclusive">Inconclusive</option>
          </select><button class="button outline">Save review</button></form>` : ''}
        </div>`).join('')}
    </section>` : ''}
    <p class="notice" role="status" hidden></p>`;
  if (research) void fillAnalysisPanel(root.querySelector('[data-analysis-panel]'), base, profile, eligible, research, () => renderCaseFieldTools(root,data,profile));
  const post = async (button, path, body) => {
    busy(button,true,'Saving…');
    try { await api(base + path,{ method:'POST',body }); await renderCaseFieldTools(root,data,profile); }
    catch (error) { notice(root.querySelector('[role=status]'),error.message,'error'); }
    finally { busy(button,false); }
  };
  root.querySelector('form[data-flow="verified"]')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await confirmAction('Record verified finding?', 'The finding will appear in this case and staff summaries.')) {
      const fields=Object.fromEntries(new FormData(form));
      await post(form.querySelector('button'),'/verified-finding',{ ...fields,impact:fields.impact||null });
    }
  });
  root.querySelector('form[data-flow="consent"]')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    if (await confirmAction('Optional photo research consent', 'Allow a validated CropWatch research model to analyse this photo if the pilot is approved. You can withdraw consent from this case. Model training requires separate permission.')) {
      await post(form.querySelector('button'),'/ai-research/consent',{ image_id:form.elements.image_id.value,allow:true });
    }
  });
  root.querySelectorAll('[data-withdraw]').forEach(button => button.addEventListener('click', async () => {
    if (await confirmAction('Withdraw research consent?', 'This photo will be unavailable for future research analysis.')) {
      await post(button,'/ai-research/consent',{ image_id:button.dataset.withdraw,allow:false });
    }
  }));
  root.querySelectorAll('form[data-review]').forEach(form => form.addEventListener('submit', event => {
    event.preventDefault();
    void post(form.querySelector('button'),'/ai-research/' + encodeURIComponent(form.dataset.review) + '/review',{ decision:form.elements.decision.value });
  }));
}

export function renderModuleSettings(main) {
  mountStyles();
  main.innerHTML = heading('Module settings', 'Manage field tools after their deployment prerequisites are configured.') +
    '<p class="notice" role="status" hidden></p><div id="field-module-cards"></div>';
  const message = main.querySelector('[role=status]');
  const output = main.querySelector('#field-module-cards');
  const labels = { sensors:'Sensor pilot', aiConsent:'AI research consent', photoGuide:'Android photo guide' };
  async function load() {
    output.innerHTML = loading('Loading settings…');
    try {
      const result = await api('/api/field-tools/settings');
      output.innerHTML = `<div class="field-tool-grid">${Object.entries(labels).map(([key,label]) => {
        const enabled = result.configured[key] && result.enabled[key];
        return `<section class="panel padded"><h2>${label}</h2><p>${result.configured[key] ? (enabled ? 'Enabled' : 'Paused') : 'Deployment configuration required'}</p>
        ${result.configured[key] ? `<button class="button outline" data-module="${key}" data-enabled="${!enabled}">${enabled ? 'Pause' : 'Enable'} ${label.toLowerCase()}</button>` : ''}
        </section>`;
      }).join('')}<section class="panel padded" data-analysis-settings><p>Loading settings…</p></section><section class="panel padded" data-advisory></section></div>`;
      void fillAnalysisSettings(output.querySelector('[data-analysis-settings]'));
      mountAdvisory(output.querySelector('[data-advisory]'));
      output.querySelectorAll('[data-module]').forEach(button => button.addEventListener('click', async () => {
        if (!await confirmAction('Confirm module setting', button.textContent + '?')) return;
        busy(button, true, 'Saving…');
        try {
          await api('/api/field-tools/settings', { method:'PATCH', body:{
            module:button.dataset.module, enabled:button.dataset.enabled === 'true', confirmed:true,
          } });
          notice(message,'Module setting saved.'); await load();
        } catch (error) { notice(message,error.message,'error'); } finally { busy(button,false); }
      }));
    } catch (error) {
      notice(message,error.message,'error');
      output.innerHTML = '<button class="button outline">Retry</button>';
      output.querySelector('button').addEventListener('click',load);
    }
  }
  void load();
}
