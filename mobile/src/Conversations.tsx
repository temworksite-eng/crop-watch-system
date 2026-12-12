import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { randomUUID } from 'expo-crypto';
import * as Picker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { api, apiUrl, ApiError, getAccess } from './api';
import type { LocalFile, Profile } from './contracts';
import { useDates, useCopy } from './copy';
import { eraseFile, holdFile } from './device';
import { Icon } from './Icons';
import { cleanTemp } from './PhotoTools';
import { uploadFile } from './sync';
import { Text, TextInput } from './Typography';
import { ActionGrid, Button, Card, Field, Message, Page, Select, Skeleton, StatusPill, Title, colors, roleName, errorText, s, useResource } from './ui';

type Kind = 'message' | 'question' | 'update';
type Conversation = {
  preview: string; unread: number; avatar_updated_at?: string; farmer_id: string;
  id: string; subject: string; farmer_name: string; updated_at: string;
  technician_id: string | null; technician_name: string | null;
  incident_id: string | null; reference_number: string | null; crop: string | null;
  status: string | null; draft_key: string | null;
};
type Entry = {
  id: string; sender_id: string | null; sender_name: string | null; body: string; kind: Kind;
  sender_role: Profile['role']; messenger_state?: string; sent_at: string; photo_name: string | null;
};
type Thread = { conversation: Conversation; messages: Entry[]; more: boolean };
type ProfileProps = { profile: Profile; online: boolean };
const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const kindLabels = { question: 'Request for more information', update: 'Farmer update' };
const pathFor = (id: string) => '/conversations/' + encodeURIComponent(id);
const messageLength = (text: string) => Array.from(text.trim()).length;

const receipts: Record<string,string> = {sent:'Accepted by Meta', delivered:'Delivered on Messenger',
  read:'Read on Messenger', restricted:'Messenger restricted', failed:'Messenger send failed',
  uncertain:'Delivery unknown', pending:'Queued', sending:'Sending'};

function useVisibleRefresh(enabled: boolean, refresh: () => void) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') latest.current(); }, 12_000);
    const sub = AppState.addEventListener('change', state => { if (state === 'active') latest.current(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [enabled]);
}
const participant = (item: Conversation, profile: Profile) =>
  profile.role === 'farmer' ? item.technician_name || 'Agriculture office' : item.farmer_name;

function Avatar({item,profile}: {item:Conversation;profile:Profile}) {
  const id = profile.role === 'farmer' ? item.technician_id : item.farmer_id;
  const [failed, setFailed] = useState(false);
  const token = useResource(async () => item.avatar_updated_at && id ? (await getAccess(profile.id)).access_token : null,
    [profile.id,id,item.avatar_updated_at]);
  const initials = participant(item,profile).split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase();
  return <View style={{width:44,height:44,borderRadius:22,justifyContent:'center',alignItems:'center',backgroundColor:colors.sage,overflow:'hidden'}}>
    <Text style={s.label}>{initials}</Text>
    {!failed && token.data && <Image source={{uri:apiUrl('/profiles/' + id + '/avatar'),headers:{Authorization:'Bearer ' + token.data}}}
      cachePolicy="none" onError={() => setFailed(true)} style={{position:'absolute',width:44,height:44}} />}
  </View>;
}

export function ConversationList({ profile, online, incident, open, start }: ProfileProps & {
  incident?: string; open: (id: string) => void; start: () => void;
}) {
  const t = useCopy();
  const [page, setPage] = useState(1);
  const [text,setText] = useState('');
  const [query,setQuery] = useState('');
  const [filter,setFilter] = useState('all');
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(text.trim()); setPage(1); },300);
    return () => clearTimeout(timer);
  },[text]);
  const data = useResource(async signal => {
    if (!online) return;
    const params = new URLSearchParams({ page: String(page), q:query, filter });
    if (incident) params.set('incident', incident);
    return api<{ items: Conversation[]; more: boolean }>(profile.id, '/conversations?' + params.toString(), { signal });
  }, [profile.id, online, incident, page, query, filter], true);
  useVisibleRefresh(online && !data.loading,data.refresh);
  if (!online) return <Page><Title title="Conversations" /><Message text="Connect to open Conversations." /></Page>;
  return <Page>
    <Title title={incident ? 'Report conversations' : 'Conversations'} />
    <ActionGrid>
      {profile.role === 'farmer' && !incident && <Button label="New conversation" icon="add" onPress={start} />}
      <Button label="Refresh" tone="secondary" onPress={data.refresh} disabled={data.loading} />
    </ActionGrid>
    <TextInput placeholder={t("Search conversations")} accessibilityLabel={t("Search conversations")} value={text} onChangeText={setText}
      maxLength={80} style={[s.text,{paddingHorizontal:16,backgroundColor:colors.white,borderRadius:24,minHeight:48}]} />
    <View style={s.row}>
      {['All','Unread','Reports'].map(label => <Button key={label} label={label} selected={filter===label.toLowerCase()}
        onPress={() => { setPage(1); setFilter(label.toLowerCase()); }} tone={filter===label.toLowerCase()?'primary':'quiet'} />)}
    </View>
    {data.loading && !data.data && <Skeleton label="Loading conversations…" />}
    <Message text={data.error} error />
    {data.data?.items.length === 0 && <Message text="There are no conversations here yet." />}
    {data.data?.items.map(item => <ConversationRow key={item.id} profile={profile} item={item} open={open} />)}
    <ActionGrid>
      {page > 1 && <Button label="Previous" tone="secondary" onPress={() => setPage(page - 1)} disabled={data.loading} />}
      {data.data?.more && <Button label="Next" tone="secondary" onPress={() => setPage(page + 1)} disabled={data.loading} />}
    </ActionGrid>
  </Page>;
}

