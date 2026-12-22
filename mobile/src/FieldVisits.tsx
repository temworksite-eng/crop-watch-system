import { useContext, useEffect, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { canCompareDates, compareVisitDates, visitGuideCopy, visitLoadLabel } from '../../public/assets/fieldlens-visits.js';
import { completionHelp, scheduleHelp, scheduleTitle, visitActions, visitConflict, visitControls, visitDates,
  visitEmpty, visitError, visitFilters, visitHelp, visitStates, visitTitle } from '../../public/assets/fieldlens-visits.js';
import { Text } from './Typography';
import { resolutionCopy, resolutionLabel, resolutionQueue } from '../../public/assets/fieldlens-visit-resolution.js';
import { VisitFeedback } from './VisitFeedback';
import { canGiveFeedback, feedbackCopy, feedbackLabel } from '../../public/assets/fieldlens-visit-feedback.js';
import { VisitCheckin } from './VisitCheckin';
import { canCheckin, checkinLabel } from '../../public/assets/fieldlens-visit-checkin.js';
import { VisitTime } from './VisitTime';
import { canTime, visitTimeLabel } from '../../public/assets/fieldlens-visit-time.js';
import { api, ApiError } from './api';
import { CopyLanguage, useCopy, useDates } from './copy';
import type { Profile } from './contracts';
import { ActionGrid, Button, Busy, Card, colors, errorText, Message, Select, s, useResource } from './ui';

type State = keyof typeof visitStates;
export type Visit = {
  active:boolean; state:State|null; day:string|null; preferred:string|null;
  today:string; revision:number; updated:string|null;
};
type Action = keyof typeof visitActions;
type ScheduleProps = {owner:string;open:(id:string)=>void};
type Filter = keyof typeof visitFilters | 'feedback' | 'resolution';
type Schedule = {
  total:number; page:number; counts:Record<keyof typeof visitFilters,number>; feedbackPending?:number; resolutionCount?:number; resolutionLate?:number;
  items:{id:string;ref:string;crop:string;day:string;state:State;overdue:boolean;visitTime?:unknown;visitCheckin?:unknown;visitFeedback?:unknown;visitResolution?:unknown}[];
};

export type BriefVisit=Visit|null|undefined|'error';
type SnapshotProps={feedback?:boolean;checkin?:boolean;time?:boolean;guide?:boolean;onBriefVisit?:(visit:BriefVisit)=>void};

export function FieldVisit({profile,id,onVisit,onBriefVisit,guide,time,checkin,feedback}:{profile:Profile;id:string;onVisit?:(visit:Visit|null)=>void} & SnapshotProps) {
  const path='/incidents/'+id+'/visit';
  const resource=useResource(signal=>api<{visit:Visit|null}>(profile.id,path,{signal}),[profile.id,id]);
  useEffect(()=>{
    if (resource.data) onVisit?.(resource.data.visit);
  },[resource.data,onVisit]);
  useEffect(()=>{
    if(resource.loading)onBriefVisit?.(undefined);
    else if(!resource.data)onBriefVisit?.('error');
    else if(!resource.data.visit)onBriefVisit?.(null);
  },[resource.loading,resource.data,onBriefVisit]);
  if (resource.loading) return <Busy label="Loading visit…" />;
  if (!resource.data) return <Card title={visitTitle}>
    <Message error text={visitError} /><Button label="Refresh visit" tone="quiet" onPress={resource.refresh} />
  </Card>;
  if (!resource.data.visit) return null;
  return <VisitForm feedback={feedback} checkin={checkin} time={time} guide={guide} onVisit={onVisit} onBriefVisit={onBriefVisit} initial={resource.data.visit} path={path} profile={profile} refresh={resource.refresh} />;
}

function VisitForm({initial,path,profile,refresh,onVisit,onBriefVisit,guide,time,checkin,feedback}:{onVisit?:(visit:Visit|null)=>void;initial:Visit;path:string;profile:Profile;refresh:()=>void} & SnapshotProps) {
  const t=useCopy(), date=useDates();
  const [visit,setVisit]=useState(initial);
  const [picked,pick]=useState(initial.preferred && visitDates(initial).includes(initial.preferred) ? initial.preferred : '');
  const [busy,setBusy]=useState(false);
  const [conflict,setConflict]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  useEffect(()=>{onBriefVisit?.(uncertain?'error':visit);},[uncertain,visit,onBriefVisit]);
  const [error,setError]=useState('');
  const [saved,setSaved]=useState(false);
  const can=visitControls(visit,profile.role);
  const choose=(value:string)=>{pick(value);setError('');setSaved(false);};
  async function save(action:Action) {
    if (busy || conflict || !can[action]) return;
    setBusy(true);setError('');setSaved(false);
    const day=action==='propose' || action==='reschedule' ? picked || null : null;
    try {
      const result=await api<{visit:Visit}>(profile.id,path,{method:'PUT',body:{action,day,revision:visit.revision}});
      setVisit(result.visit);setUncertain(false);onVisit?.(result.visit);pick('');setSaved(true);
    } catch (problem) {
      const stale=problem instanceof Error && 'status' in problem && problem.status===409;
      if(!(problem instanceof Error && 'status' in problem && problem.status===422))setUncertain(true);
      setConflict(stale);setError(stale?visitConflict:errorText(problem));
    } finally {setBusy(false);}
  }
  function act(action:Action) {
    if (action!=='complete' && action!=='cancel') return void save(action);
    Alert.alert(t(visitActions[action]),date(visit.day || undefined)+' · '+t('The farmer will receive an update.'),[
      {text:t('Go back'),style:'cancel'}, {text:t(visitActions[action]),onPress:()=>void save(action)},
    ]);
  }
  const control=(action:Action,primary=false)=>can[action] && <Button label={visitActions[action]}
    tone={primary?'primary':'secondary'} disabled={busy || conflict || (action==='propose' && !picked) || (action==='confirm' && !!picked)}
    onPress={()=>act(action)} />;
  return <Card title={visitTitle}>
    {visit.state && <View style={{gap:6,padding:14,backgroundColor:colors.sage,borderRadius:12}}>
      <Text style={s.subhead}>{date(visit.day || undefined)}</Text>
      <Text style={s.label}>{t(visitStates[visit.state])}</Text>
      {can.overdue && <Text style={s.label}>{t('Past due')}</Text>}
      {visit.preferred && <Text style={s.text}>{t('Farmer’s preferred date')} · {date(visit.preferred)}</Text>}
    </View>}
    <Message text={error} error />
    {saved && <Message text="Visit updated." />}
    {control('confirm',true)}
    {can.complete && <Text style={s.muted}>{t(completionHelp)}</Text>}
    {control('complete',true)}
    {visit.active && visit.state!=='completed' && <Text style={s.muted}>{t(visitHelp)}</Text>}
    {feedback && !uncertain && canGiveFeedback(visit) && <VisitFeedback key={'feedback:'+visit.revision}
      profile={profile} path={path} visit={visit} busy={busy} lock={setBusy}/>}
    {checkin && !uncertain && canCheckin(visit) && <VisitCheckin key={'checkin:'+visit.revision}
      profile={profile} path={path} visit={visit} busy={busy} lock={setBusy}/>}
    {time && !uncertain && canTime(visit) && <VisitTime key={'time:'+visit.revision}
      profile={profile} path={path} visit={visit} busy={busy} lock={setBusy}/>}
    {guide && !uncertain && canCompareDates(visit,profile.role) && <VisitGuide key={visit.revision}
      owner={profile.id} role={profile.role} path={path} visit={visit} picked={picked} pick={choose} busy={busy}/>}
    {(can.propose || can.reschedule) && <Select label={can.propose?'Visit date':'Preferred date (optional)'}
      value={picked} translateOptions={false} disabled={busy || conflict}
      options={[{value:'',label:t(can.propose?'Choose a date':'No preference')},
        ...visitDates(visit).map(value=>({value,label:date(value)}))]}
      onChange={choose} />}
    {control('propose',!can.complete)}
    {control('reschedule')}
    {control('cancel')}
    <Button label="Refresh visit" tone="quiet" disabled={busy} onPress={refresh} />
  </Card>;
}

type GuideProps={owner:string;role:Profile['role'];path:string;visit:Visit;busy:boolean;picked:string;pick:(date:string)=>void};
type LoadDay={date:string;confirmed:number;proposed:number};

function VisitGuide(props:GuideProps) {
  const c=visitGuideCopy(useContext(CopyLanguage));
  const [open,toggle]=useState(false);
  const [hidden,hide]=useState(false);
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{if(state!=='active')toggle(false);});
    return ()=>sub.remove();
  },[]);
  if (hidden) return null;
  return <>
    <Button label={open?c.close:c.open} selected={open} tone="secondary" disabled={props.busy} onPress={()=>toggle(!open)}/>
    {open && <DateComparison {...props} unavailable={()=>hide(true)}/>}
  </>;
}

