import { api, busy, dateText, escapeHtml, icon, loading, notice, roleLabels, rolePaths } from './ui.js';
import { label } from './locale.js';

const path = location.pathname.replace(/\/$/, '') || '/';
const publicHeader = !document.body.classList.contains('workspace');
const header = document.querySelector('[data-site-header]');
const footer = document.querySelector('[data-site-footer]');
const languageKey = 'cropwatch:language';
export const siteContext = api('/api/context', { redirectOnAuth: false }).then((context) => {
  // Account preferences are authoritative for signed-in users. On the public
  // pages, keep the chosen language in the browser without requiring sign-in.
  if (!context.profile) {
    let stored = 'en';
    try { stored = localStorage.getItem(languageKey) || 'en'; } catch { /* Private browsing may block storage. */ }
    context.language = ['en', 'fil', 'ceb'].includes(stored) ? stored : 'en';
  }
  document.documentElement.lang = context.language || 'en';
  return context;
});
let notificationRequest;

export function recentNotifications(refresh = false) {
  if (!notificationRequest || refresh) {
    notificationRequest = api('/api/notifications?compact=1').catch((error) => {
      notificationRequest = null;
      throw error;
    });
  }
  return notificationRequest;
}

export function notificationItems(items, compact = false) {
  return items.length ? '<ul class="notification-list">' + items.map((item) => {
    const link = item.incident_id ? '/incidents/' + encodeURIComponent(item.incident_id) : '/account';
    return `<li class="${item.read_at ? '' : 'unread'}"><a href="${link}">
      <strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.message)}</span>
      <time datetime="${escapeHtml(item.created_at)}">${dateText(item.created_at, true)}</time></a>
      ${!compact && !item.read_at ? `<button class="button quiet" data-mark-read="${escapeHtml(item.id)}" type="button">Mark as read</button>` : ''}</li>`;
  }).join('') + '</ul>' : '<p class="muted notification-empty">You have no notifications yet.</p>';
}

function brand(href = '/', size = 38) {
  return `<a class="brand-mark" href="${href}" aria-label="CropWatch home"><img src="/assets/brand.svg" width="${size}" height="${size}" alt=""><span>CropWatch</span></a>`;
}

function navLink(href, name, className = '') {
  return `<a href="${href}" class="${className}" ${href === path ? 'aria-current="page"' : ''}>${escapeHtml(name)}</a>`;
}

function drop(kind, summary, body, extraClass = '') {
  return `<details class="glass-drop ${extraClass}" data-drop="${kind}"><summary>${summary}</summary><div class="glass-drop-panel">${body}</div></details>`;
}

function explore(profile, title) {
  const staff = profile && profile.role !== 'farmer';
  const features = [
    [staff ? '/monitoring' : '/coverage#monitoring-map', 'map', 'Agricultural Monitoring Map',
      staff ? 'Filter your authorized reports by area, crop, and status.' : 'Explore Caraga’s geography and learn how staff map reports.'],
    ['/knowledge#crop-directory', 'leaf', 'Crop & Pest Directory', 'Find field guides by crop and learn what to document.'],
    ['/coverage', 'pin', 'Caraga Agricultural Coverage', 'Browse supported provinces, cities, and municipalities.'],
    [staff ? rolePaths[profile.role] + '#reporting-insights' : '/coverage#insights', 'chart', 'Agricultural Insights',
      staff ? 'See activity and case status in your workspace.' : 'Read regional context and field guidance from agricultural agencies.'],
  ];
  return drop('explore', escapeHtml(title) + icon('chevron'),
    `<p class="explore-kicker">Explore CropWatch</p>` + features.map(([href, symbol, name, description]) => `
    <a class="explore-feature" href="${href}"><span class="explore-icon">${icon(symbol)}</span>
      <span><strong>${escapeHtml(name)}</strong><small>${escapeHtml(description)}</small></span></a>`).join(''),
    'glass-explore');
}

