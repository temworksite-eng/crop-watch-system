import { RefreshSource } from './Refresh';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { api, publicRequest } from './api';
import { useCopy } from './copy';
import { Text } from './Typography';
import { Badge, Button, Card, Field, Message, Select, errorText, s } from './ui';
import type { Profile } from './contracts';
import content from '../assets/content.json';
import { investigationSource, sourceSearch } from '../../public/assets/guide-search.js';
import { sourcePath, sourceFields, sourceHelp, sourceLanguages, rightsOptions, decisionNames,
  sourceStatus, checkHelp, draftHelp, countHelp, advisorySeed } from '../../public/assets/knowledge-sources.js';

type Fields=Record<keyof typeof sourceFields | 'language' | 'rights' | 'crop' | 'topic',string>;
type Source=Omit<Fields,'proof'> & {id:string;proof?:string};
type Entry=Source & {state:keyof typeof sourceStatus;revision:number;mine:boolean;advisory?:string;
  history:{action:keyof typeof decisionNames;reason:string;date:string}[]};
type Desk={items:Entry[];today:string;counts?:{questions:number;gaps:number;crop:string;subject:string;lang:keyof typeof sourceLanguages}[]};
type Action=(body:Record<string,unknown>)=>Promise<boolean>;
const path=sourcePath+'/desk';
const choices=(map:Record<string,string>)=>[{label:'Choose an option',value:''},...Object.entries(map).map(([value,label])=>({value,label}))];
const names=(key:'crop'|'topic')=>Object.fromEntries(content.resources
  .filter(row=>key!=='crop' || row.crop!=='All crops').map(row=>[row[key],row[key]]));
const empty:Fields={crop:'',topic:'',rights:'',language:'',title:'',summary:'',publisher:'',published:'',expires:'',proof:'',url:'',scope:''};
const keys=Object.keys(empty) as (keyof Fields)[];
type Open=(url:string)=>void;

function SourceCard({row,open}:{row:Source;open:Open}) {
  const t=useCopy();
  return <Card title="Reviewed source">
    <Badge>{t(row.crop)} · {t(row.topic)} · {t(sourceLanguages[row.language as keyof typeof sourceLanguages])}</Badge>
    <Text style={s.subhead}>{row.title}</Text>
    <Text style={s.text}>{row.summary}</Text>
    <Text style={s.muted}>{row.publisher} · {row.published} · {row.scope}</Text>
    <Text style={s.muted}>{t(rightsOptions[row.rights as keyof typeof rightsOptions])} · {t('Review by')} {row.expires}</Text>
    {!!row.url && <Button label="Official reference" tone="quiet" onPress={()=>open(row.url)} />}
  </Card>;
}

function Review({row,admin,today,save,open,revise,busy}:{row:Entry;admin:boolean;today:string;save:Action;open:Open;revise:()=>void;busy:boolean}) {
  const t=useCopy();
  const [expanded,show]=useState(false), [reason,setReason]=useState(''), [checked,setChecked]=useState(false);
  const [advisory,setDraft]=useState<string>(advisorySeed(row));
  const active=row.state==='approved' && row.expires>=today;
  const pending=row.state==='pending' && !row.mine;
  const status=row.state==='approved' && !active?'Expired':sourceStatus[row.state];
  const act=(op:string)=>save({op,id:row.id,revision:row.revision,reason,checked,advisory});
  return <View style={{gap:10}}>
    <Button label={t(status)+' · '+row.title} tone="secondary" onPress={()=>show(!expanded)} />
    {expanded && <>
      <SourceCard row={row} open={open} />
      {!!row.proof && <Text style={s.text}>{t('Permission or license record')} · {row.proof}</Text>}
      {row.history.map((h,i)=><Text key={i} style={s.muted}>{h.date.slice(0,10)} · {t(decisionNames[h.action])} {h.action==='draft'?'':h.reason}</Text>)}
      {row.mine && row.state!=='pending' && <Button label="Revise as a new source" onPress={revise} disabled={busy} />}
      {!admin && active && !!row.advisory && <Text style={s.text}>{row.advisory}</Text>}
      {admin && active && <>
        <Field label="Staff draft" value={advisory} onChangeText={setDraft} multiline maxLength={900} />
        <Text style={s.muted}>{t(draftHelp)}</Text>
        <Button label="Save staff draft" disabled={busy || advisory.trim().length<10} onPress={()=>void act('draft')} />
      </>}
      {admin && (pending || row.state==='approved') && <>
        <Field label="Review reason" value={reason} onChangeText={setReason} maxLength={300} />
        {pending && row.expires>=today && <>
          <Button tone="secondary" label={(checked?'✓ ':'')+t(checkHelp)} onPress={()=>setChecked(!checked)} />
          <Button label="Approve source" disabled={busy || !checked || reason.trim().length<3} onPress={()=>void act('approve')} />
        </>}
        <Button label={pending?'Return for changes':'Retire source'} tone="secondary" disabled={busy || reason.trim().length<3}
          onPress={()=>void act(pending?'return':'retire')} />
      </>}
    </>}
  </View>;
}

