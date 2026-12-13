import { api, busy, notice } from './ui.js';

const key = 'cropwatch-messenger-link';
const hash = new URLSearchParams(location.hash.slice(1)).get('link');
const query = new URLSearchParams(location.search);
const thread = query.get('conversation');
const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const tokenPattern = /^[a-f\d]{64}$/;
const [status, signIn, consent, open, disconnect] = ['status','signin','consent','open','disconnect']
  .map(id => document.querySelector('#link-' + id));
let pending;
try {
  pending = JSON.parse(sessionStorage.getItem(key) || 'null');
  if (uuid.test(thread ?? '')) pending = { conversation: thread, expires: Date.now() + 15 * 60_000 };
  if (tokenPattern.test(hash ?? '')) pending = { ...pending, token: hash, expires: Date.now() + 15 * 60_000 };
  if (pending?.expires <= Date.now()) pending = null;
  if (pending) sessionStorage.setItem(key, JSON.stringify(pending));
  else sessionStorage.removeItem(key);
} catch {
  pending = tokenPattern.test(hash ?? '') ? { token: hash } : null;
}
if (location.hash || location.search) history.replaceState(null, '', location.pathname);

async function loadThreads() {
  const select = consent.elements.conversation;
  select.disabled = true;
  try {
    const { items } = await api('/api/conversations', { redirectOnAuth: false });
    const options = items.map(item => new Option(item.subject, item.id));
    if (pending?.conversation && !options.some(option => option.value === pending.conversation)) {
      const { conversation } = await api('/api/conversations/' + pending.conversation, { redirectOnAuth: false }).catch(() => ({}));
      if (conversation) options.unshift(new Option(conversation.subject, conversation.id));
    }
    select.replaceChildren(new Option('Choose later in Messenger', ''), ...options);
    if (options.some(option => option.value === pending?.conversation)) select.value = pending.conversation;
  } catch {
    select.replaceChildren(new Option('Choose later in Messenger', ''));
  } finally {
    select.disabled = false;
  }
}

async function refresh() {
  try {
    const result = await api('/api/messenger/link', { redirectOnAuth: false });
    consent.hidden = result.linked || !tokenPattern.test(pending?.token ?? '');
    const select = consent.elements.conversation;
    select.hidden = Boolean(result.managedInbox);
    document.getElementById('link-thread-label').hidden = select.hidden;
    if (!consent.hidden && !select.hidden) void loadThreads();
    else if (select.hidden) select.value = '';
    open.href = result.pageUrl;
    open.hidden = false;
    disconnect.hidden = !result.linked;
    notice(status, result.linked ? 'Messenger is connected.'
      : consent.hidden ? 'Open CropWatch in Messenger, send “link”, and follow the link you receive.' : 'Ready to connect your account.');
  } catch (error) {
    signIn.hidden = error.status !== 401;
    notice(status, error.status === 401 ? 'Sign in to continue. Return to this tab if registration opens another window.'
      : error.message, error.status === 401 ? '' : 'error');
  }
}

consent.addEventListener('submit', async event => {
  event.preventDefault();
  const button = consent.querySelector('button');
  busy(button, true, 'Connecting…');
  try {
    const result = await api('/api/messenger/link', { method: 'POST', redirectOnAuth: false,
      body: { token: pending?.token, importText: consent.elements.importText.checked, conversation: consent.elements.conversation.value || null } });
    try { sessionStorage.removeItem(key); } catch {}
    consent.hidden = true;
    open.href = result.pageUrl;
    open.hidden = false;
    notice(status, 'Open Messenger and select Confirm link in the chat to finish.');
  } catch (error) {
    notice(status, error.message, 'error');
  } finally {
    busy(button, false);
  }
});

disconnect.addEventListener('click', async () => {
  busy(disconnect, true, 'Disconnecting…');
  try {
    await api('/api/messenger/link', { method: 'DELETE', redirectOnAuth: false });
    try { sessionStorage.removeItem(key); } catch {}
    pending = null;
    await refresh();
  } catch (error) {
    notice(status, error.message, 'error');
  } finally {
    busy(disconnect, false);
  }
});

void refresh();