function headerMarkup(context, pending) {
  const { profile, language } = context;
  const l = (key) => label(key, language);
  const home = navLink('/', l('home'), 'glass-home');
  const learn = navLink('/knowledge', l('knowledge'));
  const nav = publicHeader
    ? `<details class="public-nav-menu"><summary>${l('menu')} ${icon('chevron')}</summary><div class="public-nav-links">${home + navLink('/#how-it-works', l('how')) + learn + explore(profile, l('explore'))}${!profile ? navLink('/register', l('register'), 'mobile-register') : ''}</div></details>`
    : `${home}<span class="glass-wide">${profile ? navLink(rolePaths[profile.role], l('dashboard')) : ''}${learn}</span>`;
  const account = profile ? `
    ${drop('notifications', icon('bell') + '<span class="visually-hidden">Notifications</span><span class="bell-count" hidden></span>',
      '<h2>Notifications</h2><div id="header-notifications">' + loading('Loading notifications…') + '</div>' + navLink('/notifications', 'View all notifications'),
      'glass-bell')}
    ${drop('profile', `<span class="avatar" aria-hidden="true">${escapeHtml(Array.from(profile.full_name)[0])}</span>
      <span class="profile-button-name">${escapeHtml(profile.full_name)}</span><span class="visually-hidden">Account menu</span>${icon('chevron')}`,
      `<div class="drop-identity"><strong>${escapeHtml(profile.full_name)}</strong><span>${escapeHtml(roleLabels[profile.role])}</span></div>
       ${navLink(rolePaths[profile.role], l('dashboard'))}${learn}${navLink('/account', l('account'))}
       <button id="site-sign-out" type="button">${escapeHtml(l('signOut'))}</button>
       <p id="site-sign-out-message" class="notice" role="status" hidden></p>`, 'glass-profile')}`
    : pending ? '<span class="header-loading" role="status"><span class="spinner" aria-hidden="true"></span><span class="visually-hidden">Checking session</span></span>'
      : navLink('/sign-in', l('signIn'), 'glass-sign-in') + navLink('/register', l('register'), 'button primary glass-register');
  const languages = [['en','English'], ['fil','Filipino'], ['ceb','Cebuano']];
  const selector = `<label for="site-language" class="visually-hidden">Website language</label>
    <select id="site-language" class="site-language" aria-label="Website language">
      ${languages.map(([code,name]) => `<option value="${code}" ${language === code ? 'selected' : ''}>${name}</option>`).join('')}
    </select>`;
  return `${brand(path === '/' ? '#top' : '/')}<nav class="glass-nav" aria-label="Main navigation">${nav}</nav><div class="glass-account">${selector}${account}</div>`;
}

function renderFooter(profile) {
  if (!footer) return;
  footer.className = 'premium-footer';
  footer.innerHTML = `<div class="shell">
    <div class="footer-callout"><div><p class="eyebrow">Caraga field reporting</p><h2>From the field to follow-up.</h2>
      <p>Share suspected crop incidents, track updates, and find guidance for the crops you grow.</p></div>
      <div class="button-row"><a class="button light" href="${profile ? rolePaths[profile.role] : '/register'}">${profile ? 'Open dashboard' : 'Get started'} ${icon('arrow')}</a>
      <a class="button footer-outline" href="/knowledge">Explore resources</a></div></div>
    <div class="footer-directory"><div class="footer-brand">${brand()}<p>A reporting and monitoring workspace for suspected crop pest and disease incidents.</p></div>
      <div><h3>Platform</h3>${navLink('/', 'Home')}${navLink('/#how-it-works', 'How it works')}${navLink(profile ? '/account' : '/sign-in', profile ? 'Account settings' : 'Sign in')}</div>
      <div><h3>Resources</h3>${navLink('/knowledge', 'Knowledge Center')}${navLink('/coverage', 'Caraga coverage')}${navLink('/#questions', 'Common questions')}</div>
      <div><h3>About</h3>${navLink('/privacy', 'Privacy Policy')}${navLink('/terms', 'Terms of Use')}
        <button type="button" class="footer-credits">Media and map credits</button></div>
    </div>
    <div class="footer-bottom"><span>CropWatch · Crop incident reporting</span><a href="#top">Back to top ↑</a></div>
    </div>
    <dialog class="app-dialog credits-dialog" aria-labelledby="media-credits-title">
      <form method="dialog" class="credits-heading">
        <div><p class="eyebrow">Acknowledgments</p><h2 id="media-credits-title">Media and map credits</h2></div>
        <button type="submit" class="button outline" aria-label="Close media and map credits" autofocus>${icon('close')}</button>
      </form>
      <p>The imagery and map data come from the contributors below.</p>
      <div class="credits-grid">
        <section><span class="panel-icon">${icon('photo')}</span><h3>Farm scenes</h3><ul>
          <li><a href="https://commons.wikimedia.org/wiki/File:Rice_harvesting_in_Dipolog_-_Flickr.jpg">Dipolog rice harvest</a> · Ronnie, CC BY 2.0. Cropped and animated.</li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Banana_Plantations_01.jpg">Tagum banana plantation</a> · Rosalialina, CC BY-SA 4.0. Resized and cropped.</li>
          <li><a href="https://commons.wikimedia.org/wiki/File:Aerial_view_of_Surigao_del_Norte.jpg">Surigao del Norte fields</a> · Peter V. Sanchez, CC BY-SA 3.0. Cropped and resized.</li>
        </ul></section>
        <section><span class="panel-icon">${icon('map')}</span><h3>Maps and location data</h3><ul>
          <li><a href="https://psa.gov.ph/classification/psgc/summary">Philippine Statistics Authority</a> · PSGC names, codes, and hierarchy, 30 September 2026.</li>
          <li><a href="https://data.humdata.org/dataset/cod-ab-phl">NAMRIA and PSA via OCHA HDX</a> · Indicative boundaries, CC BY 3.0 IGO. GeoJSON conversion by James Faeldon, MIT.</li>
          <li><a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> · Street tiles and geographic data. <a href="https://operations.osmfoundation.org/policies/tiles/">Tile usage policy</a>.</li>
          <li><a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth</a> · Public domain coast, river, and major road data.</li>
        </ul></section>
      </div>
      <a class="text-link credits-full" href="/assets/homepage-credits.txt" download>Download full credits and licenses ${icon('arrow')}</a>
    </dialog>`;
  footer.querySelector('.footer-credits').addEventListener('click', () => footer.querySelector('.credits-dialog').showModal());
}

