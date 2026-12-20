import { useContext, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { dateInboxCopy, dateInboxModel, dateInboxPath, inboxFilters, reviewPath, reviewFilters, replacementPath, replacementFilters, suggestionPath, suggestionFilters, declinedFilters, declinedPath, declinedModel, declinedCopy } from '../../public/assets/fieldlens-priorities.js';
import { visitTaskCopy, visitTaskModel, visitTasksPath, readWeek, weekModel, priorityPath, priorityCopy, priorityDelay, priorityModel } from '../../public/assets/fieldlens-priorities.js';
import { api, ApiError } from './api';
import { CopyLanguage, useDates } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, Message, s, useResource } from './ui';

type Task='all'|'technician'|'farmer'|'pending'|'urgent'|'replacements'|'expired'|'decisions'|'available'|'today'|'passed'|'declined'|'late'|'soon';
export type PriorityView={only?:boolean;task?:Task;day?:number;filter:'action'|'waiting';page:number;expanded:boolean};
type Reason={code:string;date:string|null;count?:number};
type Snapshot={asOf:string;items:{id:string;ref:string;reasons:Reason[]}[];disabled?:boolean};
type Row={id:string;ref:string;visitDate?:string;suggestion?:string;preference?:string;timing?:string;changed?:string;reasons:{title:string;source:string;urgent:boolean}[]};
export type OpenPriority=(id:string,source:string,view:PriorityView)=>void;

