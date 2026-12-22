import { workspaceTools } from '../../public/assets/cropwatch-tools.js';
import { Text, bundledFonts } from './Typography';
import { useFonts } from 'expo-font';
import { BulletinBoard } from './Bulletins';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, BackHandler, Linking, Platform, Pressable, StatusBar, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import * as Network from 'expo-network';
import * as Notifications from 'expo-notifications';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { startFacebook, finishFacebook, pendingFacebook, cancelFacebook } from './facebook';
import { api, ApiError, authClient, clearAuthSession, deviceIdentityKey, origin, publicRequest, vaultNamespace } from './api';
import { useAndroidUpdate } from './androidUpdate';
import { clearSessionCache, clearUploadScratch, dropSecret, eraseDraft, eraseFile, loadDrafts, lockWorkspace, readSecret, storeDraft, writeSecret } from './device';
import { disablePush, enablePush, flushRevocation, pushEnabled, pushProjectId } from './push';
import { fromServer, isOnline, newDraft, sameDraftContents, serverDrafts, syncAccountDraft, synchronizeReport } from './sync';
import type { Draft, NoticeTarget, Profile, ServerDraft } from './contracts';
import { CaseView, IncidentList } from './Case';
import { Bantay, BantayButton, type BantayDestination } from './Bantay';
import { ConversationList, ConversationView, StartConversation } from './Conversations';
import { DraftList, Report } from './Report';
import { Accounts, Audit, Inbox, ProfileView } from './Workspace';
import { Icon } from './Icons';
import { CopyLanguage, isLanguage, languageOptions, useCopy, type Language } from './copy';
import { Folders } from './Folders';
import { Home } from './Home';
import { MonitoringMap } from './Map';
import { ContentPage } from './Content';
import { Analytics } from './Analytics';
import { ActionGrid, AuthField, Busy, Button, Card, KeyboardSafeArea, useKeyboardVisible, Message, Page, Select, Skeleton, Title, colors, errorText, pageWidth, s, useResource } from './ui';

const brand = require('../assets/brand.png');
import { FieldHero, FieldPhoto, TabMotion, navigationSound } from './Display';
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

// The launcher takes a real layout slot, outside the scroll view and its touch targets.
function BottomBar({ children, launcher }: { children?: ReactNode; launcher?: ReactNode }) {
  return <View style={{ width: '96%', maxWidth: pageWidth, alignSelf:'center', gap:4, marginBottom:4 }}>
    {launcher && <View style={{alignSelf:'flex-end', borderRadius:26, backgroundColor:colors.glass, borderTopRightRadius:6, borderBottomRightRadius:6}}>{launcher}</View>}
    {!!children && <View style={{flexDirection:'row'}}>{children}</View>}
  </View>;
}

