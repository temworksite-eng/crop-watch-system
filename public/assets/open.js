import { api, roleLabels } from './ui.js';
import { toolKeys, workspaceTools } from './cropwatch-tools.js';
import { initializeLanguage } from './i18n.js';

const task = new URLSearchParams(location.search).get('task');
const auth = document.querySelector('#open-auth');
const status = document.querySelector('#open-status');
const nav = document.querySelector('#open-tools');
const query = new URLSearchParams({ next: 'tools' });
if (toolKeys.includes(task)) query.set('task', task);
for (const link of auth.querySelectorAll('a')) link.search = query;

try {
  const { profile, language, contactRequired, messengerEnabled } = await api('/api/context', { redirectOnAuth: false });
  if (profile) {
    auth.hidden = true;
    document.querySelector('#open-guide').hidden = true;
    status.textContent = contactRequired ? 'Add a phone number to your profile before opening your tools.' : roleLabels[profile.role];
    const shortcuts = contactRequired ? [['profile', 'Profile', '/profile?required=phone']] : workspaceTools(profile.role);
    if (!contactRequired && messengerEnabled) shortcuts.push(['messenger', 'Connect Messenger', '/messenger/link']);
    let ordered = task && toolKeys.includes(task) && !contactRequired ? shortcuts.filter(([key]) => key === task) : shortcuts;
    if (!ordered.length) {
      status.textContent = 'This tool is unavailable to your account.';
      ordered = shortcuts.filter(([key]) => key === 'conversations');
    }
    for (const [key, label, path] of ordered) {
      const link = document.createElement('a');
      link.href = path;
      link.className = 'button ' + (key === task || contactRequired ? 'primary' : 'outline');
      link.textContent = label;
      nav.append(link);
    }
    nav.hidden = false;
  }
  initializeLanguage({ profile, language });
} catch {
  status.textContent = 'CropWatch could not check your session. Sign in or reload to try again.';
}
