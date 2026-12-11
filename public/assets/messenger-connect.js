import { api, busy, notice } from './ui.js';
import { siteContext } from './site.js';

const feedback = document.querySelector('#messenger-status');
const auth = document.querySelector('#messenger-auth');
const consent = document.querySelector('#messenger-consent');
const actions = document.querySelector('#messenger-actions');
const start = document.querySelector('#messenger-start');
const unlink = document.querySelector('#messenger-unlink');
const back = document.querySelector('#messenger-return');
const continueLink = document.querySelector('#messenger-continue');
const thread = new URL(location.href).searchParams.get('thread');
if (thread) for (const link of auth.querySelectorAll('a')) {
  link.search = new URLSearchParams({ messenger: 'connect', messengerThread: thread }).toString();
}
const token = new URLSearchParams(location.hash.slice(1)).get('link');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const request = (suffix = '', options = {}) => api('/api/messenger' + suffix, { ...options, redirectOnAuth: false });

async function refresh() {
  const { linked, pending, name, pageUrl } = await request();
  consent.hidden = !pending;
  document.querySelector('#messenger-account').textContent = name || '';
  actions.hidden = false;
  start.hidden = pending;
  unlink.hidden = !linked;
  back.href = pageUrl;
  back.hidden = false;
  notice(feedback, linked ? 'Messenger is connected.' : pending ? '' : 'Start in Messenger to request a connection link.');
}

async function withButton(button, action) {
  busy(button, true, 'Please wait…');
  try { await action(); }
  catch (error) {
    notice(feedback, error.message, 'error');
    if (error.fields?.contact_required) {
      continueLink.href = '/profile?required=phone';
      continueLink.textContent = 'Open Profile';
    }
  } finally {
    busy(button, false);
  }
}

consent.addEventListener('submit', event => {
  event.preventDefault();
  void withButton(event.submitter, async () => {
    const result = await request('/claim', { method: 'POST', body: { consent: consent.elements.consent.checked } });
    consent.reset();
    if (result.thread) continueLink.href = '/conversations?id=' + encodeURIComponent(result.thread);
    await refresh();
  });
});

start.addEventListener('click', () => void withButton(start, async () => {
  const { url } = await request('/start', { method: 'POST', body: { thread } });
  location.assign(url);
}));
unlink.addEventListener('click', () => void withButton(unlink, async () => {
  await request('', { method: 'DELETE' });
  await refresh();
}));

try {
  if (token) await request('/remember', { method: 'POST', body: { token } });
  await siteContext;
  await refresh();
} catch (error) {
  if (error.status === 401) {
    auth.hidden = false;
    notice(feedback, 'Sign in or create an account to continue.');
  } else {
    notice(feedback, error.message, 'error');
  }
}
