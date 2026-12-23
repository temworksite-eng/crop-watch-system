import { RefreshSource } from './Refresh';
import { useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { View } from 'react-native';
import { matchSession, suggestions, votes } from '../../public/assets/fieldlens-match-study.js';
import { api } from './api';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, s } from './ui';

type Props={owner:string;role:'administrator'|'farmer'|'technician';base?:string};
type Suggestion={title:string;evidence:string;question:string};
type Action={id:string;label:string;disabled?:boolean};

export function MatchStudy({owner,role,base=''}:Props) {
  const [open,toggle]=useState(false);
  const lang=useContext(CopyLanguage),tr=useCopy();
  const [,draw]=useReducer((n:number)=>n+1,0);
  const session=useMemo(()=>matchSession(role,base,
    (path:string,options:Parameters<typeof api>[2])=>api(owner,path,options),draw),[owner,role,base]);
  useEffect(()=>()=>session.clear(),[session]);
  const {c,intro,privacy,sample,status,hint,cards,choices,actions,summary}=session.view(lang);
  function expand(){
    if(open) session.clear();
    else if(role==='farmer')void session.run('refresh');
    toggle(!open);
  }
  const panel={backgroundColor:colors.sage,borderRadius:14,padding:14,gap:9};
  return <Card>
    <Button label={c.title} selected={open} tone="secondary" onPress={expand}/>
    {open && <>
      <Text style={s.text}>{intro}</Text>
      {!!privacy && <Text style={s.muted}>{privacy}</Text>}
      {!!sample && <Text style={s.label}>{c.sample}</Text>}
      {!!status && <Text style={s.label} accessibilityLiveRegion="polite">{status}</Text>}
      {!!hint && <Text style={s.muted}>{hint}</Text>}
      {cards && suggestions(cards,lang,tr).map((card:Suggestion,i:number)=>
        <View key={card.title} style={panel}>
          <Text style={s.subhead} accessibilityRole="header">{card.title}</Text>
          <Text style={s.muted}>{card.evidence}</Text>
          <Text style={s.label}>{card.question}</Text>
          {votes.map(v=><Button key={v} label={c[v]} tone={choices[i]===v?'primary':'secondary'}
            selected={choices[i]===v} onPress={()=>session.choose(i,v)}/>)}
        </View>)}
      {summary && <>
        {summary.metrics.map(m=><View style={panel} key={m.title}>
          <Text style={s.label}>{m.title}</Text>
          <Text style={s.text}>{c.useful}</Text>
          <Text style={s.subhead}>{m.value}</Text>
          <View style={{height:8,backgroundColor:colors.white,borderRadius:5}}>
            <View style={{height:8,backgroundColor:colors.leaf,borderRadius:5,width:(m.percent+'%') as `${number}%`}}/>
          </View>
        </View>)}
        {summary.rows.map(([label,n])=><View key={label} style={{flexDirection:'row',gap:8}}>
          <Text style={[s.text,{flex:1}]}>{label}</Text><Text style={s.label}>{n}</Text>
        </View>)}
      </>}
      {actions.map((action:Action,i:number)=>action.id==='refresh' && action.label===c.refresh
        ? <RefreshSource key={action.id} disabled={action.disabled} reload={()=>session.run(action.id)} />
        : <Button key={action.id} label={action.label}
        tone={i || (action.id==='consent' && status===c.on)?'secondary':'primary'}
        disabled={action.disabled} onPress={()=>session.run(action.id)}/>)}
    </>}
  </Card>;
}
