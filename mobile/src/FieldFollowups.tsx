import { useState } from 'react';
import { View } from 'react-native';
import { checkTitle, closedHelp, matchHelp, noReport, observations, outcomesTitle, progress, responseHelp,
  summaryHelp, unavailable } from '../../public/assets/fieldlens-followups.js';
import { Text } from './Typography';
import { api } from './api';
import { useCopy, useDates } from './copy';
import { FieldContext } from './FieldContext';
import { Button, Card, colors, errorText, Message, Select, s } from './ui';

type Observation = keyof typeof observations;
type Saved = {
  observation: Observation | null; report:string|null; revision:number; updatedAt:string|null; closed:boolean;
  reports:{id:string;reference_number:string;observed_on:string}[];
};
export type FieldCheckData = Saved | {unavailable:true};
export type Outcome = {
  id:string; title:string; area:string; crop:string; publishedAt:string; closed:boolean;
  cases:{id:string;reference:string;status:string;reviewed:boolean}[];
  responses?:number|null; breakdown?:Record<Observation,number>|null;
};
type CheckProps = {
  owner:string; id:string; refresh:()=>void; openCase:(id:string)=>void; start:()=>void;
};

export function FieldCheck({data,...props}:CheckProps & {data:FieldCheckData}) {
  if ('unavailable' in data) return <Message text={unavailable} />;
  return <CheckForm key={props.id+':'+data.revision} initial={data} {...props} />;
}

function CheckForm({owner,id,initial,refresh,openCase,start}:CheckProps & {initial:Saved}) {
  const t = useCopy();
  const date = useDates();
  const [record,setRecord] = useState(initial);
  const [choice,choose] = useState<string>(initial.observation || '');
  const [report,link] = useState(initial.reports.some(row=>row.id===initial.report) ? initial.report || '' : '');
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState('');
  const [conflict,setConflict] = useState(false);
  const [failed,setFailed] = useState(false);
  const changed = choice && (choice!==record.observation || (report || null)!==record.report);
  const disabled = busy || conflict;
  async function save() {
    if (!changed || disabled) return;
    setBusy(true);setFeedback('');
    try {
      const {followup} = await api<{followup:Saved}>(owner,'/field-tools/advisories/'+id+'/follow-up',
        {method:'PUT',body:{observation:choice,report:report || null,revision:record.revision}});
      setRecord(followup);setFailed(false);setFeedback('Field check saved.');
    } catch(error) {
      setFailed(true);setFeedback(errorText(error));
      setConflict(error instanceof Error && 'status' in error && error.status===409);
    } finally {setBusy(false);}
  }
  return <Card title={checkTitle}>
    {record.observation && <View style={{gap:8,padding:12,backgroundColor:colors.sage,borderRadius:12}}>
      <Text style={s.label}>{t(observations[record.observation])}</Text>
      <Text style={s.muted}>{date(record.updatedAt || undefined,'both')}</Text>
      {!!record.report && <Button label="View linked report" tone="secondary" onPress={()=>openCase(record.report!)} />}
    </View>}
    {record.closed ? <Message text={closedHelp} /> : <>
      <Text style={s.label}>{t('What did you observe?')}</Text>
      {Object.entries(observations).map(([value,label])=>
        <Button key={value} label={label} disabled={disabled} selected={choice===value}
          tone={choice===value?'primary':'secondary'} onPress={()=>{
            choose(value);setFeedback('');if(value==='clear') link('');
          }} />)}
      <Text style={s.muted}>{t(responseHelp)}</Text>
      {(choice==='seen' || choice==='unsure') && <>
        <Select label="Link a report (optional)" translateOptions={false} value={report} disabled={disabled}
          options={[{value:'',label:t(noReport)},...record.reports.map(row=>({value:row.id,
            label:row.reference_number+' · '+row.observed_on}))]} onChange={value=>{link(value);setFeedback('');}} />
        <Text style={s.muted}>{t(matchHelp)}</Text>
        <Button label="Open report form" tone="secondary" onPress={start} disabled={disabled} />
      </>}
      {!!feedback && <Message text={feedback} error={failed} />}
      <Button label="Save field check" onPress={save} disabled={!changed || disabled} />
      <Button label="Refresh field check" tone="quiet" onPress={refresh} disabled={busy} />
    </>}
  </Card>;
}

export function FieldOutcomes({owner,rows,names,admin,refresh,openCase}:{
  owner:string; rows:Outcome[]|null; names:Map<string,string>; admin:boolean; refresh:()=>void; openCase:(id:string)=>void;
}) {
  const t = useCopy();
  const date = useDates();
  const [open,toggle] = useState(false);
  const [id,select] = useState('');
  const item = rows?.find(row=>row.id===id) ?? rows?.[0];
  const name = (row:Outcome)=>[names.get(row.area),t(row.crop),row.title].join(' · ');
  return <Card>
    <Button label={admin?outcomesTitle:'FieldLens · Assigned follow-ups'} selected={open} tone="secondary" onPress={()=>toggle(!open)} />
    {open && <>
      {!rows || !item ? <Message text={!rows ? unavailable : admin ? 'No published FieldLens advisories yet.' : 'No linked reports are assigned to you.'} /> : <>
        {rows.length>1 && <Select label="Published advisory" value={item.id} search translateOptions={false}
          options={rows.map(row=>({value:row.id,label:name(row)}))} onChange={select} />}
        <Text style={s.label}>{item.title}</Text>
        <Text style={s.muted}>{names.get(item.area)} · {t(item.crop)} · {t(item.closed?'Closed':'Published')} · {date(item.publishedAt,'both')}</Text>
        {admin && <>
          <Text style={s.label}>{t('Farmers who responded')} · {item.responses ?? t('Withheld')}</Text>
          {item.breakdown && Object.entries(item.breakdown).map(([key,count])=>
            <Text key={key} style={s.text}>{t(observations[key as Observation])} · {count}</Text>)}
          <Text style={s.muted}>{t(summaryHelp)}</Text>
        </>}
        <View style={s.row}>{progress(item.cases).map(([label,total])=>
          <View key={label} style={{flexGrow:1,flexBasis:100,padding:12,backgroundColor:colors.sage,borderRadius:12}}>
            <Text style={s.subhead}>{total}</Text><Text style={s.text}>{t(String(label))}</Text>
          </View>)}</View>
        <FieldContext owner={owner} code={item.area} online />
        {item.cases.map(c=><Button key={c.id} tone="secondary" label={[c.reference,t(c.status),
          t(c.reviewed?'Photo reviewed':'No photo review yet')].join(' · ')} onPress={()=>openCase(c.id)} />)}
      </>}
      <Button label="Refresh outcomes" tone="quiet" onPress={refresh} />
    </>}
  </Card>;
}