function DateComparison({owner,role,path,visit,busy,picked,pick,unavailable}:GuideProps & {unavailable:()=>void}) {
  const c=visitGuideCopy(useContext(CopyLanguage)),date=useDates();
  const [all,expand]=useState(false);
  const [expired,expire]=useState(false);
  const result=useResource(async signal=>{
    try {
      const data=await api(owner,path+'/dates',{signal});
      return compareVisitDates(data,visit,role);
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError && [401,403,404].includes(error.status)) {
        unavailable();return null;
      }
      throw error;
    }
  },[owner,role,path,visit]);
  const model=result.data;
  useEffect(()=>{
    if (!model) return;
    const timer=setTimeout(()=>expire(true),model.expiresIn);
    return ()=>clearTimeout(timer);
  },[model]);
  const refresh=<Button label={c.retry} tone="quiet" onPress={result.refresh} disabled={busy}/>;
  if (result.loading) return <Busy label="Loading visits…"/>;
  if (result.error) return <><Message text={c.error} error/>{refresh}</>;
  if (!model || expired) return <Message text={c.stale}/>;
  const selected=model.alternatives.find((d:LoadDay)=>d.date===picked);
  const label=(row:LoadDay)=>visitLoadLabel(row,c,date);
  const option=(row:LoadDay)=>role==='administrator'
    ?<Text key={row.date} style={s.text}>{label(row)}</Text>
    :<Button key={row.date} label={label(row)} tone={row===selected?'primary':'secondary'}
      disabled={busy} selected={row===selected} onPress={()=>{expand(false);pick(row.date);}}/>;
  return <View style={{gap:8,padding:12,backgroundColor:colors.sage,borderRadius:12}}>
    <Text style={s.subhead}>{role==='administrator'?c.team:c.mine}</Text>
    <Text style={s.muted}>{c.scope}</Text>
    {model.current && <Text style={s.label}>{c.current} · {label(model.current)}</Text>}
    {role!=='administrator' && <Text style={s.text}>{c.hint}</Text>}
    {selected && <Text style={s.label} accessibilityLiveRegion="polite">{c.chosen} · {label(selected)}</Text>}
    {!all && model.preferred && <><Text style={s.label}>{c.preferred}</Text>{option(model.preferred)}</>}
    <Text style={s.label}>{all?c.all:c.ideas}</Text>
    <ActionGrid>{(all?model.alternatives:model.suggestions).map(option)}</ActionGrid>
    <Button label={all?c.less:c.more} tone="secondary" onPress={()=>expand(!all)} disabled={busy}/>
    {refresh}
    <Text style={s.muted}>{date(model.asOf,'time')}</Text>
  </View>;
}

