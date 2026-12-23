import { RefreshSource } from './Refresh';
import { Pressable } from './Interactions';
import { ItemMenu } from './Folders';
import { Text } from './Typography';
import { DisplayOptions } from './Display';
import { useDates, useCopy, CopyLanguage, isLanguage, type Language } from "./copy";
import { useContext, useState } from 'react';
import { Alert, Linking, Modal, Platform, ScrollView, Switch, View } from 'react-native';
import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { api, apiUrl, getAccess } from './api';
import { uploadAvatar } from './sync';
import { caseUpdatesChannel, deviceAlertSettings, pushProjectId } from './push';
import { Icon } from './Icons';
import type { Account, AuditEvent, DirectoryUser, Notice, Page as ResultPage, Profile, Role } from './contracts';
import { LanguageRadios, ActionGrid, Badge, Busy, Button, Card, Field, Message, Page, Select, Skeleton, Title, colors, errorText, roleName, s, useResource } from './ui';

export function ProfileView({ confirmLogout, owner, online, foreground, pushOn, changePush, signOut, refreshIdentity, openContent, language, changeLanguage }: {
  confirmLogout?:boolean; owner: string; online: boolean; foreground: boolean; pushOn: boolean; changePush: (enabled: boolean) => Promise<void>;
  signOut: () => Promise<void>; refreshIdentity: () => Promise<void>;
  openContent: (name: 'folders' | 'resources' | 'privacy' | 'terms') => void;
  language: Language; changeLanguage: (language: Language) => Promise<void>;
}) {
  const t = useCopy();
  const [languageBusy, setLanguageBusy] = useState(false);
  const [languageStatus, setLanguageStatus] = useState<{ text: string; error?: boolean }>();
  async function saveLanguage(value: string) {
    if (!isLanguage(value) || value === language || languageBusy) return;
    setLanguageBusy(true);
    setLanguageStatus(undefined);
    try {
      await changeLanguage(value);
      setLanguageStatus({ text: 'Language saved.' });
    } catch (error) { setLanguageStatus({ text: errorText(error), error: true }); }
    finally { setLanguageBusy(false); }
  }
  const [confirmSignOut, setConfirmSignOut] = useState(!!confirmLogout);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const result = useResource(signal => online ? api<Account>(owner, '/account', { signal }) : Promise.resolve(undefined), [owner, online]);
  const dismissSignOut = () => { if (!signingOut) setConfirmSignOut(false); };
  return <><Page onRefresh={online ? result.pull : undefined}>
    <Title title="Profile" />
    {online && result.loading && <Skeleton label="Loading profile…" variant="detail" />}
    {!online && <Message text="Connect to view or edit your current profile." />}
    {online && result.error && <><Message text={result.error} error /><Button label="Retry profile" tone="secondary" onPress={result.refresh} /></>}
    {online && result.data && <ProfileForm account={result.data} onSave={async () => { await refreshIdentity(); result.refresh(); }} />}
    {online && <MessengerSettings owner={owner} foreground={foreground} />}
    <Card title="Device settings">
    <LanguageRadios label="Interface language" value={language} disabled={!online || languageBusy} onChange={value => { void saveLanguage(value); }} />
      <Message text={languageStatus?.text} error={languageStatus?.error} />
      <DisplayOptions />
      <Text style={s.muted}>{t("Allow Android to show a generic alert for case activity. Activity Inbox keeps the full record.")}</Text>
      <PushToggle pushOn={pushOn} change={changePush} online={online} foreground={foreground} owner={owner} />
    </Card>
    <PasswordChange owner={owner} online={online} />
    <Card title="Resources and account">
      <ActionGrid>
      <Button label="Archive and trash" icon="archive" tone="secondary" onPress={() => openContent('folders')} />
      <Button label="Privacy policy" icon="shield" tone="secondary" onPress={() => openContent('privacy')} />
      <Button label="Terms of use" icon="reports" tone="secondary" onPress={() => openContent('terms')} />
      <Button label="Sign out" icon="logout" tone="danger" onPress={() => { setSignOutError(''); setConfirmSignOut(true); }} />
      </ActionGrid>
    </Card>
  </Page>
    <Modal transparent animationType="fade" visible={confirmSignOut} onRequestClose={dismissSignOut}>
      <ScrollView style={{ backgroundColor: 'rgba(18, 44, 32, 0.62)' }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22 }} bounces={false}>
        <View accessibilityViewIsModal style={[s.card, { width: '100%', maxWidth: 390, alignSelf: 'center',
          backgroundColor: colors.white, padding: 22, gap: 16 }]}>
          <Image source={require('../assets/brand.png')} style={{ width: 46, height: 46, borderRadius: 12 }} />
          <Title title="Sign out of CropWatch?" subtitle="Saved drafts will be available after you sign back into this account." />
          <Message text={signOutError} error />
          <View style={{ gap: 8 }}>
            <Button label="Stay signed in" onPress={dismissSignOut} disabled={signingOut} />
            <Button label={signingOut ? 'Signing out…' : 'Sign out'} icon="logout" tone="secondary" disabled={signingOut}
              onPress={async () => {
                setSigningOut(true); setSignOutError('');
                try { await signOut(); setConfirmSignOut(false); }
                catch (error) { setSignOutError(errorText(error)); }
                finally { setSigningOut(false); }
              }} />
          </View>
        </View>
      </ScrollView>
    </Modal>
  </>;
}

