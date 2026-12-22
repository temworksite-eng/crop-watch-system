import { api, busy, confirmAction, dateMarkup, escapeHtml, loading, notice, fieldErrors, roleLabels, workHeading, pageControls } from './ui.js';
import { avatar, profileHeader, phoneLinks } from './profiles.js';
import { applyLanguageLocally, getLanguage } from './i18n.js';
import { notificationItems } from './site.js';
import { mountWebPush } from './web-push.js';

export { workHeading, pageControls };

function mountMessenger(panel) {
  panel.innerHTML = `<h2>Facebook Messenger</h2>
    <p class="notice" role="status">Checking Messenger…</p>
    <p class="hint" hidden></p>
    <div class="button-row">
      <a class="button primary" target="_blank" rel="noopener noreferrer" hidden></a>
      <button type="button" class="button outline" data-unlink hidden>Disconnect Messenger</button>
      <button type="button" class="button quiet" data-refresh>Refresh connection</button>
    </div>`;
  const link = panel.querySelector('a');
  const hint = panel.querySelector('.hint');
  const status = panel.querySelector('[role=status]');
  const unlink = panel.querySelector('[data-unlink]');
  const refresh = panel.querySelector('[data-refresh]');
  async function sync(disconnect = false) {
    if (refresh.disabled) return;
    unlink.disabled = refresh.disabled = true;
    try {
      if (disconnect) await api('/api/messenger/link',{method:'DELETE'});
      const {linked,pageUrl} = await api('/api/messenger/link');
      if (!/^https:\/\/m\.me\/\d+$/.test(pageUrl)) throw new Error('Could not open this link.');
      link.href = pageUrl;
      link.textContent = linked ? 'Open Messenger' : 'Connect Messenger';
      link.hidden = hint.hidden = false;
      unlink.hidden = !linked;
      hint.textContent = linked ? 'Eligible conversations sync through the CropWatch Page. Private Bantay chats stay in CropWatch.'
        : 'Send “link” in Messenger, open the link, sign in to this account and confirm in Messenger.';
      notice(status,linked ? 'Messenger is connected.' : 'Messenger is not connected.');
    } catch (error) {
      link.hidden = hint.hidden = unlink.hidden = true;
      notice(status,error.message,'error');
    } finally { unlink.disabled = refresh.disabled = false; }
  }
  unlink.onclick = async () => {
    if (await confirmAction('Disconnect Messenger?', 'Message sync will stop. Your sign-in methods will stay the same.', 'Disconnect')) {
      await sync(true);
    }
  };
  refresh.onclick = () => sync();
  window.addEventListener('focus', () => { if (panel.isConnected) void sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && panel.isConnected) void sync(); });
  void sync();
}