export function VisitSchedule(props:ScheduleProps) {
  const [expanded,toggle]=useState(false);
  return <View style={{ gap: 7 }}>
    <Button label={scheduleTitle} tone="secondary" expanded={expanded} onPress={()=>toggle(!expanded)} />
    {expanded && <VisitList {...props} />}
  </View>;
}

function VisitList({owner,open}:ScheduleProps) {
  const lang=useContext(CopyLanguage);
  const t=useCopy(), date=useDates();
  const [filter,setFilter]=useState<Filter>('all');
  const [page,setPage]=useState(1);
  const {data,loading,error,refresh}=useResource(signal=>api<Schedule>(owner,
    '/fieldlens/visits?filter='+filter+'&page='+page,{signal}),[owner,filter,page]);
  const pending=feedbackCopy(lang).pending;
  function choose(value:string) {setFilter(value as Filter);setPage(1);}
  useEffect(()=>{if(data && !data.items.length && page>1)setPage(1);},[data,page]);
  return <>
    <Text style={s.muted}>{t(scheduleHelp)}</Text>
    {loading && <Busy label="Loading visits…" />}
    {!!error && <Message error text={visitError} />}
    {data && <>
      <View style={s.row}>{(['confirmed','requested','overdue','completed'] as const).map(key=>
        <View key={key} style={{flexBasis:126,flexGrow:1}}>
          <Button label={data.counts[key]+' · '+t(visitFilters[key])} tone="secondary"
            selected={filter===key} onPress={()=>choose(key)} />
        </View>)}</View>
      {data.feedbackPending!==undefined && <Button label={pending+' ('+data.feedbackPending+')'} tone="secondary"
        selected={filter==='feedback'} onPress={()=>choose(filter==='feedback'?'all':'feedback')} />}
      {data.resolutionCount!==undefined && <Button label={resolutionQueue(data.resolutionCount,data.resolutionLate,lang)}
        tone="secondary" selected={filter==='resolution'} onPress={()=>choose(filter==='resolution'?'all':'resolution')} />}
      <Select label="Visit status" value={filter} onChange={choose} translateOptions={false}
        options={[...(filter==='feedback'?[{value:'feedback',label:pending}]:[]),
          ...(filter==='resolution'?[{value:'resolution',label:resolutionCopy(lang).queue}]:[]),
          ...Object.entries(visitFilters).map(([key,label])=>({value:key,label:t(label)+' ('+data.counts[key as keyof typeof visitFilters]+')'}))]} />
      {!data.items.length && <Message text={visitEmpty} />}
      {data.items.map(row=><Button key={row.id} tone="secondary" onPress={()=>open(row.id)}
        label={[date(row.day),row.ref,t(row.crop),t(visitStates[row.state]),visitTimeLabel(row.visitTime,lang),checkinLabel(row.visitCheckin,lang),feedbackLabel(row.visitFeedback,lang),
          resolutionLabel(row.visitResolution,lang,date),
          row.overdue?t('Past due'):''].filter(Boolean).join(' · ')} />)}
    </>}
    {page>1 && <Button label="Previous" disabled={loading} tone="quiet" onPress={()=>setPage(page-1)} />}
    {data && page*15<data.total && <Button label="Next" tone="quiet" onPress={()=>setPage(page+1)} />}
    <Button label="Refresh visits" disabled={loading} tone="quiet" onPress={()=>error && (filter==='feedback' || filter==='resolution')?choose('all'):refresh()} />
  </>;
}
