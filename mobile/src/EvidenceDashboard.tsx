import { RefreshSource } from './Refresh';
import { useContext, useEffect, useMemo, useReducer } from 'react';
import { View } from 'react-native';
import { evidenceCopy, evidenceSession, evidenceView } from '../../public/assets/fieldlens-evidence.js';
import { api } from './api';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, s } from './ui';

export function EvidenceDashboard({owner,days}:{owner:string;days:number}){
  const lang=useContext(CopyLanguage);
  const c=evidenceCopy(lang);
  const [,draw]=useReducer((n:number)=>n+1,0);
  const session=useMemo(()=>evidenceSession(days,
    (path:string,options:Parameters<typeof api>[2])=>api(owner,path,options),draw),[owner,days]);
  useEffect(()=>()=>session.clear(),[session]);
  const {open,busy,failed,example,data}=session.state;
  const view=data?.state==='ready'?evidenceView(data,lang):null;
  return <Card>
    <Button label={c.title} selected={open} tone="secondary" onPress={()=>session.run(open?'close':'refresh')}/>
    {open && <>
      <Text style={[s.label,{backgroundColor:example?colors.gold:colors.sage,padding:10,borderRadius:8}]}>
        {example?c.practice:c.days.replace('{n}',String(days))}
      </Text>
      <Text style={s.text}>{c.scope}</Text>
      {view?<View style={{gap:12}}>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
          {view.metrics.map(row=><View key={row.label} style={{
            flexBasis:136,flexGrow:1,minWidth:0,gap:5,borderRadius:12,borderWidth:1,borderColor:'#c9ddd0',padding:12}}>
            <Text style={s.label}>{row.label}</Text>
            <Text style={[s.subhead,{color:colors.pine}]}>{row.value}</Text>
            {!!row.count && <Text style={s.muted}>{row.count}</Text>}
          </View>)}
        </View>
        <Text style={s.muted}>{c.basis}</Text>
        <Text accessibilityRole="header" style={s.subhead}>{c.gaps}</Text>
        <Text style={s.text}>{c.method}</Text>
        {view.gaps.map(row=><View key={row.label} style={{gap:5}}>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',gap:6}}>
            <Text style={s.label}>{row.label}</Text>
            <Text style={s.text}>{row.value}{row.count?' · '+row.count:''}</Text>
          </View>
          {row.percent!==null && <View accessible={false} style={{height:8,borderRadius:6,backgroundColor:colors.sage}}>
            <View style={{height:8,borderRadius:6,backgroundColor:colors.leaf,width:row.percent+'%'}}/>
          </View>}
        </View>)}
      </View>:<Text accessibilityLiveRegion="polite" style={failed?{color:colors.danger}:s.label}>
        {busy?c.loading:failed?c.failure:c.limited}
      </Text>}
      <Text style={s.muted}>{c.privacy}</Text>
      {!busy && (example ? <Button label={c.back} tone="secondary" onPress={()=>session.run('refresh')}/>
        : <RefreshSource reload={()=>session.run('refresh')} />)}
      {!example && <Button label={c.example} tone="quiet" onPress={()=>session.run('example')}/>}
      <Button label={c.close} tone="quiet" onPress={()=>session.run('close')}/>
    </>}
  </Card>;
}