function Auth({ available, begin, message, language, changeLanguage }: {
  available: boolean; begin: (session: Session) => void; message?: string;
  language: Language; changeLanguage: (language: Language) => void;
}) {
  const t = useCopy();
  const [register, setRegister] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [legal, setLegal] = useState<'privacy' | 'terms'>();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [info, setInfo] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [resend, setResend] = useState(false);
  const providers = useResource(() => available ? publicRequest<{facebook:boolean}>('/auth/providers') : Promise.resolve(undefined), [available]);
  const [browserPending, setBrowserPending] = useState(false);
  const beginRef=useRef(begin);
  beginRef.current=begin;
  useEffect(() => {
    let active=true;
    const handle = async (link:string) => {
      if (!link.startsWith('cropwatch://auth/facebook?')) return;
      setBusy(true);
      try { const session=await finishFacebook(link); if (session && active) beginRef.current(session); }
      catch (error) { if (active) setFeedback(errorText(error)); }
      finally { if (active) {setBusy(false); setBrowserPending(false);} }
    };
    const listener=Linking.addEventListener('url',event=>void handle(event.url));
    void (async () => {
      const waiting=await pendingFacebook();
      if (active && waiting) {
        setBrowserPending(true);
        const initial=await Linking.getInitialURL();
        if (active && initial) await handle(initial);
      }
    })().catch(()=>{ if (active) setFeedback('Start Facebook sign-in again.'); });
    return ()=>{active=false;listener.remove();};
  }, []);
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
        if (result.error.code === 'user_banned') throw new Error('This account is suspended. Contact your CropWatch Administrator.');
        throw result.error;
      }
      if (!result.data.session) throw new Error('CropWatch could not open a session.');
      setPassword(''); begin(result.data.session);
    } catch (error) { setFeedback(errorText(error)); }
    finally { setBusy(false); }
  }
  function showAccountForm(create: boolean) {
    setLegal(undefined); setRecovery(false); setRegister(create); setFeedback(''); setInfo('');
  }
  const keyboard = useKeyboardVisible();
  const [bantayOpen, setBantayOpen] = useState(false);
  const assistant = <Bantay open={bantayOpen} onClose={() => setBantayOpen(false)}
    signIn={() => showAccountForm(false)} register={() => showAccountForm(true)} />;
  const launcher = <BantayButton open={bantayOpen} onPress={() => setBantayOpen(true)} />;
  const { width, height, fontScale } = useWindowDimensions();
  const compact = height / fontScale < 760;
  const scrollLegal = width / fontScale < 310 || height < 460;
  const privacy = <Button label="Privacy policy" tone="quiet" onPress={() => setLegal('privacy')} />;
  const terms = <Button label="Terms of use" tone="quiet" onPress={() => setLegal('terms')} />;
  const guestBar = !keyboard && <BottomBar launcher={launcher} />;
  if (legal) return <>
    <ContentPage type={legal} back={() => setLegal(undefined)} />
    {guestBar}
    {assistant}
  </>;
  if (recovery) return <>
    <Page>
      <Title title="Forgot password?" />
      <Text style={s.muted}>{t("Request a secure password reset link for your existing CropWatch account.")}</Text>
      <Card title="Recover your account">
        <Text style={s.text}>{t("Open the recovery form in your browser. Request the link and open it in the same browser. Then return here and sign in with your new password.")}</Text>
        <Message text={feedback} error />
        <Button label="Open secure recovery" disabled={!available} onPress={() => {
          void Linking.openURL(origin + '/forgot-password').catch(() => setFeedback('CropWatch could not open the recovery page.'));
        }} />
        <Button label="Back to sign in" tone="quiet" onPress={() => { setFeedback(''); setRecovery(false); }} />
      </Card>
    </Page>
    {guestBar}
    {assistant}
  </>;
  return <View style={{ flex: 1, backgroundColor: colors.sage }}>
    {/* Keep the sign-in background independent of Android video surface recreation. */}
    {Platform.OS === 'android' ? <FieldPhoto /> : <FieldHero online={available} />}
    <Page centered>
      <View style={{ padding: compact ? 8 : 12, gap: 6, alignItems: 'center', backgroundColor: 'rgba(255,254,250,0.94)',
        borderColor: colors.line, borderWidth: 1, borderRadius: 23 }}>
        <View style={[s.row, { justifyContent: 'center' }]}>
          <Image source={brand} accessible={false} style={{ width: 36, height: 36, borderRadius: 10 }} contentFit="contain" />
          <Text accessibilityRole="header" style={[s.heading, { textAlign: 'center', flexShrink: 1 }]}>CropWatch Caraga</Text>
        </View>
        {!compact && <Text style={[s.muted, { color: colors.muted, textAlign:'center' }]}>{t("Report crop concerns and follow updates from your agriculture office.")}</Text>}
      </View>
    <Card>
      <Text accessibilityRole="header" style={s.subhead}>{t(register ? 'Create a Farmer account' : 'Sign in')}</Text>
      <Select label="Language on this device" value={language} options={languageOptions}
        translateOptions={false} onChange={value => { if (isLanguage(value)) changeLanguage(value); }} />
      <Message text={feedback || message || (!available ? 'Connect to sign in or create an account.' : '')} error={!!(feedback || message)} />
      <Message text={info} />
      {register && <>
        <AuthField icon="profile" label="Full name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
        <AuthField icon="phone" label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" maxLength={40} />
      </>}
      <AuthField icon="mail" label="Email address" value={email} onChangeText={setEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <AuthField icon="lock" label="Password" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} reveal={showPassword} onReveal={()=>setShowPassword(!showPassword)} autoCapitalize="none"
        autoComplete={register ? 'new-password' : 'current-password'} returnKeyType={register ? undefined : 'done'}
        onSubmitEditing={() => { if (!register && available && !busy && !browserPending) void authenticate(); }} />
      {register && <AuthField icon="lock" label="Confirm password" secureTextEntry value={confirmation} onChangeText={setConfirmation} />}
      <Button label={busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'} disabled={!available || busy || browserPending}
        onPress={() => { void authenticate(); }} />
      <Button label={register ? 'Back to sign in' : 'Create a Farmer account'} tone="secondary" disabled={busy} onPress={() => {
        setRegister(!register); setFeedback(''); setInfo('');
      }} />
      {browserPending ? <Button label="Cancel browser sign-in" tone="quiet" disabled={busy} onPress={async () => {
        try {await cancelFacebook();setBrowserPending(false);} catch(error){setFeedback(errorText(error));}
      }} /> : providers.data?.facebook && <Button icon="facebook" label="Continue with Facebook" tone="secondary" disabled={!available || busy}
        onPress={async () => { setBusy(true);setFeedback('');setBrowserPending(true);
          try { await startFacebook(); } catch(error){setFeedback(errorText(error));setBrowserPending(false);} finally{setBusy(false);}
        }} />}
      {!register && <>
        <Button label="Forgot password?" tone="quiet" onPress={() => { setFeedback(''); setRecovery(true); }} />
        {resend && <Button label="Resend confirmation email" tone="quiet" disabled={!available || busy} onPress={async () => {
          setBusy(true); setFeedback(''); setInfo('');
          try { setInfo((await publicRequest<{ message: string }>('/auth/resend', { method: 'POST', body: { email } })).message); }
          catch (error) { setFeedback(errorText(error)); } finally { setBusy(false); }
        }} />}
      </>}
    </Card>
    {scrollLegal && <View style={{ backgroundColor: colors.glass, borderRadius: 16 }}>
      <ActionGrid>{privacy}{terms}</ActionGrid>
    </View>}
    </Page>
    {!keyboard && <BottomBar launcher={launcher}>
      {!scrollLegal && <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 56,
        borderRadius: 16, backgroundColor: colors.glass }}>
        <View style={{ flex: 1 }}>{privacy}</View>
        <View style={{ flex: 1 }}>{terms}</View>
      </View>}
    </BottomBar>}
    {assistant}
  </View>;
}

type Screen = { name:'home'; priorities?:import('./Priorities').PriorityView }
  | { name:'profile'; confirmLogout?:boolean }
  | { name: 'menu' | 'explore' | 'folders' | 'drafts' | 'accounts' | 'audit' | 'newConversation'
  | 'map' | 'privacy' | 'terms' | 'analytics' }
  | {name:'resources';guide?:string}
  | { name: 'cases'; work?: 'unassigned' | 'unmatched'; status?: 'Submitted' }
  | { name: 'inbox'; scope?: 'farmer-replies' }
  | { name: 'advisories'; id?:string; fromInbox?:boolean }
  | { name: 'conversations' | 'assistant'; incident?: string }
  | { name: 'conversation'; id: string; incident?: string }
  | { name:'draft'; id:string }
  | { name:'case'; id:string; source?:string };
