import { toolKeys } from './cropwatch-tools.js';
import { api, busy, fieldErrors, notice } from './ui.js';
import { normalizePhone } from './phone.js';
import { siteContext } from './site.js';

const form = document.querySelector('#account-form');
const feedback = document.querySelector('#account-message');
const mode = form.dataset.mode;
const params = new URLSearchParams(location.search);
const next = params.get('next');
const task = params.get('task');
if (next === 'messenger' || next === 'tools') {
  const alternate = document.querySelector('.account-link a');
  if (alternate) {
    const destination = new URLSearchParams({ next });
    if (next === 'tools' && toolKeys.includes(task)) destination.set('task', task);
    alternate.search = destination;
  }
}
const workspace = Object.fromEntries(['incident', 'draft', 'conversation'].filter(key => params.has(key)).map(key => [key, params.get(key)]));
if (next === 'tools') workspace.tools = toolKeys.includes(task) ? task : '';
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const messages = {
  session: ['Sign in to continue. Your previous session may have expired.', 'warning'],
  'signed-out': ['You signed out of CropWatch.', ''],
  'facebook-cancelled': ['Facebook sign-in was cancelled. You can try again or use email and password.', 'warning'],
  'facebook-email': ['Facebook must share a verified email address. Allow the email permission when you retry, or use email and password.', 'warning'],
  'facebook-existing': ['Use your existing sign-in method. If available, connect Facebook from Profile after signing in.', 'warning'],
  'facebook-failed': ['Facebook sign-in did not finish. Try again or use email and password.', 'error'],
  'invalid-link': ['This reset link is invalid, expired, or was opened in another browser. Request a new link.', 'error'],
  'confirmation-link': ['If you already confirmed your email, sign in. Otherwise, enter your address and request a new link to open in this browser.', 'warning'],
  'password-changed': ['Your password was changed. Sign in with your new password.', ''],
  'password-saved': ['Your password was changed. CropWatch could not confirm that all other sessions ended.', 'warning'],
};
if (Object.hasOwn(messages, params.get('reason'))) notice(feedback, ...messages[params.get('reason')]);

const confirmation = document.querySelector('#confirmation-options');
if (confirmation) {
  confirmation.hidden = params.get('reason') !== 'confirmation-link';
  const resend = confirmation.querySelector('button');
  resend.addEventListener('click', async () => {
    const email = form.elements.email;
    if (!email.reportValidity()) return;
    notice(feedback);
    busy(resend, true, 'Sending…');
    try {
      const result = await api('/api/auth/resend-confirmation', { method: 'POST', body: { email: email.value, workspace }, redirectOnAuth: false });
      notice(feedback, result.message);
    } catch (error) {
      notice(feedback, error.message, 'error');
    } finally {
      busy(resend, false);
    }
  });
}

for (const toggle of form.querySelectorAll('.password-toggle')) {
  toggle.addEventListener('click', () => {
    const input = document.getElementById(toggle.getAttribute('aria-controls'));
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-pressed', String(show));
  });
}

const facebook = document.querySelector('#facebook-button');
if (facebook) {
  siteContext.then((context) => {
    document.querySelector('#facebook-options').hidden = !context.facebook;
  }).catch(() => {});
  facebook.addEventListener('click', async () => {
    busy(facebook, true, 'Opening Facebook…');
    notice(feedback);
    try {
      const { url } = await api('/api/auth/facebook', { method: 'POST', redirectOnAuth: false,
        body: { remember: Boolean(form.elements.remember?.checked), workspace } });
      location.assign(url);
    } catch (error) {
      notice(feedback, error.message, 'error');
      busy(facebook, false);
    }
  });
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  fieldErrors(form);
  notice(feedback);
  const body = Object.fromEntries(new FormData(form));
  body.remember = Boolean(form.elements.remember?.checked);
  if (mode === 'sign-in' || (mode === 'register' && next === 'tools')) body.workspace = workspace;
  if ((mode === 'register' || mode === 'reset-password') && body.password !== body.confirm_password) {
    fieldErrors(form, { confirm_password: 'Enter the same password again.' });
    return;
  }
  if (mode === 'register') {
    const phone = normalizePhone(body.phone);
    if (!phone) { fieldErrors(form, { phone: 'Enter a Philippine mobile number such as 09XXXXXXXXX, or an international number beginning with +.' }); return; }
    body.phone = phone;
  }
  if (mode !== 'register') delete body.confirm_password;
  if (mode === 'register' && new TextEncoder().encode(body.password).length > 72) {
    fieldErrors(form, { password: 'Use a password no longer than 72 UTF-8 bytes.' });
    return;
  }
  busy(button, true, mode === 'register' ? 'Creating your account…' : 'Please wait…');
  try {
    const data = await api('/api/auth/' + mode, { method: 'POST', body, redirectOnAuth: false });
    if (data.next) {
      const redirect = mode === 'sign-in' && params.get('next') === 'report' ? '/dashboard?next=report'
        : data.sessionsRevoked === false ? '/sign-in?reason=password-saved' : data.next;
      location.assign(params.get('next') === 'messenger' && ['sign-in', 'register'].includes(mode) ? '/messenger/link' : redirect);
    } else {
      form.reset();
      notice(feedback, data.message);
    }
  } catch (error) {
    notice(feedback, error.message, 'error');
    fieldErrors(form, error.fields);
    if (confirmation && error.status === 401 && error.fields?.email) confirmation.hidden = false;
  } finally {
    busy(button, false);
  }
});
