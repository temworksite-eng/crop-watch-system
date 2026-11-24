import { AreaPicker } from './Bulletins';
import { Select } from './ui';
import { useEffect, useRef, useState } from 'react';
import { Alert, Text } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { api } from './api';
import { useCopy } from './copy';
import { Button, Card, Field, Message, errorText, s, useResource } from './ui';

const clock = (minutes:number) => `${String(Math.floor(minutes/60)).padStart(2,'0')}:${String(minutes%60).padStart(2,'0')}`;
const asMinutes = (value:string) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  ? Number(value.slice(0,2))*60+Number(value.slice(3)) : null;

export function QuietHours({ owner }: { owner:string }) {
  const t = useCopy();
  const [start,setStart] = useState('');
  const [end,setEnd] = useState('');
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const result = useResource(() => api<{quiet:{start:number;end:number}|null}>(owner,'/push/quiet-hours'),[owner]);
  const quiet = result.data?.quiet;
  useEffect(() => { setStart(quiet ? clock(quiet.start) : ''); setEnd(quiet ? clock(quiet.end) : ''); },[quiet]);
  const first = asMinutes(start), last = asMinutes(end);
  async function save(clear:boolean) {
    setSaving(true); setError('');
    try {
      await api(owner,'/push/quiet-hours',{ method:'PATCH',body:{ start:clear?null:first,end:clear?null:last } });
      result.refresh();
    } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
  }
  return <Card title="Quiet hours">
    <Text style={s.muted}>{t('During quiet hours, updates still appear in the inbox. Times use Philippine time.')}</Text>
    <Message error text={error || result.error} />
    {result.data && <>
      <Field label="Start time (HH:MM)" maxLength={5} value={start} onChangeText={setStart} placeholder="21:00" />
      <Field label="End time (HH:MM)" maxLength={5} value={end} onChangeText={setEnd} placeholder="06:00" />
      <Button label="Save quiet hours" tone="secondary" disabled={saving || first===null || last===null || first===last} onPress={() => { void save(false); }} />
      {quiet && <Button label="Turn off quiet hours" tone="quiet" disabled={saving} onPress={() => { void save(true); }} />}
    </>}
  </Card>;
}

export function AdvisoryForm({ owner }: { owner:string }) {
  const t = useCopy();
  const [area,setArea] = useState({city:'',village:''});
  const [audience,setAudience] = useState('all'), [priority,setPriority] = useState('normal'), [expires,setExpires] = useState('');
  const [reference,setReference] = useState('');
  const [title,setTitle] = useState('');
  const [message,setMessage] = useState('');
  const [feedback,setFeedback] = useState('');
  const [error,setError] = useState(false);
  const [busy,setBusy] = useState(false);
  const key = useRef('');
  async function send() {
    setBusy(true); setFeedback(''); setError(false);
    key.current ||= randomUUID();
    try {
      await api(owner,'/field-tools/advisories',{ method:'POST',body:{ id:key.current,title,message,area:area.village || area.city,audience,priority,expires,reference,confirmed:true } });
      setTitle(''); setMessage(''); setReference(''); key.current = ''; setFeedback('MAO advisory published.');
    } catch (problem) { setError(true); setFeedback(errorText(problem)); } finally { setBusy(false); }
  }
  return <Card title="MAO advisory">
    <Text style={s.muted}>{t('Publish an official notice for a role and reporting area.')}</Text>
    <Field label="Advisory title" value={title} onChangeText={setTitle} maxLength={100} editable={!busy} />
    <Field label="Advisory message" value={message} onChangeText={setMessage} maxLength={1200} multiline editable={!busy} />
    <AreaPicker value={area} change={setArea} disabled={busy} />
    <Select label="Audience" disabled={busy} value={audience} options={['all','farmer','technician','administrator'].map(value=>({value,label:value}))} onChange={setAudience} />
    <Select label="Priority" disabled={busy} value={priority} options={['normal','important','urgent'].map(value=>({value,label:value}))} onChange={setPriority} />
    <Field label="Official supporting document or image (optional)" placeholder="https://www.da.gov.ph/" maxLength={500} value={reference} onChangeText={setReference} editable={!busy} />
    <Field label="Expires on (optional)" placeholder="YYYY-MM-DD" maxLength={10} value={expires} editable={!busy} onChangeText={setExpires} />
    <Button label="Publish advisory" tone="secondary" disabled={busy || title.trim().length<3 || message.trim().length<10}
      onPress={() => Alert.alert(t('Publish this advisory?'),t('Matching active accounts will receive this notice.'),[
        { text:t('Cancel'),style:'cancel' }, { text:t('Publish advisory'),onPress:() => { void send(); } },
      ])} />
    <Message text={feedback} error={error} />
  </Card>;
}