function ConversationRow({ profile, item, open }: Pick<ProfileProps, 'profile'> & { item: Conversation; open: (id: string) => void }) {
  const dateText = useDates();
  const t = useCopy();
  return <Pressable accessibilityRole="button" onPress={() => open(item.id)} style={[s.card, { flexDirection: 'row', alignItems: 'center', minHeight: 64 }]}>
    <Avatar item={item} profile={profile} />
    <View style={{ flex: 1, gap: 2 }}>
      <Text numberOfLines={1} style={s.label}>{profile.role === 'farmer' && !item.technician_name ? t('Agriculture office') : participant(item,profile)}</Text>
      <Text numberOfLines={1} style={s.text}>{item.subject}</Text>
      <Text numberOfLines={1} style={item.unread ? s.label : s.muted}>{item.preview}</Text>
      <Text style={s.muted}>{item.reference_number || (item.draft_key ? t('Draft awaiting farmer review') + ' · ' : '')} {dateText(item.updated_at)}</Text>
    </View>
    {item.unread > 0 ? <Text accessibilityLabel={t('{count} unread', { count: item.unread })} style={{backgroundColor:colors.forest,
      borderRadius:15,color:colors.white,paddingHorizontal:9,paddingVertical:4}}>{item.unread}</Text> : <Icon name="next" size={18} />}
  </Pressable>;
}

export function StartConversation({ profile, online, open }: ProfileProps & { open: (id: string) => void }) {
  const [id] = useState(randomUUID);
  return <Page>
    <Title title="New conversation" subtitle="Send a question or photo to the agriculture office." />
    <Composer profile={profile} online={online} id={id} starting onSent={() => open(id)} />
  </Page>;
}

