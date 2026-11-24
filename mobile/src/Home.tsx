import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { WorkspaceGuide } from './Help';
import { FieldHero } from './Display';
import { api } from './api';
import { useCopy } from './copy';
import type { Draft, Incident, Profile } from './contracts';
import { Icon } from './Icons';
import { Badge, Button, Card, Message, Page, Skeleton, StatusPill, colors, dateText, roleName, s, useResource } from './ui';


type Summary = { total: number; active: number; awaiting: number; more_info: number; queued: number; verified: number; closed: number; ongoing?:number; under_review?:number; resolved?:number };
type Destination = 'cases' | 'drafts' | 'inbox' | 'resources' | 'accounts' | 'audit' | 'analytics' | 'stations' | 'modules';

export function ReportRow({ item, open }: { item: Incident; open: (id: string) => void }) {
  return <Pressable accessibilityRole="button" onPress={() => open(item.id)} style={({ pressed }) => [{
    backgroundColor: pressed ? colors.sage : colors.white, borderColor: colors.line, borderWidth: 1,
    borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11, minHeight: 64,
  }]}>
    <View style={{ backgroundColor: colors.sage, borderRadius: 12, width: 38, height: 38, alignItems: 'center', justifyContent: 'center' }}><Icon name="leaf" size={20} /></View>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={s.label}>{item.reference_number}</Text>
      <Text style={s.text}>{item.crop}</Text>
      <Text style={s.muted}>{item.location.label} · {dateText(item.created_at)}</Text>
      <StatusPill status={item.status} />
    </View>
    <Icon name="next" size={18} />
  </Pressable>;
}

export function Home({ profile, online, drafts, start, openCase, go, openAdvisories, refreshVersion }: {
  profile: Profile; online: boolean; drafts: Draft[]; start: () => void; openCase: (id: string) => void;
  go: (name: Destination) => void; openAdvisories: () => void; refreshVersion: number;
}) {
  const t = useCopy();
  const { width, fontScale } = useWindowDimensions();
  const result = useResource(async signal => {
    if (!online) return;
    const [overview, work, reports, inbox, flags] = await Promise.all([
      api<Summary>(profile.id, '/overview', { signal }),
      api<{ totals: Record<string, number> }>(profile.id, '/work-summary', { signal }),
      api<{ incidents: Incident[] }>(profile.id, '/incidents', { signal }),
      api<{ unread: number }>(profile.id, '/notifications?compact=1', { signal }),
      api<{ sensors: boolean }>(profile.id, '/field-tools', { signal }).catch(() => ({ sensors: false })),
    ]);
    return { overview, work: work.totals, recent: reports.incidents.slice(0, 3), unread: inbox.unread, flags };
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
  return <Page>
    <View style={{ borderRadius: 24, minHeight: 172, overflow: 'hidden', backgroundColor: colors.forest }}>
      <FieldHero online={online} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
        backgroundColor: 'rgba(12, 42, 27, 0.79)' }} />
      <View style={{ marginTop: 'auto', padding: 18, flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text accessibilityRole="header" style={[s.heading, { color: colors.white }]}>{t('Welcome')}, {profile.full_name.trim().split(/\s+/u)[0]}</Text>
          <Text style={[s.muted, { color: '#e1eddf' }]}>{t(roleName[profile.role])} · Caraga</Text>
        </View>
        <Pressable onPress={() => go('inbox')} accessibilityRole="button"
          accessibilityLabel={t('Activity inbox') + (data?.unread ? ', ' + data.unread + ' unread' : '')}
          style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="bell" />
          {!!data?.unread && <View style={{ position: 'absolute', top: 7, right: 8, backgroundColor: colors.leaf, width: 8, height: 8, borderRadius: 4 }} />}
        </Pressable>
      </View>
    </View>
    <Card title={farmer ? 'My reports' : technician ? 'My assignments' : 'Case monitoring'}>
      {online && result.loading && <Skeleton label="Loading case totals…" variant="tiles" />}
      {!online && <Message text="Reconnect to see current case totals." />}
      {overview && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {figures.map(([label, value, warm], index) => <View key={label} style={{ flexBasis: width / fontScale < 245 ? '100%' : width / fontScale < 380 ? '44%' : '29%',
          flexGrow: 1, backgroundColor: warm ? colors.gold : colors.sage, borderRadius: 16, padding: 12, gap: 6 }}>
          <Icon name={index===2?'check':index===1?'clock':'reports'} size={19} />
          <Text style={s.subhead}>{value ?? '—'}</Text><Text style={s.label}>{t(label)}</Text>
        </View>)}
      </View>}
      {result.error && <><Message text={result.error} error /><Button label="Retry" tone="secondary" onPress={result.refresh} /></>}
      {farmer ? <Button icon="add" label="Report an incident" onPress={start} /> : <Button icon="reports" label="View case records" onPress={() => go('cases')} />}
      {technician && overview && <Badge warm={overview.more_info > 0}>{overview.more_info} awaiting Farmer information</Badge>}
      {farmer && overview && overview.more_info > 0 && <Message text={overview.more_info + ' report(s) are waiting for your reply.'} />}
    </Card>
    <WorkspaceGuide profile={profile} />
    {farmer && <Card title="Drafts and uploads">
      <View style={s.row}><Badge>{saved} {t('Saved drafts')}</Badge><Badge warm={queued > 0}>{queued} {t('Waiting to upload')}</Badge></View>
      <Button label="Open saved drafts" tone="secondary" onPress={() => go('drafts')} />
    </Card>}
    {online && result.loading && <Card title="Recent reports"><Skeleton label="Loading reports…" /></Card>}
    {data && online && <Card title="Recent reports">
      {data.recent.length ? data.recent.map(item => <ReportRow key={item.id} item={item} open={openCase} />)
        : <Text style={s.muted}>No reports are available yet.</Text>}
      <Button label="View all" tone="quiet" onPress={() => go('cases')} />
    </Card>}
    <Card title={farmer ? 'Knowledge Center' : 'Workspace tools'}>
      {farmer ? <Button icon="book" label="Browse crop resources" tone="secondary" onPress={() => go('resources')} /> :
        <Button icon="bars" label="Report analytics" tone="secondary" onPress={() => go('analytics')} />}
      <Button icon="bell" tone="secondary" label="Agricultural advisories" onPress={openAdvisories} />
      {data?.flags.sensors && <Button icon="radio" label="Sensor stations" tone="secondary" onPress={() => go('stations')} />}
      {profile.role === 'administrator' && <>
        <Button label="Manage accounts" tone="secondary" onPress={() => go('accounts')} />
        <Button label="Staff activity" tone="secondary" onPress={() => go('audit')} />
        <Button label="Module settings" tone="secondary" onPress={() => go('modules')} />
      </>}
    </Card>
  </Page>;
}
