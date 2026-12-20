import { mountContext } from './fieldlens-context.js';
import { api, busy, confirmAction, dateMarkup, escapeHtml, loading, notice } from './ui.js';
import { tr } from './i18n.js';
import { mountPatterns } from './fieldlens-analytics.js';
import { mountReplay } from './fieldlens-replay-web.js';
import { mountMatchStudy } from './fieldlens-match-web.js';
import { mountResearch } from './fieldlens-research-web.js';
import { mountTrends } from './fieldlens-trends-web.js';
import { mountEvidence } from './fieldlens-evidence-web.js';
import { signs } from './fieldlens-review.js';

const number = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 2 });
const safe = escapeHtml;
const heading = (title, text) => `<div class="work-heading"><div><h1>${safe(title)}</h1><p>${safe(text)}</p></div></div>`;
const groupTitles = [
  ['period','Reports by submission month'], ['crop','Reports by crop'],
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
const hours = value => value === null ? 'No recorded sample' : number.format(value) + ' hours';
const styles = '<link rel="stylesheet" href="/assets/field-tools.css">';
function mountStyles() {
  if (!document.querySelector('link[href="/assets/field-tools.css"]')) document.head.insertAdjacentHTML('beforeend', styles);
}

export function renderAnalytics(main, profile) {
  mountStyles();
  document.title = 'Report analytics | CropWatch';
  main.innerHTML = heading('Report analytics', 'Patterns in submitted CropWatch reports. Values reflect current case access.') + `
    <section class="panel padded"><form class="filters" id="analytics-filter">
      <div class="field"><label for="analytics-days">Reporting period</label><select id="analytics-days" name="days">
        <option value="30">Last 30 days</option><option value="90" selected>Last 90 days</option><option value="365">Last 365 days</option>
      </select></div>
      <div class="button-row"><button class="button primary">Refresh</button>
        <a class="button outline" id="analytics-export" href="/api/analytics/export?days=90">Download aggregate CSV</a><button class="button outline" type="button" disabled data-print>Print summary</button></div>
    </form></section><div id="analytics-out" aria-live="polite"></div>`;
  const form = main.querySelector('form');
  const output = main.querySelector('#analytics-out');
  const print=main.querySelector('[data-print]');print.onclick=()=>window.print();
  const exportLink = main.querySelector('#analytics-export');
  const admin = profile.role === 'administrator';
  let version = 0;
  let translatePatterns,replay,matchStudy,research,evidence,trends;
  window.addEventListener('cropwatch:language', () => {translatePatterns?.();replay?.draw();});
  async function draw() {
    trends?.destroy();
    trends=undefined;
    evidence?.destroy();
    evidence=undefined;
    research?.destroy();
    research=undefined;
    matchStudy?.destroy();
    matchStudy=undefined;
    replay?.destroy();
    replay=undefined;
    translatePatterns = undefined;
    print.disabled=true;
    const current = ++version;
    const days = form.elements.days.value;
    exportLink.href = '/api/analytics/export?days=' + days;
    output.innerHTML = loading('Loading report analytics…');
    try {
      const data = await api('/api/analytics?days=' + days);
      if (current !== version) return;
      print.disabled=false;
      const { counts, timing } = data;
      const patterns = admin ? data.fieldlensPatterns : undefined;
      output.innerHTML = `${patterns === undefined ? '' : '<section class="panel padded lens-patterns" data-patterns></section>'}
      ${admin && data.fieldlensEvidence ? '<details class="panel padded lens-evidence" data-evidence translate="no"></details>' : ''}
      ${admin && data.fieldlensTrends ? '<details class="panel padded lens-evidence" data-trends translate="no"></details>' : ''}
      ${admin && data.fieldlensResearch ? '<details data-research></details>' : ''}
      ${admin && data.fieldlensReplay ? '<details data-replay class="panel padded lens-replay" translate="no"></details>' : ''}
      ${admin && data.fieldlensMatchStudy ? '<details data-match-study></details>' : ''}
      <div data-area-panel></div>
      <div class="field-tool-grid">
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
          { label: 'Barangay label recorded', total: counts.has_area },
          { label: 'Observation date recorded', total: counts.has_observed_date },
        ])}
        ${admin ? `<section class="panel padded"><h2>Approximate areas this calendar year</h2>
          <p class="muted">Municipality summaries appear at five distinct reporting Farmers.</p>${measures(data.geography)}</section>` : ''}
        ${admin && data.fieldlens !== undefined ? `<section class="panel padded">
          <h2>${safe(tr('FieldLens · Reviewed signs'))}</h2>
          <p class="muted">${safe(tr('Last two complete months in the Philippines. Each group includes at least five distinct farmers. Inconclusive reviews are excluded.'))}</p>
          ${data.fieldlens === null ? `<p>${safe(tr('Photo review is temporarily unavailable.'))}</p>` :
            measures(data.fieldlens.map(row => ({ total: row.total, label: [row.month,row.area,row.crop,tr(signs[row.sign])].join(' · ') })))}
        </section>` : ''}
      </div>`;
      if(admin && data.fieldlensEvidence) evidence=mountEvidence(output.querySelector('[data-evidence]'),Number(days));
      if(admin && data.fieldlensTrends) trends=mountTrends(output.querySelector('[data-trends]'),Number(days));
      if(admin && data.fieldlensResearch) research=mountResearch(output.querySelector('[data-research]'));
      if(admin && data.fieldlensReplay) replay=mountReplay(output.querySelector('[data-replay]'),data.fieldlensReplay,draw);
      if(admin && data.fieldlensMatchStudy) matchStudy=mountMatchStudy(output.querySelector('[data-match-study]'),'administrator');
      const panel = output.querySelector('[data-area-panel]');
      const area = code => mountContext(panel, code, true);
      area(patterns?.[0]?.areaCode);
      if (patterns !== undefined) translatePatterns = mountPatterns(output.querySelector('[data-patterns]'), patterns, draw, area, data.fieldlensAdvisories);
    } catch (error) {
      if (current === version) output.innerHTML = `<p class="notice error" role="status">${safe(error.message)}</p>`;
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); void draw(); });
  form.elements.days.addEventListener('change', draw);
  void draw();
}

