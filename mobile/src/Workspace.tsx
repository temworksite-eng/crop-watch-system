import { BulletinBoard } from './Bulletins';
import { DisplayOptions } from './Display';
import { QuietHours } from './AlertOptions';
import { useCopy } from "./copy";
import { useState } from 'react';
import { Alert, Linking, Pressable, Switch, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { api, apiUrl, getAccess } from './api';
import { uploadAvatar } from './sync';
import { pushProjectId } from './push';
import { Icon } from './Icons';
import type { Account, AuditEvent, DirectoryUser, Notice, Page as ResultPage, Profile, Role } from './contracts';
import { Badge, Busy, Button, Card, Field, Message, Page, Select, Skeleton, Title, colors, dateText, errorText, roleName, s, useResource } from './ui';

export function ProfileView({ owner, online, pushOn, changePush, signOut, refreshIdentity, openContent }: {
  owner: string; online: boolean; pushOn: boolean; changePush: (enabled: boolean) => Promise<void>;
  signOut: () => Promise<void>; refreshIdentity: () => Promise<void>;
  openContent: (name: 'resources' | 'privacy' | 'terms') => void;
}) {
  const result = useResource(signal => online ? api<Account>(owner, '/account', { signal }) : Promise.resolve(undefined), [owner, online]);
  return <Page><Title title="Profile" />
    {online && result.loading && <Skeleton label="Loading profile…" variant="detail" />}
    {!online && <Message text="Connect to view or edit your current profile." />}
    {online && result.error && <><Message text={result.error} error /><Button label="Retry profile" tone="secondary" onPress={result.refresh} /></>}
    {online && result.data && <ProfileForm account={result.data} onSave={async () => { await refreshIdentity(); result.refresh(); }} />}
    <Card title="Device settings">
      <DisplayOptions />
      <Text style={s.muted}>Allow Android to show a generic alert for case activity. Activity Inbox keeps the full record.</Text>
      <PushToggle pushOn={pushOn} change={changePush} online={online} owner={owner} />
    </Card>
    <PasswordChange owner={owner} online={online} />
    <Card title="Resources and account">
      <Button label="Knowledge Center" icon="book" tone="secondary" onPress={() => openContent('resources')} />
      <Button label="Privacy policy" tone="quiet" onPress={() => openContent('privacy')} />
      <Button label="Terms of use" tone="quiet" onPress={() => openContent('terms')} />
      <Button label="Sign out" tone="danger" onPress={() => Alert.alert('Sign out of CropWatch?', 'Saved drafts will be available after you sign back into this account.',
        [{ text: 'Stay signed in', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => { void signOut(); } }])} />
    </Card>
  </Page>;
}

function PasswordChange({ owner, online }: { owner: string; online: boolean }) {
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
      <Text style={s.muted}>Use at least 10 characters.</Text>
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

function PushToggle({ pushOn, change, online, owner }: { pushOn: boolean; change: (next: boolean) => Promise<void>; online: boolean; owner: string }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const available = useResource(() => online && pushProjectId ? api<{ available: boolean }>(owner, '/push/settings') : Promise.resolve(undefined), [owner, online]);
  return <>
    {available.loading && online && !!pushProjectId && <Busy label="Checking mobile alerts…" />}
    {pushOn && <Badge>Registered on this phone</Badge>}
    {!pushProjectId && <Message text="Mobile alerts are awaiting a configured Android build." />}
    {!!pushProjectId && online && available.data && !available.data.available && <Message text="Mobile alerts are awaiting server configuration." />}
    {available.error && <><Message text={available.error} error /><Button label="Retry" tone="quiet" onPress={available.refresh} /></>}
    {(available.data?.available || pushOn) && <Button label={busy ? 'Updating device alerts…' : pushOn ? 'Turn off mobile alerts' : 'Enable mobile alerts'}
      tone="secondary" disabled={busy || (!online && !pushOn)} onPress={async () => {
        setBusy(true); setFeedback('');
        try { await change(!pushOn); setFeedback(pushOn ? 'Mobile alerts were turned off.' : 'This phone is registered for mobile alerts.'); }
        catch (error) { setFeedback(errorText(error)); } finally { setBusy(false); }
      }} />}
    <Message text={feedback} />
    {online && available.data?.available && <QuietHours owner={owner} />}
    {feedback.includes('permission') && <Button label="Open Android notification settings" tone="quiet" onPress={() => {
      void Linking.openSettings().catch(() => setFeedback('Open the CropWatch app settings in Android.'));
    }} />}
  </>;
}

function ProfileForm({ account, onSave }: { account: Account; onSave: () => Promise<void> }) {
  const { profile, preferences } = account;
  const [name, setName] = useState(profile.full_name);
  const [phone, setPhone] = useState(preferences.phone ?? '');
  const [language, setLanguage] = useState(preferences.language);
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
      {picture.data ? <Image source={picture.data} cachePolicy="none" accessibilityLabel="Profile picture" style={{ width: 68, height: 68, borderRadius: 34 }} />
        : <View style={{ borderRadius: 34, height: 68, width: 68, backgroundColor: colors.sage, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={s.subhead}>{profile.full_name.slice(0, 1).toUpperCase()}</Text>
        </View>}
      <View style={{ flex: 1, minWidth: 140, gap: 4 }}><Text style={s.subhead}>{profile.full_name}</Text><Badge>{roleName[profile.role]}</Badge></View>
    </View>
    <View style={s.row}><Button label="Change picture" tone="secondary" disabled={busy} onPress={() => { void changePicture(); }} />
      {!!picture.data && <Button label="Remove picture" tone="quiet" disabled={busy} onPress={() => Alert.alert(
        'Remove profile picture?', 'CropWatch will display your initials.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Remove', style: 'destructive', onPress: async () => {
            setBusy(true); setError(''); setMessage('');
            try { await api(profile.id, '/account/avatar', { method: 'DELETE' }); picture.refresh(); setMessage('Profile picture removed.'); }
            catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
          } },
        ],
      )} />}
    </View>
  </Card>
  <Card title="About">
    <Text style={s.label}>Email</Text><Text style={s.text}>{account.email || 'Email unavailable'}</Text>
    {editing ? <>
      <Field label="Full name" value={name} onChangeText={setName} maxLength={80} editable={!busy} />
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={40} editable={!busy} />
      <Select label="Interface language" value={language} options={[
        { label: 'English', value: 'en' }, { label: 'Filipino', value: 'fil' }, { label: 'Cebuano', value: 'ceb' },
      ]} onChange={value => setLanguage(value as Account['preferences']['language'])} disabled={busy} />
      <View style={s.row}><Text style={s.label}>Case update preference</Text>
        <Switch accessibilityLabel="Case update preference" value={caseUpdates} onValueChange={setCaseUpdates} disabled={busy} /></View>
      <Button label="Save profile" disabled={busy} onPress={() => { void save(); }} />
    </> : <>
      <Text style={s.label}>Phone number</Text><Text style={s.text}>{preferences.phone || 'Add a contact number to work on reports.'}</Text>
      <Button label="Edit profile" tone="secondary" disabled={busy} onPress={() => setEditing(true)} />
    </>}
    <Message text={error || message} error={Boolean(error)} />
  </Card></>;
}

export function Inbox({ owner, online, openCase, openStation, announcements, admin }: {
  owner: string; online: boolean; openCase: (id: string) => void; openStation: (id:string) => void; announcements:boolean; admin:boolean;
}) {
  const [page, setPage] = useState(1);
  const t = useCopy();
  const [filter, setFilter] = useState('');
  const [scope,setScope] = useState(announcements?'announcements':'');
  const [message, setMessage] = useState('');
  const result = useResource(async signal => {
    if (online) return api<ResultPage<Notice>>(owner, '/notifications?' + new URLSearchParams({ page: String(page), state: filter, scope }).toString(), { signal });
  }, [owner, page, filter, scope, online]);
  const mark = (body: { id?: string; read?: boolean }) => api(owner, '/notifications/read', { method: 'POST', body });
  async function open(item: Notice) {
    setMessage('');
    try {
      if (!item.incident_id && !item.station_id) {
        await mark({ id: item.id }); result.refresh(); return;
      }
      const target = await api<import('./contracts').NoticeTarget>(owner, '/notifications/' + item.id + '/target');
      if (!item.read_at) await mark({ id: item.id });
      if (target.station_id) openStation(target.station_id);
      else if (target.incident_id) openCase(target.incident_id);
    } catch (error) { setMessage(errorText(error)); }
  }
  const cards = online ? result.data?.items : [];
  return <Page><Title title="Activity inbox" subtitle={result.data?.unread ? result.data.unread + ' unread updates' : undefined} />
    <View style={s.row}>
      <Button label="Mark all read" tone="secondary" disabled={!online || !result.data?.unread} onPress={async () => {
        try { await mark({}); setPage(1); result.refresh(); } catch (error) { setMessage(errorText(error)); }
      }} />
      <Button label="Refresh" tone="quiet" disabled={!online || result.loading} onPress={result.refresh} />
    </View>
    {scope === 'announcements' && online && <BulletinBoard owner={owner} admin={admin} />}
    <View style={s.row}>{[['','All'],['reports','My reports'],['updates','Updates'],['announcements','Announcements']].map(([key,label]) =>
      <Button key={key} tone={scope===key?'primary':'secondary'} label={label} onPress={() => { setScope(key);setPage(1); }} />)}
    </View>
    <Select label="Notification filter" value={filter} options={[{ label: 'All updates', value: '' },
      { label: 'Unread', value: 'unread' }, { label: 'Read', value: 'read' }]} onChange={value => { setPage(1); setFilter(value); }} />
    {result.loading && online && <Skeleton label="Loading notifications…" />}
    {!online && <Message text="Your inbox will refresh when CropWatch reconnects." />}
    <Message text={online ? result.error || message : undefined} error />
    {cards?.map(item => <View key={item.id} style={{ borderRadius: 16, padding: 4, borderWidth: 1,
      borderColor: item.read_at ? colors.line : colors.leaf, backgroundColor: item.read_at ? colors.white : colors.sage }}>
      <Pressable accessibilityRole="button" accessibilityHint={item.incident_id ? 'Checks your access and opens the report' : 'Marks this update as read'}
        onPress={() => { void open(item); }} style={{ padding: 10, minHeight: 60, flexDirection: 'row', alignItems: 'flex-start', gap: 11 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.white }}>
          <Icon name={item.station_id ? 'radio' : item.event_type === 'mao_advisory' ? 'book' : item.read_at ? 'inbox' : 'bell'} size={20} />
        </View>
        <View style={{ flex: 1, gap: 6 }}>
          <Text style={s.label}>{item.event_type === 'mao_advisory' ? item.title : t(item.title)}</Text>
          <Text style={s.text}>{item.event_type === 'mao_advisory' ? item.message : t(item.message)}</Text>
          <View style={s.row}><Text style={s.muted}>
            {new Date(item.created_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })}
          </Text>{item.reference_number && !item.message.includes(item.reference_number) && <Badge>{item.reference_number}</Badge>}
          {!item.read_at && <Badge>Unread</Badge>}</View>
        </View>
        {(item.incident_id || item.station_id) && <Icon name="next" size={17} />}
      </Pressable>
      {item.read_at && <Button label="Mark unread" tone="quiet" onPress={async () => {
        try { await mark({ id: item.id, read: false }); result.refresh(); } catch (error) { setMessage(errorText(error)); }
      }} />}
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
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<DirectoryUser>();
  const [resultMessage, setResultMessage] = useState('');
  const result = useResource(signal => online ? api<ResultPage<DirectoryUser>>(owner,
    '/admin/users?page=' + page + '&q=' + encodeURIComponent(query), { signal }) : Promise.resolve(undefined), [owner, page, query, online]);
  if (!online) return <Page><Title title="Manage accounts" /><Message text="Connect to manage account access." /></Page>;
  return <Page><Title title="Manage accounts" />
    {selected ? <AccountEditor key={selected.id} owner={owner} user={selected} cancel={() => setSelected(undefined)}
      saved={() => { setSelected(undefined); setResultMessage('Account access updated.'); result.refresh(); }} /> : <>
      <Field label="Search accounts" value={search} onChangeText={setSearch} maxLength={60} />
      <Button label="Search" tone="secondary" onPress={() => { setQuery(search.trim()); setPage(1); result.refresh(); }} />
      <Message text={result.error || resultMessage} error={!!result.error} />
      {result.loading && <Skeleton label="Loading accounts…" />}
      {result.error && <Button label="Retry" tone="secondary" onPress={result.refresh} />}
      {result.data?.items.length === 0 && <Text style={s.muted}>No accounts match this search.</Text>}
      {result.data?.items.map(user => <Card key={user.id} title={user.full_name}>
        <Text style={s.text}>{roleName[user.role]} · {user.active ? 'Active' : 'Inactive'}</Text>
        <Button label={'Manage ' + user.full_name} onPress={() => setSelected(user)} tone="secondary" />
      </Card>)}
      <Pager current={page} pages={result.data?.pages || 1} change={setPage} />
    </>}
  </Page>;
}
function AccountEditor({ owner, user, cancel, saved }: { owner: string; user: DirectoryUser; cancel: () => void; saved: () => void }) {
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
  return <Card title={user.full_name}>
    <Select label="Role" value={role} options={Object.entries(roleName).map(([value, label]) => ({ value, label }))}
      onChange={value => setRole(value as Role)} disabled={busy} />
    <View style={s.row}><Text style={s.label}>Active account</Text>
      <Switch accessibilityLabel="Active account" value={active} onValueChange={setActive} disabled={busy} /></View>
    <Field label="Reason for access change" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} />
    <Message text={message} error />
    <Button label="Review change" disabled={busy || reason.trim().length < 3 || (role === user.role && active === user.active)}
      onPress={() => Alert.alert('Change account access?', user.full_name + ' will be ' + (active ? 'active' : 'inactive') + ' as ' + roleName[role] + '.',
        [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm change', onPress: () => { void save(); } }])} />
    <Button label="Back to accounts" tone="quiet" disabled={busy} onPress={cancel} />
  </Card>;
}
export function Audit({ owner, online }: { owner: string; online: boolean }) {
  const [page, setPage] = useState(1);
  const result = useResource(signal => online ? api<ResultPage<AuditEvent>>(owner, '/admin/audit?page=' + page, { signal })
    : Promise.resolve(undefined), [owner, page, online]);
  if (!online) return <Page><Title title="Staff activity" /><Message text="Connect to load staff activity." /></Page>;
  return <Page><Title title="Staff activity" />
    {result.loading && <Skeleton label="Loading staff activity…" />}
    <Message text={result.error} error />
    {result.error && <Button label="Retry activity" tone="secondary" onPress={result.refresh} />}
    {result.data?.items.map(item => <Card key={item.id} title={item.action.replaceAll('_', ' ')}>
      <Text style={s.text}>{item.actor?.full_name || 'CropWatch'}{item.subject?.full_name ? ' · ' + item.subject.full_name : ''}</Text>
      <Text style={s.muted}>{dateText(item.created_at)}</Text>
      {!!item.details?.reason && <Text style={s.muted}>{String(item.details.reason)}</Text>}
    </Card>)}
    {result.data?.items.length === 0 && <Text style={s.muted}>No staff activity recorded.</Text>}
    <Pager current={page} pages={result.data?.pages || 1} change={setPage} />
  </Page>;
}
