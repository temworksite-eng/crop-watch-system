import { useDates, useCopy } from './copy';
import { Text } from './Typography';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { getDocumentAsync } from 'expo-document-picker';
import geo from '../assets/caraga.json';
import { api } from './api';
import { Icon } from './Icons';
import { FieldAdvisories, type Brief } from './FieldAdvisories';
import { FieldContext } from './FieldContext';
import { FieldCheck, FieldOutcomes, type FieldCheckData, type Outcome } from './FieldFollowups';
import { reportDefaults } from '../../public/assets/fieldlens-followups.js';
import type { Fields, Profile } from './contracts';
import { Button, Card, Field, Message, Select, Skeleton, errorText, s, useResource } from './ui';

type Role = Profile['role'];
type Area = {city:string; village:string};
type Permission = {profile_id:string;scope:string;can_review:boolean};
type Bulletin = {
  id:string; title:string; message:string; area_code:string|null; category:string; crop:string; priority:string;
  published_at?:string; publish_on?:string; expires_on:string|null; authority?:string; revision:number;
  reference_url?:string; attachment_url?:string; attachment_name?:string; state:string; is_archived:boolean;
  editable:boolean; reviewable:boolean; archivable:boolean; bookmarked:boolean;
};
type Technician = {value:string;label:string};
type Seed={id:string;title:string;crop:string;reference:string;message:string;expires:string};
type Board = {knowledge?:Seed[];staff?:Technician[];city:string|null;village:string|null;categories:string[];permissions:Permission[];items:Bulletin[];
  fieldlens?:Brief[]|null;followups?:Outcome[]|null};
const endpoint = '/field-tools/advisories';
const cities = [{label:'All Caraga',value:''},...geo.municipalities.map(x=>({value:x.code,label:x.name}))];
const areas = [...geo.provinces,...geo.municipalities,...geo.barangays].map(x=>({value:x.code,
  label:x.name + ('municipalityCode' in x ? ' · ' + geo.municipalities.find(city=>city.code===x.municipalityCode)?.name : '')}));
const names = new Map(areas.map(x=>[x.value,x.label]));
const choices = (labels:string[]) => labels.map(label=>({label,value:label}));
const crops = choices(['All crops','Rice','Corn','Coconut','Banana','Cacao','Vegetables','Root crops','Other crops']);
const priorities = [
  {value:'normal',label:'Informational',icon:'book',background:'#e0eedf',color:'#164828'},
  {value:'important',label:'Important',icon:'check',background:'#f3e8bc',color:'#60450d'},
  {value:'warning',label:'Warning',icon:'clock',background:'#fae4ca',color:'#773c15'},
  {value:'urgent',label:'Urgent',icon:'bell',background:'#f9dedb',color:'#842b25'},
] as const;

function AreaPicker({ value, change }: {value:Area;change:(area:Area)=>void}) {
  return <>
    <Select search label="Municipality or city" value={value.city} options={cities} onChange={city=>change({city,village:''})} />
    {!!value.city && <Select search label="Barangay" value={value.village}
      options={[{value:'',label:'All barangays'},...geo.barangays.filter(x=>x.municipalityCode===value.city).map(x=>({value:x.code,label:x.name}))]}
      onChange={village=>change({...value,village})} />}
  </>;
}

function Metadata({ item }: {item:Bulletin}) {
  const t = useCopy();
  const dateText = useDates();
  const priority = priorities.find(p=>p.value===item.priority) || priorities[0];
  const status = item.is_archived ? 'Archived' : ({
    draft:'Draft',review:'Awaiting agricultural review',scheduled:'Scheduled',published:'Published',
  } as Record<string,string>)[item.state] || 'Published';
  return <>
    <View style={[s.pill,s.row,{backgroundColor:priority.background,gap:5}]}>
      <Icon name={priority.icon} size={16} color={priority.color} /><Text style={[s.pillText,{color:priority.color}]}>{t(priority.label)}</Text>
    </View>
    <Text style={s.muted}>{[item.crop && t(item.crop),item.category && t(item.category),names.get(item.area_code || '') || 'Caraga',t(status)].filter(Boolean).join(' · ')}</Text>
    <Text style={s.muted}>{[item.authority,item.published_at && dateText(item.published_at),
      item.expires_on && t('Expires {date}', { date:dateText(item.expires_on) })].filter(Boolean).join(' · ')}</Text>
  </>;
}