type WorkspaceProps = { profile: Profile; online: boolean; signOut: () => Promise<void>; refreshIdentity: () => Promise<void>; changeLanguage: (language: Language) => Promise<void> };
function Workspace({ profile, online, signOut, refreshIdentity, changeLanguage }: WorkspaceProps) {
  const owner = profile.id;
  const [screen, setScreen] = useState<Screen>(profile.contactRequired && online ? {name:'profile'} : {name:'home'});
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
  const accountSync = useRef<{ id: string; controller: AbortController } | null>(null);
  const discarding = useRef(new Set<string>());
  const current = useRef(true);
  const accessRefresh = useRef(0);
  const [accessVersion, setAccessVersion] = useState(0);
  const lastNotice = useRef('');
  const t = useCopy();
  const keyboard = useKeyboardVisible();
  const { width, height, fontScale } = useWindowDimensions();
  const [bantayOpen, setBantayOpen] = useState(false);
  const compactBrand = width / fontScale < 390;
  const showTabs = screen.name !== 'conversation' && screen.name !== 'assistant';
  const showLauncher = screen.name !== 'assistant';
  const tabSpace = (Math.min(width * .96, pageWidth) - 8) / fontScale;
  const wrapTabs = tabSpace < 240;
  const inlineTabs = wrapTabs ? tabSpace >= 196 : height < 460 && tabSpace >= 440;
  const unreadInbox = useResource(() => online
    ? api<{unread:number}>(owner,'/notifications?compact=1').catch(() => undefined) : Promise.resolve(undefined),[owner,online,accessVersion,screen.name]);
  const navItems = [
    { name: 'home', label: 'Home', icon: 'home' }, { name: 'cases', label: 'Reports', icon: 'reports' },
    { name: 'map', label: 'Map', icon: 'map' }, { name: 'conversations', label: 'Messages', icon: 'chat' },
  ] as const;
  const caseReturn = useRef<Screen>({ name: 'cases' });
  const draftReturn = useRef<Screen>({ name: 'drafts' });
  const show = (next: Screen) => { setMessage(''); setScreen(next); };
  const openCase = (id: string) => {
    caseReturn.current = ['home', 'inbox', 'map', 'drafts', 'conversation', 'analytics', 'advisories'].includes(screen.name) ? screen : { name: 'cases' };
    show({ name: 'case', id });
  };
  function backScreen() {
    if (screen.name === 'draft') show(draftReturn.current);
    else if (screen.name === 'case') show(caseReturn.current);
    else if (screen.name === 'advisories' && screen.fromInbox) show({name:'inbox'});
    else if (screen.name === 'advisories' && screen.id) show({name:'advisories'});
    else if (screen.name === 'conversation' || screen.name === 'assistant') show({ name: 'conversations', incident: screen.incident });
    else if (screen.name === 'newConversation') show({ name: 'conversations' });
    else if (screen.name === 'conversations' && screen.incident) show({ name: 'case', id: screen.incident });
    else show({ name: screen.name === 'privacy' || screen.name === 'terms' ? 'profile' : 'home' });
  }
  function goFromBantay(target: BantayDestination, guide?:string) {
    switch (target) {
      case 'profile': show({name:'profile'}); break;
      case 'newReport': createDraft(); break;
      case 'reports': show({ name: 'cases' }); break;
      case 'resources': show({ name: 'resources',guide }); break;
      case 'conversations': show({ name: 'conversations' }); break;
      case 'replies': show({ name: 'inbox', scope: 'farmer-replies' }); break;
      case 'newReports': show({ name: 'cases', status: 'Submitted' }); break;
      case 'unassigned': show({ name: 'cases', work: 'unassigned' }); break;
      case 'locations': show({ name: 'cases', work: 'unmatched' }); break;
    }
  }
  function openConversationTool(href: string) {
    const task = href.match(/^\/open\?task=([a-z]+)$/)?.[1];
    if (task) {
      const tool = workspaceTools(profile.role).find(([key]) => key === task);
      if (tool) return openConversationTool(tool[2]);
    }
    const [, incident] = href.match(/^\/incidents\/([a-f\d-]{36})(?:#case-actions)?$/i) || [];
    if (incident) return openCase(incident);
    if (href === '/farmer/report') return createDraft();
    if (href === '/' + profile.role + '/reports') return show({name:'cases'});
    if (href === '/knowledge') return show({name:'resources'});
    if (href === '/monitoring') return show({name:'map'});
    if (href === '/analytics') return show({name:'analytics'});
    if (href === '/administrator/users') return show({name:'accounts'});
    if (href === '/administrator/audit') return show({name:'audit'});
    if (href === '/folders') return show({name:'folders'});
    if (href === '/profile') return show({name:'profile'});
    if (href === '/notifications') return show({name:'inbox'});
    if (href === '/conversations') return show({name:'conversations'});
    if (href === '/' + profile.role) return show({name:'home'});
    if (href === '/support' || href === '/messenger/link' || href.startsWith('/open?task=') || href.startsWith('/knowledge/')) {
      void Linking.openURL(origin + href).catch(error => setMessage(errorText(error)));
    }
  }
  const persist = useCallback((change: Draft | (() => Draft | undefined)) => {
    const task = writing.current.then(async () => {
      let draft = typeof change === 'function' ? change() : change;
      if (!draft) return;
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
    pushEnabled(owner).then(enabled => { if (current.current) setPushOn(enabled); }).catch(() => undefined);
    return () => { current.current = false; app.remove(); syncing.current?.controller.abort(); accountSync.current?.controller.abort(); lockWorkspace(owner); };
  }, [owner, profile.role]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen.name === 'home') return false;
      backScreen();
      return true;
    });
    return () => back.remove();
  }, [screen]);

  useEffect(() => {
    if (!online || !foreground || draftsLoading || draftsError || syncing.current || profile.role !== 'farmer') return;
    const next = drafts.find(item => !item.folder && item.status === 'waiting' && !discarding.current.has(item.id));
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
      if (await pushEnabled(owner)) await enablePush(owner, false);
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
        const target = await api<NoticeTarget>(owner, '/notifications/' + notification + '/target');
        if (!live) return;
        if (target.incident_id) openCase(target.incident_id);
        else if (target.advisory_id && profile.fieldlensAdvisories) show({name:'advisories',id:target.advisory_id,fromInbox:true});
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
  }, [notification, owner, online, retryNotice, profile.fieldlensAdvisories]);

  async function refreshDrafts() {
    const result = await serverDrafts(owner);
    setSyncedCount(result.drafts.length);
    await writing.current;
    for (const item of result.drafts) {
      const own = getStored(item.submission_key);
      if (own?.folder || draftBusy(item.submission_key)) continue;
      if (!own || (own.status === 'saved' && item.version > own.version && (!own.pending || sameDraftContents(own, item.snapshot)))
          || (own.status === 'conflict' && !own.receipt && item.version >= own.version && sameDraftContents(own, item.snapshot))) {
        await useRemote(own, item);
      } else if (own.status === 'saved' && own.pending && item.version > own.version) {
        await persist(() => getStored(own.id) === own && !draftBusy(own.id)
          ? { ...own, status: 'conflict', error: 'The account copy has different edits. Compare the two versions.' } : undefined);
      }
    }
    const remoteKeys = new Set(result.drafts.map(item => item.submission_key));
    for (const local of draftsRef.current.filter(item => !item.folder && item.version && item.status === 'saved' && !remoteKeys.has(item.id))) {
      try {
        const response = await api<{ report: Draft['receipt'] }>(owner, '/submissions/' + local.id);
        if (!response.report) continue;
        await persist(() => getStored(local.id) !== local || draftBusy(local.id) ? undefined
          : local.pending ? { ...local, status: 'conflict', receipt: response.report,
            error: 'A report already exists for this draft. Review the submitted case and your saved copy.' }
          : { ...local, status: 'submitted', receipt: response.report, files: [], pending: false });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
        if (result.drafts.length < 50) await persist(() => getStored(local.id) === local && !draftBusy(local.id)
          ? { ...local, status: 'conflict', error: 'This synced draft is no longer on the server.' } : undefined);
      }
    }
  }
  function draftBusy(id: string) {
    return syncing.current?.id === id || accountSync.current?.id === id || discarding.current.has(id);
  }
  async function useRemote(own: Draft | undefined, record: ServerDraft, explicit = false) {
    const revised = fromServer(owner, record, own);
    await persist(() => {
      if (getStored(revised.id) === own && !draftBusy(revised.id)) return revised;
      if (explicit) throw new Error('This draft has changed. Check its current version and retry.');
    });
    if (getStored(revised.id) === revised) own?.files.filter(item => !revised.files.some(file => file.id === item.id)).forEach(item => eraseFile(owner, item));
  }
  function editableDraft(id: string) {
    const draft = getStored(id);
    if (!draft || draft.folder || !['saved', 'failed'].includes(draft.status) || discarding.current.has(id)) throw new Error('Open the current draft before editing.');
    return draft;
  }
  function editDraft(id: string, changes: Partial<Pick<Draft, 'fields' | 'files'>>) {
    if (accountSync.current?.id === id) return Promise.reject(new Error('The draft is syncing. Wait for it to finish.'));
    return persist(() => ({ ...editableDraft(id), ...changes, attempted: false, status: 'saved', pending: true,
      error: undefined, savedAt: new Date().toISOString() }));
  }
  async function syncDraft(draft: Draft) {
    if (accountSync.current) throw new Error('A draft is already syncing.');
    const controller = new AbortController();
    accountSync.current = { id: draft.id, controller };
    try {
      await writing.current;
      const currentDraft = { ...editableDraft(draft.id), fields: draft.fields, pending: true };
      await persist(currentDraft);
      await syncAccountDraft(owner, currentDraft, persist, controller.signal);
      if (controller.signal.aborted) throw new Error('Draft sync was interrupted.');
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) await persist({ ...(getStored(draft.id) || draft), status: 'conflict', error: error.message });
      throw error;
    } finally { accountSync.current = null; }
  }
  async function queueDraft(draft: Draft) {
    if (accountSync.current?.id === draft.id) throw new Error('The draft is syncing. Wait for it to finish.');
    await persist(() => ({ ...editableDraft(draft.id), fields: draft.fields, status: 'waiting', error: undefined,
      savedAt: new Date().toISOString() }));
  }
  async function moveDraft(draft: Draft, folder?: Draft['folder']) {
    await persist(() => {
      const stored=getStored(draft.id);
      if (!stored || stored.folder!==draft.folder || draftBusy(draft.id) || stored.status==='submitting'
          || stored.status==='submitted' || stored.version!==draft.version)
        throw new Error('This draft has changed. Reopen it and try again.');
      const edited = JSON.stringify(stored.fields)!==JSON.stringify(draft.fields);
      return { ...stored, folder, fields:draft.fields, pending:stored.pending || edited,
        status:stored.status==='waiting'?'saved':stored.status };
    });
    if (folder && screen.name==='draft') show({name:'drafts'});
  }
  async function discardDraft(draft: Draft) {
    if (draft.folder!=='trash' || getStored(draft.id)!==draft) throw new Error('This draft has changed. Reopen it and try again.');
    if (syncing.current?.id === draft.id || accountSync.current?.id === draft.id) throw new Error('Wait for the active upload before discarding this draft.');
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
      setDrafts(draftsRef.current);
    } finally { discarding.current.delete(draft.id); }
  }
  async function logout() {
    syncing.current?.controller.abort();
    accountSync.current?.controller.abort();
    await writing.current;
    await signOut();
  }
  function visitSite(path:string) {
    void Linking.openURL(origin+path).catch(error=>setMessage(errorText(error)));
  }
  function createDraft() {
    startReport({}, { name:'drafts' });
  }
  function startReport(fields:Draft['fields'],back:Screen) {
    if (draftsLoading || draftsError) { show({ name: 'drafts' }); return; }
    draftReturn.current = back;
    const initial = newDraft();
    Object.assign(initial.fields, fields);
    initial.fields.observed_on = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    void persist(initial).then(() => show({ name: 'draft', id: initial.id })).catch(error => setMessage(errorText(error)));
  }

  async function openConversationDraft(key: string) {
    if (profile.role !== 'farmer' || !online || draftsLoading || draftsError) throw new Error('Reconnect to open this report draft.');
    const { draft: remote } = await api<{ draft: ServerDraft & { report?: { id: string } | null } }>(
      owner, '/drafts/' + encodeURIComponent(key));
    if (!current.current) return;
    if (remote.report) { openCase(remote.report.id); return; }
    await writing.current;
    const own = getStored(key);
    if (own?.folder) { show({name:'folders'}); return; }
    if (!own || (own.status === 'saved' && !own.pending && remote.version > own.version)) {
      await useRemote(own, { ...remote, updated_at: remote.updated_at || new Date().toISOString() }, true);
    } else if (own.status === 'saved' && own.pending && remote.version > own.version) {
      await persist(() => getStored(key) === own && !draftBusy(key)
        ? { ...own, status: 'conflict', error: 'The account copy has different edits. Compare the two versions.' } : undefined);
    }
    if (current.current) {
      draftReturn.current = screen;
      show({ name: 'draft', id: key });
    }
  }

  const draft = screen.name === 'draft' ? getStored(screen.id) : undefined;
  const secondary = (screen.name !== 'profile' && screen.name !== 'inbox' && !navItems.some(item => item.name === screen.name))
    || (screen.name === 'conversations' && !!screen.incident);
  return <>
    <View style={{ display: keyboard && height < 460 ? 'none' : 'flex', backgroundColor: colors.glass, borderBottomWidth: 1, borderColor: colors.line }}>
    <View style={{ minHeight: 52, width: '100%', maxWidth: pageWidth, alignSelf: 'center',
      paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 3 }}>
      {secondary ? <Pressable accessibilityRole="button" accessibilityLabel={t('Back')} onPress={backScreen}
        style={{ width: 48, height: 48, justifyContent: 'center', alignItems: 'center' }}><Icon name="back" /></Pressable>
        : <Image source={brand} style={{ width: 32, height: 32, borderRadius: 9, marginLeft: 4 }} />}
      <Text accessibilityLabel="CropWatch Caraga" numberOfLines={1} adjustsFontSizeToFit
        style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: '800', color: colors.dark }}>
        {compactBrand ? 'CropWatch' : 'CropWatch Caraga'}
      </Text>
      {([{name:'inbox',label:'Inbox',icon:'bell'}, {name:'menu',label:'Profile menu',icon:'profile'}] as const).map(item => {
        const active = item.name === screen.name || (item.name === 'menu' && ['profile','folders','accounts','audit','privacy','terms'].includes(screen.name));
        const unread = item.name === 'inbox' ? unreadInbox.data?.unread : undefined;
        return <Pressable key={item.name} accessibilityRole="button" accessibilityState={{ selected: active }}
          accessibilityLabel={t(item.label) + (unread ? ', ' + t('{count} unread', { count: unread }) : '')}
          onPress={() => show({ name: item.name })} style={{ width: 48, height: 48, borderRadius: 12,
            alignItems: 'center', justifyContent: 'center', backgroundColor: active ? colors.sage : 'transparent' }}>
          <Icon name={item.icon} size={22} />
          {!!unread && <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
            style={{ position: 'absolute', right: 10, top: 9, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.leaf }} />}
        </Pressable>;
      })}
    </View>
    </View>
    {!online && <View style={{ backgroundColor: colors.gold, paddingHorizontal: 18, paddingVertical: 6 }}>
      <Text style={s.label}>{t(profile.role === 'farmer'
        ? 'Offline · Drafts are available on this device' : 'Offline · Reconnect to view current records')}</Text>
    </View>}
    {(message || (!online && notification)) && <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
      <Message text={message || 'Reconnect to open the case from this alert.'} error={!!message} />
      {!!notification && online && <Button label="Retry opening alert" tone="secondary" onPress={() => { setMessage(''); setRetryNotice(value => value + 1); }} />}
    </View>}
    <View style={{ flex: 1 }}>
    {screen.name === 'menu' && <Page>
      <Text style={s.heading}>{profile.full_name}</Text>
      <Card>
        <Button icon="home" label="Dashboard" onPress={()=>show({name:'home'})} />
        {profile.role==='farmer' && <Button icon="add" label="Report an incident" tone="secondary" onPress={createDraft} />}
        <Button icon="reports" label={profile.role==='farmer'?'My reports':profile.role==='technician'?'My assignments':'Case monitoring'} tone="secondary" onPress={()=>show({name:'cases'})} />
        {profile.role==='farmer' && <Button icon="clock" label="Saved drafts" tone="secondary" onPress={()=>show({name:'drafts'})} />}
        {profile.role!=='farmer' && <>
          <Button icon="map" label="Agricultural Monitoring Map" tone="secondary" onPress={()=>show({name:'map'})} />
          <Button icon="bars" label="Report analytics" tone="secondary" onPress={()=>show({name:'analytics'})} />
        </>}
        {profile.role==='administrator' && <>
          <Button icon="profile" label="Manage accounts" tone="secondary" onPress={()=>show({name:'accounts'})} />
          <Button icon="reports" label="Staff activity" tone="secondary" onPress={()=>show({name:'audit'})} />
        </>}
        {profile.fieldlensAdvisories && <Button icon="book" label="Agricultural advisories" tone="secondary" onPress={()=>show({name:'advisories'})} />}
        <Button icon="chat" label="Messages" tone="secondary" onPress={()=>show({name:'conversations'})} />
        <Button icon="archive" label="Archive and trash" tone="secondary" onPress={()=>show({name:'folders'})} />
        <Button icon="profile" label="Profile" tone="quiet" onPress={()=>show({name:'profile'})} />
        <Button icon="logout" label="Sign out" tone="quiet" onPress={()=>show({name:'profile',confirmLogout:true})} />
      </Card>
    </Page>}
    {screen.name === 'explore' && <Page>
      <Title title="Explore"/>
      <Card>
        <Button icon="map" label="Agricultural Monitoring Map" tone="secondary" onPress={()=>show({name:'map'})} />
        <Button icon="leaf" label="Crop & Pest Directory" tone="secondary" onPress={()=>show({name:'resources'})} />
        <Button icon="radio" label="Caraga Agricultural Coverage" tone="secondary" onPress={()=>visitSite('/coverage')} />
        <Button icon="bars" label="Agricultural Insights" tone="secondary" onPress={()=>profile.role==='farmer'
          ? visitSite('/coverage#insights') : show({name:'analytics'})} />
        <Button icon="phone" label="CropWatch for Android" tone="secondary" onPress={()=>visitSite('/android')} />
      </Card>
    </Page>}
    {screen.name === 'folders' && <Folders owner={owner} online={online} drafts={drafts} moveDraft={moveDraft} discard={discardDraft} />}
    {screen.name === 'home' && <Home profile={profile} online={online} drafts={drafts.filter(d=>!d.folder)}
      priorities={screen.priorities} openPriority={(id,source,priorities)=>{
        caseReturn.current={name:'home',priorities};
        show({name:'case',id,source});
      }} openCase={openCase} go={name => name==='how' ? visitSite('/#how-it-works') : show({ name })} refreshVersion={accessVersion} />}
    {screen.name === 'map' && <MonitoringMap profile={profile} online={online} openCase={openCase}
      refreshVersion={accessVersion} />}
    {screen.name === 'analytics' && profile.role !== 'farmer' && <Analytics openCase={openCase} owner={owner} online={online}
      openAdvisories={profile.fieldlensAdvisories ? ()=>show({name:'advisories'}) : undefined} admin={profile.role === 'administrator'} />}
    {screen.name === 'advisories' && <Page>
      <Title title="Agricultural advisories" />
      {online && profile.fieldlensAdvisories ? <BulletinBoard owner={owner} role={profile.role} id={screen.id}
        openCase={openCase} startReport={fields=>startReport(fields,screen)}
        changeId={id=>show({name:'advisories',id})} /> : <Message text={online ? 'Advisory requests are temporarily unavailable.' : 'Connect to load advisories.'} />}
    </Page>}
    {(screen.name === 'resources' || screen.name === 'privacy' || screen.name === 'terms') &&
      <ContentPage profile={profile} online={online} key={screen.name==='resources'?screen.guide || 'resources':screen.name}
        initialGuide={screen.name==='resources'?screen.guide:undefined} type={screen.name} back={backScreen} />}
    {screen.name === 'cases' && <IncidentList key={accessVersion + ':' + (screen.work || screen.status || '')}
      profile={profile} online={online} open={openCase} start={createDraft} work={screen.work} initialStatus={screen.status} />}
    {screen.name === 'case' && <CaseView key={screen.id} source={screen.source} profile={profile} id={screen.id} online={online} refreshVersion={accessVersion}
      openConversations={() => show({ name: 'conversations', incident: screen.id })} />}
    {screen.name === 'conversations' && <ConversationList key={screen.incident || 'all'} profile={profile} online={online} incident={screen.incident}
      open={id => show({ name: 'conversation', id, incident: screen.incident })} start={() => show({ name: 'newConversation' })} />}
    {screen.name === 'newConversation' && profile.role === 'farmer' && <StartConversation profile={profile} online={online}
      open={id => show({ name: 'conversation', id })} />}
    {screen.name === 'conversation' && <ConversationView key={screen.id} profile={profile} online={online} id={screen.id}
      accessVersion={accessVersion} openCase={openCase} openDraft={openConversationDraft} openTool={openConversationTool} />}
    {screen.name === 'drafts' && profile.role === 'farmer' && (draftsLoading ? <Page><Title title="Saved drafts" /><Skeleton label="Unlocking drafts…" /></Page>
      : draftsError ? <Page><Title title="Saved drafts" /><Message text={draftsError} error />
        <Button label="Retry opening drafts" onPress={async () => {
          setDraftsLoading(true);
          try { const data = await loadDrafts(owner); draftsRef.current = data; setDrafts(data); setDraftsError(''); }
          catch (error) { setDraftsError(errorText(error)); } finally { setDraftsLoading(false); }
        }} /></Page> : <DraftList folders={()=>show({name:'folders'})} drafts={drafts.filter(d=>!d.folder)} online={online} refresh={refreshDrafts} create={createDraft} open={id => { draftReturn.current = { name: 'drafts' }; show({ name: 'draft', id }); }} syncedCount={syncedCount} />)}
    {screen.name === 'draft' && draft && <Report study={profile.fieldlensStudy} coach={profile.fieldlensCoach}
      key={draft.id} owner={owner} draft={draft} online={online} progress={progress}
      edit={changes => editDraft(draft.id, changes)} close={() => show(draftReturn.current)} sync={syncDraft} queue={queueDraft} moveDraft={moveDraft} openCase={openCase}
      findServer={async (item) => (await serverDrafts(owner)).drafts.find(record => record.submission_key === item.id)}
      useServer={(current, remote) => useRemote(current, remote, true)} />}
    {screen.name === 'inbox' && <Inbox key={accessVersion + ':' + (screen.scope || '')} owner={owner} online={online} openCase={openCase} initialScope={screen.scope}
      openAdvisory={profile.fieldlensAdvisories ? id=>show({name:'advisories',id,fromInbox:true}) : undefined}
      />}
    {screen.name === 'profile' && <ProfileView confirmLogout={screen.confirmLogout} owner={owner} online={online} foreground={foreground} pushOn={pushOn} signOut={logout} refreshIdentity={refreshIdentity}
      openContent={name => show({ name })} language={profile.language || 'en'} changeLanguage={changeLanguage} changePush={async enabled => {
        if (enabled) {
          try { await enablePush(owner, true); }
          finally { if (current.current) setPushOn(await pushEnabled(owner)); }
        }
        else { setPushOn(false); await disablePush(owner, !online); }
      }} />}
    {screen.name === 'accounts' && profile.role === 'administrator' && <Accounts owner={owner} online={online} />}
    {screen.name === 'audit' && profile.role === 'administrator' && <Audit owner={owner} online={online} />}
    <Bantay inline={screen.name === 'assistant'} open={bantayOpen} onClose={() => setBantayOpen(false)} key={owner + ':' + profile.role} role={profile.role} owner={owner} navigate={goFromBantay}
      caseId={screen.name === 'case' ? screen.id : undefined} thread={screen.name === 'conversation' ? screen.id : undefined}
      inConversation={['conversations','conversation','newConversation','assistant'].includes(screen.name)} openCase={openCase} />
    </View>
    {!keyboard && (showTabs || showLauncher) && <BottomBar launcher={showLauncher &&
      <BantayButton open={bantayOpen} onPress={() => setBantayOpen(true)} />}>
      {showTabs && <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: 'row', flexWrap: wrapTabs ? 'wrap' : 'nowrap',
        borderWidth: 1, borderColor: '#729582', backgroundColor: 'rgba(17,52,38,0.97)', padding: 3, gap: 3, borderRadius: 16 }}>
        {navItems.map((item,index) => {
          const selected = screen.name === item.name || (item.name === 'cases' && ['case','drafts','draft'].includes(screen.name))
            || (item.name === 'conversations' && screen.name === 'newConversation');
          return <Pressable key={item.name} accessibilityRole="tab" accessibilityLabel={t(item.label)} accessibilityState={{ selected }}
            onPress={() => { navigationSound(index / Math.max(navItems.length-1,1)*2-1); show({ name: item.name }); }}
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: wrapTabs ? '48%' : 'auto', minWidth: 48, minHeight: 48,
              flexDirection: inlineTabs ? 'row' : 'column', gap: inlineTabs ? 6 : 2, paddingVertical: 4,
              paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 12,
              backgroundColor: selected ? '#d3e9ae' : 'transparent' }}>
            <TabMotion selected={selected}>
              <Icon name={item.icon} size={20} color={selected ? '#173c2a' : '#e5f0e7'} />
            </TabMotion>
            <Text style={{ color: selected ? '#173c2a' : '#e5f0e7', fontSize: 12, flexShrink: 1, minWidth: 0,
              fontWeight: selected ? '800' : '600', textAlign: 'center' }}>{t(item.label)}</Text>
          </Pressable>;
        })}
      </View>}
    </BottomBar>}
  </>;
}

