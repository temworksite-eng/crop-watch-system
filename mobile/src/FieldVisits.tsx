import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { completionHelp, scheduleHelp, scheduleTitle, visitActions, visitConflict, visitControls, visitDates,
  visitEmpty, visitError, visitFilters, visitHelp, visitStates, visitTitle } from '../../public/assets/fieldlens-visits.js';
import { Text } from './Typography';
import { api } from './api';
import { useCopy, useDates } from './copy';
import type { Profile } from './contracts';
import { Button, Busy, Card, colors, errorText, Message, Select, s, useResource } from './ui';

type State = keyof typeof visitStates;
export type Visit = {
  active:boolean; state:State|null; day:string|null; preferred:string|null;
  today:string; revision:number; updated:string|null;
};
type Action = keyof typeof visitActions;
type ScheduleProps = {owner:string;open:(id:string)=>void};
type Filter = keyof typeof visitFilters;
type Schedule = {
  total:number; page:number; counts:Record<Filter,number>;
  items:{id:string;ref:string;crop:string;day:string;state:State;overdue:boolean}[];
};

export type BriefVisit=Visit|null|undefined|'error';
type SnapshotProps={onBriefVisit?:(visit:BriefVisit)=>void};

export function FieldVisit({profile,id,onVisit,onBriefVisit}:{profile:Profile;id:string;onVisit?:(visit:Visit|null)=>void} & SnapshotProps) {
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
  return <VisitForm onVisit={onVisit} onBriefVisit={onBriefVisit} initial={resource.data.visit} path={path} profile={profile} refresh={resource.refresh} />;
}

function VisitForm({initial,path,profile,refresh,onVisit,onBriefVisit}:{onVisit?:(visit:Visit|null)=>void;initial:Visit;path:string;profile:Profile;refresh:()=>void} & SnapshotProps) {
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
    {visit.active && visit.state!=='completed' && <Text style={s.muted}>{t(visitHelp)}</Text>}
    {control('confirm',true)}
    {can.complete && <Text style={s.muted}>{t(completionHelp)}</Text>}
    {control('complete',true)}
    {(can.propose || can.reschedule) && <Select label={can.propose?'Visit date':'Preferred date (optional)'}
      value={picked} translateOptions={false} disabled={busy || conflict}
      options={[{value:'',label:t(can.propose?'Choose a date':'No preference')},
        ...visitDates(visit).map(value=>({value,label:date(value)}))]}
      onChange={value=>{pick(value);setError('');setSaved(false);}} />}
    {control('propose',!can.complete)}
    {control('reschedule')}
    <Message text={error} error />
    {saved && <Message text="Visit updated." />}
    {control('cancel')}
    <Button label="Refresh visit" tone="quiet" disabled={busy} onPress={refresh} />
  </Card>;
}

export function VisitSchedule(props:ScheduleProps) {
  const [expanded,toggle]=useState(false);
  return <Card>
    <Button label={scheduleTitle} tone="secondary" selected={expanded} onPress={()=>toggle(!expanded)} />
    {expanded && <VisitList {...props} />}
  </Card>;
}

function VisitList({owner,open}:ScheduleProps) {
  const t=useCopy(), date=useDates();
  const [filter,setFilter]=useState<Filter>('all');
  const [page,setPage]=useState(1);
  const {data,loading,error,refresh}=useResource(signal=>api<Schedule>(owner,
    '/fieldlens/visits?filter='+filter+'&page='+page,{signal}),[owner,filter,page]);
  function choose(value:string) {setFilter(value as Filter);setPage(1);}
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
      <Select label="Visit status" value={filter} onChange={choose} translateOptions={false}
        options={Object.entries(visitFilters).map(([key,label])=>({value:key,label:t(label)+' ('+data.counts[key as Filter]+')'}))} />
      {!data.items.length && <Message text={visitEmpty} />}
      {data.items.map(row=><Button key={row.id} tone="secondary" onPress={()=>open(row.id)}
        label={[date(row.day),row.ref,t(row.crop),t(visitStates[row.state]),row.overdue?t('Past due'):''].filter(Boolean).join(' · ')} />)}
    </>}
    {page>1 && <Button label="Previous" disabled={loading} tone="quiet" onPress={()=>setPage(page-1)} />}
    {data && page*15<data.total && <Button label="Next" tone="quiet" onPress={()=>setPage(page+1)} />}
    <Button label="Refresh visits" disabled={loading} tone="quiet" onPress={refresh} />
  </>;
}
