import { useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { fieldBrief, fieldCopy as f, investigation } from '../../public/assets/fieldlens-investigations.js';
import { guideSlug, reportedAnswer } from '../../public/assets/fieldlens.js';
import { signs } from '../../public/assets/fieldlens-review.js';
import { actions, entries, filters, latestBaseline, type recoveryCheck, planCopy as c, planHighlights, progress, recovery as r,
  recoveryBody, recoveryControls, recoveryDates, recoverySample, recoverySummary, summaryCopy as h, sampleInput, states, suggestTask,
  tasks } from '../../public/assets/fieldlens-recovery.js';
import { api } from './api';
import { CopyLanguage, useCopy, useDates } from './copy';
import type { Case, Profile } from './contracts';
import { FieldGuide } from './FieldLens';
import { Text } from './Typography';
import { Button, Busy, Card, Field, Message, Select, colors, errorText, s, useResource } from './ui';

type Action=keyof typeof actions;
type Update=keyof typeof progress;
type Entry={
  revision:number;current:boolean;action:Action;recorded:string;task:keyof typeof tasks;due:string;change?:Update;
  message:string;inspected:number|null;affected:number|null;
};
type State=keyof typeof states;
type Plan={
  assignment:string|null;active:boolean;revision:number;today:string;due:string|null;
  state:State|null;items:Entry[];baseline?:{
    day:string;sign:keyof typeof signs;visit:boolean;inspected:number|null;affected:number|null;
    extent:string;followup:string;evidence:string;
  }|null;
};
export type PlanSnapshot=Plan|'error'|undefined;
type Props={profile:Profile;data:Case;match?:string;check?:ReturnType<typeof recoveryCheck>;onPlan?:(plan:PlanSnapshot)=>void};
type Queue={total:number;items:{id:string;ref:string;crop:string;state:State;progress?:Update;overdue:boolean;due:string}[];
  counts:Record<string,number>};
const options=(values:Record<string,string>)=>Object.entries(values).map(([value,label])=>({value,label}));
const panel={gap:6,padding:12,borderRadius:12,backgroundColor:colors.sage};

function RecoverySummary({plan}:{plan:Plan}) {
  const t=useCopy(),date=useDates();
  const [expanded,setExpanded]=useState(false);
  const model=recoverySummary(plan);
  if(!model) return null;
  const {count,next,due,rows,delta,different}=model;
  return <View style={{gap:8}}>
    <Button label={h.title} tone="secondary" selected={expanded} onPress={()=>setExpanded(!expanded)} />
    {expanded && <View style={{...panel,gap:12}}>
      <View style={{gap:4}}>
        <Text style={s.label}>{t('Next step')}</Text>
        <Text style={s.text}>{t(next)}</Text>
        {due && <Text style={s.label}>{t(r.due)} · {date(due)}</Text>}
      </View>
      <Text style={s.label}>{t(h.updates)} · {count}</Text>
      {count>rows.length && <Text style={s.muted}>{t(h.latest)}</Text>}
      {rows.map(row=><View key={row.revision} style={{padding:10,borderRadius:10,backgroundColor:colors.white,gap:5}}>
        <Text style={s.label}>{t(progress[row.change as Update])}</Text>
        <Text style={s.muted}>{date(row.recorded,'both')}</Text>
        {row.sample?<><Text style={s.text}>{t(f.ratio)} · {row.sample}</Text>
          <View accessible={false} style={{height:7,borderRadius:4,backgroundColor:colors.line,overflow:'hidden'}}>
            <View style={{height:7,width:`${row.percent}%`,backgroundColor:colors.pine}} />
          </View></>:<Text style={s.muted}>{t(h.missing)}</Text>}
      </View>)}
      {!!delta && <Text style={s.label}>{t(h.affected)} · {delta}</Text>}
      {different && <Text style={s.text}>{t(h.different)}</Text>}
      {rows.length>1 && <Text style={s.muted}>{t(h.caution)}</Text>}
    </View>}
  </View>;
}

function SharedEntry({row}:{row:Entry}) {
  const t=useCopy(),date=useDates();
  return <View style={panel}>
    <Text style={s.label}>{t(entries[row.action])}</Text>
    <Text style={s.muted}>{date(row.recorded,'both')}</Text>
    {row.action==='share' && <Text style={s.text}>{t(tasks[row.task])} · {t(r.due)} {date(row.due)}</Text>}
    {row.change && <Text style={s.label}>{t(progress[row.change])}</Text>}
    <Text style={s.text} selectable>{row.message}</Text>
    {!!row.inspected && <Text style={s.text}>{t(f.ratio)} · {recoverySample(row)}</Text>}
  </View>;
}

function StaffContext({plan,profile,data,match}:Props & {plan:Plan}) {
  const t=useCopy(),date=useDates(),language=useContext(CopyLanguage);
  const [expanded,setExpanded]=useState(false);
  const check=plan.baseline, suggestion=suggestTask(check);
  return <View style={{gap:7}}>
    <Button label={t(c.context)+' · '+t('Staff only')} tone="secondary" selected={expanded} onPress={()=>setExpanded(!expanded)} />
    {expanded && <>
      {check && <>
        <Text style={s.label}>{t(c.check)} · {date(check.day)} · {t(signs[check.sign])}</Text>
        {check.visit && <Text style={s.text}>{t(investigation.visit)}</Text>}
        {!!check.inspected && <Text style={s.text}>{t(f.ratio)} · {recoverySample(check)}</Text>}
        {!!suggestion && <Text style={s.text}>{t(c.suggestion)} · {t(tasks[suggestion])}</Text>}
      </>}
      {fieldBrief(data,profile.id,match,language).map((row,index)=><Text key={index} style={s.text}>
        {t(row.label)} {row.value?t(row.value):''} {row.text || ''}</Text>)}
      <Text style={s.muted}>{t(c.reviewHelp)}</Text>
    </>}
  </View>;
}

export function RecoveryPlan(props:Props) {
  const {profile,data,onPlan}=props;
  const path='/incidents/'+data.incident.id+'/recovery';
  const result=useResource(signal=>api<Plan>(profile.id,path,{signal}),[profile.id,path]);
  useEffect(()=>{
    if(result.loading)onPlan?.(undefined);
    else if(!result.data)onPlan?.('error');
  },[result.loading,result.data,onPlan]);
  if(result.loading) return <Busy label={r.title} />;
  if(!result.data) return <Card title={r.title}><Message text={r.failed} error />
    <Button label={r.reload} tone="quiet" onPress={result.refresh} /></Card>;
  return <RecoveryDetail {...props} initial={result.data} path={path} refresh={result.refresh} />;
}

function RecoveryDetail(props:Props & {initial:Plan;path:string;refresh:()=>void}) {
  const {profile,data,initial,path,refresh}=props;
  const t=useCopy(),date=useDates();
  const [record,setPlan]=useState(initial), [history,showHistory]=useState(false);
  useEffect(()=>{props.onPlan?.(record);},[record,props.onPlan]);
  const plan:Plan=profile.role==='technician'?{...record,baseline:latestBaseline(record,props.check)}:record;
  const [action,setAction]=useState<Action>(),[saved,setSaved]=useState(false);
  const controls=recoveryControls(plan,profile.role);
  const {latest,task,previous,overdue,urgent}=planHighlights(plan);
  if (!latest && !controls.share) return null;
  const slug=guideSlug(data.incident.crop,reportedAnswer(data.incident.description || '')?.question,plan.baseline?.sign);
  const earlier=plan.items.slice(task && task!==latest?2:1);
  return <Card title={r.title}>
    {saved && <Message text={r.saved} />}
    {plan.state && <Text style={s.label}>{t(states[plan.state])}</Text>}
    {(overdue || urgent) && <Message text={overdue?filters.overdue:filters.urgent} error />}
    <Text style={s.muted}>{t(r.help)}</Text>
    {plan.state==='inactive' && <Text style={s.text}>{t(r.inactive)}</Text>}
    {task && task!==latest && <SharedEntry row={task} />}
    {latest?<SharedEntry row={latest} />:<Text style={s.text}>{t(r.empty)}</Text>}
    {previous && <>
      <Text style={s.text}>{t(c.previous)} · {date(previous.recorded)} · {recoverySample(previous)}</Text>
      <Text style={s.muted}>{t(f.sampleHelp)}</Text>
    </>}
    {latest?.change && <Text style={s.muted}>{t(c.hint)}</Text>}
    <RecoverySummary plan={plan} />
    {profile.role==='technician' && plan.active && <StaffContext {...props} plan={plan} />}
    {controls.finish && <Text style={s.muted}>{t(r.next)}</Text>}
    <FieldGuide slug={slug} key={slug} />
    {action?<RecoveryForm plan={plan} action={action} path={path} owner={profile.id} refresh={refresh}
      onStale={()=>props.onPlan?.('error')}
      cancel={()=>setAction(undefined)} done={next=>{setPlan(next);setAction(undefined);setSaved(true);}} />:
      (Object.keys(actions) as Action[]).filter(key=>controls[key]).map(key=>
        <Button key={key} label={key==='share'&&!latest?r.start:actions[key]}
          tone={key==='withdraw'?'quiet':key==='finish'?'secondary':'primary'} onPress={()=>{setAction(key);setSaved(false);}} />)}
    {!!earlier.length && <>
      <Button label={t(c.more)+' ('+earlier.length+')'} selected={history} tone="secondary" onPress={()=>showHistory(!history)} />
      {history && earlier.map(row=><SharedEntry key={row.revision} row={row} />)}
    </>}
    {!action && <Button label={r.reload} tone="quiet" onPress={refresh} />}
  </Card>;
}

function RecoveryForm({plan,action,path,owner,refresh,cancel,done,onStale}:{
  plan:Plan;action:Action;path:string;owner:string;refresh:()=>void;cancel:()=>void;done:(plan:Plan)=>void;onStale:()=>void;
}) {
  const t=useCopy(),date=useDates();
  const [task,setTask]=useState<string>(suggestTask(plan.baseline)),[due,setDue]=useState('');
  const [change,setChange]=useState(''),[message,setMessage]=useState('');
  const [inspected,setInspected]=useState(''),[affected,setAffected]=useState('');
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[stale,setStale]=useState(false);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const edit=(set:(s:string)=>void)=>(s:string)=>{set(s);setError('');};
  const body=recoveryBody({action,task,due,change,message,revision:plan.revision,assignment:plan.assignment,
    inspected:sampleInput(inspected),affected:sampleInput(affected)});
  const title={share:r.message,update:r.detail,finish:r.outcome,withdraw:c.reason}[action];
  async function save(){
    if(!body || !confirm || stale || pending.current) return;
    const controller=new AbortController();
    pending.current=controller;setBusy(true);setError('');
    try{
      const next=await api<Plan>(owner,path,{method:'PUT',body,signal:controller.signal});
      if(!controller.signal.aborted) done(next);
    }catch(e){
      if(controller.signal.aborted) return;
      const status=e instanceof Error && 'status' in e?e.status:0;
      if(status===403 || status===401 || status===404){refresh();return;}
      setStale(status===409);
      if(status!==422)onStale();
      setError(status===409?r.stale:errorText(e));setConfirm(false);
    }finally{
      pending.current=null;
      if(!controller.signal.aborted) setBusy(false);
    }
  }
  return <View style={{gap:10}}>
    {action==='share' && <>
      <Text style={s.muted}>{t(r.private)}</Text>
      <Select label={r.task} options={options(tasks)} value={task} disabled={confirm} onChange={edit(setTask)} />
      <Select label={r.due} options={recoveryDates(plan.today).map(value=>({value,label:date(value)}))}
        value={due} disabled={confirm} onChange={edit(setDue)} />
      <Text style={s.muted}>{t(r.days)}</Text>
    </>}
    {action==='update' && <>
      <Select label={r.progress} value={change} options={options(progress)} disabled={confirm} onChange={edit(setChange)} />
      <Text style={s.muted}>{t(r.helpNeeded)}</Text>
      <Text style={s.label}>{t(c.sample)}</Text>
      <Field label={f.inspected} keyboardType="number-pad" maxLength={5} editable={!confirm} value={inspected} onChangeText={edit(setInspected)} />
      <Field label={f.affected} keyboardType="number-pad" maxLength={5} editable={!confirm} value={affected} onChangeText={edit(setAffected)} />
      <Text style={s.muted}>{t(f.invalid)}</Text>
    </>}
    <Field label={title} value={message} maxLength={400} editable={!confirm} multiline onChangeText={edit(setMessage)} />
    <Text style={s.muted}>{t(c.note)}</Text>
    <Message error text={error} />
    {stale?<Button label={r.reload} onPress={refresh} />:confirm?<><Message text={r.confirm} />
      <Button label={actions[action]} disabled={busy} onPress={()=>void save()} />
      <Button label="Edit" tone="quiet" disabled={busy} onPress={()=>setConfirm(false)} /></>:
      <Button label={c.confirmLabel} onPress={()=>{
        if(!body) return setError(action==='update' && change && message.trim().length>=3?f.invalid:r.invalid);
        setError('');setConfirm(true);
      }} />}
    <Button label="Cancel" tone="quiet" disabled={busy} onPress={cancel} />
  </View>;
}

export function RecoveryQueue({owner,open}:{owner:string;open:(id:string)=>void}) {
  const [expanded,setExpanded]=useState(false);
  return <View style={{ gap: 7 }}>
    <Button label={r.queue} expanded={expanded} tone="secondary" onPress={()=>setExpanded(!expanded)} />
    {expanded && <RecoveryList owner={owner} open={open} />}
  </View>;
}

function RecoveryList({owner,open}:{owner:string;open:(id:string)=>void}) {
  const t=useCopy(),date=useDates();
  const [filter,choose]=useState('open'),[page,turn]=useState(1);
  const result=useResource(signal=>api<Queue>(owner,'/fieldlens/recovery?'+new URLSearchParams({filter,page:String(page)}),
    {signal}),[owner,filter,page]);
  const list=result.data;
  return <>
    <Text style={s.muted}>{t(c.view)}</Text>
    <Select label={c.filter} value={filter} options={options(filters).map(({value,label})=>({
      value,label:t(label)+(list && value in list.counts?' ('+list.counts[value]+')':''),
    }))} onChange={value=>{choose(value);turn(1);}} />
    {result.loading?<Busy />:!list?<Message text={r.failed} error />:!list.items.length?<Message text={r.none} />:
      list.items.map(item=><View style={panel} key={item.id}>
        <Text style={s.label}>{t(states[item.state])}{item.progress?' · '+t(progress[item.progress]):''}</Text>
        <Text style={s.text}>{date(item.due)}{item.overdue?' · '+t(filters.overdue):''}</Text>
        <Button label={item.ref+' · '+t(item.crop)} onPress={()=>open(item.id)} />
      </View>)}
    {page>1 && <Button label="Previous" tone="secondary" disabled={result.loading} onPress={()=>turn(page-1)} />}
    {list && list.total>page*15 && <Button label="Next" tone="secondary" disabled={result.loading} onPress={()=>turn(page+1)} />}
    <Button label={c.refresh} tone="quiet" disabled={result.loading} onPress={result.refresh} />
  </>;
}
