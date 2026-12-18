import { useContext, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { coachCopy, cueRows, evidenceCues, evidenceRequest, photoCheck, technicianCues } from '../../public/assets/fieldlens-coach.js';
import type { Case, LocalFile, Profile } from './contracts';
import { withPlainFile } from './device';
import { checkLocalPhoto } from './PhotoTools';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

const box={gap:10,padding:12,borderRadius:14,backgroundColor:colors.sage,borderTopWidth:4,borderTopColor:colors.pine};
const inset={gap:6,padding:10,borderRadius:10,backgroundColor:colors.white};

function Checklist({cues,selected=[],toggle}:{cues:Record<string,boolean>;selected?:string[];toggle?:(key:string)=>void}){
  const c=coachCopy(useContext(CopyLanguage));
  return <>{cueRows(cues,c).map(row=><View key={row.key} style={inset}>
    <View style={{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6,justifyContent:'space-between'}}>
      <Text style={s.label}>{row.title}</Text>
      <Text style={{fontWeight:'700',color:colors.ink,borderRadius:6,padding:5,backgroundColor:row.present?colors.sage:colors.gold}}>
        {row.status}
      </Text>
    </View>
    {!!row.question && (toggle?
      <Button label={row.question} selected={selected.includes(row.key)} tone={selected.includes(row.key)?'primary':'secondary'}
        onPress={()=>toggle(row.key)}/>:<Text style={s.text}>{row.question}</Text>)}
  </View>)}</>;
}

export function ObservationGuide({text}:{text:string}){
  return <View style={box}><Checklist cues={evidenceCues(text)}/></View>;
}

export function FarmerCoach({owner,text,files,checks,busy,edit,manage}:{
  owner:string;text:string;files:LocalFile[];checks:Map<string,string>;busy:boolean;edit:()=>void;manage:()=>void;
}){
  const c=coachCopy(useContext(CopyLanguage));
  const [,redraw]=useState(0);
  // New photos have a Phase 1 result. Recheck restored encrypted files one at a time.
  useEffect(()=>{
    let active=true;
    async function inspect(){
      for(const file of files){
        if(!active)return;
        if(!file.local||!file.type.startsWith('image/')||checks.has(file.id))continue;
        const hint=await withPlainFile(owner,file,f=>checkLocalPhoto(f.uri)).catch(()=>'');
        if(!active)return;
        checks.set(file.id,hint);
        redraw(n=>n+1);
      }
    }
    void inspect();
    return ()=>{active=false;};
  },[owner,files,checks]);
  const photos=files.filter(f=>f.type.startsWith('image/'));
  return <View style={box}>
    <Text accessibilityRole="header" style={s.label}>{c.title}</Text>
    <Text style={s.text}>{c.note}</Text>
    <Checklist cues={evidenceCues(text)}/>
    <Button tone="secondary" label={c.edit} disabled={busy} onPress={edit}/>
    <View style={inset}>
      <Text style={s.label}>{c.photos}</Text>
      {!photos.length && <Text style={s.text}>{c.photoAsk}</Text>}
      {photos.map(photo=><View key={photo.id} style={{gap:3}}>
        <Text selectable style={s.label}>{photo.name}</Text>
        <Text accessibilityLiveRegion="polite" style={s.text}>{photoCheck(photo.local?(checks.get(photo.id)??null):'',c)}</Text>
      </View>)}
      {files.length>photos.length && <Text style={s.text}>{c.video}</Text>}
      <Button tone="secondary" label={files.length?c.manage:c.add} disabled={busy} onPress={manage}/>
    </View>
  </View>;
}

export function TechnicianCoach({data,profile,canDraft,occupied,onDraft}:{
  data:Case;profile:Profile;canDraft:boolean;occupied:boolean;onDraft:(message:string)=>void;
}){
  const lang=useContext(CopyLanguage);
  const c=coachCopy(lang);
  const cues=useMemo(()=>technicianCues(data,profile),[data,profile]);
  const [selected,setSelected]=useState<string[]>([]);
  const [prepared,setPrepared]=useState(false);
  useEffect(()=>{if(!occupied)setPrepared(false);},[occupied]);
  if(!cues)return null;
  const allow=canDraft && data.incident.status==='Under Investigation' && Object.values(cues).includes(false);
  const message=evidenceRequest(cues,selected,lang);
  const toggle=(key:string)=>setSelected(items=>items.includes(key)?items.filter(i=>i!==key):[...items,key]);
  return <View style={box}>
    <Text accessibilityRole="header" style={s.label}>{c.staff}</Text>
    <Text style={s.text}>{c.verify}</Text>
    {allow && <Text style={s.text}>{c.choose}</Text>}
    <Checklist cues={cues} selected={selected} toggle={allow?toggle:undefined}/>
    {allow && <>
      <Button tone="secondary" label={c.draft} disabled={occupied||!message}
        onPress={()=>{if(!occupied&&message){onDraft(message);setPrepared(true);setSelected([]);}}}/>
      {occupied && <Text accessibilityLiveRegion="polite" style={s.muted}>{prepared?c.ready:c.keep}</Text>}
    </>}
  </View>;
}
