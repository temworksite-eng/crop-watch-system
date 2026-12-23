import { RefreshSource } from './Refresh';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { checkinCopy, checkinModel, checkinRequest } from '../../public/assets/fieldlens-visit-checkin.js';
import type { Visit } from './FieldVisits';
import type { Profile } from './contracts';
import { api, ApiError } from './api';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

type Props={profile:Profile;visit:Visit;path:string;busy:boolean;lock:(value:boolean)=>void};
type Intent=NonNullable<ReturnType<typeof checkinRequest>>;
type State={notice?:string;snapshot?:unknown;hidden?:boolean};

export function VisitCheckin({profile,visit,path,busy,lock}:Props) {
  const lang=useContext(CopyLanguage),c=checkinCopy(lang),t=useCopy();
  const [{snapshot,notice,hidden},set]=useState<State>({notice:'loading'});
  const [picked,pick]=useState<string|null>(null);
  const request=useRef<AbortController|null>(null);
  const saving=useRef(false);
  const mounted=useRef(false);
  const {id,role}=profile;
  const load=useCallback(async (body?:Intent)=>{
    if (!mounted.current || saving.current) return;
    request.current?.abort();
    request.current=new AbortController();
    const {signal}=request.current;
    saving.current=!!body;
    if (body) lock(true);
    pick(null);set({notice:body?'saving':'loading'});
    try {
      const data=await api(id,path+'/checkin',{signal,...(body?{method:'PUT',body}:{})});
      if (signal.aborted) return;
      // Validate the full response before making a new action available.
      const next=checkinModel(data,visit,role,checkinCopy('en'));
      set(next?{snapshot:data}:{notice:'stale'});
    } catch (error) {
      if (signal.aborted) return;
      const status=error instanceof ApiError?error.status:0;
      if ([401,403,404].includes(status)) set({hidden:true});
      else set({notice:status===409?'conflict':body?'uncertain':'error'});
    } finally {
      if (body && !signal.aborted) {saving.current=false;lock(false);}
    }
  },[id,role,path,visit,lock]);
  useEffect(()=>{
    mounted.current=true;
    void load();
    const sub=AppState.addEventListener('change',state=>{if (state==='active') void load();});
    return ()=>{mounted.current=false;sub.remove();request.current?.abort();};
  },[load]);
  const model=snapshot?checkinModel(snapshot,visit,role,c):null;
  const delay=model?.refreshIn;
  useEffect(()=>{
    if (!delay) return;
    const timer=setTimeout(()=>void load(),delay);
    return ()=>clearTimeout(timer);
  },[delay,load]);
  if (hidden) return null;
  function act(action:'share'|'clear') {
    const body=checkinRequest(model,action==='share'?picked:action);
    if (busy || !body) return;
    if (action!=='clear') return void load(body);
    Alert.alert(c.clear,c.clearHelp,[
      {text:t('Go back'),style:'cancel'}, {text:c.clear,onPress:()=>void load(body)},
    ]);
  }
  return <View style={{gap:9,padding:14,backgroundColor:colors.sage,borderRadius:12}}>
    <Text style={s.subhead}>{c.title}</Text>
    <Text style={s.muted}>{c.help}</Text>
    {notice && <Text accessibilityLiveRegion="polite" style={s.text}>{c[notice]}</Text>}
    {model && <>
      {model.lines.map((line:string,index:number)=>
        <Text key={index} accessibilityLiveRegion="polite" style={s.label}>{line}</Text>)}
      {model.reschedule && <Text style={s.muted}>{c.reschedule}</Text>}
      {model.choices.length>0 && <>
        <Text style={s.label}>{c.choose}</Text>
        <View style={s.row}>{model.choices.map((key:string)=>
          <View key={key} style={{flexGrow:1,flexBasis:'45%'}}>
            <Button label={c[key]} selected={picked===key} tone={picked===key?'primary':'secondary'}
              disabled={busy} onPress={()=>pick(picked===key?null:key)}/>
          </View>)}</View>
        <Button label={c.share} disabled={busy || !picked} onPress={()=>act('share')}/>
      </>}
      {model.clear && <Button label={c.clear} tone="secondary" disabled={busy || !!picked} onPress={()=>act('clear')}/>}
    </>}
    {notice!=='loading' && notice!=='saving' && notice!=='stale' &&
      <RefreshSource reload={()=>load()} disabled={busy} />}
  </View>;
}
