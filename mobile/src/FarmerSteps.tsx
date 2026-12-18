import { useContext } from 'react';
import { View } from 'react-native';
import { farmerSteps } from '../../public/assets/fieldlens-next.js';
import type { Case, Profile } from './contracts';
import type { BriefVisit } from './FieldVisits';
import type { PlanSnapshot } from './field-recovery';
import { useCopy, useDates, CopyLanguage } from './copy';
import { Button, Card, colors, s } from './ui';
import { Text } from './Typography';

export function FarmerSteps({data,profile,visit,plan,openSource}:{
  data:Case;profile:Profile;visit:BriefVisit;plan:PlanSnapshot;openSource:(source:string)=>void;
}){
  const lang=useContext(CopyLanguage),t=useCopy(),date=useDates();
  const model=farmerSteps(data,profile,visit,plan,lang,t,date);
  if(!model)return null;
  return <Card title={model.title} literal>
    {model.rows.map(row=>{
      const attention=row.kind==='action'||row.kind==='error';
      return <View key={row.source} style={{gap:7,paddingLeft:12,borderLeftWidth:3,
        borderLeftColor:attention?'#d49731':'#8fb79b'}}>
        <Text accessibilityRole="header" style={s.label}>{row.title}</Text>
        <Text accessibilityLiveRegion="polite" style={[s.label,{color:attention?'#854817':colors.pine}]}>{row.status}</Text>
        {!!row.text && <Text selectable style={s.text}>{row.text}</Text>}
        {!!row.link && <Button label={row.link} tone={row.kind==='action'?'primary':'secondary'}
          onPress={()=>openSource(row.source)} />}
      </View>;
    })}
  </Card>;
}
