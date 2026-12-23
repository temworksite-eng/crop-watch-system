import { Pressable } from './Interactions';
import { Priorities, type OpenPriority, type PriorityView } from './Priorities';
import { Text } from './Typography';
import { View, useWindowDimensions } from 'react-native';
import { FieldHero } from './Display';
import { api } from './api';
import { useDates, useCopy } from './copy';
import type { Draft, Incident, Profile } from './contracts';
import { Icon } from './Icons';
import { ActionGrid, Badge, Button, Card, Message, Page, Skeleton, StatusPill, colors, roleName, s, useResource } from './ui';


type Summary = { total: number; active: number; awaiting: number; more_info: number; queued: number; verified: number; closed: number; ongoing?:number; under_review?:number; resolved?:number };
type Destination = 'explore' | 'how' | 'cases' | 'drafts' | 'inbox' | 'resources' | 'accounts' | 'audit' | 'analytics' | 'advisories';

export function ReportRow({ item, open, embedded }: { embedded?: boolean; item: Incident; open: (id: string) => void }) {
  const dateText = useDates();
  const t = useCopy();
  return <Pressable accessibilityRole="button" onPress={() => open(item.id)} style={({ pressed }) => [{
    backgroundColor: pressed ? colors.sage : colors.white, borderColor: colors.line, borderWidth: embedded ? 0 : 1,
    borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 64,
  }]}>
    <View style={{ backgroundColor: colors.sage, borderRadius: 12, width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}><Icon name="leaf" size={20} /></View>
    <View style={{ flex: 1, minWidth:0, gap: 4 }}>
      <Text style={s.label}>{item.reference_number}</Text>
      <Text style={s.text}>{t(item.crop)}</Text>
      <Text style={s.muted}>{item.location.label} · {dateText(item.created_at)}</Text>
      <StatusPill status={item.status} />
    </View>
    <Icon name="next" size={18} />
  </Pressable>;
}

export function Home({ profile, online, drafts, unread, start, openCase, go, refreshVersion, openPriority, priorities }: {
  openPriority: OpenPriority; priorities?:PriorityView;
  profile: Profile; online: boolean; drafts: Draft[]; unread?: number; start: () => void; openCase: (id: string) => void;
  go: (name: Destination) => void; refreshVersion: number;
}) {
  const t = useCopy();
  const { width, fontScale } = useWindowDimensions();
  const columns = width / fontScale < 320 ? 1 : width / fontScale < 540 ? 2 : 3;
  const result = useResource(async signal => {
    if (!online) return;
    const [overview, work, reports] = await Promise.all([
      api<Summary>(profile.id, '/overview', { signal }),
      api<{ totals: Record<string, number>; fieldlensPriorities?: boolean; fieldlensFarmerActions?: boolean; fieldlensAdminDesk?: boolean; fieldlensWeek?: boolean; fieldlensVisitTasks?: boolean; fieldlensVisitDeadlines?: boolean; fieldlensDateInbox?: boolean; fieldlensDateSuggestions?: boolean; fieldlensDeclinedDates?: boolean; fieldlensReplacementRequests?: boolean; fieldlensDateReview?: boolean }>(profile.id, '/work-summary', { signal }),
      api<{ incidents: Incident[] }>(profile.id, '/incidents', { signal }),
    ]);
    return { overview, work: work.totals, priorities:work.fieldlensPriorities, farmerActions:work.fieldlensFarmerActions, adminDesk:work.fieldlensAdminDesk, week:work.fieldlensWeek, visitTasks:work.fieldlensVisitTasks, deadlines:work.fieldlensVisitDeadlines, dateInbox:work.fieldlensDateInbox, dateSuggestions:work.fieldlensDateSuggestions, declinedDates:work.fieldlensDeclinedDates, replacementRequests:work.fieldlensReplacementRequests, dateReview:work.fieldlensDateReview, recent: reports.incidents.slice(0, 3) };
  }, [profile.id, online, refreshVersion]);
  const data = result.data;
  const farmer = profile.role === 'farmer';
  const technician = profile.role === 'technician';
  const overview = data?.overview;
  const figures: [string, number | undefined, boolean?][] = farmer ? [
    ['Ongoing', overview?.ongoing ?? overview?.active],
    [overview?.under_review===undefined?'Awaiting review':'Under Review', overview?.under_review ?? overview?.awaiting, true],
    [overview?.resolved===undefined?'Closed, resolved or rejected':'Resolved', overview?.resolved ?? overview?.closed],
  ] : technician ? [
    ['Assigned reports', overview?.total], ['New assignments', overview?.queued], ['Awaiting staff action', data?.work.action, true],
  ] : [
    ['Open reports', overview?.active], ['Unassigned reports', data?.work.unassigned, true], ['Cases requiring attention', data?.work.action],
  ];
  const queued = drafts.filter(draft => ['waiting','submitting','failed','conflict'].includes(draft.status)).length;
  const saved = drafts.filter(draft => draft.status === 'saved').length;
  return <Page onRefresh={online ? result.pull : undefined}>
    <View style={{ borderRadius: 24, minHeight: 212, overflow: 'hidden', backgroundColor: colors.forest }}>
      <FieldHero online={online} />
      <View style={{ marginTop: 'auto', padding: 12 }}>
        <View style={{ flexDirection:'row',alignItems:'center',gap:10,padding:12,borderRadius:14,backgroundColor:'rgba(255,254,250,0.94)',borderWidth:1,borderColor:colors.white }}>
          <View style={{flex:1,minWidth:0,gap:4}}><Text accessibilityRole="header" style={[s.heading, { color: colors.ink,fontSize:30 }]}>{t('Welcome, {name}', { name: profile.full_name })}</Text>
          <Text style={[s.muted, { color: colors.muted }]}>{t(roleName[profile.role])} · Caraga</Text></View>
        <Pressable onPress={() => go('inbox')} accessibilityRole="button"
          accessibilityLabel={t('Activity inbox') + (unread ? ', ' + t('{count} unread', { count: unread }) : '')}
          style={{ flexShrink:0,width: 48, height: 48, borderRadius: 24, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="bell" />
          {!!unread && <View style={{ position: 'absolute', top: 7, right: 8, backgroundColor: colors.leaf, minWidth:18,minHeight:18,paddingHorizontal:3,borderRadius:9,alignItems:'center',justifyContent:'center' }}><Text style={{color:colors.white,fontWeight:'800',fontSize:10}}>{unread>99?'99+':unread}</Text></View>}
        </Pressable>
        </View>
      </View>
    </View>
    <Card title={farmer ? 'My reports' : technician ? 'My assignments' : 'Case monitoring'}>
      {online && result.loading && <Skeleton label="Loading case totals…" variant="tiles" />}
      {!online && <Message text="Reconnect to see current case totals." />}
      {overview && <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
        {figures.map(([label,value,warm],index)=><View key={label} style={{
          flexBasis:columns===1?'100%':columns===2?'46%':'30%',flexGrow:1,minWidth:0,
          borderRadius:18,borderCurve:'continuous',padding:16,gap:12,backgroundColor:colors.white,
          borderWidth:1,borderColor:warm?'#e4d3a0':colors.line,boxShadow:colors.cardShadow,
        }}>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:columns===2 && index===2?'flex-start':'space-between',gap:10}}>
            <View style={{width:44,height:44,borderRadius:14,backgroundColor:warm?colors.gold:colors.sage,justifyContent:'center',alignItems:'center'}}>
              <Icon name={index===2?'resolved':index===1?'clock':'trend'} size={24} color={warm?'#85601b':colors.pine}/>
            </View>
            <Text selectable style={{fontSize:32,fontWeight:'800',fontVariant:['tabular-nums'],color:colors.ink,flexShrink:1}}>{value??'—'}</Text>
          </View>
          <Text style={[s.label,{lineHeight:20}]}>{t(label)}</Text>
        </View>)}
      </View>}
      {result.error && <><Message text={result.error} error /><Button label="Retry" tone="secondary" onPress={result.refresh} /></>}
      {farmer ? <Button icon="add" label="Report an incident" onPress={start} /> : <Button icon="reports" label="View case records" onPress={() => go('cases')} />}
      {technician && overview && <Badge warm={overview.more_info > 0}>{overview.more_info} {t("awaiting Farmer information")}</Badge>}
      {farmer && overview && overview.more_info > 0 && <Message text={t('{count} reports are waiting for your reply.', { count: overview.more_info })} />}
    </Card>
    {online && ((technician && data?.priorities) || (farmer && data?.farmerActions) ||
      (profile.role==='administrator' && data?.adminDesk)) &&
      <Priorities key={profile.role+profile.id+!!data.week+!!data.visitTasks+!!data.deadlines+!!data.dateInbox+!!data.dateSuggestions+!!data.declinedDates+!!data.replacementRequests+!!data.dateReview} dateReview={data.dateReview} replacementRequests={data.replacementRequests} declinedDates={data.declinedDates} dateSuggestions={data.dateSuggestions} dateInbox={data.dateInbox} deadlines={data.deadlines} week={data.week} visitTasks={data.visitTasks} owner={profile.id} role={profile.role}
      initial={priorities} open={openPriority} refreshVersion={refreshVersion}/>}
    {farmer && <Card title="Drafts and uploads">
      <View style={s.row}><Badge>{saved} {t('Saved drafts')}</Badge><Badge warm={queued > 0}>{queued} {t('Waiting to upload')}</Badge></View>
      <Button label="Open saved drafts" tone="secondary" onPress={() => go('drafts')} />
    </Card>}
    {online && result.loading && <Card title="Recent reports"><Skeleton label="Loading reports…" /></Card>}
    {data && online && <Card title="Recent reports">
      {data.recent.length ? data.recent.map(item => <ReportRow key={item.id} item={item} open={openCase} />)
        : <Text style={s.muted}>{t("No reports are available yet.")}</Text>}
      <Button label="View all" tone="quiet" onPress={() => go('cases')} />
    </Card>}
    <Card title={farmer ? 'Knowledge Center' : 'Workspace tools'}>
      <ActionGrid>
      <Button icon="book" label={farmer ? 'Browse crop resources' : 'Knowledge Center'} tone="secondary" onPress={() => go('resources')} />
      <Button icon="leaf" label="Explore" tone="secondary" onPress={() => go('explore')} />
      <Button icon="check" label="How It Works" tone="quiet" onPress={() => go('how')} />
      {!farmer &&
        <Button icon="bars" label="Report analytics" tone="secondary" onPress={() => go('analytics')} />}
      {profile.fieldlensAdvisories && <Button icon="book" label="Agricultural advisories" tone="secondary" onPress={()=>go('advisories')} />}
      {profile.role === 'administrator' && <Button icon="profile" label="Manage accounts" tone="secondary" onPress={() => go('accounts')} />}
      {profile.role === 'administrator' && <Button icon="reports" label="Staff activity" tone="secondary" onPress={() => go('audit')} />}
      </ActionGrid>
    </Card>
  </Page>;
}