export async function renderAccount(main, viewer, target = null, messengerEnabled = false) {
  if (target && target !== viewer.id) {
    main.innerHTML = loading('Loading profile…');
    const {person} = await api('/api/profiles/' + encodeURIComponent(target));
    document.querySelector('title')?.setAttribute('translate', 'no');
    document.title = person.full_name + ' | CropWatch';
    main.innerHTML = `<a class="back-link" href="/dashboard">← Dashboard</a>` + profileHeader(person) + `<section class="panel padded profile-about"><h2>About</h2><dl class="detail-facts"><div><dt>Full name</dt><dd data-user-content>${escapeHtml(person.full_name)}</dd></div><div><dt>Role</dt><dd>${escapeHtml(roleLabels[person.role])}</dd></div><div><dt>Phone number</dt><dd>${phoneLinks(person.phone)}</dd></div></dl></section>`;
    return;
  }
  main.innerHTML = workHeading('Profile', 'Manage your profile, preferences, and sign-in methods.', 'My account') + loading();
  const data = await api('/api/account');
  const { profile, email, created_at, providers, preferences, facebookLinking } = data;
  const {person} = await api('/api/profiles/' + profile.id);
  document.title = 'Profile | CropWatch';
  main.innerHTML = profileHeader(person, true)
    + `<p id="settings-message" class="notice" role="status" tabindex="-1" hidden></p><div class="settings-grid">
    <section class="panel padded profile-about"><h2>About and preferences</h2>${new URLSearchParams(location.search).get('required') === 'phone' || !preferences.phone ? '<p class="notice warning">Add your contact phone number before submitting reports or case actions.</p>' : ''}
      <dl class="detail-facts"><div><dt>Role</dt><dd>${escapeHtml(roleLabels[profile.role])}</dd></div>
        <div><dt>Account email</dt><dd>${escapeHtml(email || 'No email provided')}</dd></div>
        <div><dt>Joined</dt><dd>${dateMarkup(created_at)}</dd></div></dl>
      <form id="profile-form">
        <div class="field"><label for="profile-name">Display name</label><input id="profile-name" name="full_name" value="${escapeHtml(profile.full_name)}" autocomplete="name" minlength="2" maxlength="80" required></div>
        <div class="field"><label for="profile-phone">Contact phone number</label><input id="profile-phone" name="phone" type="tel" value="${escapeHtml(preferences.phone)}" autocomplete="tel" maxlength="40" required placeholder="Enter phone number"><p class="field-error" data-error="phone" id="profile-phone-error" hidden></p></div>
        <div class="field"><label for="profile-language">Interface language</label><select id="profile-language" name="language" data-interface-language>
          <option value="en" translate="no">English</option><option value="fil" translate="no">Filipino</option><option value="ceb" translate="no">Cebuano / Bisaya</option></select>
          <p class="hint">Choose the language used across the website. Report descriptions and user-written messages stay in their original language.</p></div>
        <label><input type="checkbox" name="case_updates" ${preferences.case_updates ? 'checked' : ''}> Case update alerts</label>
        <div class="button-row"><button type="submit" class="button primary">Save profile</button></div>
      </form>
    </section>
    <section class="panel padded profile-security"><h2>Profile picture</h2>
      <p class="hint">Choose a JPG, PNG or WebP image up to 5 MB. Your picture is cropped to a square and visible only to authorized viewers.</p>
      <form id="avatar-form"><div class="avatar-preview">${avatar(person,'profile-avatar')}</div>
      <div class="button-row"><label for="avatar-file" class="button outline">Select picture</label><input id="avatar-file" name="picture" type="file" accept="image/jpeg,image/png,image/webp" class="visually-hidden">
      <button class="button primary" type="submit" disabled>Save picture</button>${person.avatar_updated_at ? '<button class="button quiet" type="button" id="remove-avatar">Remove picture</button>' : ''}</div><p class="hint" id="avatar-filename" data-user-content></p><p class="notice" id="avatar-feedback" role="status" hidden></p></form>
      <h2>Sign-in security</h2>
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
      <div class="button-row">
        <a class="button quiet" href="/privacy">Privacy Policy</a>
        <a class="button quiet" href="/terms">Terms of Use</a>
      </div>
    </section><section class="panel padded" data-browser-alerts></section></div>`;
  const grid = main.querySelector('.settings-grid');
  const left = document.createElement('div'), right = document.createElement('div');
  left.className = right.className = 'settings-column';
  left.append(grid.querySelector('.profile-about'), grid.querySelector('[data-browser-alerts]'));
  right.append(grid.querySelector('.profile-security'));
  grid.append(left, right);
  if (messengerEnabled) {
    const messenger = document.createElement('section');
    messenger.className = 'panel padded';
    messenger.id = 'messenger';
    left.insertBefore(messenger,left.querySelector('[data-browser-alerts]'));
    mountMessenger(messenger);
  }
  void mountWebPush(main.querySelector('[data-browser-alerts]'), viewer.id);
  const avatarForm = main.querySelector('#avatar-form');
  const picture = avatarForm.elements.picture, avatarFeedback = main.querySelector('#avatar-feedback');
  let previewUrl;
  picture.addEventListener('change', () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const selected = picture.files[0];
    const valid = selected && ['image/jpeg','image/png','image/webp'].includes(selected.type) && selected.size <= 5*1024*1024;
    avatarForm.querySelector('[type=submit]').disabled = !valid;
    main.querySelector('#avatar-filename').textContent = selected?.name || '';
    notice(avatarFeedback, selected && !valid ? 'Choose a JPG, PNG or WebP image up to 5 MB.' : '', 'error');
    if (valid) { previewUrl = URL.createObjectURL(selected); const image = document.createElement('img'); image.src = previewUrl; image.alt = 'Selected profile picture'; main.querySelector('.avatar-preview').replaceChildren(image); }
  });
  avatarForm.addEventListener('submit', event => {
    event.preventDefault();
    runAction(avatarForm.querySelector('[type=submit]'),avatarFeedback,async()=>{
      const body = new FormData(); body.set('picture',picture.files[0]);
      await api('/api/account/avatar',{method:'POST',body}); location.assign('/profile?result=picture-saved');
    });
  });
  main.querySelector('#remove-avatar')?.addEventListener('click', async event => {
    if (!await confirmAction('Remove profile picture?', 'Your profile will show its default avatar.', 'Remove picture')) return;
    runAction(event.target,avatarFeedback,async()=>{await api('/api/account/avatar',{method:'DELETE'});location.assign('/profile?result=picture-removed');});
  });
  main.querySelector('#edit-profile').addEventListener('click',()=>main.querySelector('#profile-name').focus());
  const feedback = main.querySelector('#settings-message');
  const results = {
    saved: ['Your profile was saved.', ''],
    'picture-saved': ['Your profile picture was saved.', ''],
    'picture-removed': ['Your profile picture was removed.', ''],
    'facebook-linked': ['Facebook is connected to your account.', ''],
    'facebook-failed': ['Facebook could not be connected. Check that the account isn’t already in use.', 'error'],
    'facebook-unlinked': ['Facebook was disconnected.', ''],
  };
  const result = new URLSearchParams(location.search).get('result');
  if (Object.hasOwn(results, result)) notice(feedback, ...results[result]);
  const form = main.querySelector('#profile-form');
  form.elements.language.value = getLanguage();
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(form));
    body.case_updates = form.elements.case_updates.checked;
    await runAction(form.querySelector('[type=submit]'), feedback, async () => {
      try { await api('/api/account', { method: 'PATCH', body }); }
      catch(error) { fieldErrors(form, error.fields); throw error; }
      applyLanguageLocally(body.language, profile);
      location.assign(new URLSearchParams(location.search).get('required') === 'phone' ? '/dashboard' : '/profile?result=saved');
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
      location.assign('/profile?result=facebook-unlinked');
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

export function renderNotifications(main, advisories = false) {
  main.innerHTML = workHeading('Notifications', 'Follow changes to your cases and your account.', 'My account')
    + `<section class="panel padded"><div class="list-heading"><h2>Activity inbox</h2><div class="button-row inbox-actions"><button class="button outline" id="refresh-inbox" type="button">Refresh</button>
      <button class="button outline" id="read-all" type="button" disabled>Mark all as read</button></div></div>
      <div class="field"><label for="inbox-scope">Inbox category</label><select id="inbox-scope">
      <option value="">All updates</option><option value="reports">My reports</option><option value="updates">Updates</option>
      ${advisories ? '<option value="announcements">Agricultural advisories</option>' : ''}
      <option value="farmer-replies">Farmer replies</option></select></div>
      <p id="notification-feedback"  class="notice" role="status" hidden></p><div id="notifications-feed" aria-live="polite"></div></section>`;
  const feed = main.querySelector('#notifications-feed');
  const feedback = main.querySelector('#notification-feedback');
  const all = main.querySelector('#read-all');
  const scope = main.querySelector('#inbox-scope');
  const requestedScope = new URLSearchParams(location.search).get('scope');
  if ([...scope.options].some(option => option.value === requestedScope)) scope.value = requestedScope;
  main.addEventListener('folderchange', () => void load());
  scope.addEventListener('change', () => { page = 1; load(); });
  let page = 1;
  async function load() {
    feed.innerHTML = loading('Loading notifications…', 'list');
    all.disabled = true;
    try {
      const result = await api('/api/notifications?' + new URLSearchParams({ page:String(page),scope:scope.value }));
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
