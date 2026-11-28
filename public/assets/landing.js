import { motionAllowed,mountDisplay } from './display.js';
import { api, escapeHtml, icon, statusBadge } from './ui.js';
import { siteContext } from './site.js';
import { resourcePreview } from './resources.js';

const views = {
  guest: {
    label: 'Caraga field reporting', title: ['Protect what', 'you grow.'],
    text: 'Report suspected crop pests and diseases in Caraga. Share field observations with your agriculture office, track case updates, and find guidance for the crops you grow.',
    links: [['/register', 'Get Started'], ['#how-it-works', 'How It Works']],
    preview: 'Follow a report from field to office', rail: 'Reporting workflow',
  },
  farmer: {
    label: 'Farmer workspace', title: ['Your fields.', 'Your reports.'],
    text: 'Share what you observed and keep track of requests, progress, and outcomes from the agriculture office.',
    links: [['/farmer/report', 'Report an Incident'], ['/farmer/reports', 'My Reports']],
    preview: 'Your report overview', rail: 'My Reports',
    metrics: [['total', 'Submitted'], ['awaiting', 'Awaiting review'], ['more_info', 'Needs information']],
  },
  technician: {
    label: 'Municipal Agriculture Office', title: ['Review cases.', 'Support growers.'],
    text: 'Open assigned reports, review the evidence, and share documented verification outcomes.',
    links: [['/technician/reports', 'Review Reports'], ['/technician', 'Monitoring Dashboard']],
    preview: 'Your assigned reports', rail: 'MAO workspace',
    metrics: [['active', 'Open assignments'], ['more_info', 'Needs information'], ['verified', 'Verified']],
  },
  administrator: {
    label: 'Administration', title: ['Manage access.', 'Oversee cases.'],
    text: 'Manage CropWatch accounts, review reporting activity, and keep cases moving through the agriculture office.',
    links: [['/administrator/users', 'Manage Users'], ['/administrator', 'System Overview']],
    preview: 'Platform oversight', rail: 'Administrator workspace',
    metrics: [['users', 'Registered users'], ['awaiting', 'Awaiting review'], ['active', 'Open reports']],
  },
};

const preview = document.querySelector('#landing-preview');
const actions = document.querySelector('#hero-actions');
const title = document.querySelector('#hero-title');
document.querySelector('#landing-resources').innerHTML = resourcePreview();

function previewContent(view, content, railHref) {
  preview.innerHTML = `<div class="preview-rail"><div class="preview-identity">
    <img src="/assets/brand.svg" width="32" height="32" alt=""><span>CropWatch<small>${escapeHtml(view.rail)}</small></span></div>
    <a class="preview-view" href="${railHref}">${icon('reports')} ${view.rail}</a></div>
    <div class="preview-content"><p class="preview-label">CROPWATCH OVERVIEW</p><h2>${view.preview}</h2>${content}</div>`;
  preview.setAttribute('aria-busy', 'false');
}

async function renderHome(profile, offline = false) {
  const role = profile?.role || 'guest';
  const view = views[role] || views.guest;
  title.innerHTML = '<span>' + view.title[0] + '</span> ' + view.title[1];
  document.querySelector('.landing-hero-intro').textContent = profile
    ? 'Welcome, ' + profile.full_name + '. ' + view.text : view.text;
  actions.innerHTML = (profile ? [...view.links,['/advisories','Agricultural advisories']] : view.links).map(([href, text], index) =>
    `<a class="button ${index ? 'quiet' : 'primary'}" href="${href}">${text} ${icon('arrow')}</a>`).join('');
  actions.setAttribute('aria-busy', 'false');
  for (const link of document.querySelectorAll('[data-journey]')) {
    const kind = link.dataset.journey;
    if (kind === 'account' && profile) link.hidden = true;
    if (kind === 'staff' && (role === 'administrator' || role === 'technician')) link.href = view.links[1][0];
    if (kind === 'report' && role === 'farmer') link.href = '/farmer/report';
    if (kind === 'reports' && role === 'farmer') link.href = '/farmer/reports';
    if (kind !== 'staff' && role !== 'farmer' && role !== 'guest') link.hidden = true;
    if (kind === 'staff' && role === 'farmer') link.hidden = true;
  }

  if (!profile) {
    previewContent(view, `<ol class="preview-tracker" aria-label="Reporting steps">
      <li><span class="preview-stage-icon">${icon('reports')}</span> Submit observations</li>
      <li><span class="preview-stage-icon">${icon('queue')}</span> MAO review</li>
      <li><span class="preview-stage-icon">${icon('check')}</span> Follow updates</li></ol>
      <p class="preview-update">${offline ? 'Account information is temporarily unavailable.' : 'Create a farmer account to submit a report and track its reference number.'}</p>`, '#how-it-works');
    return;
  }

  try {
    const [summary, extra] = await Promise.all([
      api('/api/overview'),
      api(role === 'administrator' ? '/api/admin/summary' : '/api/incidents?page=1'),
    ]);
    const recent = extra.incidents?.[0];
    if (extra.roles) summary.users = extra.roles.reduce((total, entry) => total + entry.count, 0);
    const counts = view.metrics.map(([key, label]) => `<div><strong>${escapeHtml(summary[key])}</strong><span>${label}</span></div>`).join('');
    const detail = recent
      ? `<p class="preview-update"><a class="text-link" href="/incidents/${encodeURIComponent(recent.id)}">${escapeHtml(recent.reference_number)} · ${escapeHtml(recent.crop)}</a> ${statusBadge(recent.status)}</p>`
      : `<p class="preview-update">${role === 'farmer' ? 'Your latest report will appear here after you submit it.' : role === 'technician' ? 'No reports are assigned to you yet.' : 'Open the administrator dashboard for account and case activity.'}</p>`;
    previewContent(view, '<div class="preview-counts">' + counts + '</div>' + detail, view.links[0][0]);
  } catch (error) {
    previewContent(view, `<p class="notice error">${escapeHtml(error.message)}</p><a class="text-link" href="${view.links[1][0]}">Open workspace</a>`, view.links[0][0]);
  }
}

siteContext.then(({ profile }) => renderHome(profile)).catch(() => renderHome(null, true));

const field = document.querySelector('#landing-field');
const video = document.querySelector('#field-motion');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const display=document.createElement('details');
display.className='field-display-options';
display.innerHTML='<summary>Display and sound</summary><div></div>';
document.querySelector('footer')?.prepend(display);
mountDisplay(display.querySelector('div'));
window.addEventListener('cropwatch-display',syncFieldMotion);
let visible = true;
let generation = 0;

async function syncFieldMotion() {
  const request = ++generation;
  if (!motionAllowed() || document.hidden || !visible) {
    video.pause();
    if (!motionAllowed()) field.classList.remove('is-playing');
    return;
  }
  if (!video.hasAttribute('src')) video.src = '/assets/mindanao-field.mp4?v=2';
  try {
    await video.play();
    if (request === generation) field.classList.add('is-playing');
    else if (!motionAllowed() || document.hidden || !visible) video.pause();
  } catch {
    field.classList.remove('is-playing');
  }
}
video.addEventListener('error', () => field.classList.remove('is-playing'));
reduced.addEventListener('change', syncFieldMotion);
document.addEventListener('visibilitychange', syncFieldMotion);
if ('IntersectionObserver' in window) new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  void syncFieldMotion();
}).observe(field);
void syncFieldMotion();
