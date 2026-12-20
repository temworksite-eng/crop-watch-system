import { FieldContext } from './FieldContext';
import { MatchStudy } from './MatchStudy';
import { ResearchDashboard } from './ResearchDashboard';
import { EvidenceTrends } from './EvidenceTrends';
import { EvidenceDashboard } from './EvidenceDashboard';
import { FieldReplay, type ReplayPeriod } from './FieldReplay';
import { Text } from './Typography';
import { useState } from 'react';
import { View } from 'react-native';
import { useCopy, useDates } from './copy';
import { api } from './api';
import { signs } from '../../public/assets/fieldlens-review.js';
import { requestHelp, sent, supportsAdvisory } from '../../public/assets/fieldlens-advisories.js';
import { plans, comparisonHelp, noComparisons, planHelp } from '../../public/assets/fieldlens-plans.js';
import { Badge, Button, Card, errorText, Message, Page, Select, Skeleton, Title, colors, s, useResource } from './ui';

type Row = { label: string; total: number };
type Choice = keyof typeof plans;
type Pattern = {
  key: string; area: string; areaCode?: string; crop: string; sign: keyof typeof signs; earlier: string; recent: string;
  previous: number; current: number; flagged: boolean; revision: number; choice: Choice | null; decided_at?: string;
  cases: { id: string; reference_number: string; status: string }[];
};
type AnalyticsResult = {
  fieldlensAdvisories?: boolean;
  fieldlensPatterns?: Pattern[] | null;
  fieldlensReplay?: ReplayPeriod;
  fieldlensMatchStudy?: boolean;
  fieldlensResearch?: boolean;
  fieldlensEvidence?: boolean;
  fieldlensTrends?: boolean;
  counts: { total: number; waiting: number; verified_cases: number; has_area: number; has_symptoms: number; has_observed_date: number };
  timing: { first_count: number; first_average: number | null; first_median: number | null;
    resolution_count: number; resolution_average: number | null; resolution_median: number | null };
  groups: (Row & { kind: string })[];
  geography: Row[];
  reassignments: number;
  fieldlens?: { month: string; area: string; crop: string; sign: keyof typeof signs; total: number }[] | null;

};

export function MetricBars({ rows }: { rows: Row[] }) {
  const t = useCopy();
  const ceiling = Math.max(1, ...rows.map(item => item.total));
  if (!rows.length) return <Text style={s.muted}>{t("No records to display for this view.")}</Text>;
  return <>{rows.map((row, index) => <View key={row.label + index} style={{ gap: 4 }}>
    <Text style={s.text}>{t(row.label)} · {row.total.toLocaleString()}</Text>
    <View accessible={false} style={{ height: 7, borderRadius: 6, backgroundColor: colors.sage }}>
      <View style={{ height: 7, borderRadius: 6, backgroundColor: colors.leaf, width: Math.round(100 * row.total / ceiling) + '%' }} />
    </View>
  </View>)}</>;
}

type AnalyticsProps = { owner: string; online: boolean; admin: boolean; openCase: (id: string) => void; openAdvisories?:()=>void };

