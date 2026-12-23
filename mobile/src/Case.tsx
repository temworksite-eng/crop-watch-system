import { Pressable } from './Interactions';
import { ItemMenu } from './Folders';
import { recoveryCheck } from '../../public/assets/fieldlens-recovery.js';
import { StudyCenter, StudyReview } from './FieldStudy';
import { QuestionReview } from './QuestionReview';
import { FramingCase, FramingCenter, type FramingMemory } from './FieldFraming';
import { RecoveryPlan, RecoveryQueue, type PlanSnapshot } from './field-recovery';
import { FarmerSteps } from './FarmerSteps';
import { showNextSteps } from '../../public/assets/fieldlens-next.js';
import { Text } from './Typography';
import { Icon } from './Icons';
import { useContext, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { Linking, View, type LayoutChangeEvent, type ScrollView } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { randomUUID } from 'expo-crypto';
import { api, apiUrl, ApiError, getAccess } from './api';
import { clearCache,eraseFile,loadCache,storeCache } from './device';
import { CopyLanguage, useDates, useCopy } from './copy';
import { caseBrief } from '../../public/assets/fieldlens-brief.js';
import { CaseBrief } from './CaseBrief';
import { CaseFields } from './CaseFields';
import { ComparisonPermission } from './FieldComparison';
import { MatchStudy } from './MatchStudy';
import { FieldLensReview } from './FieldLensReview';
import { TechnicianCoach } from './evidence-coach';
import { ReplyGuide } from './ReplyGuide';
import { guidedRound } from '../../public/assets/fieldlens-replies.js';
import { FieldInvestigations, InvestigationQueue, OfflineCheck, type FieldEditor } from './FieldInvestigations';
import { FieldVisit, VisitSchedule, type Visit, type BriefVisit } from './FieldVisits';
import { photoRequest } from '../../public/assets/fieldlens-review.js';
import { ReportRow } from './Home';
import { caseStatuses } from './Map';
import { Files } from './Files';
import { uploadFile } from './sync';
import type { Case, Incident, LocalFile, Person, PhotoReview, Profile } from './contracts';
import { ActionGrid, Busy, Button, Card, Field, Message, Page, Select, Skeleton, StatusPill, Title, colors, errorText, s, useResource } from './ui';

const actionNames: Record<string, string> = {
  assign: 'Assign technician', transfer: 'Reassign technician', review: 'Start review', review_note: 'Add internal review note',
  investigate: 'Start investigation', assessment: 'Record staff assessment', request_info: 'Request more information',
  clarify: 'Reply with more information', release_update: 'Release update to Farmer', staff_message: 'Message authorized staff',
  verify: 'Verify incident', resolve: 'Resolve case', reject: 'Reject report', close: 'Close case', work_complete: 'Complete work request',
  work_request: 'Request field work',
};
const requiresMessage = new Set(['transfer', 'review_note', 'assessment', 'request_info', 'clarify',
  'release_update', 'staff_message', 'verify', 'resolve', 'reject', 'close', 'work_complete', 'work_request']);
function choices(data: Case, profile: Profile) {
  const status = data.incident.status;
  if (profile.role === 'farmer') return status === 'Needs More Information' ? ['clarify'] : [];
  const available = ['staff_message'];
  if (profile.role === 'administrator') {
    if (status === 'Submitted') available.unshift('review');
    if (status === 'Under Review') available.unshift('assign', 'request_info', 'reject');
    if (['Under Review', 'Needs More Information'].includes(status)) available.unshift('review_note');
    if (data.assignment && ['Assigned', 'Under Investigation', 'Needs More Information', 'Verified'].includes(status)) available.unshift('transfer', 'work_request');
    if (status === 'Resolved') available.unshift('close');
  } else {
    if (status === 'Assigned') available.unshift('investigate');
    if (['Under Investigation', 'Verified'].includes(status)) available.unshift('assessment', 'release_update');
    const assessed = data.findings.some(item => item.kind === 'assessment');
    if (status === 'Under Investigation') {
      available.unshift('request_info', 'reject');
      if (assessed) available.unshift('verify');
    }
    if (assessed && ['Under Investigation', 'Verified'].includes(status)) available.unshift('resolve');
    if (data.actions.some(item => item.action_type === 'work_request' && item.target_id === profile.id
      && !data.actions.some(response => response.action_type === 'work_complete' && response.related_action_id === item.id))) {
      available.push('work_complete');
    }
  }
  return available;
}
export function IncidentList({ profile, online, open, start, work, initialStatus }: {
  start:()=>void;
  profile: Profile; online: boolean; open: (id: string) => void; work?: 'unassigned' | 'unmatched'; initialStatus?: 'Submitted';
}) {
  const dateText = useDates();
  const t=useCopy();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [showTools, setShowTools] = useState(false);
  const [status, setStatus] = useState<string>(initialStatus || '');
  const useCache = profile.role==='farmer' && !work && (!online || (page===1 && !query && !status));
  const cache = useResource(() => !online && useCache ? loadCache<Incident[]>(profile.id,'farmer-reports',24*60*60_000).catch(() => undefined)
    : Promise.resolve(undefined),[profile.id,online,useCache]);
  const result = useResource(async signal => {
    if (!online) return;
    try {
      const value = await api<{ incidents: Incident[]; pages: number; fieldlensStudy?: boolean; fieldlensQuestionReview?: boolean; fieldlensFraming?: boolean; fieldlensRecovery?: boolean; fieldlensVisits?: boolean; fieldlensInvestigations?: boolean }>(profile.id,
        '/incidents?' + new URLSearchParams({ page:String(page), status, q:query, ...(work ? { work } : {}) }).toString(), { signal });
      if (useCache && !signal.aborted) await storeCache(profile.id,'farmer-reports',value.incidents.map(({id,reference_number,crop,status,created_at,location}) =>
        ({id,reference_number,crop,status,created_at,location:{label:location.label}}))).catch(() => undefined);
      return value;
    } catch (error) {
      if (useCache && error instanceof ApiError && [401,403,404].includes(error.status)) void clearCache(profile.id,'farmer-reports');
      throw error;
    }
  }, [profile.id, page, query, status, online, work]);
  const tools = result.data;
  const staff = profile.role !== 'farmer';
  const hasTools = tools && (tools.fieldlensVisits || tools.fieldlensStudy || tools.fieldlensFraming || tools.fieldlensRecovery ||
    (staff && (tools.fieldlensQuestionReview || tools.fieldlensInvestigations)));
  const searchReports = () => { setPage(1); setQuery(search.trim()); result.refresh(); };
  return <Page onRefresh={online ? result.pull : undefined}>
    <View style={s.row}>
      <View style={{ flex: 1 }}>
        <Title title={profile.role === 'farmer' ? 'My reports' : profile.role === 'technician' ? 'Assignments' : 'Case records'}
          subtitle={profile.role === 'technician' ? 'Reports currently assigned to you.' : undefined} />
      </View>
      {profile.role === 'farmer' && <Pressable onPress={start} accessibilityRole="button" accessibilityLabel={t('Report an incident')}
        style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.white }}>
        <Icon name="add" />
      </Pressable>}
    </View>
    {online && hasTools && <>
      <Button label="Field tools" icon="leaf" tone="secondary" expanded={showTools} onPress={() => setShowTools(visible => !visible)} />
      {showTools && <Card>
        {tools.fieldlensVisits && <VisitSchedule owner={profile.id} open={open} />}
        {staff && tools.fieldlensInvestigations && <InvestigationQueue owner={profile.id} open={open} />}
        {tools.fieldlensRecovery && <RecoveryQueue owner={profile.id} open={open} />}
        {staff && tools.fieldlensQuestionReview && <QuestionReview owner={profile.id} admin={profile.role==='administrator'} />}
        {tools.fieldlensFraming && <FramingCenter owner={profile.id} open={open} />}
        {tools.fieldlensStudy && <StudyCenter owner={profile.id} farmer={!staff} />}
      </Card>}
    </>}
    {work && <Message text={work === 'unassigned' ? 'Unassigned cases' : 'Reports needing location verification'} />}
    {!online && <Message text={cache.data ? 'Saved report summaries may be stale. Reconnect to open a case.'
      : 'Connect to load reports. Saved drafts remain available on this device.'} />}
    {!online && cache.data?.data.map(item => <Card key={item.id} title={item.reference_number}>
      <Text style={s.text}>{t(item.crop)} · {item.location.label}</Text><StatusPill status={item.status} />
      <Text style={s.muted}>{t('Last synchronized')} · {dateText(new Date(cache.data!.at).toISOString())}</Text>
    </Card>)}
    {online && <Card>
      <Select label="Case status" options={[{ value: '', label: 'All reports' }, ...caseStatuses.map(value => ({ value, label: value }))]}
        value={status} onChange={value => { setPage(1); setStatus(value); }} />
      <Field label="Search by reference or crop" maxLength={60} value={search} onChangeText={setSearch} returnKeyType="search"
        onSubmitEditing={searchReports} />
      <ActionGrid>
        <Button label="Search reports" icon="search" onPress={searchReports} />
        {!!(search || status || query) && <Button label="Clear" tone="quiet"
          onPress={() => { setSearch(''); setQuery(''); setStatus(''); setPage(1); }} />}
      </ActionGrid>
    </Card>}
    {online && result.loading && <Skeleton label="Loading reports…" />}
    {online && result.error && <><Message text={result.error} error /><Button label="Retry" tone="secondary" onPress={result.refresh} /></>}
    {online && result.data?.incidents.map(item => <View key={item.id} style={[s.card, { padding: 4, gap: 0 }]}>
      <ReportRow item={item} open={open} embedded />
      <View style={{alignSelf:'flex-end'}}><ItemMenu pinned={!!item.pinned_at} kind="report" owner={profile.id} id={item.id} changed={result.refresh} /></View>
    </View>)}
    {online && result.data && !result.data.incidents.length && <Text style={s.muted}>{t("No reports match this view.")}</Text>}
    {online && result.data && <View style={s.row}>
      <Button label="Previous page" disabled={page <= 1} tone="quiet" onPress={() => setPage(page - 1)} />
      <Button label="Next page" disabled={page >= result.data!.pages} tone="secondary" onPress={() => setPage(page + 1)} />
    </View>}
  </Page>;
}