function bindDropdowns() {
  const publicMenu = header.querySelector('.public-nav-menu');
  if (publicMenu) {
    const wide = matchMedia('(min-width: 1001px)');
    const sync = () => { publicMenu.open = wide.matches; };
    sync(); wide.addEventListener('change', sync);
    publicMenu.addEventListener('click', (event) => { if (event.target.closest('a') && !wide.matches) publicMenu.open = false; });
    document.addEventListener('pointerdown', (event) => { if (!publicMenu.contains(event.target) && !wide.matches) publicMenu.open = false; });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && publicMenu.open && !wide.matches) {
        publicMenu.open = false; publicMenu.querySelector('summary').focus();
      }
    });
  }
  const menus = [...header.querySelectorAll('.glass-drop')];
  for (const menu of menus) {
    menu.addEventListener('toggle', () => {
      if (menu.open) for (const other of menus) if (other !== menu) other.open = false;
    });
    menu.addEventListener('click', (event) => { if (event.target.closest('a')) menu.open = false; });
  }
  document.addEventListener('pointerdown', (event) => {
    for (const menu of menus) if (menu.open && !menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const menu = menus.find((entry) => entry.open);
    if (menu) {
      menu.open = false;
      menu.querySelector('summary').focus();
    }
  });
}

function bindLanguage(profile) {
  const selector = header?.querySelector('#site-language');
  if (!selector) return;
  const previous = selector.value;
  selector.addEventListener('change', async () => {
    const chosen = selector.value;
    selector.disabled = true;
    try {
      if (profile) await api('/api/account/language', { method: 'PATCH', body: { language: chosen } });
      else localStorage.setItem(languageKey, chosen);
      location.reload();
    } catch (error) {
      selector.value = previous;
      selector.disabled = false;
      // The user's previous preference is preserved on a failed request.
      alert(error.message || 'Unable to save the language preference.');
    }
  });
}

function bindAccount() {
  const signOut = header.querySelector('#site-sign-out');
  if (!signOut) return;
  signOut.addEventListener('click', async () => {
    const feedback = header.querySelector('#site-sign-out-message');
    notice(feedback);
    busy(signOut, true, 'Signing out…');
    try {
      await api('/api/auth/sign-out', { method: 'POST', redirectOnAuth: false });
      location.assign('/sign-in?reason=signed-out');
    } catch (error) {
      notice(feedback, error.message, 'error');
      busy(signOut, false);
    }
  });
  const bell = header.querySelector('.glass-bell');
  const count = bell.querySelector('.bell-count');
  const list = bell.querySelector('#header-notifications');
  async function refresh(force = false) {
    try {
      const data = await recentNotifications(force);
      count.hidden = !data.unread;
      count.textContent = data.unread > 99 ? '99+' : data.unread;
      bell.querySelector('summary').setAttribute('aria-label', 'Notifications, ' + data.unread + ' unread');
      list.innerHTML = notificationItems(data.items, true);
    } catch (error) {
      list.innerHTML = '<p class="notice error">' + escapeHtml(error.message) + '</p>';
    }
  }
  refresh();
  bell.addEventListener('toggle', () => { if (bell.open) refresh(true); });
  addEventListener('cropwatch:notifications-read', () => refresh(true));
}

if (header) {
  header.classList.toggle('public-header', publicHeader);
  header.innerHTML = headerMarkup({}, true);
  new ResizeObserver(() => document.documentElement.style.setProperty('--header-height', header.offsetHeight + 'px')).observe(header);
  const update = () => header.classList.toggle('is-scrolled', scrollY > 24);
  update();
  addEventListener('scroll', update, { passive: true });
}
siteContext.then(({ profile, language }) => {
  if (header) {
    header.innerHTML = headerMarkup({ profile, language });
    bindDropdowns();
    bindAccount();
    bindLanguage(profile);
  }
  renderFooter(profile);
}).catch(() => {
  if (header) {
    header.innerHTML = headerMarkup({});
    bindDropdowns();
    bindLanguage(null);
  }
  renderFooter(null);
});

addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });
