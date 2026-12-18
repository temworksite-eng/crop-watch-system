import { useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { View } from 'react-native';
import { Directory } from 'expo-file-system';
import { areaChoices } from '../../public/assets/fieldlens-environment.js';
import { researchView } from '../../public/assets/fieldlens-research-copy.js';
import { researchSession } from '../../public/assets/fieldlens-research-session.js';
import geography from '../assets/caraga.json';
import { api } from './api';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, Select, s } from './ui';

type Measure={label:string;value:string;interval:string;percent:number|null};
type Group={title:string;rows:Measure[]};
type Tab={title:string;key:string;status:string;tone:string;coverage:string};

async function pickFile(){
  const folder=await Directory.pickDirectoryAsync();
  return (name:string,csv:string)=>{
    const file=folder.createFile(name,'text/csv');
    try{file.write(csv);}
    catch(e){
      try{file.delete();}catch{/* Preserve the write error. */}
      throw e;
    }
  };
}

export function ResearchDashboard({owner}:{owner:string}){
  const language=useContext(CopyLanguage);
  const [open,setOpen]=useState(false);
  const [,draw]=useReducer((n:number)=>n+1,0);
  const session=useMemo(()=>researchSession(
    (path:string,options:Parameters<typeof api>[2])=>api(owner,path,options),
    ()=>areaChoices(geography),pickFile,draw),[owner]);
  useEffect(()=>()=>session.clear(),[session]);
  const v=researchView(session.state,language);
  const {c,busy}=v;
  const action=(key:string,label:string,primary=false,disabled=false)=>
    <Button label={label} tone={primary?'primary':'secondary'} disabled={busy||disabled} onPress={()=>session.run(key)}/>;
  function toggle(){
    setOpen(!open);
    if(open)session.clear();
    else return session.run('refresh');
  }
  return <Card>
    <Button label={c.title} selected={open} tone="secondary" onPress={toggle}/>
    {open && <>
      <Text style={s.muted}>{c.info}</Text>
      {!!v.badge && <Text style={[s.label,v.sample?{backgroundColor:colors.gold,padding:10}:{}]}>{v.badge}</Text>}
      {!!v.message && <Text accessibilityLiveRegion="polite" style={v.error?{color:colors.danger}:s.label}>{v.message}</Text>}
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
        {action('refresh',v.sample?c.live:c.retry)}
        {!v.sample && action('demo',c.demo)}
        {v.canExport && action('export',c.export)}
      </View>
      {v.confirm==='export' && <>
        <Text style={s.text}>{c.scopeCsv}</Text>
        {action('saveCsv',c.saveCsv,true)}{action('cancel',c.cancel)}
      </>}
      <View style={{flexDirection:'row',gap:8,flexWrap:'wrap'}}>
        {v.tabs.map((t:Tab)=><View key={t.key} style={{flexGrow:1,flexBasis:'45%',gap:3}}>
          <Button selected={v.selected===t.key} tone={v.selected===t.key?'primary':'secondary'}
            disabled={busy} label={t.title} onPress={()=>session.run('select',t.key)}/>
          {!!t.coverage && <Text style={[s.muted,{textAlign:'center'}]}>{t.coverage}</Text>}
          <Text style={[s.muted,{textAlign:'center',color:t.tone==='ready'?colors.pine:colors.muted}]}>{t.status}</Text>
        </View>)}
      </View>
      {v.dates.map((line:string)=><Text key={line} style={s.text}>{line}</Text>)}
      {!!v.dates.length && !v.sample && <>
        {!!v.areaName && (v.history||v.confirm==='replay') && <Text style={s.label}>{v.areaName}</Text>}
        {v.history?action('clear',c.r.close):v.confirm==='replay'?<>
          <Text style={s.text}>{c.r.permission}</Text>
          {action('run',c.r.run,true)}{action('cancel',c.cancel)}
        </>:!v.areas.length?action('areas',c.r.area):<>
          <Select label={c.r.area} value={v.area} options={v.areas} search disabled={busy} translateOptions={false}
            onChange={value=>session.run('area',value)}/>
          {action('confirm',c.r.confirm,false,!v.area)}
        </>}
      </>}
      {v.groups.map((g:Group)=><View key={g.title} style={{padding:14,borderRadius:14,gap:10,backgroundColor:colors.sage}}>
        <Text style={s.label}>{g.title}</Text>
        {g.rows.map(r=><View key={r.label} style={{gap:5}}>
          <View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',gap:6}}>
            <Text style={[s.text,{flexShrink:1}]}>{r.label}</Text><Text style={s.label}>{r.value}</Text>
          </View>
          {r.percent!==null && <View accessible={false} style={{height:7,borderRadius:5,backgroundColor:colors.white}}>
            <View style={{height:7,borderRadius:5,backgroundColor:colors.leaf,width:(r.percent+'%') as `${number}%`}}/>
          </View>}
          {!!r.interval && <Text style={s.muted}>{r.interval}</Text>}
        </View>)}
      </View>)}
      {v.notes.map((line:string)=><Text key={line} style={s.muted}>{line}</Text>)}
    </>}
  </Card>;
}
