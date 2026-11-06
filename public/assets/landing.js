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
  actions.innerHTML = view.links.map(([href, text], index) =>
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

// Keep the existing Dipolog motion first. Other scenes are filmed video,
// not still-image slides or artificial parallax. All sources are credited.
const scenes = [
  { name: 'Mindanao rice field', src: '/assets/mindanao-field.mp4' },
  { name: 'Philippine rice terraces panorama', src: 'https://videos.pexels.com/video-files/5022421/5022421-hd_1920_1080_30fps.mp4' },
  { name: 'Rice plants at ground level', src: 'https://videos.pexels.com/video-files/5222303/5222303-uhd_3840_2160_30fps.mp4' },
  { name: 'Philippine coconut farm', src: '/assets/philippine-coconut-motion.mp4' },
];
const field = document.querySelector('#landing-field');
const videos = [document.querySelector('#field-motion'), document.querySelector('#field-motion-next')];
const motion = document.querySelector('#field-motion-toggle');
const playSlide = document.querySelector('#slide-toggle');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let current = 0;
let activeLayer = 0;
let inView = true;
let rotationEnabled = !reduced.matches;
let motionEnabled = !reduced.matches;
let transitioning = false;
let generation = 0;
let timer;
const failed = new Set();
const duration = 9500;
const transitionMs = 1450;

function mediaControl(button, title, symbol) {
  button.setAttribute('aria-label', title);
  button.title = title;
  button.querySelector('use').setAttribute('href', '#landing-' + symbol);
}
function syncControls() {
  mediaControl(playSlide, rotationEnabled ? 'Pause slideshow' : 'Play slideshow', rotationEnabled ? 'pause' : 'play');
  motion.setAttribute('aria-pressed', String(motionEnabled));
  motion.setAttribute('aria-label', motionEnabled ? 'Pause field videos' : 'Play field videos');
  motion.title = motionEnabled ? 'Pause field videos' : 'Play field videos';
}
function canMove() { return motionEnabled && inView && !document.hidden; }
function schedule() {
  clearTimeout(timer);
  timer = undefined;
  if (rotationEnabled && canMove()) timer = setTimeout(() => { void advance(); }, duration);
}
function waitForMedia(video, timeout = 9000) {
  if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const end = () => { video.removeEventListener('loadeddata', ready); video.removeEventListener('error', fail); clearTimeout(deadline); };
    const ready = () => { end(); resolve(); };
    const fail = () => { end(); reject(new Error('The scene could not load.')); };
    const deadline = setTimeout(fail, timeout);
    video.addEventListener('loadeddata', ready, { once: true });
    video.addEventListener('error', fail, { once: true });
  });
}
async function prepare(video, scene) {
  video.dataset.scene = scene.name;
  if (video.dataset.source !== scene.src) {
    video.pause();
    video.dataset.source = scene.src;
    video.src = scene.src;
    video.load();
  }
  await waitForMedia(video);
}
async function start() {
  syncControls();
  if (!canMove()) return;
  const video = videos[activeLayer];
  const scene = scenes[current];
  const request = ++generation;
  try {
    await prepare(video, scene);
    if (request !== generation || !canMove()) return;
    await video.play();
    if (request !== generation || !canMove()) { video.pause(); return; }
    video.classList.add('is-current');
    field.classList.add('is-playing');
  } catch {
    failed.add(scene.src);
    // The original still is kept behind the videos only as an accessible fallback.
    if (request === generation) field.classList.remove('is-playing');
  }
  schedule();
}
async function advance() {
  if (!rotationEnabled || !canMove() || transitioning) return;
  transitioning = true;
  clearTimeout(timer);
  timer = undefined;
  const request = ++generation;
  const incomingLayer = 1 - activeLayer;
  const incoming = videos[incomingLayer];
  const previous = videos[activeLayer];
  let succeeded = false;
  for (let distance = 1; distance < scenes.length; distance++) {
    const index = (current + distance) % scenes.length;
    const scene = scenes[index];
    if (failed.has(scene.src)) continue;
    try {
      await prepare(incoming, scene);
      if (request !== generation || !canMove()) break;
      await incoming.play();
      if (request !== generation || !canMove()) { incoming.pause(); break; }
      // Both videos play while CSS crossfades. Only after the fade does
      // the old layer pause; this prevents empty frames between clips.
      incoming.classList.add('is-current');
      previous.classList.remove('is-current');
      field.classList.add('is-playing');
      current = index;
      activeLayer = incomingLayer;
      succeeded = true;
      setTimeout(() => {
        if (request === generation) previous.pause();
      }, transitionMs);
      break;
    } catch {
      failed.add(scene.src);
      incoming.pause();
    }
  }
  transitioning = false;
  if (!succeeded && canMove() && !previous.paused) previous.play().catch(() => {});
  schedule();
}
function syncPlayback() {
  ++generation;
  clearTimeout(timer);
  if (!canMove()) {
    for (const video of videos) video.pause();
  } else {
    const video = videos[activeLayer];
    if (video.dataset.source === scenes[current].src && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      video.play().then(() => { video.classList.add('is-current'); field.classList.add('is-playing'); }).catch(() => start());
      schedule();
    } else {
      void start();
    }
  }
  syncControls();
}
motion.addEventListener('click', () => { motionEnabled = !motionEnabled; syncPlayback(); });
playSlide.addEventListener('click', () => { rotationEnabled = !rotationEnabled; syncControls(); schedule(); });
reduced.addEventListener('change', () => {
  motionEnabled = !reduced.matches;
  rotationEnabled = !reduced.matches;
  syncPlayback();
});
document.addEventListener('visibilitychange', syncPlayback);
if ('IntersectionObserver' in window) {
  new IntersectionObserver(([entry]) => {
    const visible = entry.isIntersecting;
    if (visible !== inView) { inView = visible; syncPlayback(); }
  }, { threshold: 0.08 }).observe(field);
}
// Reduced-motion visitors see the original photo unless they choose Play.
syncPlayback();