function Comparisons({ owner, openCase, groups, refresh, advisories }: Pick<AnalyticsProps, 'owner' | 'openCase'> & {
  groups: Pattern[] | null; refresh: () => void; advisories?: boolean;
}) {
  const t = useCopy();
  const date = useDates();
  const [items, setItems] = useState(groups);
  const [index, setIndex] = useState(0);
  const [choice, setChoice] = useState<string>(items?.[0]?.choice || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const [saved, setSaved] = useState(false);
  const [confirming,setConfirming] = useState(false);
  const [requested,setRequested] = useState<Record<string,number>>({});
  const item = items?.[index];
  const plan = item?.choice && plans[item.choice];
  const name = (row: Pattern) => [row.area,t(row.crop),t(signs[row.sign])].join(' · ');
  function select(value: string) {
    setConfirming(false);
    const next = Number(value);
    setIndex(next);
    setChoice(items?.[next]?.choice || '');
    setSaved(false); setError(''); setConflict(false);
  }
  async function requestAdvisory() {
    if (!confirming || !item?.choice || choice !== item.choice || busy || conflict) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      await api(owner, '/analytics/fieldlens/' + item.key + '/advisory',
        {method:'POST',body:{revision:item.revision,confirmed:true}});
      setRequested(previous=>({...previous,[item.key]:item.revision}));
    } catch (problem) {
      setError(errorText(problem));
      setConflict(problem instanceof Error && 'status' in problem && problem.status === 409);
    } finally { setConfirming(false); setBusy(false); }
  }
  async function save() {
    if (!item || !choice || choice === item.choice || busy || conflict) return;
    setBusy(true); setSaved(false); setError('');
    try {
      const { pattern } = await api<{ pattern: Pattern }>(owner, '/analytics/fieldlens/' + item.key,
        { method:'PUT', body:{ choice, revision:item.revision } });
      setItems(list => list && list.map(group => group.key === item.key ? pattern : group));
      setSaved(true);
    } catch (problem) {
      setError(errorText(problem));
      setConflict(problem instanceof Error && 'status' in problem && problem.status === 409);
    } finally { setBusy(false); }
  }
  return <><Card title="FieldLens · Monthly comparisons">
    <Text style={s.muted}>{t(comparisonHelp)}</Text>
    {!items || !item ? <Message text={items ? noComparisons : 'Monthly comparisons are temporarily unavailable.'} /> : <>
      <Select label="Review group" value={String(index)} disabled={busy} onChange={select} search={items.length > 5}
        translateOptions={false} options={items.map((row,i) => ({ value:String(i),
          label:name(row) + (row.flagged ? ' · ' + t('Review rise') : '') }))} />
      <Text style={s.label}>{name(item)}</Text>
      <Badge warm={item.flagged}>{t(item.flagged ? 'Review rise' : 'Below doubling threshold')}</Badge>
      <Text style={s.muted}>{t('Distinct farmers by review month')}</Text>
      <MetricBars rows={[{label:item.earlier,total:item.previous},{label:item.recent,total:item.current}]} />
      {plan && <>
        <Text style={s.label}>{t('Saved follow-up')} · {t(plan.label)}</Text>
        <Text style={s.muted}>{date(item.decided_at,'both')}</Text>
        <Text style={s.text}>{t(plan.hint)}</Text>
        {item.choice === 'visit' && <>
          <Text style={s.label}>{t('Recent open cases')}</Text>
          {!item.cases.length && <Text style={s.muted}>{t('No matching cases are currently open and assigned.')}</Text>}
          {item.cases.map(c => <Button key={c.id} tone="secondary" disabled={busy}
            label={c.reference_number + ' · ' + t(c.status)} onPress={() => openCase(c.id)} />)}
        </>}
      </>}
      <Select label="Office follow-up" value={choice} disabled={busy || conflict}
        onChange={value => { setChoice(value); setError(''); setSaved(false); setConfirming(false); }}
        options={[{ value:'',label:'Choose a follow-up' },...Object.entries(plans).map(([value,p]) => ({value,label:p.label}))]} />
      <Text style={s.muted}>{t(planHelp)}</Text>
      <Button label="Save follow-up" disabled={busy || conflict || !choice || choice === item.choice} onPress={save} />
      {saved && <Message text="Follow-up saved." />}
      {advisories && plan && supportsAdvisory(item.crop) && choice === item.choice && (
        requested[item.key] === item.revision ? <Message text={sent} /> : confirming ? <>
          <Text style={s.text}>{t(requestHelp)}</Text>
          <Button label="Confirm request" onPress={requestAdvisory} disabled={busy || conflict} />
          <Button label="Cancel" tone="quiet" onPress={()=>setConfirming(false)} disabled={busy} />
        </> : <Button label="Request local advisory" tone="secondary" onPress={()=>setConfirming(true)} disabled={busy || conflict} />
      )}
      {!!error && <Message text={error} error />}
    </>}
    {(!item || !!error) && <Button label="Refresh analytics" tone="secondary" onPress={refresh} />}
  </Card>
    <FieldContext owner={owner} code={item?.areaCode} online picker />
  </>;
}

