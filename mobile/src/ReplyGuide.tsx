import { useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { photoCheck } from '../../public/assets/fieldlens-coach.js';
import { followUpDraft, guidedRound, replyChecklist, replyCopy } from '../../public/assets/fieldlens-replies.js';
import type { LocalFile } from './contracts';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { Button, colors, s } from './ui';

type Round=NonNullable<ReturnType<typeof guidedRound>>;

export function ReplyGuide({round,text,files,hints,children,occupied,onDraft}:{
  round:Round; text:string; files:LocalFile[]; hints:Record<string,string>; children?:ReactNode;
  occupied:boolean; onDraft?:(text:string)=>void;
}){
  const lang=useContext(CopyLanguage);
  const c=replyCopy(lang);
  const {request,reply}=round;
  const photos=files.filter(f=>f.type.startsWith('image/') && (f.local || f.stageId));
  const assistant=onDraft && round.earlier;
  const rows=replyChecklist(request.message,reply?(reply.message||''):text,reply?round.photos:photos.length,lang,assistant);
  const [selected,setSelected]=useState<string[]>([]);
  const [prepared,setPrepared]=useState(false);
  useEffect(()=>{if(!occupied)setPrepared(false);},[occupied]);
  const toggle=(key:string)=>setSelected(keys=>keys.includes(key)?keys.filter(k=>k!==key):[...keys,key]);
  const choices=rows.some(row=>row.question);
  const draft=choices?followUpDraft(rows,selected,lang):'';
  return <View style={{gap:10,padding:12,borderRadius:14,backgroundColor:colors.sage,borderTopWidth:4,borderTopColor:colors.pine}}>
    <Text accessibilityRole="header" style={s.label}>{reply?c.review:c.guide}</Text>
    <Text style={s.label}>{c.question}</Text>
    <Text selectable style={s.text}>{request.message}</Text>
    {reply && <>
      <Text style={s.label}>{c.response}</Text>
      <Text selectable style={s.text}>{reply.message}</Text>
    </>}
    {assistant?<View style={{gap:6}}>
      <Text accessibilityRole="header" style={s.label}>{c.assistant}</Text>
      <Text style={s.text}>{choices?c.selectGaps:c.noGaps}</Text>
    </View>:<Text style={s.text}>{reply?c.compare:c.help}</Text>}
    {rows.map(row=><View key={row.key} style={{gap:5,padding:10,borderRadius:10,backgroundColor:colors.white}}>
      <View style={{flexDirection:'row',gap:6,flexWrap:'wrap',alignItems:'center',justifyContent:'space-between'}}>
        <Text style={s.label}>{row.title}</Text>
        <Text accessibilityLiveRegion="polite" style={{color:colors.ink,fontWeight:'700',padding:5,borderRadius:6,
          backgroundColor:row.present?colors.sage:colors.gold}}>{row.status}</Text>
      </View>
      {(!reply || (assistant && row.key==='manual')) && <Text style={s.text}>{row.hint}</Text>}
      {!!row.question && <Button label={row.question} selected={selected.includes(row.key)}
        tone={selected.includes(row.key)?'primary':'secondary'} onPress={()=>toggle(row.key)}/>}
    </View>)}
    {choices && onDraft && <>
      <Button label={c.followUp} disabled={occupied || !draft} onPress={()=>{
        if(occupied || !draft)return;
        onDraft(draft);setPrepared(true);setSelected([]);
      }}/>
      {occupied && <Text accessibilityLiveRegion="polite" style={s.muted}>{prepared?c.ready:c.keep}</Text>}
    </>}
    {reply?<><Text style={s.label}>{c.images} · {round.photos}</Text>{children}</>:<>
      {photos.map(photo=><View key={photo.id} style={{gap:4}}>
        <Text selectable style={s.label}>{photo.name}</Text>
        <Text style={s.text}>{photoCheck(hints[photo.id]||'',c)}</Text>
      </View>)}
      {files.some(f=>f.type.startsWith('video/')) && <Text style={s.text}>{c.video}</Text>}
    </>}
  </View>;
}
