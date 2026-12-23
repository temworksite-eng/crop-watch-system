import { RefreshSource } from './Refresh';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { timeCopy, timeModel, timeRequest } from '../../public/assets/fieldlens-visit-time.js';
import type { Visit } from './FieldVisits';
import type { Profile } from './contracts';
import { api, ApiError } from './api';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

type Props={profile:Profile;visit:Visit;path:string;busy:boolean;lock:(value:boolean)=>void};
type Intent=NonNullable<ReturnType<typeof timeRequest>>;
type State={notice?:string;snapshot?:unknown;hidden?:boolean};

export function VisitTime({profile,visit,path,busy,lock}:Props) {
  const lang=useContext(CopyLanguage),c=timeCopy(lang),t=useCopy();
  const [{snapshot,notice,hidden},set]=useState<State>({notice:'loading'});
  const [picked,pick]=useState<number|null>(null);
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
      const data=await api(id,path+'/time',{signal,...(body?{method:'PUT',body}:{})});
      if (signal.aborted) return;
      // Validate the full response before making a new action available.
      const next=timeModel(data,visit,role,timeCopy('en'));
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
  const model=snapshot?timeModel(snapshot,visit,role,c):null;
  const delay=model?.refreshIn;
  useEffect(()=>{
    if (!delay) return;
    const timer=setTimeout(()=>void load(),delay);
    return ()=>clearTimeout(timer);
  },[delay,load]);
  if (hidden) return null;
  function act(action:'offer'|'agree'|'clear') {
    const body=timeRequest(model,action,picked);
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
      <Text accessibilityLiveRegion="polite" style={s.label}>{model.summary}</Text>
      {!!model.hint && <Text style={s.muted}>{model.hint}</Text>}
      {model.accept && <Button label={c.agree} disabled={busy || picked!==null} onPress={()=>act('agree')}/>}
      {model.choices.length>0 && <>
        <Text style={s.label}>{model.offered?c.other:c.choose}</Text>
        <View style={s.row}>{model.choices.map(({hour,label}:{hour:number;label:string})=>
          <View key={hour} style={{flexGrow:1,flexBasis:'45%'}}>
            <Button label={label} selected={picked===hour} tone={picked===hour?'primary':'secondary'}
              disabled={busy} onPress={()=>pick(picked===hour?null:hour)}/>
          </View>)}</View>
        <Button label={c.offer} disabled={busy || picked===null} onPress={()=>act('offer')}/>
      </>}
      {model.clear && <Button label={c.clear} tone="secondary" disabled={busy} onPress={()=>act('clear')}/>}
    </>}
    {notice!=='loading' && notice!=='saving' && notice!=='stale' &&
      <RefreshSource reload={()=>load()} disabled={busy} />}
  </View>;
}
