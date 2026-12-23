import { Pressable } from './Interactions';
import { ItemMenu } from './Folders';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { AppState, Modal, ScrollView, useWindowDimensions, View } from 'react-native';
import { fetch as streamFetch } from 'expo/fetch';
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
import { useDictation } from './VoiceNote';
import { Text, TextInput } from './Typography';
import { SendButton, ActionGrid, Button, Card, Field, KeyboardSafeArea, useKeyboardVisible, Message, Page, Select, Skeleton, Title, colors, roleName, errorText, s, useResource } from './ui';

type Kind = 'message' | 'question' | 'update';
type Pin = {thread:string; id:string; title:string};
type Reaction = {emoji:string; count:number; mine:boolean};
type Conversation = {
  pinned_at?:string | null;
  preview: string; unread: number; avatar_updated_at?: string; farmer_id: string | null;
  access_version?: string; office?: boolean; person?: string; thread_ids?: string[]; participant_role?: Profile['role'] | 'messenger' | 'office'; page_picture?: boolean;
  id: string; subject: string; farmer_name: string; updated_at: string;
  technician_id: string | null; technician_name: string | null;
  incident_id: string | null; reference_number: string | null; crop: string | null;
  status: string | null; draft_key: string | null;
};
type Entry = {
  reactions?:Reaction[]; quote?:string|null; pinned_at?:string|null;
  id: string; sender_id: string | null; sender_name: string | null; body: string; kind: Kind;
  sender_role: Profile['role'] | 'messenger' | 'bantay'; assistant_path?: string; ordinal: number; outgoing?: boolean; conversation_id?: string; messenger_state?: string; sent_at: string; photo_name: string | null;
};
type Thread = {
  pins?:Pin[];
  conversation: Conversation; messages: Entry[]; more: boolean;
  tools?: { actions: { label: string; href?: string; action?: 'assign' }[]; reference?: string; canAssign: boolean; assigned: boolean };
};
type ProfileProps = { profile: Profile; online: boolean };
const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];
const kindLabels = { question: 'Request for more information', update: 'Farmer update' };
const pathFor = (id: string) => '/conversations/' + encodeURIComponent(id);
function inboxPath(path: string, admin: boolean, params = new URLSearchParams()) {
  if (admin) params.set('inbox', '1');
  const query = params.toString();
  return query ? path + '?' + query : path;
}
const orderMessages = (a: Entry, b: Entry) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.ordinal - b.ordinal;
const messageLength = (text: string) => Array.from(text.trim()).length;

const receipts: Record<string,string> = {sent:'Accepted by Meta', delivered:'Delivered on Messenger',
  read:'Read on Messenger', restricted:'Messenger restricted', failed:'Messenger send failed',
  uncertain:'Delivery unknown', pending:'Queued', sending:'Sending'};

function useVisibleRefresh(online: boolean, loading: boolean, refresh: () => void, owner: string) {
  const latest = useRef(refresh);
  const busy = useRef(loading);
  const pending = useRef(false);
  latest.current = refresh;
  busy.current = loading;
  useEffect(() => {
    if (!loading && pending.current && AppState.currentState === 'active') {
      pending.current = false;
      latest.current();
    }
  }, [loading]);
  useEffect(() => {
    if (!online) return;
    let connection: AbortController | undefined;
    let reconnect: ReturnType<typeof setTimeout> | undefined;
    let coalesce: ReturnType<typeof setTimeout> | undefined;
    function update() {
      if (AppState.currentState !== 'active') return;
      if (busy.current) pending.current = true;
      else latest.current();
    }
    async function connect() {
      if (connection || AppState.currentState !== 'active') return;
      const controller = new AbortController();
      connection = controller;
      try {
        const { access_token } = await getAccess(owner);
        const response = await streamFetch(apiUrl('/conversations/events'), {
          headers: { Authorization: 'Bearer ' + access_token, Accept: 'text/event-stream' },
          signal: controller.signal, credentials: 'omit', redirect: 'error',
        });
        if (!response.ok || !response.body || controller.signal.aborted) return;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let frame = '';
        try {
          while (!controller.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            frame += decoder.decode(value, { stream: true });
            const events = frame.split('\n\n');
            frame = events.pop() || '';
            if (events.some(event => event.includes('data: '))) {
              clearTimeout(coalesce);
              coalesce = setTimeout(update, 100);
            }
          }
        } finally { reader.releaseLock(); }
      } catch { /* Regular reads also reconnect and refresh expired sessions. */ }
      finally {
        if (connection === controller) connection = undefined;
        if (!controller.signal.aborted) reconnect = setTimeout(connect, 3000);
      }
    }
    function disconnect() {
      clearTimeout(reconnect);
      clearTimeout(coalesce);
      connection?.abort();
      connection = undefined;
    }
    const timer = setInterval(update, 12_000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') { update(); void connect(); }
      else disconnect();
    });
    void connect();
    return () => { clearInterval(timer); subscription.remove(); disconnect(); pending.current = false; };
  }, [online, owner]);
}
const participant = (item: Conversation, profile: Profile) =>
  item.participant_role === 'office' ? 'Agriculture office'
    : profile.role === 'farmer' ? item.technician_name || 'Agriculture office' : item.farmer_name;

