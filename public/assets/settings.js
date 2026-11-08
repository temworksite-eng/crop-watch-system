import { api, busy, confirmAction, dateText, escapeHtml, icon, loading, notice, fieldErrors, roleLabels } from './ui.js';
import { saveLanguage } from './i18n.js';
import { notificationItems } from './site.js';

export function workHeading(title, description, label = 'Workspace') {
  document.title = title + ' | CropWatch';
  return `<div class="work-heading"><div><p class="eyebrow">${label}</p><h1>${title}</h1><p>${description}</p></div></div>`;
}

export function pageControls(page, pages, total) {
  return `<div class="pager"><p>${total} records · Page ${page} of ${pages}</p><div class="button-row">
    <button type="button" class="button outline" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
    <button type="button" class="button outline" data-page="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next</button></div></div>`;
}

export async function renderAccount(main) {
  main.innerHTML = workHeading('Account Settings', 'Manage your profile, preferences, and sign-in methods.', 'My account') + loading();
  const data = await api('/api/account');
  const { profile, email, created_at, providers, preferences, facebookLinking } = data;
  main.innerHTML = workHeading('Account Settings', 'Manage your profile, preferences, and sign-in methods.', 'My account')
    + `<p id="settings-message" class="notice" role="status" tabindex="-1" hidden></p><div class="settings-grid">
    <section class="panel padded"><h2>Profile and preferences</h2>${new URLSearchParams(location.search).get('required') === 'phone' || !preferences.phone ? '<p class="notice warning">Add your contact phone number before submitting reports or case actions.</p>' : ''}
      <dl class="detail-facts"><div><dt>Role</dt><dd>${escapeHtml(roleLabels[profile.role])}</dd></div>
        <div><dt>Account email</dt><dd>${escapeHtml(email || 'No email provided')}</dd></div>
        <div><dt>Joined</dt><dd>${dateText(created_at)}</dd></div></dl>
      <form id="profile-form">
        <div class="field"><label for="profile-name">Display name</label><input id="profile-name" name="full_name" value="${escapeHtml(profile.full_name)}" autocomplete="name" minlength="2" maxlength="80" required></div>
        <div class="field"><label for="profile-phone">Contact phone number</label><input id="profile-phone" name="phone" type="tel" value="${escapeHtml(preferences.phone)}" autocomplete="tel" maxlength="40" required placeholder="09XXXXXXXXX or +country code"><p class="field-error" data-error="phone" id="profile-phone-error" hidden></p><p class="hint">Only authorized people involved in your case can see your number.</p></div>
        <div class="field"><label for="profile-language">Interface language</label><select id="profile-language" name="language">
          <option value="en">English</option><option value="fil">Filipino</option><option value="ceb">Cebuano / Bisaya</option></select>
          <p class="hint">This changes the core Farmer interface. Agricultural guides and user-written messages keep their original language. Filipino and Cebuano wording needs review by Farmers and MAO personnel.</p></div>
        <p class="hint">Case notifications are always available in your in-app inbox. CropWatch does not send email, SMS, or push case alerts.</p>
        <div class="button-row"><button type="submit" class="button primary">Save profile</button></div>
      </form>
    </section>
    <section class="panel padded"><h2>Sign-in security</h2>
      <h3>Connected methods</h3><p class="muted">${providers.length ? providers.map((provider) =>
        escapeHtml(provider === 'email' ? 'Email and password' : provider === 'facebook' ? 'Facebook' : provider)).join(' · ') : 'No connected methods listed.'}</p>
      ${facebookLinking && !providers.includes('facebook') ? '<button class="button outline" type="button" id="link-facebook">Connect Facebook</button>' : ''}
      ${providers.includes('facebook') && providers.length > 1 ? '<button class="button outline" type="button" id="unlink-facebook">Disconnect Facebook</button>' : ''}
      <h3>Change password</h3>
      ${providers.includes('email') ? `<form id="change-password">
        <div class="field"><label for="current-password">Current password</label><input id="current-password" name="current_password" type="password" autocomplete="current-password" required maxlength="72"></div>
        <div class="field"><label for="new-password">New password</label><input id="new-password" name="password" type="password" autocomplete="new-password" required minlength="10" maxlength="72"></div>
        <button class="button primary" type="submit">Change password</button></form>` : ''}
      <p><a class="text-link" href="/forgot-password">Request an email reset link</a></p>
    </section></div>`;
  const feedback = main.querySelector('#settings-message');
  const results = {
    saved: ['Your profile was saved.', ''],
    'facebook-linked': ['Facebook is connected to your account.', ''],
    'facebook-failed': ['Facebook could not be connected. Check that the account isn’t already in use.', 'error'],
    'facebook-unlinked': ['Facebook was disconnected.', ''],
  };
  const result = new URLSearchParams(location.search).get('result');
  if (Object.hasOwn(results, result)) notice(feedback, ...results[result]);
  const form = main.querySelector('#profile-form');
  form.elements.language.value = preferences.language;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    body.case_updates = preferences.case_updates;
    await runAction(form.querySelector('[type=submit]'), feedback, async () => {
      try { await api('/api/account', { method: 'PATCH', body }); }
      catch(error) { fieldErrors(form, error.fields); throw error; }
      await saveLanguage(body.language, profile);
      location.assign(new URLSearchParams(location.search).get('required') === 'phone' ? '/dashboard' : '/account?result=saved');
    });
  });
  main.querySelector('#change-password')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const passwordForm = event.currentTarget;
    const body = Object.fromEntries(new FormData(passwordForm));
    await runAction(passwordForm.querySelector('button'), feedback, async () => {
      await api('/api/account/password', { method: 'POST', body });
      passwordForm.reset();
      notice(feedback, 'Your password was updated.');
      feedback.focus();
    });
  });
  main.querySelector('#link-facebook')?.addEventListener('click', (event) => runAction(event.currentTarget, feedback, async () => {
    const { url } = await api('/api/account/link-facebook', { method: 'POST' });
    location.assign(url);
  }));
  main.querySelector('#unlink-facebook')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    if (!await confirmAction('Disconnect Facebook?', 'You can still sign in with a remaining connected method.', 'Disconnect')) return;
    await runAction(button, feedback, async () => {
      await api('/api/account/providers/facebook', { method: 'DELETE' });
      location.assign('/account?result=facebook-unlinked');
    });
  });
}