function DraftEditor({ owner, categories, item, saved, close, local, seeds }: {
  seeds?:Seed[];
  owner:string; categories:string[]; item?:Bulletin; saved:(id:string)=>void; close:()=>void; local?:boolean;
}) {
  const t=useCopy();
  const [id] = useState(item?.id || randomUUID);
  const [fields,setFields] = useState({
    title:item?.title || '', message:item?.message || '', crop:item?.crop || 'All crops',
    category:item?.category || categories[0] || '', priority:item?.priority || 'normal', area:item?.area_code || '',
    publish:item?.publish_on || '', expires:item?.expires_on || '', reference:item?.reference_url || '', attachment:item?.attachment_url || '',
  });
  const [busy,setBusy] = useState(false), [problem,setProblem] = useState('');
  const set = (key:keyof typeof fields) => (value:string) => setFields(current=>({...current,[key]:value}));
  async function save() {
    setBusy(true);setProblem('');
    try {
      await api(owner,endpoint+(item?'/'+item.id:''),{method:item?'PATCH':'POST',body:{...fields,id,revision:item?.revision}});
      saved(id);
    } catch (error) {setProblem(errorText(error));} finally {setBusy(false);}
  }
  return <Card title={item?'Edit advisory':'Create advisory'}>
    {!!seeds?.length && !item && <Select label="Reviewed staff draft" value="" disabled={busy} translateOptions={false}
      options={[{label:'—',value:''},...seeds.map(seed=>({label:seed.title,value:seed.id}))]} onChange={value=>{
        const seed=seeds.find(row=>row.id===value);
        if (!seed) return;
        const {title,message,crop,reference,expires}=seed;
        const apply=()=>setFields(old=>({...old,title,message,crop,reference,expires}));
        if (fields.title || fields.message) Alert.alert(t('Reviewed staff draft'),t('Replace the current draft text?'),
          [{text:t('Cancel'),style:'cancel'},{text:t('Continue'),onPress:apply}]);
        else apply();
      }} />}
    <Field label="Title" maxLength={100} value={fields.title} onChangeText={set('title')} editable={!busy} />
    <Field label="Announcement" maxLength={1200} multiline value={fields.message} onChangeText={set('message')} editable={!busy} />
    <Select label="Category" value={fields.category} options={choices(categories)} disabled={busy} onChange={set('category')} />
    <Select label="Crop" value={fields.crop} options={crops} disabled={busy || local} onChange={set('crop')} />
    <Select label="Priority" value={fields.priority} options={[...priorities]} disabled={busy} onChange={set('priority')} />
    <Select search label="Target area" value={fields.area} options={[{value:'',label:'Caraga'},...areas]} disabled={busy || local} onChange={set('area')} />
    <Field label="Publication date (YYYY-MM-DD)" value={fields.publish} onChangeText={set('publish')} editable={!busy} maxLength={10} />
    <Field label="Expiration date (YYYY-MM-DD)" value={fields.expires} onChangeText={set('expires')} editable={!busy} maxLength={10} />
    <Field label="Official reference" value={fields.reference} onChangeText={set('reference')} editable={!busy} autoCapitalize="none" maxLength={500} />
    <Field label="Official supporting image or document link" value={fields.attachment} onChangeText={set('attachment')} editable={!busy} autoCapitalize="none" maxLength={500} />
    <Message error text={problem} />
    <Button label="Save draft" disabled={busy || fields.title.trim().length<3 || fields.message.trim().length<10} onPress={()=>void save()} />
    <Button label="Cancel" tone="quiet" disabled={busy} onPress={close} />
  </Card>;
}