export function ConversationView({ profile, online, id, accessVersion, openCase, openDraft }: ProfileProps & {
  id: string; accessVersion: number; openCase: (id: string) => void; openDraft: (key: string) => Promise<void>;
}) {
  const dateText = useDates();
  const path = pathFor(id);
  const [details, setDetails] = useState(false);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearEnd = useRef(true);
  const lastRead = useRef<string | undefined>(undefined);
  const latest = useRef<Thread | undefined>(undefined);
  const data = useResource(async signal => {
    if (!online) { latest.current=undefined; return; }
    try {
      const result = await api<Thread>(profile.id, path, {signal});
      if (signal.aborted) return;
      const old = latest.current;
      if (old && result.more && result.messages.some(entry => entry.id === old.messages.at(-1)?.id)) {
        const byId = new Map([...old.messages, ...result.messages].map(entry => [entry.id,entry]));
        result.messages = Array.from(byId.values());
        result.more = old.more;
      } else if (old && result.more) setHistory(undefined);
      latest.current = result;
      return result;
    } catch (e) {
      if (e instanceof ApiError && [401,403,404].includes(e.status)) { latest.current=undefined; setHistory(undefined); }
      else if (latest.current && !signal.aborted) { setFeedback(errorText(e)); return latest.current; }
      throw e;
    }
  },[profile.id, online, path, accessVersion],true);
  const [history, setHistory] = useState<{ messages: Entry[]; more: boolean }>();
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);
  const t = useCopy();
  const current = online ? data.data : undefined;
  useVisibleRefresh(online && !data.loading && !loadingEarlier, data.refresh);
  const newest = current?.messages.at(-1)?.id;
  function markRead() {
    if (!newest || lastRead.current === newest || AppState.currentState !== 'active') return;
    lastRead.current = newest;
    void api(profile.id,'/notifications/read',{ method:'POST',body:{conversationId:id} })
      .catch(() => { lastRead.current=undefined; });
  }
  useEffect(() => { if (nearEnd.current && !details) markRead(); },[newest, details]);
  function refresh() {
    setFeedback('');
    data.refresh();
  }
  async function more() {
    if (loadingEarlier || !current) return;
    const first = history?.messages[0] || current.messages[0];
    if (!first) return;
    setLoadingEarlier(true);
    setFeedback('');
    try {
      const result = await api<Thread>(profile.id, path + '?before=' + encodeURIComponent(first.id));
      setHistory({ messages: [...result.messages, ...(history?.messages || [])], more: result.more });
    } catch (error) {
      setFeedback(errorText(error));
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) refresh();
    } finally { setLoadingEarlier(false); }
  }
  if (!current) return <Page>
    <Title title="Conversations" />
    {online && data.loading ? <Skeleton label="Opening conversation…" /> : <Message text={online ? data.error : 'Connect to open Conversations.'} error={online} />}
    {online && !data.loading && <Button label="Retry" onPress={refresh} />}
  </Page>;
  const item = current.conversation;
  return <View style={{flex:1,backgroundColor:colors.white}}>
    <View style={[s.row,{paddingLeft:12,paddingRight:68,paddingVertical:8,minHeight:64,borderBottomWidth:1,borderColor:colors.line}]}>
      <Avatar item={item} profile={profile} />
      <Pressable accessibilityRole="button" accessibilityState={{expanded:details}} style={{flex:1}}
        accessibilityLabel={t("Conversation details")} onPress={() => setDetails(!details)}>
        <Text style={s.label} numberOfLines={1}>{profile.role === 'farmer' && !item.technician_name ? t('Agriculture office') : participant(item,profile)}</Text>
        <Text style={s.muted} numberOfLines={1}>{item.subject}</Text>
      </Pressable>
      <Button label={details?'Chat':'Details'} tone="quiet" onPress={() => setDetails(!details)} />
    </View>
    {details ? <Page>
    <Card title="Report details">
      {item.incident_id ? <>
        <Text style={s.label}>{item.reference_number} · {item.crop && t(item.crop)}</Text>
        {item.status && <StatusPill status={item.status} />}
        <Button label="View report" tone="secondary" onPress={() => openCase(item.incident_id!)} />
        {profile.role === 'administrator' && <Text style={s.muted}>{t('Manage assignments in the linked report.')}</Text>}
      </> : item.draft_key ? <>
        <Text style={s.muted}>{t('Draft awaiting farmer review')}</Text>
        {profile.role === 'farmer' && <Button label="Review report draft" disabled={draftBusy || data.loading} onPress={async () => {
          setFeedback(''); setDraftBusy(true);
          try { await openDraft(item.draft_key!); }
          catch (error) { setFeedback(errorText(error)); }
          finally { setDraftBusy(false); }
        }} />}
      </> : <Text style={s.muted}>{t('No linked report')}</Text>}
      {profile.role !== 'farmer' && <Text style={s.muted}>{t('Assigned technician')} · {item.technician_name || t('Unassigned')}</Text>}
    </Card>
    {profile.role === 'administrator' && !item.incident_id && <Organize owner={profile.id} item={item} saved={refresh} disabled={data.loading} />}
    <Button label="Refresh" tone="secondary" onPress={refresh} disabled={data.loading || loadingEarlier} />
    {[...(history?.messages || []), ...current.messages].filter(entry => entry.photo_name).map(entry =>
      <ConversationPhoto key={entry.id} owner={profile.id} path={path + '/photos/' + entry.id} name={entry.photo_name!} />)}
    </Page> : <ScrollView ref={list} style={{flex:1}} contentContainerStyle={{padding:12,gap:8}} keyboardShouldPersistTaps="handled"
      maintainVisibleContentPosition={{minIndexForVisible:0}} automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag"
      onContentSizeChange={() => { if (nearEnd.current) list.current?.scrollToEnd({animated:false}); }}
      onScroll={({ nativeEvent:e }) => {
        nearEnd.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 60;
        if (nearEnd.current) markRead();
      }}>
      {(history?.more ?? current.more) && <Button label="Load earlier messages" tone="secondary" onPress={more} disabled={data.loading || loadingEarlier} />}
      {[...(history?.messages || []), ...current.messages].map((message,index,all) =>
        <View key={message.id} style={{gap:8}}>
          {(!index || dateText(all[index-1].sent_at) !== dateText(message.sent_at)) &&
            <Text style={[s.muted,{textAlign:'center'}]}>{dateText(message.sent_at)}</Text>}
          <ConversationMessage owner={profile.id} path={path} entry={message} />
        </View>)}
    </ScrollView>}
    <Message text={feedback} error />
    <View style={details ? {display:'none'} : undefined}>
      <Composer profile={profile} online={online} id={id} onSent={() => { nearEnd.current=true; refresh(); }} />
    </View>
  </View>;
}