export async function runAction(button, feedback, action) {
  if (button.disabled) return;
  busy(button, true, 'Working…');
  notice(feedback);
  try { await action(); }
  catch (error) { notice(feedback, error.message, 'error'); if (feedback.tabIndex === -1) feedback.focus(); }
  finally { if (button.isConnected) busy(button, false); }
}

export function renderNotifications(main) {
  main.innerHTML = workHeading('Notifications', 'Follow changes to your cases and your account.', 'My account')
    + `<section class="panel padded"><div class="list-heading"><h2>Activity inbox</h2><button class="button outline" id="refresh-inbox" type="button">Refresh</button>
      <button class="button outline" id="read-all" type="button" disabled>Mark all as read</button></div>
      <p id="notification-feedback" class="notice" role="status" hidden></p><div id="notifications-feed" aria-live="polite"></div></section>`;
  const feed = main.querySelector('#notifications-feed');
  const feedback = main.querySelector('#notification-feedback');
  const all = main.querySelector('#read-all');
  let page = 1;
  async function load() {
    feed.innerHTML = loading('Loading notifications…');
    all.disabled = true;
    try {
      const result = await api('/api/notifications?page=' + page);
      if (page > result.pages) { page = 1; return load(); }
      feed.innerHTML = notificationItems(result.items) + pageControls(result.page, result.pages, result.total);
      all.disabled = !result.unread;
    } catch (error) {
      notice(feedback, error.message, 'error');
      feed.innerHTML = '<button type="button" class="button outline" data-page="1">Retry</button>';
    }
  }
  main.querySelector('#refresh-inbox').addEventListener('click', load);
  const mark = (button, body) => runAction(button, feedback, async () => {
    await api('/api/notifications/read', { method: 'POST', body });
    dispatchEvent(new Event('cropwatch:notifications-read'));
    await load();
  });
  all.addEventListener('click', async () => {
    let saved = false;
    await runAction(all, feedback, async () => {
      await api('/api/notifications/read', { method: 'POST', body: {} });
      dispatchEvent(new Event('cropwatch:notifications-read'));
      saved = true;
    });
    if (saved) await load();
  });
  feed.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (button?.dataset.page) { page = Number(button.dataset.page); load(); }
    if (button?.dataset.markRead) mark(button, { id: button.dataset.markRead });
    if (button?.dataset.markUnread) mark(button, { id: button.dataset.markUnread, read: false });
  });
  load();
}