function PrivateVideo({ uri, token }: { uri: string; token: string }) {
  const player = useVideoPlayer({ uri, headers: { Authorization: 'Bearer ' + token }, useCaching: false });
  return <VideoView player={player} nativeControls style={{ width: '100%', height: 218, backgroundColor: '#17271e', borderRadius: 12 }} />;
}
function Evidence({ owner, items }: { owner: string; items: { uri: string; name: string; type: string }[] }) {
  const [preview, setPreview] = useState<{ uri: string; name: string; type: string; token: string }>();
  const [error, setError] = useState('');
  if (!items.length) return null;
  return <View style={{ gap: 7 }}>
    {items.map(item => <Button key={item.uri} label={'Open ' + item.name} tone="secondary" onPress={async () => {
      setError('');
      try { const session = await getAccess(owner); setPreview({ ...item, token: session.access_token }); }
      catch (problem) { setError(errorText(problem)); }
    }} />)}
    <Message error text={error} />
    {preview && <View style={{ gap: 8 }}>
      {preview.type.startsWith('video/') ? <PrivateVideo key={preview.uri} uri={preview.uri} token={preview.token} />
        : <Image source={{ uri: preview.uri, headers: { Authorization: 'Bearer ' + preview.token } }}
          cachePolicy="none" accessibilityLabel={preview.name} contentFit="contain" style={{ width: '100%', height: 225, backgroundColor: '#e2e9db', borderRadius: 12 }}
          onError={() => setError('This attachment is unavailable. Check your case access or try again.')} />}
      <Button label="Close attachment" tone="quiet" onPress={() => { setPreview(undefined); setError(''); }} />
    </View>}
  </View>;
}

