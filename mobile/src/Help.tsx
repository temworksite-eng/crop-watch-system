import { useDates, useCopy } from './copy';
import { Text } from './Typography';
import { useRef, useState } from 'react';
import { randomUUID } from 'expo-crypto';
import { api } from './api';
import type { Profile } from './contracts';
import { Button, Card, Field, Message, Select, Skeleton, errorText, s, useResource } from './ui';

type Ticket={id:string;category:string;message:string;resolved_at:string|null;created_at:string};
export function Support({profile,online}:{profile:Profile;online:boolean}) {
  const dateText = useDates();
  const t = useCopy();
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
    {open && <><Text style={s.label}>{t("Where is my saved photo?")}</Text><Text style={s.text}>{t("Open the draft with the same account on the device that saved the file. Keep the app and its data while uploads are pending.")}</Text>
    <Text style={s.label}>{t("Who reviews crop photos?")}</Text><Text style={s.text}>{t("Submit a report for technician review. Automated suggestions are awaiting independent field validation.")}</Text>
    <Text style={s.muted}>{t("Send the administrator a problem or feedback. Keep passwords and private photos out of your message.")}</Text>
    <Select label="Message type" value={kind} options={[{value:'problem',label:'Report a problem'},{value:'feedback',label:'Give feedback'}]} onChange={v=>{setKind(v);key.current='';}} disabled={busy} />
    <Field label="Message" multiline editable={!busy} maxLength={1200} value={body} onChangeText={v=>{setBody(v);key.current='';}} />
    {!online && <Message text="Reconnect to send your message." />}
    <Button label="Send message" disabled={!online||busy||body.trim().length<10} onPress={()=>void send()} /><Message text={feedback} />
    {online && list.loading && <Skeleton label="Loading support messages…" />}
    {!!list.error && <><Message error text={list.error}/><Button label="Retry" onPress={list.refresh}/></>}
    {list.data?.items.length===0 && <Text style={s.muted}>{t("No support messages yet.")}</Text>}
    {list.data?.items.map(x=><Card key={x.id} title={x.resolved_at?'Resolved':'Open'}><Text style={s.muted}>{dateText(x.created_at)} · {t(x.category === 'problem' ? 'Report a problem' : 'Give feedback')}</Text>
      <Text style={s.text}>{x.message}</Text>{!x.resolved_at && profile.role==='administrator' && <Button disabled={busy} label="Mark resolved" onPress={()=>void send(x.id)} />}</Card>)}</>}
  </Card>;
}