function ConversationMessage({ owner, path, entry }: { owner: string; path: string; entry: Entry }) {
  const dateText = useDates();
  const t = useCopy();
  const mine = entry.sender_id === owner;
  const color = mine ? colors.white : colors.ink;
  return <View style={{ alignSelf:mine ? 'flex-end' : 'flex-start', maxWidth:'84%', minWidth:'35%', padding:11,
    gap:3, borderRadius:18, borderBottomLeftRadius:mine?18:4, borderBottomRightRadius:mine?4:18,
    backgroundColor: mine ? colors.forest : colors.canvas }}>
    <Text style={{color,fontSize:12,fontWeight:'700'}}>{entry.sender_name || t('CropWatch participant')} · {t(roleName[entry.sender_role] || 'CropWatch')}</Text>
    {entry.kind !== 'message' && <Text style={[s.label,{color}]}>{t(kindLabels[entry.kind])}</Text>}
    {!!entry.body && <Text selectable style={[s.text,{color}]}>{entry.body}</Text>}
    <Text style={{color,fontSize:12}}>{dateText(entry.sent_at, 'time')}
      {entry.messenger_state && receipts[entry.messenger_state] ? ' · ' + t(receipts[entry.messenger_state]) : ''}</Text>
    {!!entry.photo_name && <ConversationPhoto owner={owner} path={path + '/photos/' + encodeURIComponent(entry.id)} name={entry.photo_name} />}
  </View>;
}

function ConversationPhoto({ owner, path, name }: { owner: string; path: string; name: string }) {
  const access = useResource(() => getAccess(owner), [owner, path]);
  const [failed, setFailed] = useState(false);
  return failed || access.error ? <Button label="Retry photo preview" tone="quiet" onPress={() => { setFailed(false); access.refresh(); }} />
    : access.data ? <Image accessibilityLabel={name} cachePolicy="none" contentFit="contain" onError={() => setFailed(true)}
      source={{ uri: apiUrl(path), headers: { Authorization: 'Bearer ' + access.data.access_token } }}
      style={{ width: 216, maxWidth: '100%', height: 170, backgroundColor: colors.canvas, borderRadius: 9 }} />
      : <Text style={s.muted}>{name}</Text>;
}

