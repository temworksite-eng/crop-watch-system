import { useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { areaChoices } from '../../public/assets/fieldlens-environment.js';
import { signs } from '../../public/assets/fieldlens-review.js';
import { changeFocus, focusReplay, practiceReplay, replayFilters, replayPath, replayRequest } from '../../public/assets/fieldlens-replay.js';
import { comparisonCards, detailCards, replayCopy } from '../../public/assets/fieldlens-replay-copy.js';
import geography from '../assets/caraga.json';
import { api } from './api';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, s, Select } from './ui';

export type ReplayPeriod={baseline:string;from:string;through:string;followup:string};
type Props={owner:string;period:ReplayPeriod;refresh:()=>void};
type Result=ReturnType<typeof practiceReplay>;
const choices:{label:string;value:string}[]=areaChoices(geography);

export function FieldReplay(props:Props){
  const c=replayCopy(useContext(CopyLanguage));
  const [open,setOpen]=useState(false);
  return <Card>
    <Button label={c.title} tone="secondary" selected={open} onPress={()=>setOpen(!open)}/>
    {open && <ReplayPanel {...props}/>}
  </Card>;
}

function ReplayPanel({owner,period,refresh}:Props){
  const c=replayCopy(useContext(CopyLanguage));
  const [area,setArea]=useState(''),[confirm,setConfirm]=useState(false);
  const [details,setDetails]=useState(false),[busy,setBusy]=useState(false);
  const [result,setResult]=useState<Result>(),[example,setExample]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef<AbortController | null>(null);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null;},[]);
  async function run(){
    if(!area || !confirm || pending.current)return;
    const task=new AbortController();
    pending.current=task;
    setBusy(true);setConfirm(false);setError('');
    try{
      const data=await api<Result>(owner,replayPath,{method:'POST',signal:task.signal,
        body:replayRequest(area,period.through)});
      if(!task.signal.aborted)setResult(data);
    }catch(e){
      if(!task.signal.aborted)setError((e as {status?:number}).status===409?'stale':'error');
    }finally{
      if(pending.current===task){pending.current=null;setBusy(false);}
    }
  }
  return <>
    <Text style={s.text}>{c.intro}</Text>
    <Button label={c.method} selected={details} tone="quiet" onPress={()=>setDetails(!details)}/>
    {details && [c.definition,c.rules,c.meaning].map(line=><Text style={s.muted} key={line}>{line}</Text>)}
    {(result || confirm) && <Text style={s.label}>{example?c.example:choices.find(o=>o.value===area)?.label}</Text>}
    <Text style={s.muted}>{c.window} · {period.from} – {period.through}</Text>
    <Text style={s.muted}>{c.scope} · {period.baseline} – {period.followup}</Text>
    {result ? <>
      <FilteredResults data={result} period={period}/>
      <Button label={c.close} tone="secondary" onPress={()=>{setResult(undefined);setExample(false);}}/>
    </>:busy?<Text style={s.text}>{c.busy}</Text>:error?<>
      <Text style={{color:colors.danger}}>{c[error]}</Text>
      <Button label={c.retry} tone="secondary" onPress={()=>{
        if(error==='stale')refresh();
        else{setError('');setConfirm(true);}
      }}/>
    </>:confirm?<>
      <Text style={s.text}>{c.permission}</Text>
      <Button label={c.run} onPress={run}/>
      <Button label={c.cancel} tone="quiet" onPress={()=>setConfirm(false)}/>
    </>:<>
      <Select label={c.area} value={area} options={choices} search translateOptions={false} onChange={setArea}/>
      <Button label={c.confirm} disabled={!area} onPress={()=>setConfirm(true)}/>
      <Button label={c.practice} tone="secondary" onPress={()=>{setExample(true);setResult(practiceReplay(period.through));}}/>
    </>}
  </>;
}

function FilteredResults({data,period}:{data:Result;period:ReplayPeriod}){
  const c=replayCopy(useContext(CopyLanguage));
  const original={crop:'',from:period.from,through:period.through};
  const [filter,update]=useState(original),[expanded,setExpanded]=useState(false);
  if(!data.rows.length)return <Text style={s.text}>{c.empty}</Text>;
  const options=replayFilters(data,period.through,c.all);
  const changed=filter.crop || filter.from!==period.from || filter.through!==period.through;
  return <>
    <Button label={c.focus} tone="secondary" selected={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded && <>
      <Text style={s.muted}>{c.focusHint}</Text>
      {(['crop','from','through'] as const).map(key=>
        <Select key={key} label={c[key]} value={filter[key]} onChange={value=>update(changeFocus(filter,key,value))}
          options={key==='crop'?options.crops:options.months} search={key==='crop'} translateOptions={false}/>)}
      <Button label={c.reset} tone="quiet" onPress={()=>update(original)}/>
    </>}
    {!!changed && <Text style={s.label}>{filter.crop || c.all} · {filter.from} – {filter.through}</Text>}
    <Results key={JSON.stringify(filter)} data={focusReplay(data,filter)}/>
  </>;
}

function Results({data}:{data:Result}){
  const t=useCopy(),c=replayCopy(useContext(CopyLanguage));
  const [index,setIndex]=useState('0');
  if(!data.rows.length)return <Text style={s.text}>{c.filtered}</Text>;
  const options=data.rows.map((row:{month:string;crop:string;sign:keyof typeof signs},i:number)=>({
    value:String(i),label:[row.month,row.crop,t(signs[row.sign])].join(' · '),
  }));
  return <>
    <Text style={s.label}>{c.paired} · {data.paired} / {data.rows.length}</Text>
    {!data.paired && <Text style={s.muted}>{c.noPair}</Text>}
    {comparisonCards(data,c).map(card=><View key={card.title} style={{backgroundColor:colors.sage,borderRadius:14,padding:13,gap:6}}>
      <Text style={s.label}>{card.title}</Text>
      <Text style={s.text}>{card.label}</Text>
      <Text style={s.subhead}>{card.value}</Text>
      {card.percent!==null && <View style={{backgroundColor:colors.white,height:8,borderRadius:5}}>
        <View style={{width:(card.percent+'%') as `${number}%`,backgroundColor:colors.leaf,height:8,borderRadius:5}}/>
      </View>}
      {card.lines.map(line=><Text key={line} style={s.text}>{line}</Text>)}
    </View>)}
    <Select label={c.inspect} value={index} onChange={setIndex} search options={options} translateOptions={false}/>
    {detailCards(data.rows[Number(index)],c).map(card=><View key={card.title} style={{gap:5,paddingVertical:6}}>
      <Text style={s.label}>{card.title}</Text>
      {card.lines.map((line:string,i:number)=><Text key={i} style={s.text}>{line}</Text>)}
    </View>)}
  </>;
}
