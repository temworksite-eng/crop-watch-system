import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { api, getAccess, publicRequest, vaultNamespace } from './api';
import { dropSecret, newRevokeKey, readSecret, writeSecret } from './device';
import type { PushRegistration } from './contracts';

const recordKey = 'cropwatch.push.active.' + vaultNamespace;
const pendingKey = 'cropwatch.push.revoke.' + vaultNamespace;
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export const pushProjectId: string | undefined = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
const readRecord = async (key: string) => {
  const value = await readSecret(key);
  return value ? JSON.parse(value) as PushRegistration : undefined;
};
export async function activePush(owner: string) {
  const record = await readRecord(recordKey);
  return record?.owner === owner ? record : undefined;
}
export async function flushRevocation() {
  const pending = await readRecord(pendingKey);
  if (!pending) return;
  await publicRequest('/push/revoke', { method: 'POST', body: { device_id: pending.id, revoke_key: pending.key } });
  await dropSecret(pendingKey);
}
export async function disablePush(owner: string, offline = false) {
  const record = await activePush(owner);
  if (record) {
    await writeSecret(pendingKey, JSON.stringify(record));
    await dropSecret(recordKey);
  }
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
  await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
  if (!offline) await flushRevocation();
}

function claimSessionId(accessToken: string) {
  const claims = accessToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return (JSON.parse(atob(claims + '='.repeat((4 - claims.length % 4) % 4))) as { session_id?: string }).session_id;
}

export async function enablePush(owner: string, ask: boolean, token?: Notifications.DevicePushToken) {
  if (!pushProjectId) throw new Error('Push delivery requires a configured CropWatch Android build.');
  const status = await api<{ available: boolean }>(owner, '/push/settings');
  if (!status.available) throw new Error('Push delivery is awaiting server configuration.');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('case-updates', {
      name: 'CropWatch case updates', importance: Notifications.AndroidImportance.DEFAULT,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    });
  }
  const existing = await Notifications.getPermissionsAsync();
  const permission = !existing.granted && ask ? await Notifications.requestPermissionsAsync() : existing;
  if (!permission.granted) {
    await disablePush(owner);
    throw new Error('Notification permission is off. You can change it in your phone settings.');
  }
  await flushRevocation();
  const access = await getAccess(owner);
  const session = claimSessionId(access.access_token);
  if (!session) throw new Error('Sign in again before enabling notifications.');
  const previous = await readRecord(recordKey);
  if (previous && (previous.owner !== owner || previous.session !== session)) {
    await disablePush(previous.owner);
  }
  const record = await activePush(owner) || { id: randomUUID(), key: newRevokeKey(), session, owner };
  const device = await Notifications.getExpoPushTokenAsync({ projectId: pushProjectId, ...(token ? { devicePushToken: token } : {}) });
  await writeSecret(recordKey, JSON.stringify(record));
  try {
    await api(owner, '/push/devices/' + record.id, {
      method: 'PUT', body: { token: device.data, revoke_key: record.key },
    });
  } catch (error) {
    await disablePush(owner, true);
    await flushRevocation().catch(() => undefined);
    throw error;
  }
}
