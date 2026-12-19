import { useState } from 'react';
import { View } from 'react-native';
import { briefVisit, photoCount, type caseBrief } from '../../public/assets/fieldlens-brief.js';
import { useCopy, useDates } from './copy';
import type { BriefVisit } from './FieldVisits';
import { Text } from './Typography';
import { Button, Card, colors, s } from './ui';

type Brief=NonNullable<ReturnType<typeof caseBrief>>;

export function CaseBrief({model,visit,openSource,initiallyOpen=false}:{
  initiallyOpen?:boolean;
  model:Brief;visit:BriefVisit;openSource:(source:string)=>void;
}){
  const date=useDates(),t=useCopy();
  const [expanded,expand]=useState(initiallyOpen);
  const [earlier,showEarlier]=useState(false);
  const {c,focus,topics,records,older}=model;
  const appointment=briefVisit(visit,c,t,date);
  function record(item:Brief['records'][number]){
    const report=item.source==='case-report';
    return <View key={item.source} style={{gap:5,paddingLeft:12,borderLeftWidth:3,borderColor:colors.line}}>
      <Text accessibilityRole="header" style={s.label}>{item.title}</Text>
      <Text style={s.muted}>{report?c.observed+' ':''}{date(item.date,report?'date':'both')}
        {item.photos!=null?' · '+photoCount(item.photos,c):''}</Text>
      {!!item.text && <Text selectable style={s.text}>{item.text}</Text>}
      <Button label={item.link} tone="secondary" onPress={()=>openSource(item.source)} />
    </View>;
  }
  return <Card title={c.title} literal>
    <Text style={s.label}>{focus}</Text>
    {topics.length>0 && <View style={s.row}>
      {topics.map((topic:string)=><Text key={topic} style={[s.label,{backgroundColor:colors.gold,
        paddingVertical:5,paddingHorizontal:10,borderRadius:12}]}>{topic}</Text>)}
    </View>}
    {!!appointment && <Text accessibilityLiveRegion="polite" style={s.muted}>{c.visit} · {appointment}</Text>}
    {expanded && <>
      <Text style={s.muted}>{c.instructions}</Text>
      {records.map(record)}
      {older.length>0 && <>
        <Button label={c.older+' ('+older.length+')'} tone="quiet" selected={earlier} onPress={()=>showEarlier(!earlier)}/>
        {earlier && older.map(record)}
      </>}
      {!!appointment && visit!==undefined && <Button label={c.seeVisit} tone="secondary" onPress={()=>openSource('case-visit')}/>}
      {model.review && <Button label={c.actions} onPress={()=>openSource('case-actions')}/>}
    </>}
    <Button label={expanded?c.hide:c.show} selected={expanded} tone="quiet" onPress={()=>expand(!expanded)} />
  </Card>;
}
