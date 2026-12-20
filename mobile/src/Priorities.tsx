import { useContext, useEffect, useState } from 'react';
import { AppState, View } from 'react-native';
import { farmerActionsPath, priorityCopy, priorityDelay, priorityModel } from '../../public/assets/fieldlens-priorities.js';
import { api, ApiError } from './api';
import { CopyLanguage, useDates } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, Message, s, useResource } from './ui';

export type PriorityView={filter:'action'|'waiting';page:number;expanded:boolean};
type Reason={code:string;date:string|null;count?:number};
type Snapshot={asOf:string;items:{id:string;ref:string;reasons:Reason[]}[];disabled?:boolean};
type Row={id:string;ref:string;reasons:{title:string;source:string;urgent:boolean}[]};
export type OpenPriority=(id:string,source:string,view:PriorityView)=>void;

export function Priorities({owner,initial,open,refreshVersion,farmer=false}:{
  farmer?:boolean;owner:string;initial?:PriorityView;open:OpenPriority;refreshVersion:number;
}){
  const lang=useContext(CopyLanguage), date=useDates(), c=priorityCopy(lang,farmer);
  const [view,set]=useState<PriorityView>(initial??{filter:'action',page:1,expanded:false});
  const {filter,page,expanded}=view;
  const [tick,advance]=useState(0);
  const result=useResource(async signal=>{
    try{
      const path=farmer?farmerActionsPath:'/fieldlens/priorities';
      const data=await api<Snapshot>(owner,path+'?filter='+filter+'&page='+page,{signal});
      const model=priorityModel(data,filter,page,c,date,farmer);
      return model && {...model,asOf:data.asOf,rows:model.rows as Row[]};
    }catch(error){
      if(error instanceof ApiError && [401,403,404].includes(error.status))return null;
      throw error;
    }
  },[owner,farmer,filter,page,refreshVersion,tick,lang]);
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
  return <Card title={c.title} literal>
    {result.loading && <Text accessibilityLiveRegion="polite" style={s.muted}>{c.loading}</Text>}
    {result.error && <Message text={c.error} error/>}
    {!!model && <>
      <View style={s.row}>
        {(['action','waiting'] as const).map(key=><Button key={key}
          label={c[key]+' ('+model.counts[key]+')'} selected={filter===key}
          tone={filter===key?'primary':'secondary'} onPress={()=>set({filter:key,page:1,expanded:false})}/>)}
      </View>
      <Text accessibilityLiveRegion="polite" style={s.muted}>{model.updated}</Text>
      {farmer && <Text style={s.muted}>{c.hint}</Text>}
      {model.partial && <Message text={c.partial}/>}
      {!model.rows.length && <Message text={c.empty}/>}
      {model.rows.slice(0,expanded?15:3).map(row=><View key={row.id} style={{
        gap:6,padding:12,borderLeftWidth:4,borderLeftColor:row.reasons[0].urgent?'#a35116':colors.pine,
        backgroundColor:row.reasons[0].urgent?'#fff6e7':'#f3f8f3',borderRadius:12,
      }}>
        <Text accessibilityRole="header" style={s.label}>{row.ref}</Text>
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
