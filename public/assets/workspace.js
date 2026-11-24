import { escapeHtml, icon, roleLabels, rolePaths } from './ui.js';
import { siteContext } from './site.js';
import { label } from './locale.js';
import { offlineOwner, recordOfflineOwner } from './report-vault.js';

const main = document.querySelector('#main');
const path = location.pathname.replace(/\/$/, '');

function navigation(profile, language) {
  const l = (key) => label(key, 'en');
  const links = [
    ['/', l('home'), 'home'], [rolePaths[profile.role], l('dashboard'), 'dashboard'],
    ...(profile.role === 'farmer' ? [
      ['/farmer/report', l('report'), 'plus'], ['/farmer/reports', l('reports'), 'reports'],
    ] : [
      [rolePaths[profile.role] + '/reports', l('review'), 'queue'], ['/monitoring', l('map'), 'map'],
    ]),
    ...(profile.role !== 'farmer' ? [['/analytics', 'Report analytics', 'dashboard'], ['/stations', 'Sensor stations', 'map']] : []),
    ...(profile.role === 'administrator' ? [
      ['/administrator/users', l('users'), 'user'], ['/administrator/audit', l('audit'), 'lock'],
      ['/administrator/settings', l('areas'), 'settings'],
      ['/administrator/field-tools', 'Module settings', 'settings'],
    ] : []),
    ['/notifications', l('notifications'), 'bell'], ['/knowledge', l('knowledge'), 'book'], ['/advisories','Agricultural advisories','bell'], ['/support','Help and feedback','book'], ['/profile', l('account'), 'user'],
  ];
  const primary = profile.role === 'farmer'
    ? [[rolePaths[profile.role], l('dashboard'), 'dashboard'], ['/farmer/report', l('reportShort'), 'plus'], ['/farmer/reports', l('reports'), 'reports']]
    : [[rolePaths[profile.role], l('dashboard'), 'dashboard'], [rolePaths[profile.role] + '/reports', l('queue'), 'queue'],
      profile.role === 'administrator' ? ['/administrator/users', l('users'), 'user'] : ['/monitoring', l('map'), 'map']];
  const active = path.startsWith('/incidents/') ? rolePaths[profile.role] + '/reports' : path;
  const sidebar = document.querySelector('#work-sidebar');
  sidebar.innerHTML = `<div class="side-inner"><p class="eyebrow">${escapeHtml(roleLabels[profile.role])}</p>
    <nav class="mobile-work-actions" aria-label="${escapeHtml(l('primaryNavigation'))}">${primary.map(([href, name, symbol]) => `<a href="${href}" ${path === href ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${escapeHtml(name)}</span></a>`).join('')}</nav>
    <details class="workspace-menu"><summary>${escapeHtml(l('moreOptions'))} ${icon('chevron')}</summary>
    <nav aria-label="Workspace navigation">${links.map(([href, name, symbol]) => `<a class="side-link ${primary.some(([url]) => url === href) ? 'primary-work-link' : ''}" href="${href}" ${active === href ? 'aria-current="page"' : ''}>
      <span class="nav-icon">${icon(symbol)}</span> ${escapeHtml(name)}</a>`).join('')}</nav></details></div>`;
  const menu = sidebar.querySelector('.workspace-menu');
  const wide = matchMedia('(min-width: 1001px)');
  const sync = () => { menu.open = wide.matches; };
  sync();
  wide.addEventListener('change', sync);
}

try {
  const { profile, language, contactRequired } = await siteContext;
  recordOfflineOwner(profile);
  if (!profile) {
    location.replace('/sign-in?reason=session' + (path === '/farmer/report' ? '&next=report' : ''));
  } else {
    if (contactRequired && path !== '/profile' && !path.startsWith('/profiles/')) { location.replace('/profile?required=phone'); }
    else {
    navigation(profile, language);
    if (profile.role === 'farmer') {
      const flush = () => { void import('./photo-request.js').then(({ flushPhotos }) => flushPhotos(profile.id)).catch(() => undefined); };
      addEventListener('online', flush);
      flush();
    }
    if (path === '/farmer/report') {
      if (isSecureContext && 'serviceWorker' in navigator) {
        void navigator.serviceWorker.register('/cropwatch-worker.js', { scope:'/' }).catch(() => undefined);
      }
      await (await import('./report.js')).renderReport(main, profile);
    }
    else if (path.startsWith('/incidents/')) await (await import('./case.js')).renderCase(main, profile, path.split('/')[2]);
    else if (path === '/profile' || path.startsWith('/profiles/')) await (await import('./settings.js')).renderAccount(main, profile, path.startsWith('/profiles/') ? path.split('/')[2] : null);
    else if (path === '/advisories') (await import('./bulletins.js')).renderBulletins(main, profile);
    else if (path === '/support') (await import('./support.js')).renderSupport(main,profile);
    else if (path === '/notifications') (await import('./settings.js')).renderNotifications(main);
    else if (path === '/administrator/field-tools') (await import('./field-tools.js')).renderModuleSettings(main);
    else if (path === '/analytics') (await import('./field-tools.js')).renderAnalytics(main, profile);
    else if (path === '/stations') await (await import('./field-tools.js')).renderStations(main, profile);
    else if (path === '/monitoring') (await import('./monitoring.js')).renderMonitoring(main, profile);
    else if (path === '/administrator/users') (await import('./admin.js')).renderUsers(main);
    else if (path === '/administrator/audit') (await import('./admin.js')).renderAudit(main);
    else if (path === '/administrator/settings') (await import('./admin.js')).renderAdminSettings(main);
    else (await import('./overview.js')).renderOverview(main, profile, path.endsWith('/reports'));
    }
  }
} catch (error) {
  const local = path === '/farmer/report' && !navigator.onLine && offlineOwner();
  if (local) {
    await (await import('./report.js')).renderReport(main, local, { offline:true });
    addEventListener('storage', event => { if (!offlineOwner()) location.reload(); });
  } else main.innerHTML = `<section class="panel padded"><h1>Workspace unavailable</h1>
    <p class="notice error" role="status">${escapeHtml(error.message)}</p>
    <div class="button-row"><a class="button primary" href="${escapeHtml(location.pathname + location.search)}">Retry this page</a><a class="button outline" href="/">Return home</a></div></section>`;
}