export function Priorities({owner,initial,open,refreshVersion,role,week=false,visitTasks=false,deadlines=false,dateInbox=false,dateSuggestions=false,declinedDates=false,replacementRequests=false,dateReview=false}:{
  week?:boolean;visitTasks?:boolean;deadlines?:boolean;dateInbox?:boolean;dateSuggestions?:boolean;declinedDates?:boolean;replacementRequests?:boolean;dateReview?:boolean;role:'administrator'|'technician'|'farmer';owner:string;initial?:PriorityView;open:OpenPriority;refreshVersion:number;
}){
  const lang=useContext(CopyLanguage), date=useDates(), c=priorityCopy(lang,role);
  const t=visitTaskCopy(lang,role);
  const [replacementsUnavailable,disableReplacements]=useState(false);
  const replacements=dateInbox && dateSuggestions && declinedDates && replacementRequests && !replacementsUnavailable;
  const [reviewUnavailable,disableReview]=useState(false);
  const review=replacements && dateReview && !reviewUnavailable;
  const [view,set]=useState<PriorityView>(initial && (week || initial.day===undefined) && (visitTasks || !initial.task) &&
    (review || initial.task!=='urgent') && (replacements || initial.task!=='replacements') &&
    (dateInbox || !initial.task || !inboxFilters.includes(initial.task)) &&
    ((dateInbox && dateSuggestions) || !initial.task || !suggestionFilters.includes(initial.task)) &&
    ((dateInbox && dateSuggestions && declinedDates) || !initial.task || !declinedFilters.includes(initial.task)) && (deadlines || !initial.only)
    ?initial:{filter:'action',page:1,expanded:false});
  const [unavailable,disable]=useState(false);
  const [tasksUnavailable,disableTasks]=useState(false);
  const [inboxUnavailable,disableInbox]=useState(false);
  const [suggestionsUnavailable,disableSuggestions]=useState(false);
  const [declinesUnavailable,disableDeclines]=useState(false);
  const {filter,page,expanded,day,task}=view;
  const suggestions=!!task && suggestionFilters.includes(task);
  const declines=!!task && declinedFilters.includes(task);
  const inbox=declines || suggestions || (!!task && (review?reviewFilters:replacements?replacementFilters:inboxFilters).includes(task));
  const i=declines?declinedCopy(lang):dateInboxCopy(lang,suggestions);
  const switchTask=(task?:Task)=>set({filter,page:1,expanded:false,...(task?{task}:{})});
  const planning=day!==undefined;
  const only=planning && deadlines?!!view.only:null;
  const switchDay=(offset?:number)=>set({filter,page:1,expanded:false,
    ...(offset===undefined?{}:{day:offset,...(only?{only:true}:{})})});
  const [tick,advance]=useState(0);
  const result=useResource(async signal=>{
    try{
      const read=(path:string)=>api<Snapshot>(owner,path,{signal});
      const data=planning?await readWeek(read,day,page,only,signal):
        await read((declines?declinedPath:suggestions?suggestionPath:inbox?(review?reviewPath:replacements?replacementPath:dateInboxPath):task?visitTasksPath:priorityPath(role))+'?filter='+(task || filter)+'&page='+page);
      const model=declines?declinedModel(data,task,page,c,date,role):
        inbox?dateInboxModel(data,task,page,c,date,role,suggestions,replacements && !suggestions,review && !suggestions):task?visitTaskModel(data,task,page,c,date,role):
        planning?weekModel(data,day,page,c,date,role,only):priorityModel(data,filter,page,c,date,role);
      return model && {...model,asOf:data.asOf,rows:model.rows as Row[]};
    }catch(error){
      if(task && !signal.aborted && error instanceof ApiError && [403,404].includes(error.status)){
        if(declines){disableDeclines(true);switchTask('all');}
        else if(suggestions){disableSuggestions(true);switchTask('all');}
        else if(inbox && review){disableReview(true);switchTask(task==='urgent'?'pending':task);}
        else if(inbox && replacements){disableReplacements(true);switchTask('pending');}
        else if(inbox){disableInbox(true);switchTask('all');}
        else {disableTasks(true);switchTask();}
        return null;
      }
      if(planning && !signal.aborted && error instanceof ApiError && [403,404].includes(error.status)){
        disable(true);switchDay();return null;
      }
      if(error instanceof ApiError && [401,403,404].includes(error.status))return null;
      throw error;
    }
  },[owner,role,task,day,only,filter,page,refreshVersion,tick,lang,replacements,review]);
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
  return <Card title={inbox?i.title:task?t.title:planning?c.week:c.title} literal>
    {visitTasks && !tasksUnavailable && !planning && <Button label={inbox?t.title:task?c.back:t.title} tone="secondary"
      onPress={()=>switchTask(task && !inbox?undefined:'all')}/>}
    {!!task && dateInbox && (!inbox || suggestions || declines) && !inboxUnavailable &&
      <Button label={dateInboxCopy(lang).title} tone="secondary" onPress={()=>switchTask('pending')}/>}
    {!!task && dateInbox && dateSuggestions && !suggestions && !inboxUnavailable && !suggestionsUnavailable &&
      <Button label={dateInboxCopy(lang,true).title} tone="secondary" onPress={()=>switchTask('available')}/>}
    {!!task && dateInbox && dateSuggestions && declinedDates && !declines &&
      !inboxUnavailable && !suggestionsUnavailable && !declinesUnavailable &&
      <Button label={declinedCopy(lang).title} tone="secondary" onPress={()=>switchTask('declined')}/>}
    {week && !task && !unavailable && <Button label={planning?c.back:c.week} tone="secondary"
      onPress={()=>switchDay(planning?undefined:0)}/>}
    {only!==null && <View style={s.row}>
      {[false,true].map(value=><View key={String(value)} style={{flexGrow:1,flexBasis:'45%'}}>
        <Button label={value?c.deadlineOnly:c.allWork} selected={value===only}
          tone={value===only?'primary':'secondary'} onPress={()=>set({filter,day,only:value,page:1,expanded:false})}/>
      </View>)}
    </View>}
    {result.loading && <Text accessibilityLiveRegion="polite" style={s.muted}>{c.loading}</Text>}
    {result.error && <Message text={only?c.deadlineError:inbox?i.error:task?t.error:planning?c.weekError:c.error} error/>}
    {!!model && <>
      {'cells' in model?<>
        <Text style={s.muted}>{c.weekHint}</Text>
        {model.deadlineFallback?<Message text={c.deadlineMissing}/>:only?<Text style={s.muted}>{c.deadlineHint}</Text>:null}
        <View style={s.row}>
          {model.cells.map((cell:{offset:number;label:string})=><View key={cell.offset} style={{flexGrow:1,flexBasis:'45%'}}>
            <Button label={cell.label} selected={day===cell.offset} tone={day===cell.offset?'primary':'secondary'}
              onPress={()=>switchDay(cell.offset)}/>
          </View>)}
        </View>
        <Text accessibilityLiveRegion="polite" style={s.label}>{model.heading}</Text>
      </>:inbox?<View style={s.row}>
        {(declines?['declined','late','soon'] as const:suggestions?['available','today','passed'] as const:review?['pending','urgent','replacements','expired','decisions'] as const:replacements?['pending','replacements','expired','decisions'] as const:['pending','expired','decisions'] as const).map(key=><View key={key} style={{flexGrow:1,flexBasis:'45%'}}>
          <Button label={i[key]+' ('+model.counts[key]+')'} selected={task===key}
            tone={task===key?'primary':'secondary'} onPress={()=>switchTask(key)}/>
        </View>)}
      </View>:task?<>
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
      {!model.rows.length && <Message text={task==='urgent'?i.urgentEmpty:inbox?i.empty:task?t.empty:only?c.deadlineEmpty:planning?c.weekEmpty:c.empty}/>}
      {model.rows.slice(0,expanded?15:3).map(row=><View key={row.id} style={{
        gap:6,padding:12,borderLeftWidth:4,borderLeftColor:row.reasons[0].urgent?'#a35116':colors.pine,
        backgroundColor:row.reasons[0].urgent?'#fff6e7':'#f3f8f3',borderRadius:12,
      }}>
        <Text accessibilityRole="header" style={s.label}>{row.ref}</Text>
        {!!row.suggestion && <Text style={[s.label,{color:'#16496c'}]}>{row.suggestion}</Text>}
        {!!row.visitDate && <Text style={s.muted}>{row.visitDate}</Text>}
        {!!row.preference && <Text style={s.text}>{row.preference}</Text>}
        {!!row.timing && <Text style={s.label}>{row.timing}</Text>}
        {!!row.changed && <Text style={s.muted}>{row.changed}</Text>}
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
    {only!==null && visitTasks && !tasksUnavailable && <Button label={t.title} tone="secondary" onPress={()=>switchTask('all')}/>}
    {!result.loading && <Button label={c.refresh} tone="quiet" onPress={result.refresh}/>}
  </Card>;
}