export async function renderCaseFieldTools(root, data, profile) {
  if (!root) return;
  mountStyles();
  const base = '/api/incidents/' + encodeURIComponent(data.incident.id);
  const history = data.actions.find(item => item.action_type === 'verify')?.message ??
    data.history.find(item => item.to_status === 'Verified')?.remarks;
  let finding;
  try { finding = await api(base + '/verified-finding'); } catch { /* The case remains readable if optional structured findings fail to load. */ }
  if (!root.isConnected) return;
  root.innerHTML = `<section class="panel padded"><h2>Technician-verified findings</h2>
    ${data.incident.verified_at ? `<p>Verified ${dateMarkup(data.incident.verified_at,true)}</p>` : '<p>Awaiting Technician verification.</p>'}
    ${history ? `<p class="long-text">${safe(history)}</p>` : ''}
    ${finding?.finding ? `<p><strong>${safe(finding.finding.category)}</strong> · <span data-user-content>${safe(finding.finding.condition)}</span>${finding.finding.impact?' · '+safe(tr(finding.finding.impact)):''}</p>` : ''}
    ${finding && !finding.finding && data.incident.verified_at && profile.role === 'technician' ? `<form data-flow="verified" class="field-form">
      <div class="field"><label for="finding-category">Finding category</label><select id="finding-category" name="category">
        ${['Pest','Disease','Abiotic stress','Other','Inconclusive'].map(value => `<option>${value}</option>`).join('')}</select></div>
      <div class="field"><label for="finding-label">Verified condition or finding</label><input id="finding-label" name="condition" minlength="3" maxlength="120" required></div>
      <div class="field"><label for="verified-impact">Verified impact (optional)</label><select id="verified-impact" name="impact">
        <option value="">Unrecorded</option>${['Low','Moderate','High'].map(value => `<option value="${value}">${safe(tr(value))}</option>`).join('')}</select></div>
      <button class="button primary">Record verified finding</button></form>` : ''}
    </section>
    <p class="notice" role="status" hidden></p>`;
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
}