function CasePeople({ owner, people }: { owner: string; people: Person[] }) {
  const t = useCopy();
  const [selected, setSelected] = useState('');
  const [message, setMessage] = useState('');
  const details = useResource(async () => {
    if (!selected) return;
    const { person } = await api<{ person: Person }>(owner, '/profiles/' + selected);
    const session = person.avatar_updated_at ? await getAccess(owner) : undefined;
    const avatar = session ? { uri: apiUrl('/profiles/' + selected + '/avatar?v=' + encodeURIComponent(person.avatar_updated_at!)),
      headers: { Authorization: 'Bearer ' + session.access_token } } : undefined;
    return { person, avatar };
  }, [owner, selected]);
  const person = details.data?.person;
  function contact(kind: 'tel:' | 'sms:') {
    if (!person?.phone || !/^\+?[0-9]{7,15}$/.test(person.phone)) return;
    void Linking.openURL(kind + person.phone).catch(() => setMessage('Android could not open the contact action.'));
  }
  return <>
    {people.map(item => <Button key={item.id} label={item.full_name} tone="secondary" icon="profile"
      onPress={() => { setMessage(''); setSelected(item.id === selected ? '' : item.id); }} />)}
    {selected && details.loading && <Busy label="Checking profile access…" />}
    {selected && details.error && <><Message text={details.error} error /><Button label="Retry profile" tone="secondary" onPress={details.refresh} /></>}
    {selected && person?.id === selected && <View style={{ gap: 8, backgroundColor: colors.sage, borderRadius: 12, padding: 12 }}>
      {details.data?.avatar && <Image source={details.data.avatar} cachePolicy="none" accessibilityLabel={t("Shared profile picture")}
        style={{ width: 56, height: 56, borderRadius: 28 }} />}
      <Text style={s.label}>{person.full_name}</Text>
      <Text style={s.text}>{person.phone || t('Contact number unavailable')}</Text>
      {person.phone && <View style={s.row}>
        <Button label="Open phone app" tone="quiet" onPress={() => contact('tel:')} />
        <Button label="Open messaging app" tone="quiet" onPress={() => contact('sms:')} />
      </View>}
    </View>}
    <Message text={message} error />
  </>;
}