function Oversight({ owner, permissions, staff, refresh }: {owner:string;permissions:Permission[];staff:Technician[];refresh:()=>void}) {
  const t = useCopy();
  const technicians = new Map(staff.map(person=>[person.value,person.label]));
  for (const grant of permissions) {
    if (!technicians.has(grant.profile_id)) technicians.set(grant.profile_id,t('Inactive technician · {id}', { id: grant.profile_id.slice(0,8) }));
  }
  const [open,setOpen] = useState(false), [profile,setProfile] = useState(''), [scope,setScope] = useState('region');
  const [access,setAccess] = useState('author'), [category,setCategory] = useState(''), [enabled,setEnabled] = useState('true');
  const [busy,setBusy] = useState(false), [feedback,setFeedback] = useState(''), [failed,setFailed] = useState(false);
  async function save(kind:string,body:object) {
    setBusy(true);setFeedback('');setFailed(false);
    try {await api(owner,endpoint+'/'+kind,{method:'POST',body});setFeedback('Changes saved.');refresh();}
    catch(error){setFailed(true);setFeedback(errorText(error));} finally{setBusy(false);}
  }
  return <Card title="Advisory oversight">
    <Button label={open?'Close publishing settings':'Publishing permissions and categories'} tone="secondary" onPress={()=>setOpen(!open)} />
    {open && <>
      <Select search label="Technician" value={profile} options={[{value:'',label:'Choose a technician'},...Array.from(technicians,([value,label])=>({value,label}))]} onChange={setProfile} />
      <Select search label="Authorized area" value={scope} options={[{value:'region',label:'Caraga'},...areas]} onChange={setScope} />
      <Select label="Permission" value={access} options={[{value:'author',label:'Draft and submit'},{value:'review',label:'Draft and review'},{value:'revoke',label:'Revoke'}]} onChange={setAccess} />
      <Button label="Save permission" disabled={busy || profile.length!==36} onPress={()=>void save('permissions',{profile,scope,enabled:access!=='revoke',review:access==='review'})} />
      {permissions.map(p=><Text key={p.profile_id+p.scope} style={s.muted}>{technicians.get(p.profile_id)} · {names.get(p.scope) || 'Caraga'} · {t(p.can_review?'Reviewer':'Author')}</Text>)}
      <Field label="Category name" value={category} onChangeText={setCategory} maxLength={60} />
      <Select label="Category availability" value={enabled} options={[{label:'Enabled',value:'true'},{label:'Disabled',value:'false'}]} onChange={setEnabled} />
      <Button label="Save category" disabled={busy || category.trim().length<2} onPress={()=>void save('categories',{category,enabled:enabled==='true'})} />
      <Message text={feedback} error={failed} />
    </>}
  </Card>;
}