function MessengerSettings({owner,foreground}: {owner:string;foreground:boolean}) {
  const t = useCopy();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const { data, loading, error:loadError, refresh } = useResource(async signal => {
    if (foreground) return api<{linked:boolean;pageUrl:string}>(owner,'/messenger/link',{signal});
  }, [owner,foreground],true);
  async function disconnect() {
    setBusy(true);
    setError('');
    try {
      await api(owner,'/messenger/link',{method:'DELETE'});
      refresh();
    } catch (problem) { setError(errorText(problem)); }
    finally { setBusy(false); }
  }
  return <Card title="Facebook Messenger">
    {data && <>
      <Text style={s.label}>{t(data.linked ? 'Messenger is connected.' : 'Messenger is not connected.')}</Text>
      <Text style={s.muted}>{t(data.linked ? 'Eligible conversations sync through the CropWatch Page. Private Bantay chats stay in CropWatch.'
        : 'Send “link” in Messenger, open the link, sign in to this account and confirm in Messenger.')}</Text>
      <View style={s.row}>
        <Button label={data.linked ? 'Open Messenger' : 'Connect Messenger'} tone="secondary" disabled={loading || busy}
          onPress={() => { if (/^https:\/\/m\.me\/\d+$/.test(data.pageUrl)) {
            Linking.openURL(data.pageUrl).catch(() => setError('Could not open this link.'));
          } else setError('Could not open this link.'); }} />
        {data.linked && <Button label="Disconnect Messenger" tone="quiet" disabled={loading || busy}
          onPress={() => Alert.alert(t('Disconnect Messenger?'),t('Message sync will stop. Your sign-in methods will stay the same.'),[
            {text:t('Cancel'),style:'cancel'}, {text:t('Disconnect'),style:'destructive',onPress:() => void disconnect()},
          ])} />}
      </View>
    </>}
    {loading && !data && <Busy label="Checking Messenger…" />}
    <Message text={error || loadError} error />
    <RefreshSource reload={refresh} disabled={loading || busy} />
  </Card>;
}

function PasswordChange({ owner, online }: { owner: string; online: boolean }) {
  const t = useCopy();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState(false);
  function clear() {
    setCurrent(''); setPassword(''); setConfirmation(''); setOpen(false);
  }
  return <Card title="Password">
    <Button label={open ? 'Cancel password change' : 'Change password'} tone="secondary" disabled={!online || saving}
      onPress={() => { setFeedback(''); if (open) clear(); else setOpen(true); }} />
    {open && <>
      <Field label="Current password" secureTextEntry value={current} onChangeText={setCurrent} autoComplete="current-password" />
      <Field label="New password" secureTextEntry value={password} onChangeText={setPassword} autoComplete="new-password" />
      <Field label="Confirm new password" secureTextEntry value={confirmation} onChangeText={setConfirmation} />
      <Text style={s.muted}>{t("Use at least 10 characters.")}</Text>
      <Button label="Save new password" disabled={!online || saving || !current || password.length < 10 || password !== confirmation}
        onPress={async () => {
          setSaving(true); setFeedback('');
          try {
            await api(owner, '/account/password', { method: 'POST', body: { current_password: current, password } });
            clear(); setError(false); setFeedback('Your password was changed.');
          } catch (problem) { setError(true); setFeedback(errorText(problem)); } finally { setSaving(false); }
        }} />
    </>}
    <Message text={feedback} error={error} />
  </Card>;
}