export function Analytics({ owner, online, admin, openCase, openAdvisories }: AnalyticsProps) {
  const t=useCopy();
  const [days, setDays] = useState('90');
  const result = useResource(signal => online ? api<AnalyticsResult>(owner, '/analytics?days=' + days, { signal }) : Promise.resolve(undefined), [owner, days, online]);
  const record = result.data;
  const groups = [
    ['period', 'Reports by submission month'], ['crop', 'Reports by crop'],
    ['verified', 'Technician verified categories'], ['conditions', 'Technician verified findings'],
    ['status', 'Current case status'], ...(admin ? [['workload', 'Technician workload']] : []),
  ];
  const hours = (value: number | null) => value === null ? 'No recorded sample' : t('{count} hours', { count: value.toLocaleString() });
  return <Page>
    <Title title="Report analytics" subtitle="Patterns in submitted CropWatch reports. Values reflect your current case access." />
    {online && openAdvisories && <Button label="Agricultural advisories" tone="secondary" onPress={openAdvisories} />}
    <Select label="Reporting period" value={days} options={['30','90','365'].map(value => ({ value, label: t('Last {count} days', { count: value }) }))} onChange={setDays} />
    {!online && <Message text="Connect to load current analytics." />}
    {online && result.loading && <Skeleton label="Loading report analytics…" variant="tiles" />}
    {online && result.error && <><Message text={result.error} error /><Button label="Retry" tone="secondary" onPress={result.refresh} /></>}
    {record && <>
      {online && admin && record.fieldlensEvidence && !result.loading && !result.error &&
        <EvidenceDashboard key={'evidence:'+owner+':'+days} owner={owner} days={Number(days)}/>}
      {online && admin && record.fieldlensTrends && !result.loading && !result.error &&
        <EvidenceTrends key={'trends:'+owner+':'+days} owner={owner} days={Number(days)}/>}
      {online && admin && record.fieldlensResearch && !result.loading && !result.error &&
        <ResearchDashboard key={'research:'+owner+':'+days} owner={owner}/>}
      {online && admin && record.fieldlensReplay && !result.loading &&
        <FieldReplay key={owner+record.fieldlensReplay.through} owner={owner} period={record.fieldlensReplay} refresh={result.refresh}/>}
      {online && admin && record.fieldlensMatchStudy && !result.loading &&
        <MatchStudy key={'matches:'+owner} role="administrator" owner={owner}/>}
      {online && admin && record.fieldlensPatterns !== undefined &&
        <Comparisons key={owner} owner={owner} openCase={openCase} groups={record.fieldlensPatterns}
          advisories={record.fieldlensAdvisories} refresh={result.refresh} />}
      {online && (!admin || record.fieldlensPatterns === undefined) && <FieldContext owner={owner} online picker />}
      <Card title="Submission summary">
        <MetricBars rows={[
          { label: 'Reports submitted', total: record.counts.total },
          { label: 'Awaiting Farmer information', total: record.counts.waiting },
          { label: 'Technician verification recorded', total: record.counts.verified_cases },
          { label: 'Reassignment events', total: record.reassignments },
        ]} />
      </Card>
      <Card title="Response and resolution">
        <Text style={s.text}>{t("Average first response ·")} {hours(record.timing.first_average)}</Text>
        <Text style={s.text}>{t("Median first response ·")} {hours(record.timing.first_median)}</Text>
        <Text style={s.muted}>{t('{count} reports with a recorded first staff status change', { count: record.timing.first_count })}</Text>
        <Text style={s.text}>{t("Average resolution ·")} {hours(record.timing.resolution_average)}</Text>
        <Text style={s.text}>{t("Median resolution ·")} {hours(record.timing.resolution_median)}</Text>
        <Text style={s.muted}>{t('{count} reports reached Resolved', { count: record.timing.resolution_count })}</Text>
      </Card>
      {groups.map(([kind, title]) => <Card key={kind} title={title}><MetricBars rows={record.groups.filter(item => item.kind === kind)} /></Card>)}
      <Card title="Report completeness"><MetricBars rows={[
        { label: 'Barangay label recorded', total: record.counts.has_area },
        { label: 'Observation date recorded', total: record.counts.has_observed_date },
      ]} /></Card>
      {admin && <Card title="Approximate areas this calendar year">
        <Text style={s.muted}>{t("Municipalities appear once five distinct Farmers have submitted reports.")}</Text>
        <MetricBars rows={record.geography} />
      </Card>}
      {admin && record.fieldlens !== undefined && <Card title="FieldLens · Reviewed signs">
        <Text style={s.muted}>{t('Last two complete months in the Philippines. Each group includes at least five distinct farmers. Inconclusive reviews are excluded.')}</Text>
        {record.fieldlens === null ? <Message text="Photo review is temporarily unavailable." /> :
          <MetricBars rows={record.fieldlens.map(row => ({ total: row.total,
            label: [row.month,row.area,t(row.crop),t(signs[row.sign])].join(' · ') }))} />}
      </Card>}
    </>}
  </Page>;
}
