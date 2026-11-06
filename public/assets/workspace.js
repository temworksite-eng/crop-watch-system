import { api, busy, escapeHtml, icon, notice, roleLabels, rolePaths } from './ui.js';
import { renderOverview } from './overview.js';
import { renderReport } from './report.js';
import { renderCase } from './case.js';

const main = document.querySelector('#main');
const currentPath = location.pathname.replace(/\/$/, '');

function navigation(profile) {
  const farmer = profile.role === 'farmer';
  const links = farmer
    ? [['/farmer', 'Overview', 'dashboard'], ['/farmer/report', 'Report an incident', 'plus'], ['/farmer/reports', 'My Reports', 'reports']]
    : [[rolePaths[profile.role], profile.role === 'administrator' ? 'Case queue' : 'My assignments', 'queue']];
  const current = currentPath.startsWith('/incidents/') && farmer ? '/farmer/reports' : currentPath;

  document.querySelector('#work-account').innerHTML = `
    <div class="account-control">
      <div class="account-identity"><span class="avatar" aria-hidden="true">${escapeHtml(Array.from(profile.full_name)[0])}</span>
        <div><strong>${escapeHtml(profile.full_name)}</strong><small>${roleLabels[profile.role]}</small></div></div>
      <button id="sign-out" class="button outline" type="button">Sign out</button>
    </div>
    <p id="sign-out-message" class="notice" role="status" hidden></p>`;
  document.querySelector('#work-sidebar').innerHTML = `
    <div class="side-inner">
      <p class="eyebrow"><span class="dash"></span> ${farmer ? 'Farmer workspace' : 'MAO workspace'}</p>
      <nav aria-label="Workspace navigation">${links.map(([href, label, symbol]) => `
        <a class="side-link" href="${href}" ${href === current ? 'aria-current="page"' : ''}>
          <span class="nav-icon">${icon(symbol)}</span> ${label}
        </a>`).join('')}</nav>
      <div class="side-note"><span class="indicator"></span><div><strong>Capstone Prototype</strong><p>For instructor review and MAO validation. Use fictional information.</p></div></div>
    </div>`;

  document.querySelector('#sign-out').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const feedback = document.querySelector('#sign-out-message');
    notice(feedback);
    busy(button, true, 'Signing out…');
    try {
      await api('/api/auth/sign-out', { method: 'POST' });
      location.assign('/sign-in?reason=signed-out');
    } catch (error) {
      notice(feedback, error.message, 'error');
      busy(button, false);
    }
  });
}

try {
  const { profile } = await api('/api/session');
  navigation(profile);
  if (currentPath === '/farmer/report') await renderReport(main, profile);
  else if (currentPath.startsWith('/incidents/')) await renderCase(main, profile, currentPath.split('/')[2]);
  else renderOverview(main, profile, currentPath === '/farmer/reports');
} catch (error) {
  main.innerHTML = `<div class="panel padded"><h1>Workspace unavailable</h1>
    <p class="notice error" role="status">${escapeHtml(error.message)}</p>
    <div class="button-row"><a class="button primary" href="/dashboard">Try my workspace again</a>
    <a class="button outline" href="/">Return home</a></div></div>`;
}

addEventListener('pageshow', (event) => {
  if (event.persisted) location.reload();
});
