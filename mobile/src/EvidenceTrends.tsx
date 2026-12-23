import { RefreshSource } from './Refresh';
import { useContext, useEffect, useMemo, useReducer } from 'react';
import { View } from 'react-native';
import { trendsCopy, trendsSession, trendsView } from '../../public/assets/fieldlens-trends.js';
import { api } from './api';
import { CopyLanguage, useDates } from './copy';
import { Text } from './Typography';
import { Button, Card, colors, s } from './ui';

export function EvidenceTrends({owner,days}:{owner:string;days:number}){
  const c=trendsCopy(useContext(CopyLanguage)),date=useDates();
  const [,draw]=useReducer((v:number)=>v+1,0);
  const session=useMemo(()=>trendsSession(days,
    (path:string,options:Parameters<typeof api>[2])=>api(owner,path,options),draw),[owner,days]);
  useEffect(()=>()=>session.clear(),[session]);
  const {open,busy,example,failed,data}=session.state;
  const view=data?trendsView(data,c,date):null;
  return <Card>
    <Button label={c.title} tone="secondary" selected={open} onPress={()=>session.run(open?'close':'refresh')}/>
    {open && <>
      {example && <Text style={[s.label,{backgroundColor:colors.gold,padding:10,borderRadius:8}]}>{c.practice}</Text>}
      <Text style={s.text}>{c.scope.replace('{n}',String(days))}</Text>
      {view?<View style={{gap:12}}>
        {view.ranges.map((range,i)=><View key={range} style={{
          backgroundColor:i?colors.sage:'#f2f5f2',padding:12,borderRadius:10,gap:3,
        }}>
          <Text style={s.label}>{i?c.recent:c.previous}</Text>
          <Text style={s.text}>{range}</Text>
        </View>)}
        {view.limited?<Text accessibilityLiveRegion="polite" style={s.label}>{c.limited}</Text>:<>
          {view.rows.map(row=><View key={row.label} style={{gap:10,padding:12,borderWidth:1,borderColor:colors.line,borderRadius:14}}>
            <Text accessibilityRole="header" style={s.label}>{row.label}</Text>
            {row.values.map(value=><View key={value.label} style={{
              flexDirection:'row',flexWrap:'wrap',alignItems:'baseline',gap:8,justifyContent:'space-between',
            }}>
              <Text style={s.text}>{value.label}</Text>
              <Text style={s.label}>{value.value}</Text>
              <Text style={s.muted}>{value.count}</Text>
            </View>)}
            <Text style={[s.label,{color:colors.pine}]}>{row.change}</Text>
          </View>)}
          <Text style={s.text}>{c.basis}</Text>
          <Text style={s.muted}>{c.context}</Text>
        </>}
      </View>:<Text accessibilityLiveRegion="polite" style={failed?{color:colors.danger}:s.muted}>
        {busy?c.loading:c.failure}
      </Text>}
      <Text style={s.muted}>{c.privacy}</Text>
      {!busy && (example ? <Button label={c.back} tone="secondary" onPress={()=>session.run('refresh')}/>
        : <RefreshSource reload={()=>session.run('refresh')} />)}
      {!example && <Button label={c.example} tone="quiet" onPress={()=>session.run('example')}/>}
      <Button label={c.close} tone="quiet" onPress={()=>session.run('close')}/>
    </>}
  </Card>;
}