function Avatar({item,profile}: {item:Conversation;profile:Profile}) {
  const id = profile.role === 'farmer' ? item.technician_id : item.farmer_id;
  const avatar = id && item.avatar_updated_at ? '/profiles/' + id + '/avatar'
    : item.page_picture ? inboxPath(pathFor(item.id) + '/avatar', true) : null;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [avatar, item.avatar_updated_at]);
  const token = useResource(async () => avatar ? (await getAccess(profile.id)).access_token : null, [profile.id, avatar, item.avatar_updated_at]);
  if (item.participant_role === 'office') {
    return <Image source={require('../assets/brand.png')} style={{width:44,height:44,borderRadius:22}} />;
  }
  const initials = participant(item,profile).split(/\s+/).slice(0,2).map(part => part[0]).join('').toUpperCase();
  return <View style={{width:44,height:44,borderRadius:22,justifyContent:'center',alignItems:'center',backgroundColor:colors.sage,overflow:'hidden'}}>
    <Text style={s.label}>{initials}</Text>
    {!failed && avatar && token.data && <Image source={{uri:apiUrl(avatar),headers:{Authorization:'Bearer ' + token.data}}}
      cachePolicy="none" onError={() => setFailed(true)} style={{position:'absolute',width:44,height:44}} />}
  </View>;
}

export function ConversationList({ profile, online, incident, open, start, ask }: ProfileProps & {
  incident?: string; open: (id: string) => void; start: () => void; ask: () => void;
}) {
  const t = useCopy();
  const admin = profile.role === 'administrator';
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
    return api<{ items: Conversation[]; more: boolean }>(profile.id, inboxPath('/conversations', admin, params), { signal });
  }, [profile.id, online, incident, page, query, filter], true);
  useVisibleRefresh(online, data.loading, data.refresh, profile.id);
  if (!online) return <Page><Title title="Conversations" /><Message text="Connect to open Conversations." /></Page>;
  return <Page onRefresh={data.pull}>
    {incident && <Title title="Report conversations" />}
    <View style={s.row}>
      <TextInput placeholderTextColor={colors.muted} placeholder={t("Search conversations")} accessibilityLabel={t("Search conversations")} value={text} onChangeText={setText}
        maxLength={80} style={[s.text,{flex:1,paddingHorizontal:16,backgroundColor:colors.white,borderRadius:24,minHeight:48}]} />
      {profile.role === 'farmer' && !incident && <Pressable accessibilityRole="button" accessibilityLabel={t("New conversation")}
        onPress={start} style={{padding:12,borderRadius:24,backgroundColor:colors.white}}><Icon name="add" /></Pressable>}
    </View>
    <View style={s.row}>
      {['All','Unread','Reports'].map(label => <Button key={label} label={label} selected={filter===label.toLowerCase()}
        onPress={() => { setPage(1); setFilter(label.toLowerCase()); }} tone={filter===label.toLowerCase()?'primary':'quiet'} />)}
    </View>
    <Pressable accessibilityRole="button" onPress={ask} style={[s.card, { flexDirection:'row', alignItems:'center', minHeight:64 }]}>
      <Image source={require('../assets/bantay-head.webp')} accessible={false} style={{width:44,height:44,borderRadius:22,backgroundColor:colors.forest}} />
      <View style={{flex:1,gap:2}}><Text style={s.label}>Bantay</Text>
        <Text style={s.muted}>{t('AI assistant · Private chat')}</Text></View>
      <Icon name="next" size={18} />
    </Pressable>
    {data.loading && !data.data && <Skeleton label="Loading conversations…" />}
    <Message text={data.error} error />
    {data.error && <Button label="Retry" tone="secondary" onPress={data.refresh} />}
    {data.data?.items.length === 0 && <Message text="There are no conversations here yet." />}
    {data.data?.items.map(item => <View key={item.id} style={[s.card, { padding: 4, gap: 0 }]}>
      <ConversationRow profile={profile} item={item} open={open} />
      <View style={{alignSelf:'flex-end'}}><ItemMenu pinned={!!item.pinned_at} kind="conversation" owner={profile.id} id={item.id} changed={data.refresh} /></View>
    </View>)}
    <ActionGrid>
      {page > 1 && <Button label="Previous" tone="secondary" onPress={() => setPage(page - 1)} disabled={data.loading} />}
      {data.data?.more && <Button label="Next" tone="secondary" onPress={() => setPage(page + 1)} disabled={data.loading} />}
    </ActionGrid>
  </Page>;
}

