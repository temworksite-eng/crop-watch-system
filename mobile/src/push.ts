import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { api, getAccess, publicRequest, vaultNamespace } from './api';
import { dropSecret, newRevokeKey, readSecret, writeSecret } from './device';
import type { PushRegistration } from './contracts';

const recordKey = 'cropwatch.push.active.' + vaultNamespace;
const preferenceKey = (owner: string) => 'cropwatch.push.enabled.' + vaultNamespace + '.' + owner;
const pendingKey = 'cropwatch.push.revoke.' + vaultNamespace;
export const caseUpdatesChannel = 'case-updates';
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

const hasFirebaseClient = Constants.expoConfig?.extra?.androidPushConfigured === true;
export const pushProjectId: string | undefined = Platform.OS === 'android' && !hasFirebaseClient
  ? undefined : Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
let pushWork = Promise.resolve();

function serializePush(work: () => Promise<void>) {
  const task = pushWork.then(work);
  pushWork = task.catch(() => undefined);
  return task;
}
const readRecord = async (key: string) => {
  const value = await readSecret(key);
  return value ? JSON.parse(value) as PushRegistration : undefined;
};
export async function activePush(owner: string) {
  const record = await readRecord(recordKey);
  return record?.owner === owner ? record : undefined;
}
export async function pushEnabled(owner: string) {
  const saved = await readSecret(preferenceKey(owner));
  if (saved != null) return saved === 'true';
  const enabled = !!(await activePush(owner));
  if (enabled) await writeSecret(preferenceKey(owner), 'true');
  return enabled;
}

export async function deviceAlertSettings() {
  const permission = await Notifications.getPermissionsAsync();
  const channel = Platform.OS === 'android' ? await Notifications.getNotificationChannelAsync(caseUpdatesChannel) : null;
  return {
    blocked: !permission.granted || channel?.importance === Notifications.AndroidImportance.NONE,
    bannerLimited: !!channel && (channel.importance < Notifications.AndroidImportance.HIGH || !channel.sound),
  };
}
async function pendingRevocations(): Promise<PushRegistration[]> {
  const raw = await readSecret(pendingKey);
  if (!raw) return [];
  const saved = JSON.parse(raw) as PushRegistration | PushRegistration[];
  return Array.isArray(saved) ? saved : [saved];
}

async function revokePending() {
  const pending = await pendingRevocations();
  while (pending.length) {
    const record = pending[0];
    await publicRequest('/push/revoke', { method: 'POST', body: { device_id: record.id, revoke_key: record.key } });
    pending.shift();
    if (pending.length) await writeSecret(pendingKey, JSON.stringify(pending));
    else await dropSecret(pendingKey);
  }
}

export const flushRevocation = () => serializePush(revokePending);

async function removeRegistration(owner: string, offline = false) {
  const record = await activePush(owner);
  if (record) {
    const pending = await pendingRevocations();
    if (!pending.some(item => item.id === record.id)) await writeSecret(pendingKey, JSON.stringify([...pending, record]));
    await dropSecret(recordKey);
  }
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
  await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  if (!offline) await revokePending();
}

export const disablePush = (owner: string, offline = false, preservePreference = false) => serializePush(async () => {
  if (preservePreference) await pushEnabled(owner); // Migrate an existing opt-in before removing its registration.
  else await writeSecret(preferenceKey(owner), 'false');
  await removeRegistration(owner, offline);
});

function claimSessionId(accessToken: string) {
  const claims = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return (JSON.parse(atob(claims + '='.repeat((4 - claims.length % 4) % 4))) as { session_id?: string }).session_id;
}

export const enablePush = (owner: string, ask: boolean, token?: Notifications.DevicePushToken) =>
  serializePush(() => registerDevice(owner, ask, token));

async function registerDevice(owner: string, ask: boolean, token?: Notifications.DevicePushToken) {
  if (!ask && !(await pushEnabled(owner))) return; // Rotation/reconnect cannot opt an account in.
  if (!pushProjectId) throw new Error('Push delivery requires a configured CropWatch Android build.');
  const status = await api<{ available: boolean }>(owner, '/push/settings');
  if (!status.available) throw new Error('Push delivery is awaiting server configuration.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(caseUpdatesChannel, {
      name: 'CropWatch case updates', importance: Notifications.AndroidImportance.HIGH, sound: 'default',
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  const existing = await Notifications.getPermissionsAsync();
  const permission = !existing.granted && ask ? await Notifications.requestPermissionsAsync() : existing;
  const channel = Platform.OS === 'android' ? await Notifications.getNotificationChannelAsync(caseUpdatesChannel) : null;
  if (!permission.granted || channel?.importance === Notifications.AndroidImportance.NONE) {
    await removeRegistration(owner, true);
    throw new Error('CropWatch alerts are off. Check the app and case update notification settings on this device.');
  }
  await revokePending();
  const access = await getAccess(owner);
  const session = claimSessionId(access.access_token);
  if (!session) throw new Error('Sign in again before enabling notifications.');
  const previous = await readRecord(recordKey);
  if (previous && (previous.owner !== owner || previous.session !== session)) {
    await removeRegistration(previous.owner);
  }
  const active = await activePush(owner);
  const record = active || { id: randomUUID(), key: newRevokeKey(), session, owner };
  const device = await Notifications.getExpoPushTokenAsync({ projectId: pushProjectId, ...(token ? { devicePushToken: token } : {}) });
  await writeSecret(recordKey, JSON.stringify(record));
  try {
    await api(owner, '/push/devices/' + record.id, {
      method: 'PUT', body: { token: device.data, revoke_key: record.key },
    });
  } catch (error) {
    await removeRegistration(owner, true);
    await revokePending().catch(() => undefined);
    throw error;
  }
  if (ask) await writeSecret(preferenceKey(owner), 'true');
}
