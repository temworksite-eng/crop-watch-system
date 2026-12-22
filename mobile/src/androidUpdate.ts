import { useEffect, useRef } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import { origin, vaultNamespace } from './api';
import { translate, type Language } from './copy';
import { readSecret, writeSecret } from './device';

const reminderKey = 'cropwatch.update.' + vaultNamespace;
const day = 24 * 60 * 60_000;
const interval = 15 * 60_000;

type Release = { version: string; androidBuild: number };

function offerAt(release: Release, installed: number, reminder: string | null, now: number): number | null {
  if (!Number.isSafeInteger(installed) || installed < 1 || !Number.isSafeInteger(release?.androidBuild)
      || release.androidBuild <= installed || typeof release.version !== 'string'
      || !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(release.version)) return null;
  const [build, at] = (reminder || '').split('/').map(Number);
  return build === release.androidBuild && Number.isFinite(at) && at <= now ? at + day : now;
}

// Use the public website for release metadata only. Never follow a download URL
// supplied in a response or send a user's session to the version endpoint.
export function useAndroidUpdate(online: boolean, language: Language) {
  const nextCheck = useRef(0);
  useEffect(() => {
    const installed = Constants.expoConfig?.android?.versionCode;
    if (!online || Platform.OS !== 'android' || !installed) return;
    let pending: AbortController | undefined;
    const check = async () => {
      if (pending || AppState.currentState !== 'active' || Date.now() < nextCheck.current) return;
      const controller = new AbortController();
      pending = controller;
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const response = await fetch(origin + '/version.json', {
          credentials: 'omit', redirect: 'error', signal: controller.signal,
        });
        if (!response.ok) return;
        const release: Release = await response.json();
        const reminder = await readSecret(reminderKey).catch(() => null);
        if (controller.signal.aborted || AppState.currentState !== 'active') return;
        const now = Date.now();
        const due = offerAt(release, installed, reminder, now);
        nextCheck.current = now + interval;
        if (due === null) return;
        if (due > now) {
          // The normal check interval must never extend the user's 24-hour reminder.
          nextCheck.current = Math.min(nextCheck.current, due);
          return;
        }
        const t = (label: string) => translate(label, language, { version: release.version, build: release.androidBuild });
        const later = () => {
          void writeSecret(reminderKey, release.androidBuild + '/' + Date.now()).catch(() => undefined);
        };
        Alert.alert(t('CropWatch update available'), t('Version {version} (Build {build}) is ready. Download the APK from CropWatch now?'), [
          { text: t('Later'), style: 'cancel', onPress: later },
          { text: t('Update'), onPress: () => {
            void Linking.openURL(origin + '/download/android').catch(() => {
              Alert.alert(t('Could not open the download. Visit the CropWatch website to get the update.'));
            });
          } },
        ], { cancelable: true, onDismiss: later });
      } catch {
        // Unavailable or invalid metadata must never block sign-in or offline work.
      } finally {
        clearTimeout(timer);
        if (pending === controller) pending = undefined;
      }
    };
    void check();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void check();
      else {
        pending?.abort();
        pending = undefined;
      }
    });
    return () => { listener.remove(); pending?.abort(); };
  }, [online, language]);
}
