const noticeId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const genericCopy = new Set([
  'Open your inbox to view a new update.',
  'Buksan ang inbox para makita ang bagong abiso.',
  'Ablihi ang inbox aron makita ang bag-ong pahibalo.',
]);
const reportCache = 'cropwatch-report-fieldlens-v14';
const workShell = '/cropwatch-offline-report';
const safeAssets = new Set([
  '/assets/fieldlens-study.js', '/assets/fieldlens-study-web.js',
  '/assets/fieldlens-coach.js', '/assets/fieldlens-coach-web.js',
  '/assets/fieldlens-context.js', '/assets/fieldlens-environment.js', '/assets/fieldlens-followups.js',
  '/assets/fieldlens-marker.svg', '/assets/vendor/fieldlens-aruco.js',
  '/assets/fieldlens.js', '/assets/fieldlens-photo.js', '/assets/fieldlens-report.js', '/assets/fieldlens-ar.js',
  '/assets/styles.css?v=2', '/assets/theme.css', '/assets/usability.css', '/assets/communication.css',
  '/assets/refinement.css', '/assets/field-tools.css', '/assets/bantay.css', '/assets/bantay-head.webp', '/assets/styles.css', '/assets/brand.svg', '/assets/geography/caraga.json',
  ...['workspace','folders','ui','jiggicons','display','i18n','translations','interface-translations','site','profiles','locale','report','location-data','location-picker',
    'guide-search','camera','media-picker','ids','resource-catalog','report-vault','bantay','report-guidance','dictation','dictation-recording','web-push'].map(name => '/assets/' + name + '.js'),
]);
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(reportCache);
  await cache.addAll([workShell, ...safeAssets].map(path => new Request(path, { credentials: 'omit', cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(key => key.startsWith('cropwatch-report-') && key !== reportCache).map(key => caches.delete(key)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate' && ['/farmer/report','/farmer/report/'].includes(url.pathname)) {
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(workShell)) || Response.error()));
  } else if (safeAssets.has(url.pathname + url.search)) {
    event.respondWith(fetch(event.request).catch(async () => (await caches.match(url.pathname + url.search)) || Response.error()));
  }
});

self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!noticeId.test(payload?.notificationId)) return;
  const fallback = genericCopy.has(payload.message) ? payload.message : 'Open your inbox to view a new update.';
  const body = allowedPushPreviews.has(payload.preview) ? payload.preview : fallback;
  event.waitUntil(self.registration.showNotification('CropWatch', {
    body, tag: 'cropwatch-' + payload.notificationId, data: { notificationId: payload.notificationId },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data?.notificationId;
  const path = noticeId.test(id) ? '/notifications/open/' + id : '/notifications';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Keep edits and drafts open when alerts arrive.
    const existing = windows.find(client => new URL(client.url).pathname === path);
    if (existing) await existing.focus();
    else await self.clients.openWindow(path);
  })());
});
