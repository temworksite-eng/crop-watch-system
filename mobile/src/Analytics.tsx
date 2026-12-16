import { Text } from './Typography';
import { useState } from 'react';
import { View } from 'react-native';
import { useCopy } from './copy';
import { api } from './api';
import { signs } from '../../public/assets/fieldlens-review.js';
import { Button, Card, Message, Page, Select, Skeleton, Title, colors, s, useResource } from './ui';

type Row = { label: string; total: number };
type AnalyticsResult = {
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

export function Analytics({ owner, online, admin }: { owner: string; online: boolean; admin: boolean }) {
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
    <Select label="Reporting period" value={days} options={['30','90','365'].map(value => ({ value, label: t('Last {count} days', { count: value }) }))} onChange={setDays} />
    {!online && <Message text="Connect to load current analytics." />}
    {online && result.loading && <Skeleton label="Loading report analytics…" variant="tiles" />}
    {online && result.error && <><Message text={result.error} error /><Button label="Retry" tone="secondary" onPress={result.refresh} /></>}
    {record && <>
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
