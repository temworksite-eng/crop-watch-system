import { InvestigationSource } from './KnowledgeDesk';
import content from '../assets/content.json';
import { useContext, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { investigationSummary, checkDays, checkGuidance, checkOptions, checkPayload, dueDays, fieldBrief, fieldCopy as f,
  investigation as c, reminderState, sampleLabel, sampleValid, startCheck, suggestedStep, taskFilters, validCheck } from '../../public/assets/fieldlens-investigations.js';
import { visitStates } from '../../public/assets/fieldlens-visits.js';
import { api } from './api';
import type { Case } from './contracts';
import type { Visit } from './FieldVisits';
import { CopyLanguage, useCopy, useDates } from './copy';
import { clearCache, loadCache, storeCache } from './device';
import { guideSlug } from '../../public/assets/fieldlens.js';
import { FieldGuide } from './FieldLens';
import { FieldContext } from './FieldContext';
import { Text } from './Typography';
import { Button, Busy, Card, Field, Message, Select, colors, s, useResource } from './ui';

type FieldName=keyof typeof checkOptions;
type Draft=Record<FieldName | 'day' | 'assignment' | 'notes' | 'inspected' | 'affected' | 'due',string> & {folder?:'archive'|'trash'};
type Item=Record<FieldName|'day'|'notes',string> & {
  inspected:number|null;affected:number|null;due:string|null;visit:boolean;current:boolean;
  finished:string|null;outcome:string|null;
};
type Log={assignment:string|null;today:string;earliest:string;items:Item[];appointment?:Pick<Visit,'state'|'day'>|null};
const fields=Object.keys(checkOptions) as FieldName[];
const keyFor=(id:string)=>'investigation:'+id;
type Editor={owner:string;id:string;draft:Draft};
export type FieldEditor=Editor | null;
type Props={owner:string;id:string;editing:FieldEditor;edit:(next:FieldEditor)=>void};
type OnlineProps=Props & {data:Case;match?:string;visit?:Visit|null;resetVisit:()=>void;onRecorded?:(log:Log)=>void};
const block={gap:6,padding:12,backgroundColor:colors.sage,borderRadius:12};
const statusOf=(error:unknown)=>error instanceof Error && 'status' in error ? Number(error.status) : 0;
const failure=(error:unknown)=>[401,403,404,409,422].includes(statusOf(error))?c.stale:c.unavailable;

export function FieldInvestigations(props:OnlineProps) {
  const {owner,id}=props;
  const path='/incidents/'+id+'/investigations';
  const result=useResource(async signal=>{
    const log=await api<Log>(owner,path,{signal});
    const draft=log.assignment ? await loadCache<Draft>(owner,keyFor(id),14*86400000).catch(()=>undefined) : undefined;
    return {log,draft:draft?.data};
  },[owner,id]);
  if (result.loading) return <Busy label={c.title} />;
  if (!result.data) return <Card title={c.title}><Message text={c.unavailable} error />
    <Button label={c.reload} tone="quiet" onPress={result.refresh} /></Card>;
  return <LogPanel {...props} initial={result.data.log} local={result.data.draft} path={path} refresh={result.refresh} />;
}

// Only the technician's own input stays available during a disconnect.
export function OfflineCheck({editing,edit,owner,id}:Props) {
  const t=useCopy(), date=useDates();
  const [message,tell]=useState('');
  const [busy,setBusy]=useState(false);
  if (!editing || editing.owner!==owner || editing.id!==id) return null;
  const {draft}=editing;
  return <Card title={c.title}>
    <Text style={s.label}>{date(draft.day)}</Text>
    <Text style={s.muted}>{t(c.offline)}</Text>
    <CheckInputs draft={draft} items={[]} busy={busy} change={next=>{edit({owner,id,draft:next});tell('');}} />
    <Button label={c.draft} disabled={busy} onPress={async()=>{
      setBusy(true);
      try { await storeCache(owner,keyFor(id),draft);tell(c.local); } catch { tell(c.failed); }
      finally {setBusy(false);}
    }} />
    <Message text={message} error={message===c.failed} />
  </Card>;
}

function CheckInputs({draft,items,busy,change,review,slug}:{slug?:string;draft:Draft;items:Item[];busy:boolean;change:(draft:Draft)=>void;review?:string}) {
  const language=useContext(CopyLanguage), t=useCopy();
  const hint=suggestedStep(draft,items,review);
  const summary=investigationSummary(draft,items,review,content.resources.find(row=>row.slug===slug),t);
  const choice=(name:FieldName)=><Select label={c[name]} value={draft[name]} disabled={busy}
    options={[{value:'',label:c.choose},...Object.entries(checkOptions[name]).map(([value,label])=>({value,label}))]}
    onChange={value=>change({...draft,[name]:value})} />;
  return <>
    {choice('sign')}{choice('extent')}
    <View style={s.row}>{(['inspected','affected'] as const).map(key=>
      <View key={key} style={{flexBasis:128,flexGrow:1}}>
        <Field label={f[key]} value={draft[key]||''} editable={!busy} keyboardType="number-pad" maxLength={5}
          onChangeText={text=>change({...draft,[key]:text})} />
      </View>)}</View>
    {sampleValid(draft) ? <Text style={s.muted}>{[sampleLabel(draft),t(f.sample)].filter(Boolean).join(' · ')}</Text>
      : <Message text={f.invalid} error />}
    {choice('evidence')}
    {checkGuidance(draft,items,language,review).map(hint=><Text key={hint} style={s.muted}>{t(hint)}</Text>)}
    {!!summary && <Button label="Draft case summary" tone="secondary" disabled={busy} onPress={()=>change({...draft,notes:summary})} />}
    <Field label={c.notes} value={draft.notes} maxLength={600} multiline editable={!busy}
      onChangeText={notes=>change({...draft,notes})} />
    {hint && <View style={block}>
      <Text style={s.label}>{t(f.suggestion)} · {t(checkOptions.followup[hint.step as keyof typeof checkOptions.followup])}</Text>
      <Text style={s.text}>{t(hint.reason)}</Text>
      {draft.followup!==hint.step && <Button label={f.use} disabled={busy} tone="secondary"
        onPress={()=>change({...draft,followup:hint.step})} />}
    </View>}
    {choice('followup')}
  </>;
}

function Summary({item}:{item:Item}) {
  const t=useCopy();
  return <>
    <Text style={s.muted}>{fields.map(name=>t((checkOptions[name] as Record<string,string>)[item[name]])).join(' · ')}</Text>
    {!!sampleLabel(item) && <Text style={s.label}>{t(f.ratio)} · {sampleLabel(item)}</Text>}
  </>;
}

function LogPanel({owner,id,data,match,visit,resetVisit,onRecorded,editing,edit,initial,local,path,refresh}:OnlineProps & {
  initial:Log;local?:Draft;path:string;refresh:()=>void;
}) {
  const t=useCopy(), date=useDates(), language=useContext(CopyLanguage);
  const active=editing?.owner===owner && editing.id===id ? editing.draft : undefined;
  const [log,setLog]=useState(initial);
  const [draft,setDraft]=useState<Draft>(()=>startCheck(initial,active || local));
  const [expanded,expand]=useState(!draft.folder && (draft===active || draft===local));
  const [busy,setBusy]=useState(false);
  const [message,tell]=useState(!draft.folder && draft===local ? c.local : '');
  const [outcomes,setOutcomes]=useState<Record<string,string>>({});
  const [task,setTask]=useState('');
  const [taskError,showError]=useState('');
  const days=checkDays(log);
  const prior=log.items.find(item=>item.day<draft.day);
  const rows=fieldBrief(data,owner,match,language);
  const slug = guideSlug(data.incident.crop, '', draft.sign);
  const appointment=visit===undefined ? log.appointment : visit;
  useEffect(()=>{
    if(expanded && draft===local && !active) edit({owner,id,draft});
  },[expanded,draft,active,local,edit,owner,id]);
  function change(next:Draft) {
    setDraft(next);edit({owner,id,draft:next});tell('');
  }
  function reset(next:Log) {
    edit(null);setLog(next);setDraft(startCheck(next,null));expand(false);
  }
  async function save(action:'draft'|'discard'|'submit'|'archive'|'trash'|'restore') {
    if (busy) return;
    setBusy(true);tell('');
    try {
      if (action==='draft') {
        await storeCache(owner,keyFor(id),draft);
        tell(c.local);
      } else if (action==='archive' || action==='trash' || action==='restore') {
        const next={...draft,folder:action==='restore'?undefined:action};
        await storeCache(owner,keyFor(id),next);
        setDraft(next);
        expand(!next.folder);
        edit(next.folder ? null : {owner,id,draft:next});
      } else if (action==='discard') {
        await clearCache(owner,keyFor(id));
        reset(log);
      } else {
        if (!validCheck(draft,log)) return;
        const next=await api<Log>(owner,path,{method:'POST',body:checkPayload(draft)});
        await clearCache(owner,keyFor(id)).catch(()=>{});
        resetVisit();reset(next);tell(c.saved);onRecorded?.(next);
      }
    } catch (error) {
      if(action==='submit' && (!statusOf(error) || statusOf(error)>=500)) {
        try {await storeCache(owner,keyFor(id),draft);tell(f.retry);} catch {tell(f.unsaved);}
      } else tell(action==='submit'?failure(error):c.failed);
    } finally {setBusy(false);}
  }
  function confirm(action:'discard'|'submit') {
    const title=t(action==='discard'?'Delete permanently':c.submit);
    Alert.alert(title,action==='submit' ? date(draft.day)+' · '+t(c.confirm) : t(f.discard),[
      {text:t('Go back'),style:'cancel'},{text:title,onPress:()=>void save(action)},
    ]);
  }
  async function finish(day:string) {
    if (busy || !log.assignment || !outcomes[day]?.trim()) return;
    setBusy(true);showError('');
    try {
      const next=await api<Log>(owner,path+'/outcome',{method:'PUT',
        body:{assignment:log.assignment,day,outcome:outcomes[day].trim()}});
      resetVisit();setLog(next);setOutcomes({...outcomes,[day]:''});setTask('');tell(f.finished);
    } catch(problem) { showError(failure(problem)); }
    finally {setBusy(false);}
  }
  return <Card title={c.title}>
    {appointment?.day && (appointment.state==='confirmed' || appointment.state==='completed') &&
      <Text style={s.label}>{t(visitStates[appointment.state])} · {date(appointment.day)}</Text>}
    {days.length>0 && draft.folder && <>
      <Text style={s.label}>{t('Draft on this device')} · {t(draft.folder==='archive'?'Archive':'Trash')}</Text>
      <View style={s.row}>
        <Button label="Restore" disabled={busy} onPress={()=>void save('restore')} />
        {draft.folder==='archive' ? <Button label="Move to trash" icon="trash" disabled={busy} tone="quiet" onPress={()=>void save('trash')} /> :
          <Button label="Delete permanently" tone="danger" disabled={busy} onPress={()=>confirm('discard')} />}
      </View>
    </>}
    {days.length>0 && !draft.folder && <Button label={c.submit} tone="secondary" selected={expanded} disabled={busy}
      onPress={()=>{if (!expanded) change(draft);expand(!expanded);}} />}
    {days.length>0 && expanded && <>
      <Text style={s.muted}>{t(c.help)}</Text>
      {rows.length>0 && <View style={block}>
        <Text style={s.label}>{t(f.brief)}</Text>
        {rows.map((row,i)=><View key={i}><Text style={s.label}>{t(row.label)}{row.value?' · '+t(row.value):''}</Text>
          {!!row.text && <Text style={s.text}>{row.text}</Text>}</View>)}
      </View>}
      <FieldContext owner={owner} code={data?.incident.location?.municipalityCode} online />
      <Select label={c.day} value={draft.day} disabled={busy} translateOptions={false}
        options={[{value:'',label:t(c.choose)},...days.map(value=>({value,label:date(value)}))]}
        onChange={day=>change({...draft,day,due:draft.due>=day?draft.due:''})} />
      {prior && <View style={block}><Text style={s.label}>{t(f.prior)} · {date(prior.day)}</Text><Summary item={prior} /></View>}
      <CheckInputs draft={draft} slug={slug} items={log.items} review={data?.fieldlens?.review?.sign} busy={busy} change={change} />
      {!!draft.sign && <FieldGuide key={slug} slug={slug} />}
      {data.fieldlens?.knowledge && !!draft.sign && <InvestigationSource crop={data.incident.crop} sign={draft.sign} language={language} />}
      <Select label={f.due} value={draft.due||''} disabled={busy} translateOptions={false}
        options={[{value:'',label:t(f.noDue)},...dueDays(log,draft.day).map(value=>({value,label:date(value)}))]}
        onChange={due=>change({...draft,due})} />
      <Text style={s.muted}>{t(f.timing)}</Text>
      <View style={s.row}>
        <Button label={c.draft} tone="secondary" disabled={busy} onPress={()=>save('draft')} />
        <Button label="Archive" icon="archive" tone="quiet" disabled={busy} onPress={()=>void save('archive')} />
        <Button label="Move to trash" icon="trash" tone="quiet" disabled={busy} onPress={()=>void save('trash')} />
      </View>
      <Button label="Confirm" disabled={busy || !validCheck(draft,log)} onPress={()=>confirm('submit')} />
    </>}
    <Message text={message} error={[c.failed,c.unavailable,c.stale,f.unsaved,f.retry].includes(message)} />
    <Text style={s.label}>{t(log.items.length?c.history:c.empty)}</Text>
    {log.items.map((item,index)=>{
      const state=reminderState(item,log.today);
      return <View key={index} style={block}>
        <Text style={s.label}>{date(item.day)}{item.visit?' · '+t(c.visit):''}</Text>
        {!item.current && <Text style={s.muted}>{t(f.priorTeam)}</Text>}
        <Summary item={item} />
        <Text style={s.text}>{item.notes}</Text>
        {item.due && state && <Text style={[s.label,state==='overdue' && {color:colors.danger}]}>
          {t(f.dueLabel)} · {date(item.due)}{item.finished?'':' · '+t(taskFilters[state])}</Text>}
        {item.finished && <><Text style={s.muted}>{t(f.doneLabel)} · {date(item.finished,'both')}</Text><Text style={s.text}>{item.outcome}</Text></>}
        {item.current && log.assignment && item.due && !item.finished && <>
          <Button label={f.finish} disabled={busy} tone="secondary" selected={task===item.day}
            onPress={()=>{setTask(task===item.day?'':item.day);showError('');}} />
          {task===item.day && <>
            <Field label={f.outcome} value={outcomes[task]||''} editable={!busy} maxLength={400} multiline
              onChangeText={text=>setOutcomes({...outcomes,[task]:text})} />
            <Message text={taskError} error />
            <Button label="Confirm" disabled={busy || !outcomes[task]?.trim()} onPress={()=>
              Alert.alert(t(f.finish),date(task)+' · '+t(f.finishHelp),[
                {text:t('Go back'),style:'cancel'},{text:t(f.finish),onPress:()=>void finish(task)},
              ])} />
          </>}
        </>}
      </View>;
    })}
    <Button label={c.reload} disabled={busy} tone="quiet" onPress={()=>{resetVisit();refresh();}} />
  </Card>;
}

type Filter=keyof typeof taskFilters;
type QueueProps={owner:string;open:(id:string)=>void};
type Queue={page:number;total:number;counts:Record<Filter,number>;items:{
  id:string;ref:string;crop:string;day:string|null;due:string;state:Filter;followup:'visit'|keyof typeof checkOptions.followup;
}[]};
export function InvestigationQueue(props:QueueProps) {
  const [expanded,expand]=useState(false);
  return <View style={{ gap: 7 }}>
    <Button label={f.queue} tone="secondary" expanded={expanded} onPress={()=>expand(!expanded)} />
    {expanded && <Tasks {...props} />}
  </View>;
}

function Tasks({owner,open}:QueueProps) {
  const t=useCopy(), date=useDates();
  const [filter,setFilter]=useState<Filter>('open');
  const [page,setPage]=useState(1);
  const {loading,data,error,refresh}=useResource(signal=>api<Queue>(owner,
    '/fieldlens/investigations?filter='+filter+'&page='+page,{signal}),[owner,filter,page]);
  useEffect(()=>{if(data && !data.items.length && page>1) setPage(1);},[data,page]);
  return <>
    <Text style={s.muted}>{t(f.scope)}</Text>
    {loading && <Busy label={f.queue} />}
    {!!error && <Message text={c.unavailable} error />}
    {data && <>
      <Select label={f.filter} value={filter} translateOptions={false}
        options={Object.entries(taskFilters).map(([value,label])=>({value,label:t(label)+' ('+data.counts[value as Filter]+')'}))}
        onChange={value=>{setPage(1);setFilter(value as Filter);}} />
      {data.items.length===0 && <Message text={f.empty} />}
      {data.items.map((item,index)=><View key={index} style={block}>
        <Text style={s.label}>{t(taskFilters[item.state])} · {date(item.due)}</Text>
        <Text style={s.text}>{t(item.followup==='visit'?f.visit:checkOptions.followup[item.followup])}{item.day?' · '+date(item.day):''}</Text>
        <Button label={item.ref+' · '+t(item.crop)} tone="secondary" onPress={()=>open(item.id)} />
      </View>)}
      {page>1 && <Button label="Previous page" tone="secondary" onPress={()=>setPage(page-1)} />}
      {page*15<data.total && <Button label="Next page" tone="secondary" onPress={()=>setPage(page+1)} />}
    </>}
    <Button label={f.refresh} tone="quiet" onPress={refresh} />
  </>;
}
