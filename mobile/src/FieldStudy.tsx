import { useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { questionForSign } from '../../public/assets/fieldlens.js';
import { choices, joinStudy, observation, outcomes, studyCards, studyCopy, studyRoot } from '../../public/assets/fieldlens-study.js';
import { api } from './api';
import { CopyLanguage } from './copy';
import { FieldLens } from './FieldLens';
import { Text } from './Typography';
import { Button, Card, Select, colors, s } from './ui';

type Entry = {trial?:string; question?:string|null; assignment?:string; done?:boolean; count?:number};
type Result = {groups:unknown[]; evaluation:unknown};
type Copy = ReturnType<typeof studyCopy>;

// Study operations have their own lifecycle. Never enqueue them as report edits.
function useStudy<T>(owner:string,path:string) {
  const [data,setData]=useState<T>();
  const [busy,setBusy]=useState(true);
  const [failed,setFailed]=useState(false);
  const pending=useRef<AbortController | null>(null);
  async function request(body?:unknown) {
    if(pending.current) return;
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setFailed(false);
    try {
      const value=await api<T>(owner,path,{signal:controller.signal,method:body?'PUT':'GET',body});
      if(!controller.signal.aborted) setData(value);
    } catch {
      if(!controller.signal.aborted) setFailed(true);
    } finally {
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }
  useEffect(()=>{
    setData(undefined);
    void request();
    return ()=>{pending.current?.abort();pending.current=null;};
  },[owner,path]);
  return {data,busy,failed,request};
}

function Retry({c,reload}:{c:Copy;reload:()=>void}) {
  return <><Text style={{color:colors.danger}}>{c.error}</Text>
    <Button label={c.retry} tone="secondary" onPress={reload}/></>;
}

export function StudyReport({owner,id,crop,description,change}:{
  owner:string;id:string;crop:string;description:string;change:(value:string)=>void;
}) {
  const lang=useContext(CopyLanguage), c=studyCopy(lang);
  const {data,busy,failed,request}=useStudy<Entry>(owner,studyRoot+'/drafts/'+id);
  const input=data?.trial && observation(data.trial,description,lang);
  const [expanded,setExpanded]=useState(false);
  return <>
    {(failed || (data && (data.trial || !description.trim()))) &&
      <View style={{backgroundColor:colors.sage,padding:14,borderRadius:14,gap:9}}>
        <Text style={s.label}>{c.title}</Text>
        {failed?<Retry c={c} reload={()=>request()}/>:data?.trial?<>
          <Text style={s.text}>{data.question?c.asked:c.joined}</Text>
          {!data.question && <Button label={c.show} disabled={busy||!input} onPress={()=>{if(input) void request(input);}}/>}
          <Button label={c.leave} disabled={busy} tone="quiet" onPress={()=>request({action:'leave',trial:data.trial})}/>
        </>:<>
          <Button label={c.about} selected={expanded} tone="quiet" onPress={()=>setExpanded(!expanded)}/>
          {expanded && <>
            <Text style={s.text}>{c.invite}</Text>
            <Button label={c.join} tone="primary" disabled={busy} onPress={()=>request(joinStudy(lang))}/>
          </>}
        </>}
      </View>}
    <FieldLens crop={crop} description={description} change={change} study={data}/>
  </>;
}

export function StudyReview({owner,id}:{owner:string;id:string}){
  const lang=useContext(CopyLanguage), c=studyCopy(lang);
  const {data,busy,failed,request}=useStudy<Entry>(owner,'/incidents/'+id+'/study');
  const [outcome,setOutcome]=useState(''),[best,setBest]=useState('');
  if(!failed && !data?.trial && !data?.done) return null;
  return <Card title={c.title} literal>
    {failed?<Retry c={c} reload={()=>request()}/>:data?.done?<Text style={s.text}>{c.saved}</Text>:<>
      <Text style={s.text}>{c.review}</Text>
      <Select label={c.result} value={outcome} disabled={busy} onChange={setOutcome} translateOptions={false}
        options={outcomes.map(value=>({value,label:c[value]}))}/>
      <Select label={c.best} value={best} disabled={busy} onChange={setBest} translateOptions={false}
        options={choices.map(value=>({value,label:c[value]||questionForSign(value,lang)}))}/>
      <Button label={c.save} disabled={busy||!outcome||!best}
        onPress={()=>request({action:'review',trial:data?.trial,assignment:data?.assignment,outcome,best})}/>
    </>}
  </Card>;
}

type CenterProps={owner:string;farmer:boolean};
export function StudyCenter(props:CenterProps) {
  const [open,setOpen]=useState(false);
  const c=studyCopy(useContext(CopyLanguage));
  return <View style={{ gap: 7 }}>
    <Button label={c.title} tone="secondary" expanded={open} onPress={()=>setOpen(!open)}/>
    {open && <StudyDetails {...props}/>}
  </View>;
}

function StudyDetails({owner,farmer}:CenterProps){
  const lang=useContext(CopyLanguage), c=studyCopy(lang);
  const {data,busy,failed,request}=useStudy<Result | Entry>(owner,studyRoot);
  const [confirm,setConfirm]=useState(false);
  if(failed) return <Retry c={c} reload={()=>request()}/>;
  if(!data) return <Text style={s.muted}>…</Text>;
  return <>
    {farmer && 'count' in data && <>
      <Text style={s.label}>{c.studyCount} · {data.count}</Text>
      {!!data.count && (confirm?<>
        <Text style={s.text}>{c.sure}</Text>
        <Button label={c.cancel} tone="quiet" disabled={busy} onPress={()=>setConfirm(false)}/>
        <Button label={c.confirm} tone="danger" disabled={busy}
          onPress={()=>{setConfirm(false);void request({action:'withdraw'});}}/>
      </>:<Button label={c.erase} tone="quiet" disabled={busy} onPress={()=>setConfirm(true)}/>)}
    </>}
    {!farmer && 'groups' in data && studyCards(data,lang).map((card,index)=>
      <View style={{gap:6,padding:12,backgroundColor:colors.sage,borderRadius:12}} key={index}>
        <Text style={s.label}>{card.title}</Text>
        {card.lines.map((line:string,i:number)=><Text style={s.text} key={i}>{line}</Text>)}
      </View>)}
    <Button label={c.retry} tone="quiet" disabled={busy} onPress={()=>request()}/>
  </>;
}
