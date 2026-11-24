import { useState } from 'react';
import { Text, View } from 'react-native';
import { useCopy } from './copy';
import { operationGroups,operationLabels } from './operations-labels';
import { api } from './api';
import { Button, Card, Message, Page, Select, Skeleton, Title, colors, s, useResource } from './ui';

type Row = { label: string; total: number };
type AnalyticsResult = {
  counts: { total: number; waiting: number; verified_cases: number; has_area: number; has_symptoms: number; has_observed_date: number };
  timing: { first_count: number; first_average: number | null; first_median: number | null;
    resolution_count: number; resolution_average: number | null; resolution_median: number | null };
  groups: (Row & { kind: string })[];
  geography: Row[];
  reassignments: number;
  operations?: {
    groups:(Row & {kind:string})[];
    stations:{label:string;observed_hours:number;expected_hours:number}[];
    benchmark:{version:string;count:number;classes:{label:string;precision:number;recall:number;f1:number}[]};
  };
};

export function MetricBars({ rows }: { rows: Row[] }) {
  const ceiling = Math.max(1, ...rows.map(item => item.total));
  if (!rows.length) return <Text style={s.muted}>No records to display for this view.</Text>;
  return <>{rows.map((row, index) => <View key={row.label + index} style={{ gap: 4 }}>
    <Text style={s.text}>{row.label} · {row.total.toLocaleString('en-PH')}</Text>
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
    ['period', 'Reports by submission month'], ['crop', 'Reports by crop'], ['suspected', 'Farmer suspected concerns'],
    ['verified', 'Technician verified categories'], ['conditions', 'Technician verified findings'],
    ['status', 'Current case status'], ...(admin ? [['workload', 'Technician workload']] : []),
  ];
  const hours = (value: number | null) => value === null ? 'No recorded sample' : value.toLocaleString('en-PH') + ' hours';
  return <Page>
    <Title title="Report analytics" subtitle="Patterns in submitted CropWatch reports. Values reflect your current case access." />
    <Select label="Reporting period" value={days} options={['30','90','365'].map(value => ({ value, label: 'Last ' + value + ' days' }))} onChange={setDays} />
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
        <Text style={s.text}>Average first response · {hours(record.timing.first_average)}</Text>
        <Text style={s.text}>Median first response · {hours(record.timing.first_median)}</Text>
        <Text style={s.muted}>{record.timing.first_count} reports with a recorded first staff status change</Text>
        <Text style={s.text}>Average resolution · {hours(record.timing.resolution_average)}</Text>
        <Text style={s.text}>Median resolution · {hours(record.timing.resolution_median)}</Text>
        <Text style={s.muted}>{record.timing.resolution_count} reports reached Resolved</Text>
      </Card>
      {groups.map(([kind, title]) => <Card key={kind} title={title}><MetricBars rows={record.groups.filter(item => item.kind === kind)} /></Card>)}
      <Card title="Report completeness"><MetricBars rows={[
        { label: 'Barangay label recorded', total: record.counts.has_area },
        { label: 'Symptoms recorded', total: record.counts.has_symptoms },
        { label: 'Observation date recorded', total: record.counts.has_observed_date },
      ]} /></Card>
      {admin && <Card title="Approximate areas this calendar year">
        <Text style={s.muted}>Municipalities appear once five distinct Farmers have submitted reports.</Text>
        <MetricBars rows={record.geography} />
      </Card>}
      {record.operations && <>
        {Object.entries(operationGroups).map(([kind,title]) => {
          const rows=record.operations!.groups.filter(row=>row.kind===kind).map(row=>({
            ...row,label:kind==='barangay'?row.label:t(operationLabels[row.label] || row.label),
          }));
          return rows.length>0 && <Card key={kind} title={title}><MetricBars rows={rows} /></Card>;
        })}
        {!!record.operations.stations.length && <Card title="Gateway contact coverage">
          <Text style={s.muted}>{t('Hours with at least one gateway contact in the observation window.')}</Text>
          {record.operations.stations.map((row,index)=><Text key={row.label+index} style={s.text}>
            {row.label} · {row.observed_hours} / {row.expected_hours}</Text>)}
        </Card>}
        <Card title="Rice research benchmark">
          <Text style={s.muted}>{record.operations.benchmark.version} · {t('Evaluation images')}: {record.operations.benchmark.count}</Text>
          <Message text="This research model has not passed validation for suggestions." />
          {record.operations.benchmark.classes.map(row=><View key={row.label}>
            <Text style={s.label}>{t(operationLabels[row.label])}</Text>
            <Text style={s.muted}>{t('Precision')} {row.precision.toFixed(2)} · {t('Recall')} {row.recall.toFixed(2)} · F1 {row.f1.toFixed(2)}</Text>
          </View>)}
        </Card>
      </>}
    </>}
  </Page>;
}