export function BulletinBoard({owner,role,id,changeId,openCase,startReport}: {
  owner:string;role:Role;id?:string;changeId:(id?:string)=>void;openCase:(id:string)=>void;startReport:(fields:Fields)=>void;
}) {
  const t = useCopy();
  const board = useResource(signal=>api<Board>(owner,endpoint,{signal}),[owner],true);
  const details = useResource(signal=>id?api<{item:Bulletin;followup?:FieldCheckData}>(owner,endpoint+'/'+id,{signal}):Promise.resolve(undefined),[owner,id]);
  const [area,setArea] = useState<Area>();
  const [filters,setFilters] = useState({q:'',crop:'',category:'',area:'',date:'',view:'active'});
  const [filterOpen,setFilterOpen] = useState(false), [locationOpen,setLocationOpen] = useState(false);
  const [editing,setEditing] = useState(false), [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState(''), [failed,setFailed] = useState(false);
  const data = board.data;
  const item = id === details.data?.item.id ? details.data?.item : undefined;
  const linked = item && role !== 'farmer' && data?.fieldlens?.find(b=>b.advisoryId===item.id);
  const chosen = area ?? {city:data?.city || '',village:data?.village || ''};
  const update = (key:keyof typeof filters) => (value:string) => setFilters(current=>({...current,[key]:value}));
  function open(next?:string) {setEditing(false);setFeedback('');changeId(next);}
  async function perform(work:()=>Promise<unknown>, updateBoard=true) {
    setBusy(true);setFeedback('');setFailed(false);
    try {await work();if(updateBoard){board.refresh();if(id) details.refresh();}setFeedback('Changes saved.');}
    catch(error){setFailed(true);setFeedback(errorText(error));}
    finally{setBusy(false);}
  }
  const mutate = (row:Bulletin, action:string, body:object={}) =>
    perform(()=>api(owner,endpoint+'/'+row.id+'/'+action,{method:'POST',body:{revision:row.revision,confirmed:true,...body}}));
  const confirm = (row:Bulletin,action:string,label:string) => Alert.alert(t(label)+'?', t('This action will be recorded in advisory history.'),[
    {text:t('Cancel'),style:'cancel'},{text:t(label),onPress:()=>void mutate(row,action)},
  ]);
  if (id) return <View style={{gap:12}}>
    <Button label="All advisories" tone="quiet" onPress={()=>open()} />
    {details.loading && <Skeleton label="Loading advisory…" />}
    <Message text={details.error || feedback} error={!!details.error || failed} />
    {details.error && <Button label="Retry" tone="secondary" onPress={details.refresh} />}
    {item && (editing ? <DraftEditor owner={owner} categories={data?.categories || []} item={item} local={!!linked}
      saved={()=>{setEditing(false);details.refresh();board.refresh();}} close={()=>setEditing(false)} /> :
      <Card title={item.title} literal>
        <Metadata item={item} />
        <Text style={s.text}>{item.message}</Text>
        {role==='farmer' && details.data?.followup && <FieldCheck owner={owner} id={item.id} data={details.data.followup}
          openCase={openCase} refresh={details.refresh} start={()=>startReport(reportDefaults(
            geo.municipalities.find(city=>city.code===item.area_code),item.crop))} />}
        {linked && <FieldAdvisories owner={owner} author={false} detail entries={[linked]} categories={[]}
          names={names} open={open} refresh={board.refresh} />}
        {role==='farmer' && item.state==='published' && item.area_code && geo.municipalities.some(c=>c.code===item.area_code)
          && <FieldContext owner={owner} online code={item.area_code} />}
        {item.reference_url && <Button label="Open official reference" tone="secondary"
          onPress={()=>void Linking.openURL(item.reference_url!).catch(error=>{setFailed(true);setFeedback(errorText(error));})} />}
        {item.attachment_url && <Button label="Open supporting image or document" tone="secondary"
          onPress={()=>void Linking.openURL(item.attachment_url!).catch(error=>{setFailed(true);setFeedback(errorText(error));})} />}
        {item.attachment_name && <Button label={'Download '+item.attachment_name} tone="secondary" disabled={busy} onPress={()=>void perform(async()=>{
          const {url}=await api<{url:string}>(owner,endpoint+'/'+item.id+'/attachment');
          await Linking.openURL(url);
        },false)} />}
        {role==='farmer' && item.state==='published' && <Button label={item.bookmarked?'Remove bookmark':'Bookmark'} selected={item.bookmarked}
          tone="secondary" disabled={busy} onPress={()=>void mutate(item,'bookmark',{enabled:!item.bookmarked})} />}
        {item.editable && <Button label="Edit advisory" tone="secondary" disabled={busy} onPress={()=>setEditing(true)} />}
        {item.editable && item.state==='draft' && <>
          <Button label="Upload supporting image or PDF" tone="secondary" disabled={busy} onPress={()=>void perform(async()=>{
            const selection=await getDocumentAsync({type:['image/jpeg','image/png','image/webp','application/pdf'],copyToCacheDirectory:true});
            if (selection.canceled) return;
            const file=selection.assets[0];
            const body=new FormData();
            body.append('revision',String(item.revision));
            body.append('file',{uri:file.uri,name:file.name,type:file.mimeType || 'application/octet-stream'} as unknown as Blob);
            await api(owner,endpoint+'/'+item.id+'/attachment',{method:'POST',body});
          })} />
          <Button label="Submit for review" disabled={busy} onPress={()=>confirm(item,'review','Submit for review')} />
        </>}
        {item.reviewable && <>
          <Button label="Approve publication" disabled={busy} onPress={()=>confirm(item,'approve','Approve publication')} />
          <Button label="Return to draft" tone="secondary" disabled={busy} onPress={()=>confirm(item,'return','Return to draft')} />
        </>}
        {item.archivable && <Button label="Archive advisory" tone="quiet" disabled={busy} onPress={()=>confirm(item,'archive','Archive advisory')} />}
      </Card>)}
  </View>;
  const rows = data?.items.filter(x=>
    (!filters.q || (x.title+' '+x.message).toLowerCase().includes(filters.q.trim().toLowerCase())) &&
    (!filters.crop || x.crop===filters.crop) && (!filters.category || x.category===filters.category) &&
    (!filters.area || (x.area_code || 'region')===filters.area) && (!filters.date || (x.published_at || '').slice(0,10)>=filters.date) &&
    (filters.view==='saved' ? x.bookmarked : filters.view==='archive' ? x.is_archived
      : filters.view==='drafts' ? !x.is_archived && x.state!=='published' : !x.is_archived && (!x.state || x.state==='published')));
  return <View style={{gap:12}}>
    {board.loading && <Skeleton label="Loading advisories…" />}
    <Message text={board.error || feedback} error={!!board.error || failed} />
    {board.error && <Button label="Retry" onPress={board.refresh} />}
    {editing && data ? <DraftEditor owner={owner} seeds={data.knowledge} categories={data.categories || []}
      saved={next=>{open(next);board.refresh();}} close={()=>setEditing(false)} /> : <>
      {!!data?.permissions?.length && role==='technician' && <Button label="Create advisory" onPress={()=>setEditing(true)} />}
      {role!=='farmer' && data?.followups!==undefined && <FieldOutcomes owner={owner} rows={data.followups}
        names={names} admin={role==='administrator'} openCase={openCase} refresh={board.refresh} />}
      {role!=='farmer' && data?.fieldlens!==undefined && <FieldAdvisories key={owner} owner={owner}
        author={role==='technician'} entries={data.fieldlens} categories={data.categories} names={names} open={open} refresh={board.refresh} />}
      {role==='administrator' && data && <Oversight owner={owner} permissions={data.permissions || []} staff={data.staff || []} refresh={board.refresh} />}
      <Card>
        <Button label={locationOpen?'Close advisory area':'Your advisory area'} tone="quiet" onPress={()=>setLocationOpen(!locationOpen)} />
        {locationOpen && <>
          <AreaPicker value={chosen} change={setArea} />
          <Button label="Save area" tone="secondary" disabled={busy} onPress={()=>void perform(()=>api(owner,endpoint+'/area',{method:'PUT',
            body:{city:chosen.city || null,village:chosen.village || null}}))} />
        </>}
        <Field label="Search advisories" value={filters.q} maxLength={100} onChangeText={update('q')} />
        <Button label={filterOpen?'Close filters':'Filters'} tone="secondary" onPress={()=>setFilterOpen(!filterOpen)} />
        {filterOpen && <>
          <Select label="Crop" value={filters.crop} options={[{value:'',label:'All crops'},...crops.slice(1)]} onChange={update('crop')} />
          <Select label="Category" value={filters.category} options={[{value:'',label:'All categories'},...choices(data?.categories || [])]} onChange={update('category')} />
          <Select search label="Area" value={filters.area} options={[{value:'',label:'All areas'},{value:'region',label:'Caraga'},...areas]} onChange={update('area')} />
          <Field label="Published on or after (YYYY-MM-DD)" value={filters.date} maxLength={10} onChangeText={update('date')} />
        </>}
        <Select label="Show" value={filters.view} options={[{value:'active',label:'Active'}, {value:'archive',label:'Archive'},
          role==='farmer'?{value:'saved',label:'Bookmarked'}:{value:'drafts',label:'Drafts and review'}]} onChange={update('view')} />
      </Card>
      {rows?.map(x=><Card key={x.id} title={x.title} literal>
        <Metadata item={x} />
        <Text style={s.text} numberOfLines={3}>{x.message}</Text>
        <View style={s.row}>
          <Button label={x.state==='published'?'Read more':'Preview'} tone="secondary" onPress={()=>open(x.id)} />
          {role==='farmer' && x.state==='published' && <Button label={x.bookmarked?'Remove bookmark':'Bookmark'} tone="quiet"
            selected={x.bookmarked} disabled={busy} onPress={()=>void mutate(x,'bookmark',{enabled:!x.bookmarked})} />}
        </View>
      </Card>)}
      {rows?.length===0 && <Message text="No advisories match this view." />}
    </>}
  </View>;
}