function ConversationRow({ profile, item, open }: Pick<ProfileProps, 'profile'> & { item: Conversation; open: (id: string) => void }) {
  const dateText = useDates();
  const t = useCopy();
  return <Pressable accessibilityRole="button" onPress={() => open(item.id)} style={{ padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64 }}>
    <Avatar item={item} profile={profile} />
    <View style={{ flex: 1, gap: 2 }}>
      <View style={[s.row,{flexWrap:'nowrap'}]}>
        <Text numberOfLines={1} style={[s.label,{flex:1}]}>{item.participant_role === 'office' ? t('Agriculture office') : participant(item,profile)}</Text>
        <Text style={[s.muted,{fontSize:12}]}>{dateText(item.updated_at,dateText(Date.now())===dateText(item.updated_at)?'time':'date')}</Text>
      </View>
      <Text numberOfLines={1} style={item.unread ? s.label : s.muted}>
        {item.reference_number ? item.reference_number+' · ' : ''}{item.preview || (item.draft_key ? t('Draft awaiting farmer review') : t('New conversation'))}
      </Text>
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

export function ConversationView({ profile, online, id, accessVersion, openCase, openDraft, openTool }: ProfileProps & {
  id: string; accessVersion: number; openCase: (id: string) => void; openDraft: (key: string) => Promise<void>;
  openTool: (href: string) => void;
}) {
  const dateText = useDates();
  const admin = profile.role === 'administrator';
  const path = pathFor(id);
  const [reply,setReply]=useState<Pin>();
  const [active,setActive]=useState<number>();
  const [pinsOpen,setPinsOpen]=useState(false);
  const [assignment, setAssignment] = useState<{reference: string}>();
  const [receipt, setReceipt] = useState('');
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const nearEnd = useRef(true);
  const lastRead = useRef<string | undefined>(undefined);
  const latest = useRef<Thread | undefined>(undefined);
  const data = useResource(async signal => {
    if (!online) { latest.current=undefined; setHistory(undefined); return; }
    try {
      const result = await api<Thread>(profile.id, inboxPath(path, admin, new URLSearchParams({tools:'1',chat:'1'})), {signal});
      if (signal.aborted) return;
      const old = latest.current;
      const audienceChanged = old && (result.conversation.person !== old.conversation.person
        || result.conversation.farmer_id !== old.conversation.farmer_id
        || result.conversation.technician_id !== old.conversation.technician_id
        || result.conversation.access_version !== old.conversation.access_version
        || old.conversation.thread_ids?.some(thread => !result.conversation.thread_ids?.includes(thread)));
      if (audienceChanged) { setHistory(undefined); setReply(undefined); setPinsOpen(false); }
      else if (old && result.more) {
        const known = new Set(old.messages.map(entry => entry.ordinal));
        if (result.messages.some(entry => known.has(entry.ordinal))) {
          const byOrdinal = new Map([...old.messages, ...result.messages].map(entry => [entry.ordinal, entry]));
          result.messages = [...byOrdinal.values()].sort(orderMessages);
          result.more = old.more;
        } else setHistory(undefined);
      }
      latest.current = result;
      return result;
    } catch (e) {
      if (e instanceof ApiError && [401,403,404].includes(e.status)) { latest.current=undefined; setHistory(undefined); }
      else if (latest.current && !signal.aborted) { setFeedback(errorText(e)); return latest.current; }
      throw e;
    }
  },[profile.id, online, path, accessVersion],true);
  const [history, setHistory] = useState<{ messages: Entry[]; more: boolean }>();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardVisible();
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [draftBusy, setDraftBusy] = useState(false);
  const t = useCopy();
  const current = online ? data.data : undefined;
  useVisibleRefresh(online, data.loading || loadingEarlier, data.refresh, profile.id);
  const newest = current?.messages.reduce((latest, entry) => Math.max(latest, entry.ordinal), 0).toString();
  function markRead() {
    if (!newest || lastRead.current === newest || AppState.currentState !== 'active') return;
    lastRead.current = newest;
    const threadIds = current?.conversation.thread_ids || [id];
    void Promise.all(threadIds.map(conversationId =>
      api(profile.id, '/notifications/read', { method: 'POST', body: { conversationId } })))
      .catch(() => { lastRead.current = undefined; });
  }
  useEffect(() => { if (nearEnd.current) markRead(); },[newest]);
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
      const params = new URLSearchParams({ chat:'1',before: first.id });
      params.set('ordinal', String(first.ordinal));
      const result = await api<Thread>(profile.id, inboxPath(path, admin, params));
      if (current !== latest.current || result.conversation.person !== current.conversation.person
          || result.conversation.access_version !== current.conversation.access_version) { refresh(); return; }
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
  const byOrdinal = new Map([...(history?.messages || []), ...current.messages].map(entry => [entry.ordinal, entry]));
  const messages = [...byOrdinal.values()].sort(orderMessages);
  const pins=current.pins || [];
  const selected=messages.some(m=>m.ordinal===active) ? active : messages[messages.length-1]?.ordinal;
  function afterMove() {
    latest.current=undefined;
    setHistory(undefined);
    setPinsOpen(false);
    data.refresh();
  }
  const contactRole = !item.participant_role
    ? (profile.role === 'farmer' ? (item.technician_name ? 'Technician' : 'CropWatch') : 'Farmer')
    : item.participant_role === 'office' ? 'CropWatch'
    : item.participant_role === 'technician' ? 'Technician'
    : item.participant_role && item.participant_role !== 'messenger' ? roleName[item.participant_role] : 'Messenger';
  const showReport = (profile.role !== 'technician' || current.tools?.assigned) && !!item.incident_id && !current.tools?.actions.some(action => action.href?.startsWith('/incidents/'+item.incident_id));
  const showDraft = profile.role==='farmer' && !!item.draft_key;
  return <View style={{flex:1,backgroundColor:colors.white}}>
    <View style={[s.row,{paddingHorizontal:12,paddingVertical:keyboard || height < 420 ? 2 : 8,borderBottomWidth:1,borderColor:colors.line}]}>
      <Avatar item={item} profile={profile} />
      <View style={{flex:1}}>
        <Text style={s.label} numberOfLines={1}>{item.participant_role === 'office' ? t('Agriculture office') : participant(item,profile)}</Text>
        {!keyboard && height >= 420 && <Text style={s.muted}>{t(contactRole)}</Text>}
      </View>
    </View>
    {pins.length>0 && !keyboard && <Pressable accessibilityRole="button" accessibilityLabel={t('Pinned messages')}
      onPress={()=>setPinsOpen(true)} style={[s.row,{minHeight:46,backgroundColor:colors.sage,paddingHorizontal:14}]}>
      <Icon name="pushpin" size={18} /><Text style={[s.label,{flex:1}]} numberOfLines={1}>{pins[0].title}</Text>
      <Text style={s.muted}>{pins.length}</Text>
    </Pressable>}
    {pinsOpen && pins.length>0 && <Modal transparent animationType="fade" onRequestClose={()=>setPinsOpen(false)}>
      <View style={{flex:1,backgroundColor:'#071b1366',justifyContent:'center',padding:16}}>
        <ScrollView style={{flexGrow:0,maxHeight:'90%',backgroundColor:colors.white,borderRadius:20}} contentContainerStyle={{padding:16,gap:10}}>
          <Text style={s.subhead}>{t('Pinned messages')}</Text>
          {pins.map(pin=><View key={pin.thread+pin.id} style={{borderBottomWidth:1,borderColor:colors.line,paddingVertical:6}}>
            <Text style={s.text}>{pin.title}</Text>
            <View style={s.row}>
              <Button icon="replyArrow" tone="quiet" label="Reply to message" onPress={()=>{setPinsOpen(false);setReply(pin);}}/>
              <Button icon="pushpin" tone="quiet" label="Unpin" onPress={async()=>{
                try { await api(profile.id,'/pins',{method:'POST',body:{kind:'message',id:pin.id,thread:pin.thread,pinned:false}}); afterMove(); }
                catch(e){setPinsOpen(false);setFeedback(errorText(e));}
              }}/>
            </View>
          </View>)}
          <Button label="Close" tone="secondary" onPress={()=>setPinsOpen(false)}/>
        </ScrollView>
      </View>
    </Modal>}
    <ScrollView ref={list} style={{flex:1}} contentContainerStyle={{padding:12,gap:8}} keyboardShouldPersistTaps="handled"
      onLayout={() => { if (nearEnd.current) list.current?.scrollToEnd({animated:false}); }}
      maintainVisibleContentPosition={{minIndexForVisible:0}} automaticallyAdjustKeyboardInsets keyboardDismissMode="on-drag"
      onContentSizeChange={() => { if (nearEnd.current) list.current?.scrollToEnd({animated:false}); }}
      onScroll={({ nativeEvent:e }) => {
        nearEnd.current = e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 60;
        if (nearEnd.current) markRead();
      }}>
      {(history?.more ?? current.more) && <Button label="Load earlier messages" tone="secondary" onPress={more} disabled={data.loading || loadingEarlier} />}
      {messages.map((entry,index) =>
        <View key={entry.ordinal} style={{gap:8}}>
          {(!index || dateText(entry.sent_at) !== dateText(messages[index-1].sent_at)) &&
            <Text style={[s.muted,{textAlign:'center'}]}>{dateText(entry.sent_at)}</Text>}
          <ConversationMessage thread={entry.conversation_id || id}
            active={selected===entry.ordinal} select={()=>setActive(entry.ordinal)} reply={setReply}
            changed={()=>{ if (reply?.id===entry.id && reply.thread===(entry.conversation_id||id)) setReply(undefined); afterMove(); }}
            owner={profile.id} path={path} entry={entry} admin={admin} openTool={openTool} />
        </View>)}
    </ScrollView>
    <Message text={feedback} error />
    <Message text={receipt} />
    {!keyboard && (showReport || showDraft || !!current.tools?.actions.length) && <ScrollView horizontal keyboardShouldPersistTaps="handled"
      style={{flexGrow:0}} contentContainerStyle={{gap:6,paddingHorizontal:12,paddingVertical:4}}>
      {showReport && <Button label={item.reference_number || 'View report'} tone="quiet" onPress={() => openCase(item.incident_id!)} />}
      {showDraft && <Button label="Review report draft" disabled={draftBusy || data.loading} onPress={async () => {
        setFeedback(''); setDraftBusy(true);
        try { await openDraft(item.draft_key!); }
        catch (error) { setFeedback(errorText(error)); }
        finally { setDraftBusy(false); }
      }} />}
      {current.tools?.actions.map(action => <Button key={action.href || action.action} label={action.label} tone="quiet"
        onPress={() => action.href ? openTool(action.href) : setAssignment({reference:current.tools?.reference || ''})} />)}
    </ScrollView>}
    {assignment && <AssignTechnician owner={profile.id} path={path} initialReference={assignment.reference}
      close={() => setAssignment(undefined)} saved={message => { setAssignment(undefined); setReceipt(message); refresh(); }} />}
    <Composer reply={reply} cancelReply={()=>setReply(undefined)} office={item.office} key={[item.person || id,item.farmer_id,item.technician_id].join(':')} profile={profile} online={online} id={id} person={item.person} onSent={() => { nearEnd.current=true; refresh(); }} />
  </View>;
}

function ConversationMessage({ owner, path, entry, admin, openTool, thread, changed, active, select, reply }: {
  active:boolean; select:()=>void; reply:(pin:Pin)=>void;
  thread:string; changed:()=>void;
  owner: string; path: string; entry: Entry; admin: boolean; openTool: (href:string) => void;
}) {
  const dateText = useDates();
  const t = useCopy();
  const mine = entry.outgoing ?? entry.sender_id === owner;
  const color = mine ? colors.white : colors.ink;
  const [picker,setPicker]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [reactions,setReactions]=useState(entry.reactions || []);
  const {width,fontScale}=useWindowDimensions();
  const below=width/fontScale<330 || !!entry.photo_name || (entry.body?.length||0)>65;
  useEffect(()=>{setReactions(entry.reactions || []);},[entry.reactions]);
  async function react(emoji:string) {
    if(busy) return;
    setBusy(true);setError('');
    try {
      const remove=reactions.some(r=>r.mine && r.emoji===emoji);
      const result=await api<{reactions:Reaction[]}>(owner,pathFor(thread)+'/reactions',
        {method:'POST',body:{id:entry.id,emoji:remove?null:emoji}});
      setReactions(result.reactions);
      setPicker(false);
    } catch(e){setError(errorText(e));}
    finally{setBusy(false);}
  }
  const tools=<View style={{flexDirection:'row',alignItems:'center'}}>
    <Pressable accessibilityRole="button" accessibilityLabel={t('React to message')} onPress={()=>setPicker(!picker)} style={{padding:5}}>
      <View style={{padding:7,borderRadius:18,backgroundColor:colors.sage}}><Icon name="reactFace" size={20}/></View>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel={t('Reply to message')} onPress={()=>{
      setPicker(false);reply({thread,id:entry.id,title:entry.body?.slice(0,96)||entry.photo_name||t('Photo')});
    }} style={{padding:5}}>
      <View style={{padding:7,borderRadius:18,backgroundColor:colors.sage}}><Icon name="replyArrow" size={20}/></View>
    </Pressable>
    <ItemMenu owner={owner} id={entry.id} thread={thread} kind="message" pinned={!!entry.pinned_at} changed={changed}/>
  </View>;
  return <View style={{alignItems:mine?'flex-end':'flex-start'}}>
    <View style={{flexDirection:mine?'row-reverse':'row',alignItems:'center',maxWidth:'100%'}}>
    <Pressable onPress={select} onLongPress={select} accessibilityRole="button" accessibilityHint={t('Manage item')}
      style={{flexShrink:1,maxWidth:'86%',paddingVertical:8,paddingHorizontal:12,
    gap:3, borderRadius:18, borderBottomLeftRadius:mine?18:4, borderBottomRightRadius:mine?4:18,
    backgroundColor: mine ? colors.forest : colors.canvas }}>
    {!!entry.quote && <View style={{borderLeftWidth:3,borderColor:mine?colors.gold:colors.pine,paddingLeft:8,marginBottom:4}}>
      <Text style={{color,fontSize:13,opacity:0.9}} numberOfLines={2}>{entry.quote}</Text>
    </View>}
    {entry.sender_role === 'bantay' && <Text style={{color,fontSize:12,fontWeight:'700'}}>Bantay</Text>}
    {entry.kind !== 'message' && <Text style={[s.label,{color}]}>{t(kindLabels[entry.kind])}</Text>}
    {!!entry.body && <Text selectable style={[s.text,{color}]}>{entry.body}</Text>}
    {!!entry.photo_name && <ConversationPhoto owner={owner} path={inboxPath((entry.conversation_id ? pathFor(entry.conversation_id) : path) + '/photos/' + encodeURIComponent(entry.id), admin)} name={entry.photo_name} />}
    {!!entry.messenger_state && !!receipts[entry.messenger_state] &&
        <Text style={{color,fontSize:12}}>{t(receipts[entry.messenger_state])}</Text>}
    {!!entry.assistant_path && <Pressable accessibilityRole="link" onPress={() => openTool(entry.assistant_path!)}>
      <Text style={{color,textDecorationLine:'underline',paddingVertical:6}}>{t('Open CropWatch')}</Text>
    </Pressable>}
    <View style={{flexDirection:'row',gap:6,alignItems:'center',justifyContent:'flex-end'}}>
      {!!entry.pinned_at && <Icon name="pushpin" color={color} size={14}/>}
      <Text style={{color,fontSize:11,opacity:0.86}}>{dateText(entry.sent_at,'time')}</Text>
    </View>
    </Pressable>
    {active && !below && tools}
    </View>
    {active && below && tools}
    {!!reactions.length && <View style={[s.row,{gap:4}]}>
      {reactions.map(r=><Pressable key={r.emoji} onPress={()=>{select();setPicker(true);}} accessibilityRole="button"
        style={{backgroundColor:r.mine?colors.sage:colors.canvas,paddingHorizontal:9,paddingVertical:5,borderRadius:14}}>
        <Text style={s.label}>{r.emoji} {r.count}</Text></Pressable>)}
    </View>}
    {active && picker && <View style={[s.row,{gap:0,backgroundColor:colors.canvas,borderRadius:24}]}>
      {['👍','❤️','😂','😮','😢','🙏'].map(emoji=><Pressable key={emoji} accessibilityRole="button" accessibilityLabel={emoji}
        disabled={busy} accessibilityState={{selected:reactions.some(r=>r.mine&&r.emoji===emoji)}}
        style={{minWidth:44,minHeight:46,alignItems:'center',justifyContent:'center',borderRadius:23,
          backgroundColor:reactions.some(r=>r.mine&&r.emoji===emoji)?colors.gold:'transparent'}}
        onPress={()=>void react(emoji)}><Text style={{fontSize:21}}>{emoji}</Text></Pressable>)}
    </View>}
    <Message text={error} error/>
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

function Composer({ profile, online, id, person, office, starting = false, onSent, reply, cancelReply }: ProfileProps & {
  reply?:Pin; cancelReply?:()=>void;
  id: string; person?: string; office?: boolean; starting?: boolean; onSent: () => void;
}) {
  const t = useCopy();
  const { width, height, fontScale } = useWindowDimensions();
  const inputRef=useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(()=>{if(reply) inputRef.current?.focus();},[reply]);
  const stackSend = width / fontScale < 300;
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const dictation = useDictation(text, setText);
  const dictating = dictation.listening || dictation.requesting;
  const [photo, setPhoto] = useState<LocalFile>();
  const [working, setWorking] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const storedPhoto = useRef<LocalFile | undefined>(undefined);
  const retry = useRef<{ id: string; photoId?: string; reply?:Pin }>({ id: randomUUID() });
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
    if (!online || working || dictating || inFlight.current) return;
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
      if (photo && !request.photoId) {
        const conversation = profile.role === 'farmer' ? undefined : id;
        request.photoId = await uploadFile(owner, request.id, photo, undefined, undefined, controller.signal, conversation);
      }
      if(!retrying) request.reply=reply;
      attempted = true;
      await api(owner, pathFor(id) + '/messages', { method: 'POST', signal: controller.signal, body: {
        reply:request.reply ? {thread:request.reply.thread,id:request.reply.id} : undefined,
        id: request.id, person, subject: starting ? subject.trim() : undefined, text: text.trim(), photo: request.photoId,
      } });
      if (!mounted.current) return;
      cancelReply?.(); setAttachment(); setSubject(''); setText(''); dictation.clear(); setRetrying(false); setSent(true); onSent();
    } catch (error) {
      if (!controller.signal.aborted) {
        const uncertain = attempted && (!(error instanceof ApiError) || !error.status || error.status >= 500);
        setRetrying(uncertain);
        setMessage(errorText(error));
      }
    } finally { inFlight.current = null; if (mounted.current) setWorking(false); }
  }
  const editing = !working && !retrying;
  const micDisabled = !editing || dictation.requesting;
  const input = <TextInput ref={inputRef} accessibilityLabel={t('Message')} placeholderTextColor={colors.muted} placeholder={t('Write a message…')} editable={editing} value={text} multiline
        maxLength={2000} onChangeText={setText} style={[s.text,{flex:stackSend ? undefined : 1,minWidth:0,minHeight:48,maxHeight:height < 420 ? 68 : 120,backgroundColor:colors.canvas,
          borderRadius:22,paddingHorizontal:14,paddingVertical:9}]} />;
  const controls = <>
    <Message text={message} error />
    <Message text={dictation.message} />
    {reply && <View style={[s.row,{backgroundColor:colors.sage,borderRadius:12,paddingLeft:12}]}>
      <View style={{flex:1}}><Text style={s.label}>{t('Replying to')}</Text><Text numberOfLines={1} style={s.muted}>{reply.title}</Text></View>
      <Pressable accessibilityRole="button" disabled={!editing} accessibilityLabel={t('Cancel reply')} onPress={cancelReply} style={{padding:12}}>
        <Text style={{fontSize:22,color:colors.forest}}>×</Text>
      </Pressable>
    </View>}
    {office && !reply && height >= 420 && !text && !photo && !dictating && <View style={[s.row,{gap:4}]}>
      <Button pill label="Ask Bantay" tone="quiet" disabled={!editing} onPress={() => setText('Bantay, ')} />
      <Button pill label="Talk to staff" tone="quiet" disabled={!editing} onPress={() => setText('office')} />
    </View>}
    {photo && <View style={s.row}>
      <Text numberOfLines={1} style={[s.muted,{flex:1}]}>{photo.name}</Text>
      <Button label="Remove" tone="quiet" onPress={() => setAttachment()} disabled={!editing} />
    </View>}
    {stackSend && input}
    <View style={[s.row, {gap:4, flexWrap:stackSend?'wrap':'nowrap'}]}>
      {dictation.showMic && <Pressable accessibilityRole="button" disabled={micDisabled}
        accessibilityLabel={t(dictation.listening ? 'Stop dictation' : 'Dictate message')}
        accessibilityState={{disabled:micDisabled, selected:dictation.listening}}
        onPress={dictation.toggle} style={{padding:12}}>
        <Icon name={dictation.listening ? 'stop' : 'mic'} color={dictation.listening ? colors.danger : colors.pine} />
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel={t('Add a photo (optional)')}
        disabled={!editing || !online || dictating} onPress={choosePhoto} style={{padding:12}}>
        <Icon name="addPhoto" />
      </Pressable>
      {!stackSend && input}
      {!starting && <SendButton label={working?'Sending':retrying?'Retry':'Send'}
        disabled={working || dictating || !online || (!text.trim() && !photo)} onPress={send} />}
    </View>
  </>;
  if (!starting) return <ScrollView keyboardShouldPersistTaps="handled" style={{flexGrow:0,maxHeight:'60%',borderTopWidth:1,borderColor:colors.line}}
    contentContainerStyle={{padding:8,gap:4}}>{controls}</ScrollView>;
  return <Card>
    <Field label="Subject" maxLength={120} value={subject} onChangeText={setSubject} editable={editing} />
    {controls}
    <Text style={s.muted}>{t('JPG, PNG, or WebP up to 5 MB.')}</Text>
    {sent && <Message text="Message sent." />}
    <Button label={working ? 'Please wait…' : retrying ? 'Retry sending' : 'Start conversation'}
      onPress={send} disabled={working || dictating || !online} />
  </Card>;
}

type AssignableReport = {
  id: string; reference_number: string; crop: string; status: string;
  technician_id: string | null; technician_name: string | null; assignable: boolean;
};

function AssignTechnician({ owner, path, initialReference, close, saved }: {
  owner: string; path: string; initialReference: string; close: () => void; saved: (message: string) => void;
}) {
  const t = useCopy();
  const [reference, setReference] = useState(initialReference);
  const [searched, setSearched] = useState(initialReference);
  const [selected, select] = useState('');
  const [technician, setTechnician] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef<string | undefined>(undefined);
  const reports = useResource(signal => api<{cases: AssignableReport[]}>(owner,
    path + '/cases' + (searched ? '?reference=' + encodeURIComponent(searched) : ''), {signal}), [owner, path, searched]);
  const directory = useResource(signal => api<{ technicians: {id: string; full_name: string}[] }>(
    owner, '/technicians', {signal}), [owner]);
  const options = reports.data?.cases.filter(item => item.assignable) || [];
  const report = options.find(item => item.id === selected) || (options.length === 1 ? options[0] : undefined);
  const review = report?.status === 'Submitted';
  const transfer = !!report?.technician_id;

  function find() {
    const value = reference.trim().toUpperCase();
    if (value && !/^CW-\d{1,12}$/.test(value)) {
      setMessage('Enter a report reference such as CW-1023.');
      return;
    }
    setMessage('');
    select('');
    key.current = undefined;
    if (value === searched) reports.refresh();
    else setSearched(value);
  }

  async function submit() {
    if (busy || reports.loading || !report || !technician || (transfer && note.trim().length < 3)) return;
    key.current ||= randomUUID();
    setMessage('');
    setBusy(true);
    try {
      await api(owner, path + '/assign-case', {method:'POST', body:{
        case_id:report.id, technician_id:technician, expected:report.technician_id,
        key:key.current, review, note:transfer ? note.trim() : '',
      }});
      saved(t('Technician assigned to {reference}.',{reference:report.reference_number}));
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }

  return <Modal visible animationType="slide" onRequestClose={() => { if (!busy) close(); }}>
    <KeyboardSafeArea style={{flex:1,backgroundColor:colors.white}}>
      <Page>
        <Title title="Assign a technician" />
        <Field label="Find a report by reference" value={reference} onChangeText={setReference}
          autoCapitalize="characters" placeholder="CW-1023" maxLength={15} editable={!busy} />
        <Button label="Find report" tone="secondary" disabled={busy || reports.loading} onPress={find} />
        <Message text={message || reports.error || directory.error} error />
        {(reports.loading || directory.loading) && <Skeleton label="Checking reports and technicians…" />}
        {reports.data && !reports.loading && !options.length && <Message text="No assignable report was found for this conversation participant." />}
        {directory.error && <Button label="Retry" tone="quiet" onPress={directory.refresh} />}
        <Select label="Report" value={report?.id || ''} disabled={busy || reports.loading}
          onChange={value => { select(value); setNote(''); key.current = undefined; }}
          translateOptions={false} options={options.map(item => ({
            value:item.id, label:[item.reference_number,t(item.crop),t(item.status),item.technician_name].filter(Boolean).join(' · '),
          }))} />
        <Select label="Technician" value={technician} disabled={busy || directory.loading} search
          onChange={value => { setTechnician(value); key.current = undefined; }} translateOptions={false}
          options={(directory.data?.technicians || []).map(person => ({value:person.id,label:person.full_name}))} />
        {transfer && <Field label="Reason for reassignment" value={note} multiline maxLength={1000} editable={!busy}
          onChangeText={value => { setNote(value); key.current = undefined; }} />}
        <ActionGrid>
          <Button label="Close" tone="secondary" disabled={busy} onPress={close} />
          <Button label={transfer ? 'Reassign technician' : review ? 'Review and assign' : 'Assign technician'}
            disabled={busy || reports.loading || !report || !technician || (transfer && note.trim().length < 3)}
            onPress={submit} />
        </ActionGrid>
      </Page>
    </KeyboardSafeArea>
  </Modal>;
}
