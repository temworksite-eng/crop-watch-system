import { Text } from './Typography';
import { useEffect, useRef, useState } from 'react';
import {  } from 'react-native';
import { randomUUID } from 'expo-crypto';
import guides from '../assets/workspace-guide.json';
import { api } from './api';
import type { Profile } from './contracts';
import { readSecret, writeSecret } from './device';
import { Button, Card, Field, Message, Select, Skeleton, errorText, s, useResource } from './ui';

export function WorkspaceGuide({ profile }: { profile:Profile }) {
  const key='cropwatch.guide.'+profile.id+'.'+profile.role;
  const [index,setIndex]=useState<number|null>(null), [loaded,setLoaded]=useState(false);
  const steps=guides[profile.role];
  useEffect(()=>{let live=true;readSecret(key).then(v=>{if(live){setIndex(v==='done'?null:0);setLoaded(true);}}).catch(()=>{if(live)setLoaded(true);});
    return ()=>{live=false;};},[key]);
  function finish(){setIndex(null);void writeSecret(key,'done').catch(()=>{});}
  if(!loaded)return null;
  return <Card title="Workspace guide">{index===null ? <Button tone="quiet" label="Replay workspace guide" onPress={()=>setIndex(0)} /> :
    <><Text style={s.muted}>Step {index+1} of {steps.length}</Text><Text style={s.label}>{steps[index][0]}</Text><Text style={s.text}>{steps[index][1]}</Text>
    <Button tone="secondary" label={index+1===steps.length?'Finish guide':'Next'} onPress={()=>index+1===steps.length?finish():setIndex(index+1)} />
    <Button tone="quiet" label="Skip guide" onPress={finish} /></>}</Card>;
}
type Ticket={id:string;category:string;message:string;resolved_at:string|null;created_at:string};
export function Support({profile,online}:{profile:Profile;online:boolean}) {
  const [open,setOpen]=useState(false),[kind,setKind]=useState('problem'),[body,setBody]=useState(''),[feedback,setFeedback]=useState(''),[busy,setBusy]=useState(false);
  const key=useRef('');
  const list=useResource(signal=>online && open?api<{items:Ticket[]}>(profile.id,'/field-tools/support',{signal}):Promise.resolve(undefined),[profile.id,online,open]);
  async function send(resolve?:string) {
    setBusy(true);setFeedback('');
    try {
      if(resolve) await api(profile.id,'/field-tools/support/'+resolve+'/resolve',{method:'POST',body:{}});
      else { key.current ||= randomUUID();await api(profile.id,'/field-tools/support',{method:'POST',body:{id:key.current,category:kind,message:body}});
        setBody('');key.current='';setFeedback('Message received.'); }
      list.refresh();
    } catch(e){setFeedback(errorText(e));}finally{setBusy(false);}
  }
  return <Card title="Help and feedback"><Button tone="secondary" label={open?'Close help':'Open help'} onPress={()=>setOpen(!open)} />
    {open && <><Text style={s.label}>Where is my saved photo?</Text><Text style={s.text}>Open the draft with the same account on the device that saved the file. Keep the app and its data while uploads are pending.</Text>
    <Text style={s.label}>Who reviews crop photos?</Text><Text style={s.text}>Submit a report for technician review. Automated suggestions are awaiting independent field validation.</Text>
    <Text style={s.muted}>Send the administrator a problem or feedback. Keep passwords and private photos out of your message.</Text>
    <Select label="Message type" value={kind} options={[{value:'problem',label:'Report a problem'},{value:'feedback',label:'Give feedback'}]} onChange={v=>{setKind(v);key.current='';}} disabled={busy} />
    <Field label="Message" multiline editable={!busy} maxLength={1200} value={body} onChangeText={v=>{setBody(v);key.current='';}} />
    {!online && <Message text="Reconnect to send your message." />}
    <Button label="Send message" disabled={!online||busy||body.trim().length<10} onPress={()=>void send()} /><Message text={feedback} />
    {online && list.loading && <Skeleton label="Loading support messages…" />}
    {!!list.error && <><Message error text={list.error}/><Button label="Retry" onPress={list.refresh}/></>}
    {list.data?.items.length===0 && <Text style={s.muted}>No support messages yet.</Text>}
    {list.data?.items.map(x=><Card key={x.id} title={x.resolved_at?'Resolved':'Open'}><Text style={s.muted}>{x.created_at.slice(0,10)} · {x.category}</Text>
      <Text style={s.text}>{x.message}</Text>{!x.resolved_at && profile.role==='administrator' && <Button disabled={busy} label="Mark resolved" onPress={()=>void send(x.id)} />}</Card>)}</>}
  </Card>;
}