function CaseThumbnail({ owner, uri }: { owner:string; uri:string }) {
  const t=useCopy();
  const token=useResource(() => getAccess(owner).then(session=>session.access_token),[owner,uri]);
  const [failed,setFailed]=useState(false);
  if (!token.data || failed) return null;
  return <Image source={{ uri,headers:{ Authorization:'Bearer '+token.data } }} contentFit="cover" cachePolicy="none"
    accessibilityLabel={t('Report attachment preview')} onError={() => setFailed(true)}
    style={{ width:76,height:76,borderRadius:13,backgroundColor:colors.sage }} />;
}

export function CaseView({ profile, id, online, refreshVersion, openConversations, source:destination }: {
  source?:string;
  profile: Profile; id: string; online: boolean; refreshVersion: number; openConversations: () => void;
}) {
  const dateText = useDates();
  const t = useCopy();
  const detail = useResource(async signal => {
    if (online) return api<Case>(profile.id, '/incidents/' + id, { signal });
  }, [profile.id, id, online, refreshVersion]);
  const [success, setSuccess] = useState('');
  const [editing,edit] = useState<FieldEditor>(null);
  const [match,setMatch]=useState<string>();
  const [permissionVersion,bumpPermission]=useState(0);
  const [check,setCheck]=useState<ReturnType<typeof recoveryCheck>>();
  const [visit,setVisit]=useState<Visit|null>();
  const [snapshot,setSnapshot]=useState<BriefVisit>();
  const [planSnapshot,setPlanSnapshot]=useState<PlanSnapshot>();
  const scroll=useRef<ComponentRef<typeof ScrollView>>(null);
  const positions=useRef<Record<string,number>>({});
  const lang=useContext(CopyLanguage);
  const [review,setReview]=useState<PhotoReview>();
  // A transient connection change can remount the case contents. Never persist study shots.
  const framingMemory=useMemo<FramingMemory>(()=>({}),[profile.id,id]);
  const editor = {id,owner:profile.id,editing,edit};
  useEffect(()=>{setCheck(undefined);setMatch(undefined);setVisit(undefined);setReview(undefined);},[profile.id,profile.role,id,online,refreshVersion,detail.loading]);
  useEffect(()=>{edit(null);},[id,profile.id,profile.role]);
  const data = online ? detail.data : undefined;
  const brief=useMemo(()=>data?.incident.id===id && !detail.loading && !detail.error
    ? caseBrief(data,profile,lang) : null,[data,id,detail.loading,detail.error,profile,lang]);
  const next=data?.incident.id===id && !detail.loading && !detail.error && showNextSteps(data,profile);
  const officeJump=profile.role==='administrator' && destination &&
    ['case-actions','case-visit','case-recovery','case-investigation','case-report'].includes(destination);
  const staffJump=(profile.role==='technician' || officeJump) && destination;
  const farmerJump=profile.role==='farmer' && destination &&
    ['case-actions','case-visit','case-recovery','case-report'].includes(destination) && destination;
  const jump=staffJump || (next && farmerJump);
  const links=!!brief || next || !!staffJump || !!data?.fieldlens?.visits;
  // Preserve a requested destination while the case permission check is pending.
  const pending=useRef(staffJump || farmerJump);
  useEffect(()=>{
    if(!pending.current || !data || detail.loading)return;
    // Wait for the surrounding cards to settle before focusing the requested section.
    const timer=setTimeout(()=>{pending.current=false;},3000);
    return ()=>clearTimeout(timer);
  },[data,detail.loading]);
  useEffect(()=>{
    if(!links){setSnapshot(undefined);positions.current={};}
    if(!next)setPlanSnapshot(undefined);
  },[links,next]);
  if (!online) return <Page><Title title="Report details" /><Message text="Connect to check access and open this report." />
    {profile.role==='technician' && <OfflineCheck key={profile.id+id} {...editor} />}</Page>;
  if (!data) return <Page><Title title="Report details" />
    {detail.loading ? <Skeleton label="Checking case access…" variant="detail" /> : <><Message text={detail.error} error /><Button label="Check case access again" onPress={detail.refresh} /></>}
  </Page>;
  const { incident, assignment } = data;
  const base = '/incidents/' + id;
  const media = (action: string | null) => data.attachments.filter(item => item.action_id === action).map(item =>
    ({ uri: apiUrl(base + '/media/' + item.id), name: item.original_name, type: item.content_type }));
  const thumbnail = media(null).find(row => row.type.startsWith('image/'))?.uri
    ?? (data.photos.length ? apiUrl(base+'/photos/'+data.photos[0].id) : undefined);
  // Cards are direct children of the page. Timeline entries are measured
  // inside their card, so add its offset after any expansion or reflow.
  const anchor=(source:string)=>(event:LayoutChangeEvent)=>{
    positions.current[source]=event.nativeEvent.layout.y;
    if(pending.current===source)scroll.current?.scrollTo({y:Math.max(0,positions.current[source]-12),animated:false});
  };
  function openSource(source:string){
    const offsets=positions.current;
    const parent=source.startsWith('case-')?0:offsets.timeline;
    if(parent!=null && offsets[source]!=null)
      scroll.current?.scrollTo({y:Math.max(0,parent+offsets[source]-12),animated:true});
  }
  const appointment=data.fieldlens?.visits && <FieldVisit feedback={data.fieldlens.visitFeedback} checkin={data.fieldlens.visitCheckin} time={data.fieldlens.visitTime} guide={data.fieldlens.visitGuide} onVisit={data.fieldlens.investigations?setVisit:undefined}
    onBriefVisit={links?setSnapshot:undefined} key={'visit:'+profile.id+id} profile={profile} id={id} />;
  const recovery=data.fieldlens?.recovery && !detail.loading && <RecoveryPlan key={'recovery:'+profile.id+id}
    onPlan={next?setPlanSnapshot:undefined} data={review?{...data,fieldlens:{...data.fieldlens,review}}:data}
    profile={profile} match={match} check={check} />;
  const canAct = choices(data, profile).length > 0;
  const caseActions = canAct && <Actions
    key={profile.role==='farmer' ? data.actions.find(item=>item.action_type==='request_info')?.id || id : id}
    guidance={detail.loading?null:guidedRound(data,profile)} onLayout={anchor('case-actions')}
    profile={profile} data={data} online={online && !detail.loading} onSuccess={() => {
      setSuccess('Case update recorded.'); detail.refresh();
    }} />;
  return <Page scrollRef={scroll} onRefresh={detail.pull}>
    <Card>
      <View style={{ flexDirection:'row',alignItems:'flex-start',gap:11 }}>
      {!!thumbnail && <CaseThumbnail owner={profile.id} uri={thumbnail} />}
      <View style={{ flex:1,minWidth:0,gap:4 }}>
      <Title title={incident.reference_number} subtitle={t(incident.crop) + ' · ' + incident.location.label} literal />
      <StatusPill status={incident.status} />
      <Text style={s.muted}>{t("Reported")} {dateText(incident.created_at)}</Text>
      </View></View>
      <ActionGrid>
        {canAct && <Button label="Go to case actions" onPress={() => openSource('case-actions')} />}
        {appointment && snapshot != null && <Button label="Open visit" tone="secondary" onPress={() => openSource('case-visit')} />}
        <Button label="Report conversations" tone="secondary" icon="chat" onPress={openConversations} />
      </ActionGrid>
    </Card>
    {detail.loading && <Busy label="Checking case access…" />}
    <Message text={success} />
    {next && <FarmerSteps data={data} profile={profile} openSource={openSource} visit={snapshot} plan={planSnapshot}/>}
    {brief && <View onLayout={anchor('case-brief')}><CaseBrief initiallyOpen={jump==='case-brief'} key={'brief:'+profile.id+id} model={brief} openSource={openSource}
      visit={data.fieldlens?.visits?snapshot:null} /></View>}
    {profile.role === 'farmer' && caseActions}
    <Card title="Farmer’s observation" onLayout={anchor('case-report')}>
      <Text style={s.label}>{incident.location.label}</Text>
      <Text style={s.muted}>{t("Observed")} {dateText(incident.observed_on)}</Text>
      <Text style={s.text}>{incident.description}</Text>
      <Evidence owner={profile.id} items={[...media(null), ...data.photos.map((photo, index) => ({
        uri: apiUrl(base + '/photos/' + photo.id), name: 'report photo ' + (index + 1), type: 'image/webp',
      }))]} />
    </Card>
    {profile.role !== 'farmer' && caseActions}
    {links && appointment?<View onLayout={anchor('case-visit')}
      style={snapshot===null?{display:'none'}:undefined}>{appointment}</View>:appointment}
    {data.fieldlens?.investigations && profile.role!=='farmer' && <View onLayout={anchor('case-investigation')}><FieldInvestigations key={'investigation:'+profile.id+id} {...editor}
      data={review?{...data,fieldlens:{...data.fieldlens,review}}:data} match={match} visit={visit} resetVisit={()=>setVisit(undefined)}
      onRecorded={data.fieldlens.recovery ? log=>setCheck(recoveryCheck(log)) : undefined} /></View>}
    {(next || jump) && recovery?<View onLayout={anchor('case-recovery')}
      style={planSnapshot && planSnapshot!=='error' && !planSnapshot.items.length?{display:'none'}:undefined}>{recovery}</View>:recovery}
    {data.fieldlens?.comparison && profile.role === 'farmer' &&
      <ComparisonPermission key={profile.id+incident.id} owner={profile.id} base={base} onChange={()=>bumpPermission(v=>v+1)} />}
    {data.fieldlens?.enabled && profile.role !== 'farmer' &&
      <FieldLensReview key={profile.id + incident.id} data={data} profile={profile} online={online && !detail.loading}
        onMatch={data.fieldlens.investigations?setMatch:undefined} onReview={data.fieldlens.investigations?setReview:undefined} />}
    {online && data.fieldlens?.matchStudy && !detail.loading && incident.id===id &&
      (profile.role==='farmer' || profile.role==='technician') &&
      <MatchStudy key={'matches:'+profile.id+id+permissionVersion} role={profile.role} base={base} owner={profile.id}/>}
    {data.fieldlens?.study && !detail.loading && <StudyReview key={'study:'+profile.id+id} owner={profile.id} id={id}/>}
    {data.fieldlens?.framing && incident.id===id && !detail.loading &&
      <FramingCase key={'framing:'+profile.id+id} owner={profile.id} id={id} memory={framingMemory}/>}
    <CaseFields data={data} profile={profile} online={online} />
    {(assignment || data.people.length > 0) && <Card title="People on this case">
      {!!assignment && <Text style={s.text}>{t('Assigned to {technician} by {administrator}.', { technician: assignment.technician_name, administrator: assignment.administrator_name })}</Text>}
      <CasePeople owner={profile.id} people={data.people} />
    </Card>}
    <Card title="Case timeline" onLayout={anchor('timeline')}>
      {data.actions.map(action => <View key={action.id} onLayout={anchor('action-'+action.id)} style={{ gap: 5, paddingVertical: 8, borderBottomColor: '#d8dfd1', borderBottomWidth: 1 }}>
        <Text style={s.label}>{t(actionNames[action.action_type] || 'Case update')}</Text>
        <Text style={s.muted}>{action.actor_name} · {dateText(action.created_at)}{action.visibility === 'staff' ? ' · ' + t('Staff only') : ''}</Text>
        {!!action.message && <Text style={s.text}>{action.message}</Text>}
        {!!action.recommendations && <Text style={s.muted}>{action.recommendations}</Text>}
        <Evidence owner={profile.id} items={media(action.id)} />
      </View>)}
      {data.history.map((item, index) => !item.case_action_id && <View key={item.created_at + index} onLayout={anchor('history-'+index)}>
        <Text style={s.label}>{t(item.to_status)} · {dateText(item.created_at)}</Text>
        {(item.rejection_reason || item.remarks) && <Text style={s.text}>{item.rejection_reason || item.remarks}</Text>}
      </View>)}
      {data.findings.filter(item => !item.case_action_id).map((item, index) => <View key={item.created_at + index}>
        <Text style={s.label}>{t(item.kind === 'assessment' ? 'Staff assessment' : 'Case update')} · {dateText(item.created_at)}</Text>
        {(item.farmer_message || item.assessment) && <Text style={s.text}>{item.farmer_message || item.assessment}</Text>}
      </View>)}
    </Card>
  </Page>;
}

