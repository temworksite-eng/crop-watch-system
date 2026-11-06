import { api, busy, fieldErrors, notice } from './ui.js';

const form = document.querySelector('#account-form');
const feedback = document.querySelector('#account-message');
const mode = form.dataset.mode;
const params = new URLSearchParams(location.search);

// Supabase confirmation can redirect here with a fragment. This app starts
// sessions through its server sign-in endpoint, so remove the fragment.
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

if (params.get('reason') === 'session') {
  notice(feedback, 'Sign in to continue. If you had a session open, it may have expired.', 'warning');
} else if (params.get('reason') === 'signed-out') {
  notice(feedback, 'You signed out of CropWatch.');
}

const toggle = form.querySelector('.password-toggle');
toggle.addEventListener('click', () => {
  const password = form.elements.password;
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  toggle.textContent = show ? 'Hide' : 'Show';
  toggle.setAttribute('aria-pressed', String(show));
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('[type=submit]');
  if (button.disabled) return;
  fieldErrors(form);
  notice(feedback);
  busy(button, true, mode === 'register' ? 'Creating account…' : 'Signing in…');
  try {
    const data = await api(`/api/auth/${mode}`, {
      method: 'POST', body: Object.fromEntries(new FormData(form)), redirectOnAuth: false,
    });
    if (data.next) {
      location.assign(mode === 'sign-in' && params.get('next') === 'report' ? '/dashboard?next=report' : data.next);
    } else {
      form.reset();
      notice(feedback, data.message);
    }
  } catch (error) {
    notice(feedback, error.message, 'error');
    fieldErrors(form, error.fields);
  } finally {
    busy(button, false);
  }
});