function Composer({ profile, online, id, starting = false, onSent }: ProfileProps & {
  id: string; starting?: boolean; onSent: () => void;
}) {
  const t = useCopy();
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const [kind, setKind] = useState<Kind>('message');
  const [photo, setPhoto] = useState<LocalFile>();
  const [working, setWorking] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const storedPhoto = useRef<LocalFile | undefined>(undefined);
  const retry = useRef<{ id: string; photoId?: string }>({ id: randomUUID() });
  const mounted = useRef(true);
  const owner = profile.id;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      inFlight.current?.abort();
      if (storedPhoto.current) eraseFile(owner, storedPhoto.current);
    };
  }, [owner]);

  function setAttachment(next?: LocalFile) {
    if (storedPhoto.current) eraseFile(owner, storedPhoto.current);
    storedPhoto.current = next;
    setPhoto(next);
    retry.current = { id: randomUUID() };
  }
  async function choosePhoto() {
    setWorking(true); setMessage('');
    try {
      const result = await Picker.getDocumentAsync({ type: photoTypes, multiple: false, copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      const file = new File(asset.uri);
      try {
        const extension = asset.name.split('.').pop()?.toLowerCase();
        const type = asset.mimeType && photoTypes.includes(asset.mimeType) ? asset.mimeType
          : extension === 'png' ? 'image/png' : extension === 'webp' ? 'image/webp'
            : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg' : '';
        if (!file.size || file.size > 5 * 1024 ** 2 || !type) throw new Error('Choose a JPG, PNG, or WebP photo up to 5 MB.');
        if (!mounted.current) return;
        const saved = await holdFile(owner, { uri: file.uri, name: asset.name, type, size: file.size });
        if (mounted.current) setAttachment(saved); else eraseFile(owner, saved);
      } finally { if (file.uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'))) cleanTemp(file); }
    } catch (error) { setMessage(errorText(error)); }
    finally { setWorking(false); }
  }
  async function send() {
    if (!online || working || inFlight.current) return;
    if (starting && (messageLength(subject) < 3 || messageLength(subject) > 120)) {
      setMessage('Enter a subject of 3 to 120 characters.'); return;
    }
    if ((!text.trim() && !photo) || messageLength(text) > 2000) {
      setMessage('Write a message of up to 2,000 characters or attach a photo.'); return;
    }
    const controller = new AbortController();
    inFlight.current = controller;
    const request = retry.current;
    let attempted = false;
    setWorking(true); setMessage(''); setSent(false);
    try {
      if (photo && !request.photoId) request.photoId = await uploadFile(owner, request.id, photo, undefined, undefined, controller.signal);
      attempted = true;
      await api(owner, pathFor(id) + '/messages', { method: 'POST', signal: controller.signal, body: {
        id: request.id, subject: starting ? subject.trim() : undefined, text: text.trim(), kind, photo: request.photoId,
      } });
      if (!mounted.current) return;
      setAttachment(); setSubject(''); setText(''); setKind('message'); setRetrying(false); setSent(true); onSent();
    } catch (error) {
      if (!controller.signal.aborted) {
        const uncertain = attempted && (!(error instanceof ApiError) || !error.status || error.status >= 500);
        setRetrying(uncertain);
        setMessage(errorText(error));
      }
    } finally { inFlight.current = null; if (mounted.current) setWorking(false); }
  }
  const editing = !working && !retrying;
  if (!starting) return <View style={{padding:8,gap:4,borderTopWidth:1,borderColor:colors.line}}>
    <Message text={message} error />
    {photo && <View style={s.row}><Text numberOfLines={1} style={[s.muted,{flex:1}]}>{photo.name}</Text>
      <Button label="Remove" tone="quiet" onPress={() => setAttachment()} disabled={!editing} /></View>}
    <View style={s.row}>
      {profile.role === 'farmer'
        ? <Pressable accessibilityRole="button" accessibilityLabel={t('Add a photo (optional)')} disabled={!editing || !online}
          onPress={choosePhoto} style={{padding:12}}><Icon name="photo" /></Pressable>
        : <Button label={kind==='question'?'Ask':kind==='update'?'Update':'Reply'} tone="quiet" disabled={!editing}
          onPress={() => Alert.alert(t('Reply type'),t('The farmer can read every message in this conversation.'),[
            {text:t('Reply'),onPress:()=>setKind('message')},{text:t('Ask for more information'),onPress:()=>setKind('question')},
            {text:t('Send a farmer update'),onPress:()=>setKind('update')},
          ],{cancelable:true})} />}
      <TextInput accessibilityLabel={t('Message')} placeholder={t('Message')} editable={editing} value={text} multiline
        maxLength={2000} onChangeText={setText} style={[s.text,{flex:1,minHeight:46,maxHeight:104,backgroundColor:colors.canvas,
          borderRadius:22,paddingHorizontal:14,paddingVertical:9}]} />
      <Button label={working?'…':retrying?'Retry':'Send'} disabled={working || !online || (!text.trim() && !photo)} onPress={send} />
    </View>
  </View>;
  return <Card title={starting ? undefined : 'Reply'}>
    {starting && <Field label="Subject" maxLength={120} value={subject} onChangeText={setSubject} editable={editing} />}
    {profile.role !== 'farmer' && <Select label="Reply type" options={[
      { value: 'message', label: 'Reply' }, { value: 'question', label: 'Ask for more information' }, { value: 'update', label: 'Send a farmer update' },
    ]} value={kind} onChange={value => setKind(value as Kind)} disabled={!editing} />}
    <Field label={starting ? 'Question or details' : 'Message'} multiline maxLength={2000} value={text} onChangeText={setText} editable={editing} />
    {profile.role === 'farmer' ? <>
      <Button label="Add a photo (optional)" icon="photo" tone="secondary" onPress={choosePhoto} disabled={!editing || !online} />
      <Text style={s.muted}>{t('JPG, PNG, or WebP up to 5 MB.')}</Text>
      {photo && <View style={s.row}><Text style={[s.muted, { flex: 1 }]}>{photo.name}</Text>
        <Button label="Remove" tone="quiet" disabled={!editing} onPress={() => setAttachment()} /></View>}
    </> : <Text style={s.muted}>{t('The farmer can read every message in this conversation.')}</Text>}
    <Message text={message} error />
    {sent && <Message text="Message sent." />}
    <Button label={working ? 'Please wait…' : retrying ? 'Retry sending' : starting ? 'Start conversation' : 'Send message'} onPress={send} disabled={working || !online} />
  </Card>;
}

function Organize({ owner, item, saved, disabled }: { owner: string; item: Conversation; saved: () => void; disabled: boolean }) {
  const t = useCopy();
  const directory = useResource(signal => api<{ technicians: { id: string; full_name: string }[] }>(owner, '/technicians', { signal }), [owner]);
  const [selection, select] = useState(item.technician_id || '');
  const [action, setAction] = useState<'link' | 'draft'>();
  const [reference, setReference] = useState('');
  const [crop, setCrop] = useState('');
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => select(item.technician_id || ''), [item.technician_id]);
  async function organize(body: Record<string, string | null>, feedback: string) {
    setBusy(true); setFailed(false); setMessage('');
    try {
      await api(owner, pathFor(item.id) + '/organize', { method: 'POST', body });
      setMessage(feedback); setAction(undefined); saved();
    } catch (error) { setMessage(errorText(error)); setFailed(true); }
    finally { setBusy(false); }
  }
  return <Card title="Organize conversation">
    <Message text={directory.error} error />
    {directory.error && <Button label="Retry" tone="quiet" onPress={directory.refresh} />}
    <Select label="Technician" value={selection} onChange={select} disabled={busy || disabled || !directory.data}
      translateOptions={false} options={[{ value: '', label: t('Unassigned') }, ...(directory.data?.technicians || []).map(person => ({ value: person.id, label: person.full_name }))]} />
    <Button label="Save assignment" tone="secondary" disabled={busy || disabled || !directory.data}
      onPress={() => organize({ action: 'assign', technician_id: selection || null }, 'Assignment saved.')} />
    {!item.draft_key && <>
      <ActionGrid>
        <Button label="Link an existing report" selected={action === 'link'} tone="secondary" onPress={() => setAction(action === 'link' ? undefined : 'link')} disabled={busy || disabled} />
        <Button label="Prepare a report draft" selected={action === 'draft'} tone="secondary" onPress={() => setAction(action === 'draft' ? undefined : 'draft')} disabled={busy || disabled} />
      </ActionGrid>
      {action === 'link' && <>
        <Field label="Farmer’s report reference" value={reference} onChangeText={setReference} autoCapitalize="characters" maxLength={15} editable={!busy} />
        <Button label="Link report" disabled={busy || disabled || !reference.trim()} onPress={() => Alert.alert(t('Link this report?'),
          t('The conversation will follow this report’s technician assignment.'), [
            { text: t('Cancel'), style: 'cancel' },
            { text: t('Link report'), onPress: () => { void organize({ action: 'link', reference_number: reference.trim() }, 'Report linked.'); } },
          ])} />
      </>}
      {action === 'draft' && <>
        <Field label="Crop" value={crop} onChangeText={setCrop} maxLength={80} editable={!busy} />
        <Field label="What did the farmer observe?" value={description} onChangeText={setDescription} multiline maxLength={2000} editable={!busy} />
        <Text style={s.muted}>{t('The farmer can edit the draft and decide when to submit it.')}</Text>
        <Button label="Share draft with farmer" disabled={busy || disabled || !crop.trim() || !description.trim()}
          onPress={() => organize({ action: 'draft', crop: crop.trim(), description: description.trim() }, 'Draft shared with farmer.')} />
      </>}
    </>}
    <Message text={message} error={failed} />
  </Card>;
}
