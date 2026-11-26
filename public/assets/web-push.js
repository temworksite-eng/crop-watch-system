import { api, busy, notice } from './ui.js';
import { tr } from './i18n.js';

export function notificationProblem(error, { ios = false, standalone = false, brave = false } = {}) {
  if (ios && !standalone) return 'On iPhone or iPad, add CropWatch to your Home Screen and open it there to enable notifications. Activity Inbox remains available.';
  if (error?.name === 'NotAllowedError') return 'Allow notifications for CropWatch in your browser site settings, then try again. Activity Inbox remains available.';
  if (error?.name === 'AbortError' || /push service error/i.test(error?.message || '')) {
    return brave
      ? 'In Brave settings, enable “Use Google services for push messaging”, restart Brave and try again. Activity Inbox remains available.'
      : 'Your browser could not register with its notification service. Check browser updates, notification settings and network access, then try again. Activity Inbox remains available.';
  }
  if (error?.name === 'NotSupportedError') return 'This browser or device cannot register web notifications. Use an updated browser with Web Push support. Activity Inbox remains available.';
  return error?.message || 'Notifications could not be enabled. Try again. Activity Inbox remains available.';
}

const optedIn = 'cropwatch:web-push-owner';
const preferenceKey = owner => 'cropwatch:web-push-enabled:' + owner;
function enabledFor(owner) {
  const saved = localStorage.getItem(preferenceKey(owner));
  if (saved != null) return saved === 'true';
  if (localStorage.getItem(optedIn) !== owner) return false;
  localStorage.setItem(preferenceKey(owner), 'true');
  return true;
}
let work = Promise.resolve();
function serialize(action) {
  const next = work.then(() => navigator.locks?.request
    ? navigator.locks.request('cropwatch-browser-push', {mode:'exclusive'}, action) : action());
  work = next.catch(() => undefined);
  return next;
}
let worker;
function registration() {
  worker ??= navigator.serviceWorker.register('/cropwatch-worker.js', { scope: '/' })
    .then(() => navigator.serviceWorker.ready)
    .catch(error => { worker = undefined; throw error; });
  return worker;
}