const interfaceLanguageKey = 'cropwatch.interface-language.' + vaultNamespace;
function Root() {
  const [deviceLanguage, setDeviceLanguage] = useState<Language>('en');
  const connected = useConnection();
  const [session, setSession] = useState<Session | null>(null);
  const [localOwner, setLocalOwner] = useState<string>();
  const [profile, setProfile] = useState<Profile>();
  const [authorized, setAuthorized] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [startupAttempt, setStartupAttempt] = useState(0);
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

  const clearIdentity = useCallback((id: string, reason: 'expired' | 'forbidden' | 'sign-out') => writeIdentity(async () => {
    await dropSecret(deviceIdentityKey);
    await dropSecret(profileKey(id));
    await clearAuthSession();
    await clearSessionCache(id, reason).catch(() => undefined);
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
        await disablePush(owner, true, true).catch(() => undefined);
        await clearIdentity(owner, error.status === 401 ? 'expired' : 'forbidden').catch(() => undefined);
        setError('Your session ended. Sign in again or contact your Administrator if the account was suspended.');
        setEndingSession(false);
      } else setError(errorText(error));
    }
  }, [owner, clearIdentity, writeIdentity]);

  useEffect(() => {
    let active = true;
    let clean = () => {};
    const timer = setTimeout(() => {
      if (active) setStartupError('CropWatch is taking longer than expected to open.');
    }, 18_000);
    const start = async () => {
      try {
        try { clearUploadScratch(); } catch { /* Requests also clear their temporary files on completion. */ }
        const localLanguage = await readSecret(interfaceLanguageKey).catch(() => null);
        if (active && isLanguage(localLanguage)) setDeviceLanguage(localLanguage);
        const remembered = await readSecret(deviceIdentityKey);
        if (!active) return;
        if (remembered && idPattern.test(remembered)) {
          setLocalOwner(remembered);
          const value = await readSecret(profileKey(remembered)).catch(() => null);
          if (value && active) setProfile(JSON.parse(value));
        }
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
        if (await onlineState()) {
          const result = await client.auth.getSession();
          if (active && !signedOut.current) {
            setSession(result.data.session);
            if (AppState.currentState === 'active') void client.auth.startAutoRefresh();
          }
        }
      } catch (error) { if (active) setError(errorText(error)); }
      finally { clearTimeout(timer); if (active) setReady(true); }
    };
    void start();
    return () => { active = false; clearTimeout(timer); clean(); };
  }, [startupAttempt]);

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

  useEffect(() => {
    if (!ready || !connected || !owner || profile?.id === owner || error) return;
    const timer = setTimeout(() => setError('Checking your session took too long. Try again.'), 18_000);
    return () => clearTimeout(timer);
  }, [ready, connected, owner, profile, error]);

  async function signOut() {
    if (!owner) return;
    signedOut.current = true;
    setAuthorized(false); setSession(null); setLocalOwner(undefined); setProfile(undefined); setError('');
    setEndingSession(true);
    try {
      await writeIdentity(() => dropSecret(deviceIdentityKey));
      const client = await authClient();
      await client.auth.stopAutoRefresh();
      await disablePush(owner, true, true).catch(() => undefined);
      if (connected) void flushRevocation().catch(() => undefined);
      if (connected) await Promise.race([client.auth.signOut({ scope: 'local' }).catch(() => undefined), new Promise(resolve => setTimeout(resolve, 5000))]);
      await clearIdentity(owner, 'sign-out');
    } catch (error) { setError(errorText(error)); } finally { setEndingSession(false); }
  }

  async function changeAccountLanguage(language: Language) {
    if (!owner || !profile || profile.id !== owner) return;
    await api(owner, '/account/language', { method: 'PATCH', body: { language } });
    if (liveOwner.current !== owner || signedOut.current) return;
    setProfile(current => current?.id === owner ? { ...current, language } : current);
    setDeviceLanguage(language);
    await writeIdentity(async () => {
      if (liveOwner.current !== owner || signedOut.current) return;
      await writeSecret(interfaceLanguageKey, language);
      await writeSecret(profileKey(owner), JSON.stringify({ ...profile, language }));
    }).catch(() => undefined);
  }

  const language = profile?.id === owner && isLanguage(profile?.language) ? profile.language : deviceLanguage;
  useAndroidUpdate(ready && connected && !endingSession, language);
  const wrap = (content: ReactNode) => <CopyLanguage.Provider value={language}>{content}</CopyLanguage.Provider>;
  if (endingSession) return wrap(<Page><Busy label="Securing this device…" /></Page>);
  if (!ready) return wrap(<Page>{startupError ? <>
    <Message text={startupError} error />
    <Button label="Retry" onPress={() => { setStartupError(''); setStartupAttempt(value => value + 1); }} />
  </> : <Skeleton label="Opening CropWatch…" variant="detail" />}</Page>);
  if (owner && (!profile || profile.id !== owner)) return wrap(<Page><Title title="Opening your workspace" />
    {!connected || error ? <>
      <Message text={connected ? error : 'Reconnect to unlock your workspace. Saved drafts stay on this device.'} error={connected} />
      {connected && <Button label="Retry" onPress={() => { setError(''); void refreshIdentity(); }} />}
      <Button label="Sign out" tone="quiet" onPress={() => { void signOut(); }} />
    </> : <Skeleton label="Opening your workspace" variant="detail" />}
  </Page>);
  if (!profile || !owner) return wrap(<Auth available={connected} message={error}
    language={deviceLanguage} changeLanguage={next => {
      setDeviceLanguage(next);
      void writeIdentity(() => writeSecret(interfaceLanguageKey, next)).catch(() => undefined);
    }} begin={value => {
    signedOut.current = false; setError(''); setSession(value); setAuthorized(false);
    void authClient().then(client => client.auth.startAutoRefresh()).catch(() => undefined);
  }} />);
  return wrap(<Workspace key={owner + ':' + profile.role} profile={profile} online={connected && authorized}
    signOut={signOut} refreshIdentity={refreshIdentity} changeLanguage={changeAccountLanguage} />);
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts(bundledFonts);
  if (!fontsLoaded && !fontError) return <SafeAreaProvider><SafeAreaView style={s.safe}><Busy label="Loading…" /></SafeAreaView></SafeAreaProvider>;
  return <SafeAreaProvider>
    <KeyboardSafeArea>
      <StatusBar barStyle="dark-content" />
      <Root />
    </KeyboardSafeArea>
  </SafeAreaProvider>;
}
