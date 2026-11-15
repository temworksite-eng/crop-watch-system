import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Linking, Pressable, StatusBar, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { api, ApiError, authClient, clearAuthSession, deviceIdentityKey, origin, publicRequest, vaultNamespace } from './api';
import { clearUploadScratch, dropSecret, eraseDraft, eraseFile, loadDrafts, lockWorkspace, readSecret, storeDraft, writeSecret } from './device';
import { activePush, disablePush, enablePush, flushRevocation, pushProjectId } from './push';
import { fromServer, isOnline, newDraft, saveServerDraft, serverDrafts, synchronizeReport } from './sync';
import type { Draft, Profile, ServerDraft } from './contracts';
import { CaseView, IncidentList } from './Case';
import { DraftList, Report } from './Report';
import { Accounts, Audit, Inbox, ProfileView } from './Workspace';
import { Badge, Busy, Button, Card, Field, Message, Page, Title, colors, errorText, roleName, s } from './ui';

const brand = require('../assets/brand.png');
const field = require('../assets/field.webp');
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const onlineState = () => Network.getNetworkStateAsync().then(isOnline).catch(() => false);
const profileKey = (id: string) => 'cropwatch.profile.' + vaultNamespace + '.' + id;

function useConnection() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    let present = true;
    const check = () => { void onlineState().then(value => { if (present) setOnline(value); }); };
    check();
    const net = Network.addNetworkStateListener(state => setOnline(isOnline(state)));
    const app = AppState.addEventListener('change', state => { if (state === 'active') check(); });
    return () => { present = false; net.remove(); app.remove(); };
  }, []);
  return online;
}