function PushToggle({ pushOn, change, online, foreground, owner }: {
  pushOn: boolean; change: (next: boolean) => Promise<void>; online: boolean; foreground: boolean; owner: string;
}) {
  const t = useCopy();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [failed, setFailed] = useState(false);
  const available = useResource(() => online && pushProjectId ? api<{ available: boolean }>(owner, '/push/settings') : Promise.resolve(undefined), [owner, online]);
  const device = useResource(() => foreground && pushProjectId ? deviceAlertSettings() : Promise.resolve(undefined), [foreground, pushOn], true);
  const blocked = device.data?.blocked;
  async function openAlertSettings() {
    const packageName = Constants.expoConfig?.android?.package;
    try {
      if (Platform.OS === 'android' && packageName && !blocked) {
        await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [
          { key: 'android.provider.extra.APP_PACKAGE', value: packageName },
          { key: 'android.provider.extra.CHANNEL_ID', value: caseUpdatesChannel },
        ]);
        return;
      }
    } catch { /* Manufacturer variants may only support the app settings screen. */ }
    await Linking.openSettings().catch(() => { setFailed(true); setFeedback('Open the CropWatch app settings in Android.'); });
  }
  return <>
    {available.loading && online && !!pushProjectId && <Busy label="Checking mobile alerts…" />}
    {pushOn && <Badge warm={blocked}>{t(blocked ? 'Android alerts blocked' : 'Mobile alerts enabled')}</Badge>}
    {pushOn && blocked && <Message text="Allow CropWatch notifications and turn on Case updates in Android settings." />}
    {pushOn && !blocked && device.data?.bannerLimited && <Message text="For pop-up alerts, set CropWatch case updates to Alerting, choose a sound, and enable Pop on screen if available." />}
    {!pushProjectId && <Message text="Mobile alerts are awaiting a configured Android build." />}
    {!!pushProjectId && online && available.data && !available.data.available && <Message text="Mobile alerts are awaiting server configuration." />}
    {available.error && <><Message text={available.error} error /><Button label="Retry" tone="quiet" onPress={available.refresh} /></>}
    {(available.data?.available || pushOn) && <Button label={busy ? 'Updating device alerts…' : pushOn ? 'Turn off mobile alerts' : 'Enable mobile alerts'}
      icon="bell" selected={pushOn} tone={pushOn ? "primary" : "secondary"} disabled={busy || (!online && !pushOn)} onPress={async () => {
        setBusy(true); setFeedback(''); setFailed(false);
        try { await change(!pushOn); setFeedback(pushOn ? 'Mobile alerts were turned off.' : 'This phone is registered for mobile alerts.'); }
        catch (error) { setFailed(true); setFeedback(errorText(error)); }
        finally { device.refresh(); setBusy(false); }
      }} />}
    <Message text={feedback} error={failed} />
    {(pushOn || (failed && blocked)) && <Button label="Open Android notification settings" tone="quiet" onPress={openAlertSettings} />}
  </>;
}