function Actions({ profile, data, guidance, online, onSuccess, onLayout }: {
  onLayout?:(event:LayoutChangeEvent)=>void;
  profile: Profile; data: Case; guidance: ReturnType<typeof guidedRound>; online: boolean; onSuccess: () => void;
}) {
  const dateText = useDates();
  const available = choices(data, profile);
  const t = useCopy();
  const [selectedAction, setAction] = useState(available[0]);
  const action = available.includes(selectedAction) ? selectedAction : available[0];
  const [message, setMessage] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [technician, setTechnician] = useState('');
  const [related, setRelated] = useState('');
  const [files, setFiles] = useState<LocalFile[]>([]);
  const [feedback, setFeedback] = useState('');
  const [progress, setProgress] = useState('');
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [replyHints,setReplyHints]=useState<Record<string,string>>({});
  const [preparingReply,setPreparingReply]=useState(false);
  const round=online && !attempted ? guidance : null;
  const canDraft=available.includes('request_info');
  const occupied=busy || attempted || !!message || !!recommendations || !!files.length || !!related;
  function draftRequest(text:string){
    if(!online || !canDraft || occupied || !text)return;
    setAction('request_info');setFeedback('');setMessage(text);
  }
  const retryKey = useRef(randomUUID());
  const fileRef = useRef(files);
  const uploadAbort = useRef<AbortController | null>(null);
  const assignment = ['assign', 'transfer'].includes(action);
  const base = '/incidents/' + data.incident.id + '/actions';
  const directory = useResource(() => assignment ? api<{ technicians: Profile[] }>(profile.id, '/technicians') : Promise.resolve({ technicians: [] }),
    [profile.id, assignment, online]);
  const relatedChoices = data.actions.filter(item => action === 'work_complete'
    ? item.action_type === 'work_request' && item.target_id === profile.id && !data.actions.some(response => response.action_type === 'work_complete' && response.related_action_id === item.id)
    : ['staff_message','work_request','work_complete'].includes(item.action_type));
  useEffect(() => () => {
    uploadAbort.current?.abort();
    fileRef.current.forEach(item => eraseFile(profile.id, item));
  }, [profile.id]);
  const change = async (next: LocalFile[]) => { fileRef.current = next; setFiles(next); };
  function reset() {
    for (const item of fileRef.current) eraseFile(profile.id, item);
    void change([]);
    retryKey.current = randomUUID();
    setAttempted(false); setMessage(''); setRecommendations(''); setTechnician(''); setRelated(''); setFeedback('');
  }
  async function send() {
    if (requiresMessage.has(action) && message.trim().length < 3) { setFeedback('Enter at least three characters.'); return; }
    if (assignment && !technician) { setFeedback('Select an available technician.'); return; }
    if (action === 'work_complete' && !related) { setFeedback('Select the work request.'); return; }
    const controller = new AbortController();
    uploadAbort.current = controller;
    const signal = controller.signal;
    setBusy(true); setFeedback('');
    try {
      if (attempted) {
        try {
          await api(profile.id, base + '/' + retryKey.current, { signal });
          reset(); onSuccess(); return;
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 404) throw error;
        }
      }
      const { items } = await api<{ items: { id: string; ready: boolean }[] }>(profile.id, '/media/stage?scope=' + retryKey.current, { signal });
      const ready = new Set(items.filter(item => item.ready).map(item => item.id));
      for (const item of fileRef.current) {
        if (item.stageId && ready.has(item.stageId)) continue;
        try {
          const stageId = await uploadFile(profile.id, retryKey.current, item, data.incident.id,
            amount => setProgress(item.name + ' · ' + amount + '%'), signal);
          await change(fileRef.current.map(file => file.id === item.id ? { ...file, stageId, error: undefined } : file));
        } catch (error) {
          await change(fileRef.current.map(file => file.id === item.id ? { ...file, stageId: undefined, error: errorText(error) } : file));
          throw error;
        }
      }
      setProgress('Saving case update…'); setAttempted(true);
      await api(profile.id, base, { method: 'POST', signal, body: {
        action, action_key: retryKey.current, message, recommendations, technician_id: technician,
        related_action_id: related || null, media_ids: [...new Set(fileRef.current.flatMap(item => item.stageId ? [item.stageId] : []))],
      } });
      reset(); onSuccess();
    } catch (error) {
      if (error instanceof ApiError && [403, 422].includes(error.status)) setAttempted(false);
      setFeedback(errorText(error));
    } finally { setBusy(false); setProgress(''); uploadAbort.current = null; }
  }
  return <Card title="Case actions" onLayout={onLayout}>
    {online && data.fieldlens?.coach && <TechnicianCoach key={profile.id+data.incident.id} data={data} profile={profile}
      canDraft={canDraft} occupied={occupied} onDraft={draftRequest}/>}
    {round && <ReplyGuide key={round.request.id+':'+(round.reply?.id||'')} round={round}
      text={message} files={files} hints={replyHints} occupied={occupied} onDraft={canDraft?draftRequest:undefined}>
      {round.reply && <Evidence owner={profile.id} items={data.attachments.filter(item=>
        item.action_id===round.reply?.id && item.content_type.startsWith('image/') &&
        data.fieldlens?.views?.some(view=>view.actionId===round.reply?.id && view.ref==='media/'+item.id)
      ).map(item=>({uri:apiUrl('/incidents/'+data.incident.id+'/media/'+item.id),name:item.original_name,type:item.content_type}))}/>}
    </ReplyGuide>}
    {data.fieldlens?.enabled && profile.role === 'technician' && available.includes('request_info') && !data.fieldlens.review &&
      <Button label="Request another photo" tone="secondary"
        disabled={busy || attempted || !!message || !!recommendations || !!files.length}
        onPress={() => { setAction('request_info'); setRelated(''); setFeedback(''); setMessage(t(photoRequest)); }} />}
    {!round && data.fieldlens?.enabled && action === 'clarify' &&
      <Text style={s.text}>{data.actions.find(item => item.action_type === 'request_info')?.message}</Text>}
    <Select label="Action" value={action} options={available.map(value => ({ value, label: actionNames[value] }))} disabled={busy || attempted}
      onChange={value => { setAction(value); setRelated(''); setFeedback(''); }} />
    {assignment && <>
      {directory.loading && <Busy label="Loading technicians…" />}
      <Message text={directory.error} error />
      {directory.error && <Button label="Retry technician list" tone="quiet" onPress={directory.refresh} />}
      <Select label="Technician" value={technician} search disabled={busy || attempted || directory.loading}
        options={(directory.data?.technicians || []).filter(person => person.id !== data.assignment?.technician_id)
          .map(person => ({ value: person.id, label: person.full_name }))} onChange={setTechnician} />
    </>}
    {!!relatedChoices.length && ['staff_message', 'work_complete'].includes(action) && <Select label={action === 'staff_message' ? 'Reply to (optional)' : 'Work request'}
      value={related} disabled={busy || attempted} onChange={setRelated} options={[
        ...(action === 'staff_message' ? [{ value: '', label: 'New message' }] : []),
        ...relatedChoices.map(item => ({ value: item.id, label: item.actor_name + ' · ' + dateText(item.created_at) + ' · ' + (item.message || '').slice(0, 70) })),
      ]} />}
    <Field label={action === 'assessment' ? 'Assessment' : requiresMessage.has(action) ? 'Message or reason' : 'Remarks (optional)'}
      multiline value={message} onChangeText={setMessage} maxLength={['assign','transfer','reject'].includes(action) ? 1000 : 2000} editable={!busy && !attempted} />
    {action === 'assessment' && <Field label="Recommendations (optional)" multiline value={recommendations} onChangeText={setRecommendations}
      maxLength={2000} editable={!busy && !attempted} />}
    <Files owner={profile.id} files={files} change={change} disabled={busy || attempted} progress={progress}
      fieldLens={data.fieldlens?.enabled && action === 'clarify'}
      onBusyChange={round && action==='clarify'?setPreparingReply:undefined}
      onPhotoCheck={round && action==='clarify'?(id,hint)=>setReplyHints(previous=>({...previous,[id]:hint})):undefined} />
    <Message text={feedback || (!online ? 'Connect to send a case update.' : '')} error={Boolean(feedback)} />
    <Button label={busy ? 'Saving update…' : attempted ? 'Recover or retry update' : 'Send case update'} disabled={!online || busy || preparingReply} onPress={() => { void send(); }} />
  </Card>;
}
