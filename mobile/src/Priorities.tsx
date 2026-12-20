import { useContext, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { visitTaskCopy, visitTaskModel, visitTasksPath, weekPath, weekModel, priorityPath, priorityCopy, priorityDelay, priorityModel } from '../../public/assets/fieldlens-priorities.js';
import { api, ApiError } from './api';
import { CopyLanguage, useDates } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, Message, s, useResource } from './ui';

type Task='all'|'technician'|'farmer';
export type PriorityView={task?:Task;day?:number;filter:'action'|'waiting';page:number;expanded:boolean};
type Reason={code:string;date:string|null;count?:number};
type Snapshot={asOf:string;items:{id:string;ref:string;reasons:Reason[]}[];disabled?:boolean};
type Row={id:string;ref:string;visitDate?:string;reasons:{title:string;source:string;urgent:boolean}[]};
export type OpenPriority=(id:string,source:string,view:PriorityView)=>void;

export function Priorities({owner,initial,open,refreshVersion,role,week=false,visitTasks=false}:{
  week?:boolean;visitTasks?:boolean;role:'administrator'|'technician'|'farmer';owner:string;initial?:PriorityView;open:OpenPriority;refreshVersion:number;
}){
  const lang=useContext(CopyLanguage), date=useDates(), c=priorityCopy(lang,role);
  const t=visitTaskCopy(lang,role);
  const [view,set]=useState<PriorityView>(initial && (week || initial.day===undefined) && (visitTasks || !initial.task)
    ?initial:{filter:'action',page:1,expanded:false});
  const [unavailable,disable]=useState(false);
  const [tasksUnavailable,disableTasks]=useState(false);
  const {filter,page,expanded,day,task}=view;
  const switchTask=(task?:Task)=>set({filter,page:1,expanded:false,...(task?{task}:{})});
  const planning=day!==undefined;
  const switchDay=(offset?:number)=>set({filter,page:1,expanded:false,...(offset===undefined?{}:{day:offset})});
  const [tick,advance]=useState(0);
  const result=useResource(async signal=>{
    try{
      const path=task?visitTasksPath+'?filter='+task:planning?weekPath+'?day='+day:priorityPath(role)+'?filter='+filter;
      const data=await api<Snapshot>(owner,path+'&page='+page,{signal});
      const model=task?visitTaskModel(data,task,page,c,date,role):
        planning?weekModel(data,day,page,c,date,role):priorityModel(data,filter,page,c,date,role);
      return model && {...model,asOf:data.asOf,rows:model.rows as Row[]};
    }catch(error){
      if(task && !signal.aborted && error instanceof ApiError && [403,404].includes(error.status)){
        disableTasks(true);switchTask();return null;
      }
      if(planning && !signal.aborted && error instanceof ApiError && [403,404].includes(error.status)){
        disable(true);switchDay();return null;
      }
      if(error instanceof ApiError && [401,403,404].includes(error.status))return null;
      throw error;
    }
  },[owner,role,task,day,filter,page,refreshVersion,tick,lang]);
  const model=result.data;
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{if(state==='active')advance(v=>v+1);});
    return ()=>subscription.remove();
  },[]);
  useEffect(()=>{
    if(!model)return;
    if(page>model.pages){set(v=>({...v,page:model.pages,expanded:false}));return;}
    const timer=setTimeout(()=>advance(v=>v+1),priorityDelay(model.asOf));
    return ()=>clearTimeout(timer);
  },[page,model]);
  if(model===null)return null;
  return <Card title={task?t.title:planning?c.week:c.title} literal>
    {visitTasks && !tasksUnavailable && !planning && <Button label={task?c.back:t.title} tone="secondary"
      onPress={()=>switchTask(task?undefined:'all')}/>}
    {week && !task && !unavailable && <Button label={planning?c.back:c.week} tone="secondary"
      onPress={()=>switchDay(planning?undefined:0)}/>}
    {result.loading && <Text accessibilityLiveRegion="polite" style={s.muted}>{c.loading}</Text>}
    {result.error && <Message text={task?t.error:planning?c.weekError:c.error} error/>}
    {!!model && <>
      {'cells' in model?<>
        <Text style={s.muted}>{c.weekHint}</Text>
        <View style={s.row}>
          {model.cells.map((cell:{offset:number;label:string})=><View key={cell.offset} style={{flexGrow:1,flexBasis:'45%'}}>
            <Button label={cell.label} selected={day===cell.offset} tone={day===cell.offset?'primary':'secondary'}
              onPress={()=>switchDay(cell.offset)}/>
          </View>)}
        </View>
        <Text accessibilityLiveRegion="polite" style={s.label}>{model.heading}</Text>
      </>:task?<>
        <View style={s.row}>
          {(['all','technician','farmer'] as const).map(key=><View key={key} style={{flexGrow:1,flexBasis:'45%'}}>
            <Button label={t[key]+' ('+model.counts[key]+')'} selected={task===key}
              tone={task===key?'primary':'secondary'} onPress={()=>switchTask(key)}/>
          </View>)}
        </View>
        {task!=='farmer' && <Text style={s.label}>{t.overdue} ({model.counts.overdue})</Text>}
      </>:<View style={s.row}>
        {(['action','waiting'] as const).map(key=><Button key={key}
          label={c[key]+' ('+model.counts[key]+')'} selected={filter===key}
          tone={filter===key?'primary':'secondary'} onPress={()=>set({filter:key,page:1,expanded:false})}/>)}
      </View>}
      <Text accessibilityLiveRegion="polite" style={s.muted}>{model.updated}</Text>
      {'hint' in model && model.hint && <Text style={s.muted}>{model.hint}</Text>}
      {model.partial && <Message text={c.partial}/>}
      {!model.rows.length && <Message text={task?t.empty:planning?c.weekEmpty:c.empty}/>}
      {model.rows.slice(0,expanded?15:3).map(row=><View key={row.id} style={{
        gap:6,padding:12,borderLeftWidth:4,borderLeftColor:row.reasons[0].urgent?'#a35116':colors.pine,
        backgroundColor:row.reasons[0].urgent?'#fff6e7':'#f3f8f3',borderRadius:12,
      }}>
        <Text accessibilityRole="header" style={s.label}>{row.ref}</Text>
        {!!row.visitDate && <Text style={s.muted}>{row.visitDate}</Text>}
        {row.reasons.map((reason,i)=><Button key={i} tone="secondary" icon="next"
          label={reason.title} onPress={()=>open(row.id,reason.source,view)}/>)}
        <Button tone="quiet" label={model.brief?c.brief:c.open}
          onPress={()=>open(row.id,model.brief?'case-brief':'case-report',view)}/>
      </View>)}
      {model.rows.length>3 && <Button tone="secondary" selected={expanded} label={expanded?c.less:c.more}
        onPress={()=>set({...view,expanded:!expanded})}/>}
      {model.pages>1 && <View style={s.row}>
        {page>1 && <Button label={c.previous} tone="secondary" onPress={()=>set({...view,page:page-1,expanded:false})}/>}
        <Text style={s.label}>{page} / {model.pages}</Text>
        {page<model.pages && <Button label={c.next} tone="secondary" onPress={()=>set({...view,page:page+1,expanded:false})}/>}
      </View>}
    </>}
    {!result.loading && <Button label={c.refresh} tone="quiet" onPress={result.refresh}/>}
  </Card>;
}