function StaffDesk({profile,open,reload}:{profile:Profile;open:Open;reload:()=>void}) {
  const t=useCopy();
  const [desk,setDesk]=useState<Desk>(), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const [proposal,setProposal]=useState<Fields>(), [id,setId]=useState(randomUUID);
  const [counts,showCounts]=useState(false), [saved,setSaved]=useState(false);
  const admin=profile.role==='administrator';
  async function refresh() {
    setBusy(true);setError('');
    try {setDesk(await api<Desk>(profile.id,path));}
    catch (e) {setError(errorText(e));setDesk(undefined);}
    finally {setBusy(false);}
  }
  const save:Action=async body=>{
    setBusy(true);setError('');setSaved(false);
    try {
      await api(profile.id,path,{method:'POST',body});
      if (body.op==='submit') {setProposal(undefined);setId(randomUUID());}
      setSaved(true);reload();await refresh();return true;
    } catch (e) {setError(errorText(e));return false;}
    finally {setBusy(false);}
  };
  const set=(key:keyof Fields)=>(value:string)=>setProposal(old=>({...old || empty,[key]:value}));
  return <Card title="Knowledge source review">
    {desk ? <RefreshSource reload={refresh} disabled={busy || !!proposal} />
      : <Button label="Knowledge source review" tone="secondary" disabled={busy} onPress={refresh} />}
    {!!desk && <>
      <Button label={proposal?'Cancel':'Propose a source'} tone="secondary" onPress={()=>setProposal(proposal?undefined:empty)} disabled={busy} />
      {proposal && <>
        <Text style={s.muted}>{t(sourceHelp)}</Text>
        <Select label="Crop" options={choices(names('crop'))} value={proposal.crop} onChange={set('crop')} />
        <Select label="Topic" options={choices(names('topic'))} value={proposal.topic} onChange={set('topic')} />
        <Select label="Language" options={choices(sourceLanguages)} value={proposal.language} onChange={set('language')} />
        <Select label="Rights" options={choices(rightsOptions)} value={proposal.rights} onChange={set('rights')} />
        {Object.entries(sourceFields).map(([key,[label,max]])=>
          <Field key={key} label={String(label)} value={proposal[key as keyof Fields]} maxLength={Number(max)}
            multiline={key==='summary'} autoCapitalize={key==='url'?'none':'sentences'}
            placeholder={max===10?'YYYY-MM-DD':undefined} onChangeText={set(key as keyof Fields)} />)}
        <Button label="Submit for review" disabled={busy} onPress={()=>void save({...proposal,op:'submit',id})} />
      </>}
      {admin && <Button label="Frequent questions and knowledge gaps" tone="secondary" onPress={()=>showCounts(!counts)} />}
      {counts && <>
        <Text style={s.muted}>{t(countHelp)}</Text>
        {!desk.counts?.length && <Message text="No questions yet." />}
        {desk.counts?.map((row,i)=><Text key={i} style={s.text}>{t(row.crop)} · {t(row.subject)} · {t(sourceLanguages[row.lang])}
          {' · '}{t('Questions')} {row.questions} · {t('Gaps')} {row.gaps}</Text>)}
      </>}
      {desk.items.map(row=><Review key={row.id+row.revision} {...{row,admin,busy,open,save,today:desk.today}}
        revise={()=>{setId(randomUUID());setProposal(Object.fromEntries(keys.map(k=>[k,row[k]])) as Fields);}} />)}
    </>}
    {saved && <Message text="Saved." />}
    <Message text={error} error />
  </Card>;
}

export function InvestigationSource({crop,sign,language}:{crop:string;sign:string;language:string}) {
  const [rows,setRows]=useState<Source[]>([]);
  useEffect(()=>{
    const controller=new AbortController();
    publicRequest<{items:Source[]}>(sourcePath,{signal:controller.signal}).then(({items})=>{
      if (!controller.signal.aborted) setRows(items);
    }).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  const note=investigationSource(rows,crop,sign,language);
  if (!note) return null;
  return <Card title="Reviewed source">
    <Text style={s.subhead}>{note.title}</Text><Text style={s.text}>{note.summary}</Text>
    <Text style={s.muted}>{note.publisher} · {note.scope} · {note.published}</Text>
  </Card>;
}

export function OfficeSources({profile,online,open,search,crop,topic,source,clear}:{
  profile?:Profile;online?:boolean;open:Open;search:string;crop:string;topic:string;source?:string;clear:()=>void;
}) {
  const [rows,setRows]=useState<Source[]>([]),[failed,setFailed]=useState(false),[version,changeVersion]=useState(0);
  const [loaded,setLoaded]=useState(false);
  const reload=()=>changeVersion(n=>n+1);
  const enabled=!!profile?.fieldlensKnowledge || !profile;
  useEffect(()=>{
    if (!enabled || online===false) return;
    const control=new AbortController();
    setLoaded(false);
    publicRequest<{items:Source[]}>(sourcePath,{signal:control.signal}).then(result=>{
      if (!control.signal.aborted) {setRows(result.items);setFailed(false);}
    }).catch(e=>{if (!control.signal.aborted) {setRows([]);setFailed(e?.status!==404);}})
      .finally(()=>{if (!control.signal.aborted) setLoaded(true);});
    return ()=>control.abort();
  },[online,enabled,version]);
  if (!enabled || online===false) return source?<View>
    <Message text="Reviewed sources are unavailable. The field guides are still here." />
    <Button label="Back to Knowledge Center" onPress={clear} />
  </View>:null;
  const entries:Source[]=source?rows.filter(row=>row.id===source):sourceSearch(rows,search,{crop,topic});
  return <>
    {profile && profile.role!=='farmer' && <StaffDesk key={profile.id} {...{profile,open,reload}} />}
    {!!source && <Button label="Back to Knowledge Center" onPress={clear} tone="quiet" />}
    {loaded && (failed || (source && !entries.length)) && <>
      <Message text="Reviewed sources are unavailable. The field guides are still here." />
      <Button label="Retry" tone="quiet" onPress={reload} />
    </>}
    {loaded && entries.map(row=><SourceCard key={row.id} {...{row,open}} />)}
  </>;
}
