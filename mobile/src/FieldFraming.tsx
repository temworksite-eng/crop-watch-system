import { useContext, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { requestCameraPermissionsAsync } from 'expo-image-picker';
import { SvgXml } from 'react-native-svg';
import { enrollment, framingCards, framingCopy, framingRoot, instruction, photoUrl, ratings,
  seconds, sequence, shot, submission } from '../../public/assets/fieldlens-framing.js';
import { api } from './api';
import { CopyLanguage, useDates } from './copy';
import { marker } from './fieldlens-camera';
import { GuidedCamera } from './GuidedCamera';
import { Text } from './Typography';
import { Button, Card, colors, s, Select } from './ui';

type Entry = {state:'hidden'|'ready'|'capture'|'waiting'|'review'|'expired'|'done'|'inactive';
  trial?:string; guidedFirst?:boolean; aligned?:boolean; expires?:string; images?:string[]};
type Center = {items?:{id:string;ref:string;expires:string}[];pending?:boolean};
type CenterProps = {owner:string;open:(id:string)=>void};
type Copy = ReturnType<typeof framingCopy>;

// No offline persistence. Never hand these images to the report attachment queue.
function useFraming<T extends Entry | Center>(owner:string,path:string) {
  const [data,setData]=useState<T>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(true);
  const pending=useRef<AbortController | null>(null);
  async function request(body?:unknown) {
    if(pending.current) return;
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setError('');
    try {
      const value=await api<T>(owner,path,{body,signal:controller.signal,method:body instanceof FormData?'POST':body?'PUT':'GET'});
      if(!controller.signal.aborted) setData(value);
    } catch(e) {
      if(controller.signal.aborted) return;
      const status=(e as {status?:number}).status;
      if(status && [401,403,404,409].includes(status)) setData(undefined);
      setError(status===422 && body instanceof FormData?'distinct':'error');
    } finally {
      if(pending.current===controller){pending.current=null;setBusy(false);}
    }
  }
  useEffect(()=>{
    setData(undefined);
    void request();
    return ()=>{pending.current?.abort();pending.current=null;};
  },[owner,path]);
  useEffect(()=>{
    if(!data || !('state' in data) || data.state!=='review' || !data.expires) return;
    const timer=setTimeout(()=>{setData(undefined);setError('error');},Math.max(0,Date.parse(data.expires)-Date.now()));
    return ()=>clearTimeout(timer);
  },[data]);
  return {data,busy,error,request};
}

function Photo({photo,label,large=false}:{photo:string;label:string;large?:boolean}){
  return <View style={large?{width:'100%',gap:5}:{flex:1,minWidth:0,gap:5}}>
    <Text style={s.label}>{label}</Text>
    <Image accessibilityLabel={label} source={{uri:photoUrl(photo)}} cachePolicy="none" contentFit="contain"
      style={{width:'100%',aspectRatio:1,borderRadius:10,backgroundColor:colors.dark}}/>
  </View>;
}

function Marker({c}:{c:Copy}){
  const [visible,show]=useState(false);
  return <>
    <Button label={c.marker} selected={visible} tone="secondary" onPress={()=>show(!visible)}/>
    {visible && <View style={{alignItems:'center',gap:6}}>
      <SvgXml xml={marker} width={178} height={178}/>
      <Text style={s.muted}>{c.print}</Text>
    </View>}
  </>;
}

type Actions = {data:Entry;c:Copy;busy:boolean;request:(body?:unknown)=>Promise<void>};
type Shots = Record<string,{photo:string;ms:number}>;
export type FramingMemory = {current?:{trial:string;shots:Shots}};
function Capture({data,c,busy,request,memory}:Actions & {memory:FramingMemory}){
  const [shots,setShots]=useState<Shots>(()=>memory.current && memory.current.trial===data.trial ? memory.current.shots : {});
  function remember(next:Shots) {
    if(data.trial) memory.current={trial:data.trial,shots:next};
    setShots(next);
  }
  const [camera,setCamera]=useState(false),[opening,setOpening]=useState(false),[failed,setFailed]=useState(false);
  const order=sequence(data.guidedFirst);
  const index=order.findIndex(key=>!shots[key]), mode=order[index];
  async function take(){
    setOpening(true);
    setFailed(false);
    try{
      if((await requestCameraPermissionsAsync()).granted) setCamera(true);
      else setFailed(true);
    }catch{setFailed(true);}
    finally{setOpening(false);}
  }
  return <>
    <Text style={s.text}>{c.setup}</Text>
    <Marker c={c}/>
    <Text style={s.muted}>{c.local}</Text>
    {shots.reference && <View style={{flexDirection:'row',gap:7}}>
      {order.filter(key=>shots[key]).map(key=><Photo key={key} photo={shots[key].photo}
        label={c[key]+(key==='reference'?'':' · '+seconds(shots[key].ms))}/>)}
    </View>}
    {failed && <Text style={{color:colors.danger}}>{c.camera}</Text>}
    {mode ? <>
      <Text style={s.label}>{index+1} / 3 · {c[mode]}</Text>
      <Text style={s.text}>{instruction(c,mode)}</Text>
      <Button label={c.take} disabled={opening || busy} onPress={take}/>
      {camera && <GuidedCamera framing={{title:c[mode],hint:instruction(c,mode),guided:mode==='guided'}}
        close={()=>setCamera(false)} fail={()=>{setCamera(false);setFailed(true);}}
        save={(photo,ms)=>{setCamera(false);remember({...shots,[mode]:shot(photo,ms)});}}/>}
    </>:<Button label={c.submit} disabled={busy} onPress={()=>request(submission(data.trial,shots))}/>}
    {shots.reference && <Button label={c.again} tone="secondary" disabled={opening || busy} onPress={()=>remember({})}/>}
  </>;
}

function Review({data,c,busy,request}:Actions){
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const [large,setLarge]=useState(false);
  const date=useDates();
  const images=data.images;
  if(!images) return null;
  return <>
    <Text style={s.text}>{c.review}</Text>
    <Text style={s.muted}>{c.expires} · {date(data.expires,'both')}</Text>
    <Button label={large?c.side:c.large} tone="secondary" onPress={()=>setLarge(!large)}/>
    {['a','b'].map((key,index)=>{
      const label=c.pair+' '+key.toUpperCase();
      return <View key={key} style={{gap:7}}>
        {/* Recreate only the photo layout when switching modes. Android can
            retain the previous full width and push the second photo off-screen. */}
        <View key={large?'stacked':'paired'} style={{flexDirection:large?'column':'row',gap:8}}>
          <Photo photo={images[0]} label={c.reference} large={large}/>
          <Photo photo={images[index+1]} label={label} large={large}/>
        </View>
        <Select label={label} value={answers[key]} disabled={busy} onChange={value=>setAnswers({...answers,[key]:value})}
          translateOptions={false} options={ratings.map(value=>({value,label:c[value]}))}/>
      </View>;
    })}
    <Button label={c.save} disabled={busy||!answers.a||!answers.b}
      onPress={()=>request({action:'rate',trial:data.trial,a:answers.a,b:answers.b})}/>
  </>;
}

export function FramingCase({owner,id,memory}:{owner:string;id:string;memory:FramingMemory}){
  const c=framingCopy(useContext(CopyLanguage)),date=useDates();
  const {data,busy,error,request}=useFraming<Entry>(owner,'/incidents/'+id+'/framing');
  const [confirm,setConfirm]=useState(false),[expanded,setExpanded]=useState(false);
  const state=data?.state;
  useEffect(()=>{
    if(data && (state!=='capture' || data.trial!==memory.current?.trial)) memory.current=undefined;
  },[data,state,memory]);
  if(!error && (!state || state==='hidden')) return null;
  return <Card title={c.title} literal>
    {!!error && <Text style={{color:colors.danger}}>{c[error]}</Text>}
    {state==='ready' && <>
      <Button label={c.about} tone="secondary" selected={expanded} onPress={()=>setExpanded(!expanded)}/>
      {expanded && <>
        <Text style={s.text}>{c.invite}</Text><Text style={s.text}>{c.privacy}</Text>
        <Text style={s.text}>{c.setup}</Text><Marker c={c}/>
        <Button label={c.join} disabled={busy} onPress={()=>request(enrollment)}/>
      </>}
    </>}
    {data?.state==='capture' && <Capture key={data.trial} {...{data,c,busy,request,memory}}/>}
    {data?.state==='review' && <Review key={data.trial} {...{data,c,busy,request}}/>}
    {state && ['waiting','inactive','expired','done'].includes(state) && <Text style={s.text}>{c[state]}</Text>}
    {data?.state==='waiting' && <>
      <Text style={s.muted}>{data.aligned?c.fit:c.miss}</Text>
      <Text style={s.muted}>{c.expires} · {date(data.expires,'both')}</Text>
    </>}
    {data?.trial && state!=='review' && (confirm ? <>
      <Text style={s.text}>{c.sure}</Text>
      <Button label={c.cancel} disabled={busy} tone="quiet" onPress={()=>setConfirm(false)}/>
      <Button label={c.erase} disabled={busy} tone="danger" onPress={()=>{
        setConfirm(false);setExpanded(false);void request({action:'withdraw',trial:data.trial});
      }}/>
    </>:<Button label={c.withdraw} disabled={busy} tone="quiet" onPress={()=>setConfirm(true)}/>)}
    {(!!error || state==='waiting' || state==='review') &&
      <Button label={c.refresh} disabled={busy} tone="quiet" onPress={()=>request()}/>}
  </Card>;
}

export function FramingCenter(props:CenterProps){
  const c=framingCopy(useContext(CopyLanguage)),[expanded,setExpanded]=useState(false);
  return <View style={{ gap: 7 }}>
    <Button label={c.title} tone="secondary" expanded={expanded} onPress={()=>setExpanded(!expanded)}/>
    {expanded && <Details {...props}/>}
  </View>;
}

function Details({owner,open}:CenterProps){
  const c=framingCopy(useContext(CopyLanguage)),date=useDates();
  const {data,busy,error,request}=useFraming<Center>(owner,framingRoot);
  return <>
    {!!error && <Text style={{color:colors.danger}}>{c.error}</Text>}
    {!error && data && (data.items ? <>
      <Text style={s.label}>{c.queue}</Text>
      {!data.items.length && <Text style={s.text}>{c.empty}</Text>}
      {data.items.map(item=><Button key={item.id} label={item.ref+' · '+c.expires+' '+date(item.expires,'both')}
        tone="secondary" onPress={()=>open(item.id)}/>)}
    </>:framingCards(data,c).map((card,i)=><View key={i} style={{gap:6,backgroundColor:colors.sage,padding:12,borderRadius:12}}>
      <Text style={s.label}>{card.title}</Text>
      {card.lines.map((line:string,j:number)=><Text key={j} style={s.text}>{line}</Text>)}
    </View>))}
    <Button label={c.refresh} disabled={busy} tone="quiet" onPress={()=>request()}/>
  </>;
}