function ProfileForm({ account, onSave }: { account: Account; onSave: () => Promise<void> }) {
  const t = useCopy();
  const { profile, preferences } = account;
  const [name, setName] = useState(profile.full_name);
  const [phone, setPhone] = useState(preferences.phone ?? '');
  const language = useContext(CopyLanguage);
  const [caseUpdates, setCaseUpdates] = useState(preferences.case_updates);
  const [editing, setEditing] = useState(!phone);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const picture = useResource(async () => {
    const { person } = await api<{ person: Profile }>(profile.id, '/profiles/' + profile.id);
    if (!person.avatar_updated_at) return undefined;
    const session = await getAccess(profile.id);
    return { uri: apiUrl('/profiles/' + profile.id + '/avatar?v=' + encodeURIComponent(person.avatar_updated_at)),
      headers: { Authorization: 'Bearer ' + session.access_token } };
  }, [profile.id]);
  async function changePicture() {
    setBusy(true); setError(''); setMessage('');
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.85 });
      if (picked.canceled) return;
      const image = picked.assets[0];
      const file = new File(image.uri);
      try {
        if (file.size > 5 * 1024 ** 2) throw new Error('Choose an image smaller than 5 MB.');
        const mimeType = image.mimeType || (image.uri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
        await uploadAvatar(profile.id, image.uri, mimeType);
        setMessage('Profile picture saved.'); picture.refresh();
      } finally {
        if (image.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/')) && file.exists) file.delete();
      }
    } catch (problem) { setError(errorText(problem)); }
    finally { setBusy(false); }
  }
  async function save() {
    setBusy(true); setError(''); setMessage('');
    try {
      await api(profile.id, '/account', { method: 'PATCH', body: { full_name: name, phone, language, case_updates: caseUpdates } });
      setEditing(false); setMessage('Profile saved.'); await onSave();
    } catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
  }
  return <><Card>
    <View style={[s.row, { paddingVertical: 8 }]}>
      {picture.data ? <Image source={picture.data} cachePolicy="none" accessibilityLabel={t("Profile picture")} style={{ width: 68, height: 68, borderRadius: 34 }} />
        : <View style={{ borderRadius: 34, height: 68, width: 68, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={s.subhead}>{profile.full_name.slice(0, 1).toUpperCase()}</Text>
        </View>}
      <View style={{ flex: 1, minWidth: 140, gap: 4 }}><Text style={s.subhead}>{profile.full_name}</Text><Badge>{t(roleName[profile.role])}</Badge></View>
    </View>
    {editing && <ActionGrid><Button label="Change picture" tone="secondary" disabled={busy} onPress={() => { void changePicture(); }} />
      {!!picture.data && <Button label="Remove picture" tone="quiet" disabled={busy} onPress={() => Alert.alert(
        t('Remove profile picture?'), t('CropWatch will display your initials.'), [
          { text: t('Cancel'), style: 'cancel' },
          { text: t('Remove'), style: 'destructive', onPress: async () => {
            setBusy(true); setError(''); setMessage('');
            try { await api(profile.id, '/account/avatar', { method: 'DELETE' }); picture.refresh(); setMessage('Profile picture removed.'); }
            catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
          } },
        ],
      )} />}
    </ActionGrid>}
  </Card>
  <Card title="About">
    <Text style={s.label}>{t("Email")}</Text><Text style={s.text}>{account.email || t('Email unavailable')}</Text>
    {editing ? <>
      <Field label="Full name" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={40} editable={!busy} />
      <View style={s.row}>
        <Switch accessibilityLabel={t("Case update preference")} value={caseUpdates} onValueChange={setCaseUpdates} disabled={busy} />
        <Text style={[s.label,{flex:1}]}>{t("Case update preference")}</Text>
      </View>
      <Button label="Save profile" disabled={busy} onPress={() => { void save(); }} />
      <Button label="Cancel" tone="quiet" disabled={busy} onPress={() => { setEditing(false); setName(profile.full_name); setPhone(preferences.phone || ''); setCaseUpdates(preferences.case_updates); }} />
    </> : <>
      <Text style={s.label}>{t("Phone number")}</Text><Text style={s.text}>{preferences.phone || t('Add a contact number to work on reports.')}</Text>
      <Button label="Edit profile" tone="secondary" disabled={busy} onPress={() => setEditing(true)} />
    </>}
    <Message text={error || message} error={Boolean(error)} />
  </Card></>;
}

export function Inbox({ owner, online, openCase, initialScope, openAdvisory }: {
  openAdvisory?: (id:string) => void;
  initialScope?: 'farmer-replies';
  owner: string; online: boolean; openCase: (id: string) => void;
}) {
  const dateText = useDates();
  const [page, setPage] = useState(1);
  const t = useCopy();
  const [filter, setFilter] = useState('');
  const [scope,setScope] = useState<string>(initialScope || '');
  const [message, setMessage] = useState('');
  const result = useResource(async signal => {
    if (online) return api<ResultPage<Notice>>(owner, '/notifications?' + new URLSearchParams({ page: String(page), state: filter, scope }).toString(), { signal });
  }, [owner, page, filter, scope, online]);
  const mark = (body: { id?: string; read?: boolean }) => api(owner, '/notifications/read', { method: 'POST', body });
  async function open(item: Notice) {
    setMessage('');
    try {
      if (!item.incident_id) {
        await mark({ id: item.id });
        if (item.advisory_id && openAdvisory) openAdvisory(item.advisory_id);
        else result.refresh();
        return;
      }
      const target = await api<import('./contracts').NoticeTarget>(owner, '/notifications/' + item.id + '/target');
      if (!item.read_at) await mark({ id: item.id });
      if (target.incident_id) openCase(target.incident_id);
    } catch (error) { setMessage(errorText(error)); }
  }
  const cards = online ? result.data?.items : [];
  return <Page onRefresh={online ? result.pull : undefined}><Title title="Activity inbox" subtitle={result.data?.unread ? result.data.unread + ' unread updates' : undefined} />
      <Button label="Mark all read" tone="secondary" disabled={!online || !result.data?.unread} onPress={async () => {
        try { await mark({}); setPage(1); result.refresh(); } catch (error) { setMessage(errorText(error)); }
      }} />
    <ActionGrid>{[['','All'],['reports','My reports'],['updates','Updates'],
      ...(openAdvisory ? [['announcements','Agricultural advisories']] : [])].map(([key,label]) =>
      <Button key={key} tone={scope===key?'primary':'secondary'} selected={scope===key} label={label} onPress={() => { setScope(key);setPage(1); }} />)}
    </ActionGrid>
    <Select label="Notification filter" value={filter} options={[{ label: 'All updates', value: '' },
      { label: 'Unread', value: 'unread' }, { label: 'Read', value: 'read' }]} onChange={value => { setPage(1); setFilter(value); }} />
    {result.loading && online && <Skeleton label="Loading notifications…" />}
    {!online && <Message text="Your inbox will refresh when CropWatch reconnects." />}
    <Message text={online ? result.error || message : undefined} error />
    {cards?.map(item => <View key={item.id} style={{ borderRadius: 16, padding: 4, borderWidth: 1,
      borderColor: item.read_at ? colors.line : colors.leaf, backgroundColor: item.read_at ? colors.white : colors.sage }}>
      <Pressable accessibilityRole="button" accessibilityHint={t(item.incident_id ? 'Checks your access and opens the report' : item.advisory_id && openAdvisory ? 'Open advisory' : 'Marks this update as read')}
        onPress={() => { void open(item); }} style={{ padding: 10, minHeight: 60, flexDirection: 'row', alignItems: 'flex-start', gap: 11 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}>
          <Icon name={item.read_at ? 'inbox' : 'bell'} size={20} />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={s.label}>{item.event_type === 'mao_advisory' ? item.title : t(item.title)}</Text>
          <Text style={s.text}>{item.event_type === 'mao_advisory' ? item.message : t(item.message)}</Text>
          <View style={s.row}><Text style={s.muted}>
            {dateText(item.created_at, 'both')}
          </Text>{item.reference_number && !item.message.includes(item.reference_number) && <Badge>{item.reference_number}</Badge>}
          {!item.read_at && <Badge>{t("Unread")}</Badge>}</View>
        </View>
        {item.incident_id && <Icon name="next" size={17} />}
      </Pressable>
      <View style={[s.row,{justifyContent:'flex-end'}]}>
      {online && <ItemMenu pinned={!!item.pinned_at} kind="notification" owner={owner} id={item.id} changed={result.refresh} />}
      {item.read_at && <Button label="Mark unread" tone="quiet" onPress={async () => {
        try { await mark({ id: item.id, read: false }); result.refresh(); } catch (error) { setMessage(errorText(error)); }
      }} />}
      </View>
    </View>)}
    {online && result.data?.items.length === 0 && <Message text="No updates match this view." />}
    <Pager current={page} pages={result.data?.pages || 1} change={setPage} />
  </Page>;
}
function Pager({ current, pages, change }: { current: number; pages: number; change: (page: number) => void }) {
  return pages > 1 ? <View style={s.row}>
    <Button label="Previous page" tone="quiet" disabled={current <= 1} onPress={() => change(current - 1)} />
    <Button label="Next page" tone="secondary" disabled={current >= pages} onPress={() => change(current + 1)} />
  </View> : null;
}
export function Accounts({ owner, online }: { owner: string; online: boolean }) {
  const t = useCopy();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<DirectoryUser>();
  const [resultMessage, setResultMessage] = useState('');
  const result = useResource(signal => online ? api<ResultPage<DirectoryUser>>(owner,
    '/admin/users?page=' + page + '&q=' + encodeURIComponent(query), { signal }) : Promise.resolve(undefined), [owner, page, query, online]);
  if (!online) return <Page onRefresh={selected ? undefined : result.pull}><Title title="Manage accounts" /><Message text="Connect to manage account access." /></Page>;
  return <Page onRefresh={selected ? undefined : result.pull}><Title title="Manage accounts" />
    {selected ? <AccountEditor key={selected.id} owner={owner} user={selected} cancel={() => setSelected(undefined)}
      saved={() => { setSelected(undefined); setResultMessage('Account access updated.'); result.refresh(); }} /> : <>
      <Field label="Search accounts" value={search} onChangeText={setSearch} maxLength={60} />
      <Button label="Search" tone="secondary" onPress={() => { setQuery(search.trim()); setPage(1); result.refresh(); }} />
      <Message text={result.error || resultMessage} error={!!result.error} />
      {result.loading && <Skeleton label="Loading accounts…" />}
      {result.error && <Button label="Retry" tone="secondary" onPress={result.refresh} />}
      {result.data?.items.length === 0 && <Text style={s.muted}>{t("No accounts match this search.")}</Text>}
      {result.data?.items.map(user => <Card key={user.id} title={user.full_name} literal>
        <Text style={s.text}>{t(roleName[user.role])} · {t(user.active ? 'Active' : 'Inactive')}</Text>
        <Button label={t('Manage {name}', { name:user.full_name })} onPress={() => setSelected(user)} tone="secondary" />
      </Card>)}
      <Pager current={page} pages={result.data?.pages || 1} change={setPage} />
    </>}
  </Page>;
}
function AccountEditor({ owner, user, cancel, saved }: { owner: string; user: DirectoryUser; cancel: () => void; saved: () => void }) {
  const t = useCopy();
  const [role, setRole] = useState(user.role);
  const [active, setActive] = useState(user.active);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true); setMessage('');
    try {
      await api(owner, '/admin/users/' + user.id, { method: 'PATCH', body: { role, active, reason, confirmed: true } });
      saved();
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  return <Card title={user.full_name} literal>
    <Select label="Role" value={role} options={Object.entries(roleName).map(([value, label]) => ({ value, label }))}
      onChange={value => setRole(value as Role)} disabled={busy} />
    <View style={s.row}>
      <Switch accessibilityLabel={t("Active account")} value={active} onValueChange={setActive} disabled={busy} />
      <Text style={[s.label,{flex:1}]}>{t("Active account")}</Text>
    </View>
    <Field label="Reason for access change" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} />
    <Message text={message} error />
    <Button label="Review change" disabled={busy || reason.trim().length < 3 || (role === user.role && active === user.active)}
      onPress={() => Alert.alert(t('Change account access?'), t(active ? '{name} will be active as {role}.' : '{name} will be inactive as {role}.', { name: user.full_name, role: t(roleName[role]) }),
        [{ text: t('Cancel'), style: 'cancel' }, { text: t('Confirm change'), onPress: () => { void save(); } }])} />
    <Button label="Back to accounts" tone="quiet" disabled={busy} onPress={cancel} />
  </Card>;
}
const auditLabels: Record<string, string> = {
  account_changed: 'Account access changed',
  contact_updated: 'Profile updated',
  messenger_link: 'Messenger linked',
  messenger_unlink: 'Messenger disconnected',
  messenger_guest_transfer: 'Guest transfer completed',
  messenger_guest_consent: 'Guest consent recorded',
  messenger_report_confirmed: 'Messenger report confirmed',
};

export function Audit({ owner, online }: { owner: string; online: boolean }) {
  const dateText = useDates();
  const t = useCopy();
  const [page, setPage] = useState(1);
  const result = useResource(signal => online ? api<ResultPage<AuditEvent>>(owner, '/admin/audit?page=' + page, { signal })
    : Promise.resolve(undefined), [owner, page, online]);
  if (!online) return <Page onRefresh={result.pull}><Title title="Staff activity" /><Message text="Connect to load staff activity." /></Page>;
  return <Page onRefresh={result.pull}><Title title="Staff activity" />
    {result.loading && <Skeleton label="Loading staff activity…" />}
    <Message text={result.error} error />
    {result.error && <Button label="Retry activity" tone="secondary" onPress={result.refresh} />}
    {result.data?.items.map(item => <Card key={item.id} title={auditLabels[item.action] || 'Staff activity recorded'}>
      {!auditLabels[item.action] && <Text style={s.muted}>{item.action}</Text>}
      <Text style={s.text}>{item.actor?.full_name || 'CropWatch'}{item.subject?.full_name ? ' · ' + item.subject.full_name : ''}</Text>
      <Text style={s.muted}>{dateText(item.created_at)}</Text>
      {!!item.details?.reason && <Text style={s.muted}>{String(item.details.reason)}</Text>}
    </Card>)}
    {result.data?.items.length === 0 && <Text style={s.muted}>{t("No staff activity recorded.")}</Text>}
    <Pager current={page} pages={result.data?.pages || 1} change={setPage} />
  </Page>;
}
