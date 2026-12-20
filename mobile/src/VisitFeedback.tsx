import { useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { feedbackController, feedbackCopy, feedbackModel } from '../../public/assets/fieldlens-visit-feedback.js';
import type { Visit } from './FieldVisits';
import type { Profile } from './contracts';
import { api } from './api';
import { CopyLanguage, useCopy, useDates } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

type Props={profile:Profile;visit:Visit;path:string;busy:boolean;lock:(value:boolean)=>void};
type State={model?:ReturnType<typeof feedbackModel>;picked?:string|null;notice?:string|null};

export function VisitFeedback({profile,visit,path,busy,lock}:Props) {
  const c=feedbackCopy(useContext(CopyLanguage)),t=useCopy(),date=useDates();
  const [{model:m,picked,notice},set]=useState<State>({notice:'loading'});
  const ref=useRef<ReturnType<typeof feedbackController>|null>(null);
  const {id,role}=profile;
  useEffect(()=>{
    const controller=feedbackController(visit,role,(signal:AbortSignal,body?:object)=>
      api(id,path+'/feedback',{signal,...(body?{method:'PUT',body}:{})}),set,lock);
    ref.current=controller;
    void controller.refresh();
    const sub=AppState.addEventListener('change',state=>{if(state==='active')void controller.refresh();});
    return ()=>{sub.remove();controller.dispose();ref.current=null;};
  },[id,role,path,visit,lock]);
  if (notice==='hidden') return null;
  function act(action:'send'|'acknowledge'|'withdraw') {
    if (busy) return;
    const send=ref.current?.prepare(action);
    if (!send) return;
    const message=action==='send' && picked?c[picked]+' · '+c.confirm:action==='acknowledge'?c.meaning:c.confirm;
    Alert.alert(c[action],message,[
      {text:t('Go back'),style:'cancel'}, {text:c[action],onPress:()=>void send()},
    ]);
  }
  return <View style={{gap:9,padding:14,backgroundColor:colors.sage,borderRadius:12}}>
    <Text style={s.subhead}>{c.title}</Text>
    <Text style={s.muted}>{c.help}</Text>
    {notice && <Text accessibilityLiveRegion="polite" style={s.text}>{c[notice]}</Text>}
    {m && <>
      <Text accessibilityLiveRegion="polite" style={s.label}>{m.active?c.farmer+' · '+c[m.response]:c.empty}</Text>
      {m.active && <Text style={s.muted}>{date(m.submitted,'time')}</Text>}
      {m.requested && <>
        <Text style={s.label}>{m.acknowledged?c.seen+' · '+date(m.acknowledged,'time'):c.pending}</Text>
        <Text style={s.muted}>{c.meaning}</Text>
      </>}
      {m.choices.length>0 && <>
        <Text style={s.label}>{m.active?c.change:c.choose}</Text>
        {m.choices.map((key:string)=>
          <Button key={key} label={c[key==='follow_up'?'request':key]} selected={picked===key}
            tone={picked===key?'primary':'secondary'} disabled={busy} onPress={()=>ref.current?.choose(key)}/>)}
        <Button label={c.send} disabled={busy || !picked} onPress={()=>act('send')}/>
      </>}
      {m.withdraw && <Button label={c.withdraw} tone="secondary" disabled={busy || !!picked} onPress={()=>act('withdraw')}/>}
      {m.acknowledge && <Button label={c.acknowledge} disabled={busy} onPress={()=>act('acknowledge')}/>}
    </>}
    {notice!=='loading' && notice!=='saving' && notice!=='stale' &&
      <Button label={c.refresh} tone="quiet" disabled={busy} onPress={()=>void ref.current?.refresh()}/>}
  </View>;
}
