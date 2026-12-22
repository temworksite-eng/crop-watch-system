import { escapeHtml, icon, roleLabels, rolePaths, mobileWorkLinks, workspaceLinks, workLinksMarkup } from './ui.js';
import { siteContext } from './site.js';
import { label } from './locale.js';
import { offlineOwner, recordOfflineOwner } from './report-vault.js';

import { enableFolders, renderFolders } from './folders.js';
const main = document.querySelector('#main');
enableFolders(main);
const path = location.pathname.replace(/\/$/, '');

function navigation(profile, advisories) {
  const reportsPath = rolePaths[profile.role] + '/reports';
  const active = path.startsWith('/incidents/') ? reportsPath : path;
  const sidebar = document.querySelector('#work-sidebar');
  sidebar.innerHTML = `<div class="side-inner"><p class="eyebrow">${escapeHtml(roleLabels[profile.role])}</p>
    <nav aria-label="Workspace navigation">${workspaceLinks(profile.role, advisories).map(([href, name, symbol]) => `<a class="side-link" href="${href}" ${active === href ? 'aria-current="page"' : ''}>
      <span class="nav-icon">${icon(symbol)}</span> ${escapeHtml(name)}</a>`).join('')}</nav></div>
    <nav class="mobile-work-actions" aria-label="${escapeHtml(label('primaryNavigation'))}">${workLinksMarkup(mobileWorkLinks(profile.role), active)}</nav>`;
}

try {
  const context = await siteContext;
  const { profile, contactRequired } = context;
  const messengerEnabled = context.messengerEnabled ?? context.messengerDemo;
  recordOfflineOwner(profile);
  if (!profile) {
    location.replace('/sign-in?reason=session' + (path === '/farmer/report' ? '&next=report' : ''));
  } else {
    if (contactRequired && path !== '/profile' && !path.startsWith('/profiles/')) { location.replace('/profile?required=phone'); }
    else {
    navigation(profile, context.fieldlensAdvisories);
    if (path === '/farmer/report') {
      if (isSecureContext && 'serviceWorker' in navigator) {
        void navigator.serviceWorker.register('/cropwatch-worker.js', { scope:'/' }).catch(() => undefined);
      }
      await (await import('./report.js')).renderReport(main, profile);
    }
    else if (path.startsWith('/incidents/')) await (await import('./case.js')).renderCase(main, profile, path.split('/')[2]);
    else if (path === '/profile' || path.startsWith('/profiles/')) await (await import('./settings.js')).renderAccount(main, profile, path.startsWith('/profiles/') ? path.split('/')[2] : null, messengerEnabled);
    else if (path === '/folders') renderFolders(main);
    else if (path === '/conversations') await (await import('./conversations.js')).renderConversations(main, profile);
    else if (path === '/support') (await import('./support.js')).renderSupport(main,profile);
    else if (path === '/notifications') (await import('./settings.js')).renderNotifications(main, context.fieldlensAdvisories);
    else if (path === '/advisories' && context.fieldlensAdvisories) await (await import('./bulletins.js')).renderBulletins(main,profile);
    else if (path === '/analytics') (await import('./field-tools.js')).renderAnalytics(main, profile);
    else if (path === '/monitoring') (await import('./monitoring.js')).renderMonitoring(main, profile);
    else if (path === '/administrator/users') (await import('./admin.js')).renderUsers(main);
    else if (path === '/administrator/audit') (await import('./admin.js')).renderAudit(main);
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