function applicationKey(base64) {
  const bytes = atob(base64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(bytes, char => char.charCodeAt(0));
}

async function storeSubscription(subscription) {
  await api('/api/web-push/subscription', { method: 'PUT', body: subscription.toJSON() });
}

async function releaseBrowserPush() {
  const owner = localStorage.getItem(optedIn);
  if (owner) enabledFor(owner); // Preserve pre-existing registrations across sign-out.
  localStorage.removeItem(optedIn);
  if (!('serviceWorker' in navigator)) return;
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (!existing) return;
  for (const alert of await existing.getNotifications()) alert.close();
  const subscription = await existing.pushManager?.getSubscription();
  if (subscription) await subscription.unsubscribe();
}
export const forgetBrowserPush = () => serialize(releaseBrowserPush);

async function subscribe(owner, config) {
  const reg = await registration(), key = applicationKey(config.publicKey);
  let selected = await reg.pushManager.getSubscription();
  const existingKey = selected?.options.applicationServerKey;
  if (selected && existingKey && (existingKey.byteLength !== key.byteLength
    || new Uint8Array(existingKey).some((byte, index) => key[index] !== byte))) {
    await api('/api/web-push/subscription', { method:'DELETE', body:{ endpoint:selected.endpoint } });
    await selected.unsubscribe();
    selected = null;
  }
  selected ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  // Remember this device even if the server is temporarily unavailable.
  localStorage.setItem(optedIn, owner);
  await storeSubscription(selected);
}
export function reconcileBrowserPush(owner) {
  return serialize(async () => {
    if (!owner || !enabledFor(owner) || !isSecureContext || !('serviceWorker' in navigator)
      || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') return;
    const config = await api('/api/web-push/settings');
    if (config.available) await subscribe(owner, config);
  });
}

const clock = minutes => minutes == null ? '' : [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, '0')).join(':');
const minutesBetween = value => value.split(':').reduce((sum, part) => 60 * sum + Number(part), 0);

export async function mountWebPush(root, owner) {
  if (!root) return;
  root.innerHTML = `<h2>Browser notifications</h2>
    <p class="hint">Allow alerts in this browser. CropWatch keeps the full update in your Activity Inbox.</p>
    <div class="button-row"><button class="button outline" type="button" data-enable disabled>Enable browser notifications</button>
</div>
    <p class="notice" data-browser-push role="status" hidden></p>
    <form data-quiet-hours hidden>
      <h3>Quiet hours</h3><p class="hint">Quiet hours use Philippine time. Inbox messages remain available.</p>
      <div class="two-fields">
        <div class="field"><label for="quiet-start">Quiet hours start</label><input type="time" id="quiet-start" name="start" required></div>
        <div class="field"><label for="quiet-end">Quiet hours end</label><input type="time" id="quiet-end" name="end" required></div>
      </div>
      <div class="button-row"><button class="button outline" type="submit">Save quiet hours</button>
      <button class="button quiet" type="button" data-clear>Turn off quiet hours</button></div>
      <p class="notice" role="status" hidden></p>
    </form>`;
  const feedback = root.querySelector('[data-browser-push]');
  const enable = root.querySelector('[data-enable]');
  const quietForm = root.querySelector('[data-quiet-hours]');
  const platform = {
    ios: /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    standalone: navigator.standalone === true || matchMedia('(display-mode: standalone)').matches,
    brave: Boolean(navigator.brave),
  };
  function show(enabled) {
    enable.textContent = tr(enabled ? 'Turn off browser notifications' : 'Enable browser notifications');
    enable.setAttribute('aria-pressed', String(enabled));
    enable.classList.toggle('primary', enabled);
    enable.classList.toggle('outline', !enabled);
  }
  show(enabledFor(owner));
  addEventListener('storage', event => {
    if (event.key === preferenceKey(owner) && root.isConnected) show(enabledFor(owner));
  });
  if (platform.ios && !platform.standalone) {
    notice(feedback, notificationProblem(null, platform), 'warning');
  } else if (!(isSecureContext && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window)) {
    notice(feedback, notificationProblem({ name: 'NotSupportedError' }, platform), 'warning');
  } else {
    try {
      const config = await api('/api/web-push/settings');
      if (!root.isConnected) return;
      if (!config.available) notice(feedback, 'Browser notifications are awaiting server configuration.', 'warning');
      else {
        await registration();
        enable.disabled = false;
        enable.addEventListener('click', async () => {
          const turningOn = !enabledFor(owner);
          // Request permission directly in the click gesture, before asynchronous work.
          const decision = turningOn && Notification.permission === 'default' ? Notification.requestPermission() : Promise.resolve(Notification.permission);
          busy(enable, true, tr('Working…'));
          try {
            const permission = await decision;
            await serialize(async () => {
              if (turningOn) {
                if (permission !== 'granted') throw new Error('Browser notifications are blocked. Review the site permissions in your browser.');
                localStorage.setItem(preferenceKey(owner), 'true');
                await subscribe(owner, config);
              } else {
                localStorage.setItem(preferenceKey(owner), 'false');
                try {
                  const reg = await navigator.serviceWorker.getRegistration('/');
                  const current = await reg?.pushManager.getSubscription();
                  if (current) await api('/api/web-push/subscription', { method:'DELETE', body:{ endpoint:current.endpoint } });
                } finally { await releaseBrowserPush(); }
              }
            });
            notice(feedback, turningOn ? 'Browser notifications enabled.' : 'Browser notifications disabled.');
          } catch (error) { notice(feedback, tr(notificationProblem(error, platform)), 'error'); }
          finally { busy(enable, false); show(enabledFor(owner)); }
        });
        if (enabledFor(owner)) {
          if (Notification.permission === 'granted') {
            try { await reconcileBrowserPush(owner); }
            catch (problem) { notice(feedback,tr(notificationProblem(problem, platform)),'error'); }
          } else notice(feedback, 'Alerts are on in CropWatch. Allow notifications in your browser site settings to receive them.', 'warning');
        }
      }
    } catch (error) { notice(feedback, 'Browser notification settings could not load. Reload to try again.', 'error'); }
  }
  const quietMessage = quietForm.querySelector('[role=status]');
  function fillQuiet(value) {
    quietForm.elements.start.value = clock(value?.start);
    quietForm.elements.end.value = clock(value?.end);
  }
  try {
    fillQuiet((await api('/api/push/quiet-hours')).quiet);
    quietForm.hidden = false;
  } catch { notice(feedback, 'Quiet hours could not load. Reload to try again.', 'error'); }
  async function updateQuiet(button, values) {
    busy(button, true, tr('Saving…'));
    try {
      fillQuiet((await api('/api/push/quiet-hours', { method: 'PATCH', body: values })).quiet);
      notice(quietMessage, 'Quiet hours saved.');
    } catch (error) { notice(quietMessage, tr(error.message), 'error'); }
    finally { busy(button, false); }
  }
  quietForm.addEventListener('submit', event => {
    event.preventDefault();
    void updateQuiet(event.submitter, {
      start: minutesBetween(quietForm.elements.start.value), end: minutesBetween(quietForm.elements.end.value),
    });
  });
  quietForm.querySelector('[data-clear]').addEventListener('click', event => {
    void updateQuiet(event.currentTarget, { start: null, end: null });
  });
}