function Auth({ available, begin, message }: { available: boolean; begin: (session: Session) => void; message?: string }) {
  const [register, setRegister] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [info, setInfo] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [resend, setResend] = useState(false);
  async function authenticate() {
    setBusy(true); setFeedback(''); setInfo('');
    try {
      if (register) {
        const result = await publicRequest<{ message: string }>('/auth/register', {
          method: 'POST', body: { full_name: name, phone, email, password, confirm_password: confirmation },
        });
        setInfo(result.message); setRegister(false); setResend(true); setPassword(''); setConfirmation('');
        return;
      }
      const client = await authClient();
      const result = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (result.error) {
        if (result.error.code === 'email_not_confirmed') setResend(true);
        throw result.error;
      }
      if (!result.data.session) throw new Error('CropWatch could not open a session.');
      setPassword(''); begin(result.data.session);
    } catch (error) { setFeedback(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Page>
    <View style={{ borderRadius: 23, overflow: 'hidden', backgroundColor: colors.dark }}>
      <Image source={field} accessibilityLabel="Rice fields in Mindanao" contentFit="cover" style={{ width: '100%', height: 148 }} />
      <View style={{ padding: 17, gap: 7 }}>
        <Image source={brand} style={{ width: 40, height: 40, borderRadius: 12 }} />
        <Text style={[s.heading, { color: colors.white }]}>CropWatch Caraga</Text>
        <Text style={[s.text, { color: colors.sage }]}>Report crop concerns and follow updates from the agriculture office.</Text>
      </View>
    </View>
    <Card title={register ? 'Create a Farmer account' : 'Sign in'}>
      <Message text={feedback || message || (!available ? 'Connect to sign in or create an account.' : '')} error={!!(feedback || message)} />
      <Message text={info} />
      {register && <>
        <Field label="Full name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
        <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={40} />
      </>}
      <Field label="Email address" value={email} onChangeText={setEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
        autoComplete={register ? 'new-password' : 'current-password'} />
      {register && <Field label="Confirm password" secureTextEntry value={confirmation} onChangeText={setConfirmation} />}
      <Button label={busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} disabled={!available || busy}
        onPress={() => { void authenticate(); }} />
      <Button label={register ? 'Back to sign in' : 'Create a Farmer account'} tone="secondary" disabled={busy} onPress={() => {
        setRegister(!register); setFeedback(''); setInfo('');
      }} />
      {!register && <>
        <Button label="Reset password on the website" tone="quiet"
          onPress={() => { void Linking.openURL(origin + '/forgot-password').catch(() => setFeedback('Open the CropWatch website to reset your password.')); }} />
        {resend && <Button label="Resend confirmation email" tone="quiet" disabled={!available || busy} onPress={async () => {
          setBusy(true); setFeedback(''); setInfo('');
          try { setInfo((await publicRequest<{ message: string }>('/auth/resend', { method: 'POST', body: { email } })).message); }
          catch (error) { setFeedback(errorText(error)); } finally { setBusy(false); }
        }} />}
      </>}
    </Card>
  </Page>;
}

type Screen = { name: 'home' | 'cases' | 'drafts' | 'inbox' | 'profile' | 'accounts' | 'audit' }
  | { name: 'draft' | 'case'; id: string };
type WorkspaceProps = { profile: Profile; online: boolean; signOut: () => Promise<void>; refreshIdentity: () => Promise<void> };
function Workspace({ profile, online, signOut, refreshIdentity }: WorkspaceProps) {
  const owner = profile.id;
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const draftsRef = useRef<Draft[]>([]);
  const [message, setMessage] = useState('');
  const [draftsLoading, setDraftsLoading] = useState(profile.role === 'farmer');
  const [draftsError, setDraftsError] = useState('');
  const [progress, setProgress] = useState('');
  const [pushOn, setPushOn] = useState(false);
  const [notification, setNotification] = useState('');
  const [retryNotice, setRetryNotice] = useState(0);
  const [syncedCount, setSyncedCount] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const writing = useRef(Promise.resolve());
  const syncing = useRef<{ id: string; controller: AbortController } | null>(null);
  const discarding = useRef(new Set<string>());
  const current = useRef(true);
  const accessRefresh = useRef(0);
  const [accessVersion, setAccessVersion] = useState(0);
  const lastNotice = useRef('');
  const { width, fontScale } = useWindowDimensions();
  const navItems = [
    { name: 'home', label: 'Home', icon: '⌂' }, { name: 'cases', label: profile.role === 'farmer' ? 'Reports' : 'Cases', icon: '▤' },
    { name: profile.role === 'farmer' ? 'drafts' : 'inbox', label: profile.role === 'farmer' ? 'Report' : 'Inbox', icon: profile.role === 'farmer' ? '+' : '◉' },
    { name: profile.role === 'farmer' ? 'inbox' : 'profile', label: profile.role === 'farmer' ? 'Inbox' : 'Profile', icon: profile.role === 'farmer' ? '◉' : '◯' },
  ] as const;

  const show = (next: Screen) => { setMessage(''); setScreen(next); };
  const openCase = (id: string) => show({ name: 'case', id });
  const persist = useCallback((draft: Draft) => {
    const task = writing.current.then(async () => {
      await storeDraft(owner, draft);
      const before = draftsRef.current.find(item => item.id === draft.id);
      draftsRef.current = [draft, ...draftsRef.current.filter(item => item.id !== draft.id)];
      if (current.current) setDrafts(draftsRef.current);
      if (draft.status === 'submitted') before?.files.forEach(item => {
        try { eraseFile(owner, item); } catch { /* The receipt is already durable. */ }
      });
    });
    writing.current = task.catch(() => undefined);
    return task;
  }, [owner]);
  function getStored(id: string) { return draftsRef.current.find(item => item.id === id); }

  useEffect(() => {
    current.current = true;
    const app = AppState.addEventListener('change', state => {
      setForeground(state === 'active');
      if (state === 'active') { accessRefresh.current++; setAccessVersion(accessRefresh.current); }
    });
    if (profile.role === 'farmer') {
      loadDrafts(owner).then(data => {
        if (!current.current) return;
        draftsRef.current = data; setDrafts(data); setDraftsLoading(false);
      }).catch(error => { if (current.current) { setDraftsError(errorText(error)); setDraftsLoading(false); } });
    }
    activePush(owner).then(record => { if (current.current) setPushOn(!!record); }).catch(() => undefined);
    return () => { current.current = false; app.remove(); syncing.current?.controller.abort(); lockWorkspace(owner); };
  }, [owner, profile.role]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.name === 'home') return false;
      show({ name: screen.name === 'draft' ? 'drafts' : screen.name === 'case' ? 'cases' : 'home' });
      return true;
    });
    return () => back.remove();
  }, [screen.name]);

  useEffect(() => {
    if (!online || !foreground || draftsLoading || draftsError || syncing.current || profile.role !== 'farmer') return;
    const next = drafts.find(item => item.status === 'waiting' && !discarding.current.has(item.id));
    if (!next) return;
    const controller = new AbortController();
    syncing.current = { id: next.id, controller };
    const run = async () => {
      try {
        await synchronizeReport(owner, next, persist, setProgress, controller.signal);
      } catch (error) {
        if (current.current && !controller.signal.aborted) {
          setMessage(errorText(error));
          await persist({ ...next, status: 'failed', error: errorText(error) }).catch(() => undefined);
        }
      } finally {
        syncing.current = null;
        if (current.current) {
          setProgress('');
          const resumable = draftsRef.current.find(item => item.id === next.id)?.status === 'waiting';
          if (!resumable && draftsRef.current.some(item => item.status === 'waiting')) setDrafts([...draftsRef.current]);
        }
      }
    };
    void run();
  }, [online, foreground, drafts, draftsLoading, draftsError, owner, persist, profile.role]);

  useEffect(() => {
    if (!online || !foreground) return;
    const syncPush = async () => {
      await flushRevocation().catch(() => undefined);
      const record = await activePush(owner);
      if (record && !(await Notifications.getPermissionsAsync()).granted) {
        await disablePush(owner).catch(() => undefined);
        if (current.current) setPushOn(false);
      }
    };
    void syncPush().catch(() => undefined);
    if (!pushProjectId || !pushOn) return;
    const sub = Notifications.addPushTokenListener(token => {
      void enablePush(owner, false, token).catch(() => undefined);
    });
    return () => sub.remove();
  }, [owner, online, foreground, pushOn]);

  useEffect(() => {
    if (!pushProjectId) return;
    const receive = (response: Notifications.NotificationResponse | null) => {
      const value = response?.notification.request.content.data?.notificationId;
      if (typeof value === 'string' && idPattern.test(value) && lastNotice.current !== value) setNotification(value);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(receive);
    void Notifications.getLastNotificationResponseAsync().then(receive).catch(() => undefined);
    return () => subscription.remove();
  }, [owner]);
  useEffect(() => {
    if (!online || !notification) return;
    let live = true;
    const open = async () => {
      let finished = true;
      try {
        const target = await api<{ incident_id: string }>(owner, '/notifications/' + notification + '/target');
        if (!live) return;
        openCase(target.incident_id);
        await api(owner, '/notifications/read', { method: 'POST', body: { id: notification } }).catch(() => undefined);
      } catch (error) {
        finished = error instanceof ApiError && [400, 401, 403, 404].includes(error.status);
        if (live) setMessage(errorText(error));
      } finally {
        if (live && finished) {
          lastNotice.current = notification;
          setNotification('');
          await Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
        }
      }
    };
    void open();
    return () => { live = false; };
  }, [notification, owner, online, retryNotice]);

  async function refreshDrafts() {
    const result = await serverDrafts(owner);
    setSyncedCount(result.drafts.length);
    await writing.current;
    for (const item of result.drafts) {
      const own = getStored(item.submission_key);
      if (!own || (!own.pending && own.status === 'saved' && item.version > own.version)) {
        await useRemote(own, item);
      } else if (own?.status === 'saved' && own.pending && own.version > 0 && item.version > own.version) {
        await persist({ ...own, status: 'conflict', error: 'Your other device saved a newer version.' });
      }
    }
    const remoteKeys = new Set(result.drafts.map(item => item.submission_key));
    for (const local of draftsRef.current.filter(item => item.version && item.status === 'saved' && !remoteKeys.has(item.id))) {
      try {
        const response = await api<{ report: Draft['receipt'] }>(owner, '/submissions/' + local.id);
        if (!response.report) continue;
        if (local.pending) await persist({ ...local, status: 'conflict', receipt: response.report,
          error: 'Another device already submitted this report. Review the submitted case and your saved copy.' });
        else await persist({ ...local, status: 'submitted', receipt: response.report, files: [], pending: false });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        if (result.drafts.length < 50) await persist({ ...local, status: 'conflict', error: 'This synced draft is no longer on the server.' });
      }
    }
  }
  async function useRemote(own: Draft | undefined, record: ServerDraft) {
    const revised = fromServer(record, own);
    await persist(revised);
    own?.files.filter(item => !revised.files.some(file => file.id === item.id)).forEach(item => eraseFile(owner, item));
  }
  async function editDraft(draft: Draft) {
    await writing.current;
    const before = getStored(draft.id);
    await persist({ ...draft, version: Math.max(draft.version, before?.version || 0), attempted: false,
      status: 'saved', pending: true, error: undefined, savedAt: new Date().toISOString() });
  }
  async function syncDraft(draft: Draft) {
    const currentDraft = { ...draft, pending: true };
    await persist(currentDraft);
    try {
      const saved = await saveServerDraft(owner, currentDraft);
      const stored = getStored(draft.id)!;
      await persist({ ...stored, version: saved.version, pending: JSON.stringify([stored.fields, stored.files]) !== JSON.stringify([draft.fields, draft.files]) });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await persist({ ...(getStored(draft.id) || draft), status: 'conflict', error: error.message });
      throw error;
    }
  }
  async function queueDraft(draft: Draft) {
    await persist({ ...draft, status: 'waiting', error: undefined, savedAt: new Date().toISOString() });
  }
  async function discardDraft(draft: Draft) {
    if (syncing.current?.id === draft.id) throw new Error('Wait for the active submission before discarding this draft.');
    discarding.current.add(draft.id);
    try {
      await writing.current;
      if (draft.version && !draft.receipt) {
        const rows = await serverDrafts(owner);
        const remote = rows.drafts.find(item => item.submission_key === draft.id);
        if (remote && remote.version !== draft.version) throw new Error('Use the synced copy before discarding a draft edited on another device.');
        if (remote) await api(owner, '/drafts/' + draft.id, { method: 'PUT', body: { version: draft.version, snapshot: null } });
      }
      await eraseDraft(owner, draft);
      draftsRef.current = draftsRef.current.filter(item => item.id !== draft.id);
      setDrafts(draftsRef.current); show({ name: 'drafts' });
    } finally { discarding.current.delete(draft.id); }
  }
  async function logout() {
    syncing.current?.controller.abort();
    await writing.current;
    await signOut();
  }
  function createDraft() {
    const initial = newDraft();
    initial.fields.observed_on = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    void persist(initial).then(() => show({ name: 'draft', id: initial.id })).catch(error => setMessage(errorText(error)));
  }

  const draft = screen.name === 'draft' ? getStored(screen.id) : undefined;
  const primary = profile.role === 'farmer' ? 'My reports' : profile.role === 'technician' ? 'View assignments' : 'Review case records';
  return <>
    <View style={{ backgroundColor: colors.dark, paddingVertical: 10, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Image source={brand} style={{ width: 34, height: 34, borderRadius: 10 }} />
      <Text style={{ flex: 1, fontSize: 17, fontWeight: '800', color: colors.white }}>CropWatch Caraga</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Open profile" onPress={() => show({ name: 'profile' })}
        style={{ padding: 8, borderRadius: 40, minWidth: 42, minHeight: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.sage }}>
        <Text style={s.label}>{profile.full_name.slice(0, 1).toUpperCase()}</Text>
      </Pressable>
    </View>
    {!online && <View style={{ backgroundColor: colors.gold, paddingHorizontal: 18, paddingVertical: 6 }}>
      <Text style={s.label}>Offline · Drafts are available on this device</Text>
    </View>}
    {(message || (!online && notification)) && <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
      <Message text={message || 'Reconnect to open the case from this alert.'} error={!!message} />
      {!!notification && online && <Button label="Retry opening alert" tone="secondary" onPress={() => { setMessage(''); setRetryNotice(value => value + 1); }} />}
    </View>}
    {screen.name === 'home' && <Page>
      <View style={s.hero}>
        <Badge>{roleName[profile.role]}</Badge>
        <Text accessibilityRole="header" style={[s.heading, { color: colors.white }]}>Welcome, {profile.full_name}</Text>
        <Text style={[s.text, { color: colors.sage }]}>{profile.role === 'farmer' ? 'Report a suspected crop problem or check a case update.'
          : profile.role === 'technician' ? 'Review your assigned reports and record case updates.' : 'Review reports, coordinate cases, and manage account access.'}</Text>
      </View>
      {profile.role === 'farmer' && <Button label="Report an incident" onPress={() => show({ name: 'drafts' })} />}
      <Button label={primary} tone={profile.role === 'farmer' ? 'secondary' : 'primary'} onPress={() => show({ name: 'cases' })} />
      <Button label="Activity inbox" tone="secondary" onPress={() => show({ name: 'inbox' })} />
      {profile.role === 'administrator' && <Card title="Administration">
        <Button label="Manage accounts" tone="secondary" onPress={() => show({ name: 'accounts' })} />
        <Button label="Staff activity" tone="secondary" onPress={() => show({ name: 'audit' })} />
      </Card>}
      <Button label="Profile" tone="quiet" onPress={() => show({ name: 'profile' })} />
    </Page>}
    {screen.name === 'cases' && <IncidentList key={accessVersion} profile={profile} online={online} open={openCase} />}
    {screen.name === 'case' && <CaseView key={screen.id} profile={profile} id={screen.id} online={online} refreshVersion={accessVersion} />}
    {screen.name === 'drafts' && (draftsLoading ? <Page><Busy label="Unlocking drafts…" /></Page>
      : draftsError ? <Page><Title title="Saved drafts" /><Message text={draftsError} error />
        <Button label="Retry opening drafts" onPress={async () => {
          setDraftsLoading(true);
          try { const data = await loadDrafts(owner); draftsRef.current = data; setDrafts(data); setDraftsError(''); }
          catch (error) { setDraftsError(errorText(error)); } finally { setDraftsLoading(false); }
        }} /></Page> : <DraftList drafts={drafts} online={online} refresh={refreshDrafts} create={createDraft} open={id => show({ name: 'draft', id })} syncedCount={syncedCount} />)}
    {screen.name === 'draft' && draft && <Report key={draft.id} owner={owner} draft={draft} online={online} progress={progress}
      edit={editDraft} sync={syncDraft} queue={queueDraft} discard={discardDraft} openCase={openCase}
      findServer={async (item) => (await serverDrafts(owner)).drafts.find(record => record.submission_key === item.id)}
      useServer={useRemote} />}
    {screen.name === 'inbox' && <Inbox key={accessVersion} owner={owner} online={online} openCase={openCase} />}
    {screen.name === 'profile' && <ProfileView owner={owner} online={online} pushOn={pushOn} signOut={logout} refreshIdentity={refreshIdentity}
      changePush={async enabled => {
        if (enabled) { await enablePush(owner, true); setPushOn(true); }
        else { setPushOn(false); await disablePush(owner, !online); }
      }} />}
    {screen.name === 'accounts' && profile.role === 'administrator' && <Accounts owner={owner} />}
    {screen.name === 'audit' && profile.role === 'administrator' && <Audit owner={owner} />}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderColor: colors.line, backgroundColor: colors.white, padding: 6 }}>
      {navItems.map(item => {
        const selected = screen.name === item.name || (item.name === 'cases' && screen.name === 'case') || (item.name === 'drafts' && screen.name === 'draft');
        return <Pressable key={item.name} accessibilityRole="tab" accessibilityState={{ selected }}
          onPress={() => show({ name: item.name })} style={{ flexBasis: width / fontScale < 255 ? '50%' : '25%', minHeight: 49, paddingHorizontal: 2,
            alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: selected ? colors.sage : colors.white }}>
          <Text style={{ color: colors.pine, fontWeight: '800', fontSize: 16 }}>{item.icon}</Text>
          <Text style={{ color: colors.ink, fontSize: 12, fontWeight: selected ? '800' : '600', textAlign: 'center' }}>{item.label}</Text>
        </Pressable>;
      })}
    </View>
  </>;
}

function Root() {
  const connected = useConnection();
  const [session, setSession] = useState<Session | null>(null);
  const [localOwner, setLocalOwner] = useState<string>();
  const [profile, setProfile] = useState<Profile>();
  const [authorized, setAuthorized] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [generation, setGeneration] = useState(0);
  const owner = session?.user.id || localOwner;
  const signedOut = useRef(false);
  const identityStorage = useRef(Promise.resolve());
  const writeIdentity = useCallback((work: () => Promise<void>) => {
    const next = identityStorage.current.then(work);
    identityStorage.current = next.catch(() => undefined);
    return next;
  }, []);
  const liveOwner = useRef(owner);
  liveOwner.current = owner;

  const clearIdentity = useCallback((id: string) => writeIdentity(async () => {
    await dropSecret(deviceIdentityKey);
    await dropSecret(profileKey(id));
    await clearAuthSession();
    lockWorkspace(id);
  }), [writeIdentity]);

  const refreshIdentity = useCallback(async () => {
    if (!owner) return;
    try {
      const result = await api<{ profile: Profile }>(owner, '/session');
      if (liveOwner.current !== owner || signedOut.current) return;
      await writeIdentity(async () => {
        if (liveOwner.current !== owner || signedOut.current) return;
        await writeSecret(profileKey(owner), JSON.stringify(result.profile));
        await writeSecret(deviceIdentityKey, owner);
      });
      if (liveOwner.current !== owner || signedOut.current) return;
      setLocalOwner(owner); setProfile(result.profile); setAuthorized(true); setError('');
    } catch (error) {
      if (liveOwner.current !== owner || signedOut.current) return;
      const transport = error instanceof ApiError && [0, 503].includes(error.status);
      if (transport || !await onlineState()) {
        const saved = await readSecret(profileKey(owner)).catch(() => null);
        if (saved && liveOwner.current === owner && !signedOut.current) {
          setProfile(JSON.parse(saved)); setAuthorized(false); setError('');
        } else setError(errorText(error));
        return;
      }
      if (error instanceof ApiError && [401, 403].includes(error.status)) {
        signedOut.current = true; setEndingSession(true);
        setAuthorized(false); setProfile(undefined); setSession(null); setLocalOwner(undefined);
        await disablePush(owner, true).catch(() => undefined);
        await clearIdentity(owner).catch(() => undefined);
        setError('Sign in again. Ask your administrator if your account access changed.');
        setEndingSession(false);
      } else setError(errorText(error));
    }
  }, [owner, clearIdentity, writeIdentity]);

  useEffect(() => {
    let active = true;
    let clean = () => {};
    const start = async () => {
      try {
        try { clearUploadScratch(); } catch { /* Requests also clear their temporary files on completion. */ }
        const remembered = await readSecret(deviceIdentityKey);
        const client = await authClient();
        if (!active) return;
        const update = client.auth.onAuthStateChange((event, value) => {
          if (signedOut.current || !active) return;
          if (value) setSession(value);
          if (event === 'SIGNED_OUT') {
            setSession(null);
            setAuthorized(false);
            setGeneration(value => value + 1);
          }
        });
        const app = AppState.addEventListener('change', state => {
          if (state === 'active' && !signedOut.current) {
            void client.auth.startAutoRefresh();
            setGeneration(value => value + 1);
          } else void client.auth.stopAutoRefresh();
        });
        clean = () => { update.data.subscription.unsubscribe(); app.remove(); void client.auth.stopAutoRefresh(); };
        const connection = await onlineState();
        if (remembered && idPattern.test(remembered)) {
          setLocalOwner(remembered);
          if (!connection) {
            const value = await readSecret(profileKey(remembered));
            if (value && active) setProfile(JSON.parse(value));
          }
        }
        if (connection) {
          const result = await client.auth.getSession();
          if (active && !signedOut.current) {
            setSession(result.data.session);
            if (AppState.currentState === 'active') void client.auth.startAutoRefresh();
          }
        }
      } catch (error) { if (active) setError(errorText(error)); }
      finally { if (active) setReady(true); }
    };
    void start();
    return () => { active = false; clean(); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (connected) void flushRevocation().catch(() => undefined);
    if (owner && connected) void refreshIdentity();
    if (owner && !connected) {
      setAuthorized(false);
      void readSecret(profileKey(owner)).then(value => {
        if (value && liveOwner.current === owner && !signedOut.current) setProfile(JSON.parse(value));
      }).catch(() => undefined);
    }
  }, [connected, owner, refreshIdentity, generation, ready]);

  async function signOut() {
    if (!owner) return;
    signedOut.current = true;
    setAuthorized(false); setSession(null); setLocalOwner(undefined); setProfile(undefined); setError('');
    setEndingSession(true);
    try {
      await writeIdentity(() => dropSecret(deviceIdentityKey));
      const client = await authClient();
      await client.auth.stopAutoRefresh();
      await disablePush(owner, true).catch(() => undefined);
      if (connected) void flushRevocation().catch(() => undefined);
      if (connected) await Promise.race([client.auth.signOut({ scope: 'local' }).catch(() => undefined), new Promise(resolve => setTimeout(resolve, 5000))]);
      await clearIdentity(owner);
    } catch (error) { setError(errorText(error)); } finally { setEndingSession(false); }
  }

  if (endingSession) return <Page><Busy label="Securing this device…" /></Page>;
  if (!ready) return <Page><Busy label="Opening CropWatch…" /></Page>;
  if (owner && (!profile || profile.id !== owner)) return <Page><Title title="Opening your workspace" />
    {error ? <><Message text={error} error /><Button label="Retry" onPress={() => { void refreshIdentity(); }} />
      <Button label="Sign out" tone="quiet" onPress={() => { void signOut(); }} /></> : <Busy />}
  </Page>;
  if (!profile || !owner) return <Auth available={connected} message={error} begin={value => {
    signedOut.current = false; setError(''); setSession(value); setAuthorized(false);
    void authClient().then(client => client.auth.startAutoRefresh()).catch(() => undefined);
  }} />;
  return <Workspace key={owner + ':' + profile.role} profile={profile} online={connected && authorized} signOut={signOut} refreshIdentity={refreshIdentity} />;
}

export default function App() {
  return <SafeAreaProvider><SafeAreaView style={s.safe}>
    <StatusBar barStyle="dark-content" />
    <Root />
  </SafeAreaView></SafeAreaProvider>;
}
