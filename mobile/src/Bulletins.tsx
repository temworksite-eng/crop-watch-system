import { useEffect, useState } from 'react';
import { Alert, Linking, Text } from 'react-native';
import geo from '../assets/caraga.json';
import { api } from './api';
import { Badge, Button, Card, Field, Message, Select, Skeleton, dateText, errorText, s, useResource } from './ui';

type Area = {city:string; village:string};
type Bulletin = {id:string;title:string;message:string;area_code:string|null;audience:string;priority:string;created_at:string;expires_on:string|null;archived_at:string|null;revision:number;reference_url:string|null};
const cities = [{label:'All Caraga',value:''},...geo.municipalities.map(x=>({value:x.code,label:x.name}))];
const names = new Map([...geo.municipalities,...geo.barangays].map(x=>[x.code,x.name]));
export function AreaPicker({ value, change, disabled }: {value:Area;change:(a:Area)=>void;disabled?:boolean}) {
  return <><Select search label="Municipality or city" value={value.city} options={cities} disabled={disabled}
    onChange={city=>change({city,village:''})} />
    {value.city !== '' && <Select search label="Barangay" disabled={disabled} value={value.village}
      options={[{value:'',label:'All barangays'},...geo.barangays.filter(x=>x.municipalityCode===value.city).map(x=>({value:x.code,label:x.name}))]}
      onChange={village=>change({...value,village})} />}</>;
}
function EditNotice({item,owner,saved}:{item:Bulletin;owner:string;saved:()=>void}) {
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [title,setTitle]=useState(item.title),[message,setMessage]=useState(item.message),[priority,setPriority]=useState(item.priority);
  const [expires,setExpires]=useState(item.expires_on || ''),[reference,setReference]=useState(item.reference_url || '');
  async function save() {
    setBusy(true);setError('');
    try{await api(owner,'/field-tools/advisories/'+item.id,{method:'PATCH',body:{id:item.id,revision:item.revision,confirmed:true,title,message,priority,expires,reference}});setOpen(false);saved();}
    catch(e){setError(errorText(e));}finally{setBusy(false);}
  }
  if(!open) return <Button tone="quiet" label="Edit advisory" onPress={()=>setOpen(true)}/>;
  return <><Field label="Advisory title" value={title} onChangeText={setTitle} maxLength={100}/>
    <Field multiline label="Advisory message" value={message} onChangeText={setMessage} maxLength={1200}/>
    <Select label="Priority" value={priority} options={['normal','important','urgent'].map(value=>({value,label:value}))} onChange={setPriority}/>
    <Field label="Expires on (optional)" value={expires} onChangeText={setExpires} maxLength={10}/>
    <Field label="Official reference" value={reference} onChangeText={setReference} maxLength={500}/>
    <Button label="Save changes" disabled={busy} onPress={()=>void save()}/><Button tone="quiet" label="Cancel" disabled={busy} onPress={()=>setOpen(false)}/>
    <Message error text={error}/></>;
}
export function BulletinBoard({owner,admin}:{owner:string;admin:boolean}) {
  const data=useResource(signal=>api<{city:string|null;village:string|null;items:Bulletin[]}>(owner,'/field-tools/advisories',{signal}),[owner]);
  const [area,setArea]=useState<Area>({city:'',village:''});
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{ if(data.data) setArea({city:data.data.city || '',village:data.data.village || ''}); },[data.data]);
  async function mutate(id?:string) {
    setBusy(true);setMessage('');
    try {
      if(id) await api(owner,'/field-tools/advisories/'+id+'/archive',{method:'POST',body:{confirmed:true}});
      else await api(owner,'/field-tools/advisories/area',{method:'PUT',body:{city:area.city || null,village:area.village || null}});
      setMessage(id?'Advisory archived.':'Advisory area saved.'); data.refresh();
    } catch(e){ setMessage(errorText(e)); } finally { setBusy(false); }
  }
  return <Card title="Agricultural advisories">
    {data.loading && <Skeleton label="Loading advisories…" />}
    {data.error && <><Message text={data.error} error /><Button label="Retry" onPress={data.refresh} /></>}
    {data.data && <><Text style={s.muted}>Choose an area to receive local notices alongside regional announcements.</Text>
      <AreaPicker value={area} change={setArea} disabled={busy} /><Button tone="secondary" disabled={busy} label="Save area" onPress={()=>void mutate()} />
      {!!message && <Message text={message} />}
      {!data.data.items.length && <Text style={s.muted}>No official notices for your area and role.</Text>}
      {data.data.items.map(x=><Card key={x.id} title={x.title}><Badge>{x.archived_at?'Archived':x.priority} · {names.get(x.area_code || '') || 'Caraga'}</Badge>
        <Text style={s.muted}>{dateText(x.created_at)} · {x.audience}{x.expires_on ? ' · Expires '+x.expires_on : ''}</Text><Text style={s.text}>{x.message}</Text>
        {!!x.reference_url && <Button label="Official reference" tone="quiet" onPress={()=>void Linking.openURL(x.reference_url!).catch(()=>setMessage('Could not open official reference.'))}/>}
        {admin && !x.archived_at && <EditNotice key={x.revision} item={x} owner={owner} saved={data.refresh}/>}
        {admin && !x.archived_at && <Button disabled={busy} tone="quiet" label="Archive advisory" onPress={()=>Alert.alert('Archive advisory?',x.title,
          [{text:'Cancel',style:'cancel'},{text:'Archive',onPress:()=>void mutate(x.id)}])} />}</Card>)}</>}
  </Card>;
}
