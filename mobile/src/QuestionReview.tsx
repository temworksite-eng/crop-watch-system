import { useContext, useEffect, useMemo, useReducer, useState } from 'react';
import { View } from 'react-native';
import { questionSession } from '../../public/assets/fieldlens-question-review.js';
import { questionView } from '../../public/assets/fieldlens-question-copy.js';
import { api } from './api';
import { CopyLanguage } from './copy';
import { Text } from './Typography';
import { Button, colors, Field, Select, s } from './ui';

type Option={value:string;label:string};
type Input={id:string;label:string;value:string;options:Option[]|null};
type Action={id:string;label:string;disabled:boolean};
type Rows=(string|number)[][];
type Scores={rows:Rows;hint:string;train:number|null;metrics:{title:string;value:string;percent:number}[]};

function Measures({rows}:{rows:Rows}){
  return <>{rows.map(([label,value])=><View key={label} style={{flexDirection:'row',gap:10}}>
    <Text style={[s.text,{flex:1}]}>{label}</Text>
    <Text style={[s.label,{flexShrink:1,maxWidth:'62%',textAlign:'right'}]}>{value}</Text>
  </View>)}</>;
}

export function QuestionReview({owner,admin}:{owner:string;admin:boolean}){
  const language=useContext(CopyLanguage);
  const [open,setOpen]=useState(false);
  const [,refresh]=useReducer((n:number)=>n+1,0);
  const session=useMemo(()=>questionSession(admin,
    (path:string,options:Parameters<typeof api>[2])=>api(owner,path,options),refresh),[owner,admin]);
  useEffect(()=>()=>session.clear(),[session]);
  const v=questionView(session.state,admin,language);
  const scores:Scores|null=v.scores;
  function toggle(){
    setOpen(!open);
    if(open)session.clear();
    else return session.run('refresh');
  }
  function change(id:string,value:string){
    if(id==='select')return session.run('select',value);
    session.edit(id,value);
    refresh();
  }
  const panel={backgroundColor:colors.sage,padding:14,borderRadius:14,gap:8};
  return <View style={{ gap: 7 }}>
    <Button label={v.c.title} tone="secondary" expanded={open} onPress={toggle}/>
    {open && <>
      {v.sample && <Text style={s.label}>{v.c.sample}</Text>}
      {!!v.status && <Text accessibilityLiveRegion="polite" style={v.error?{color:colors.danger}:s.label}>{v.status}</Text>}
      {v.lines.map((line:string)=><Text key={line} style={s.text}>{line}</Text>)}
      {scores && <>
        <Measures rows={scores.rows}/>
        <Text style={s.muted}>{scores.hint}</Text>
        {!!scores.train && <Text style={s.label}>{v.c.train} · {scores.train}</Text>}
        {scores.metrics.map(m=><View style={panel} key={m.title}>
          <Text style={s.label}>{m.title}</Text><Text style={s.subhead}>{m.value}</Text>
          <View style={{height:8,backgroundColor:colors.white,borderRadius:4}}>
            <View style={{height:8,backgroundColor:colors.leaf,borderRadius:4,width:(m.percent+'%') as `${number}%`}}/>
          </View>
        </View>)}
      </>}
      {v.fields.map(({id,label,value,options}:Input)=>options?
        <Select key={id} label={label} options={options} value={value} translateOptions={false}
          search={options.length>6} onChange={next=>change(id,next)}/>:
        <Field key={id} label={label} value={value} onChangeText={next=>change(id,next)}
          multiline={id==='note'} maxLength={id==='note'?400:6} autoCorrect={false} autoComplete="off"
          keyboardType={id==='note'?'default':'number-pad'}/>)}
      <Measures rows={v.rows}/>
      {!!v.note && <View style={panel}><Text style={s.text}>{v.note}</Text></View>}
      {!!v.prompt && <Text style={s.label}>{v.prompt}</Text>}
      {v.options.map((o:Option)=><Button key={o.value} label={o.label} selected={o.value===v.choice}
        tone={o.value===v.choice?'primary':'secondary'} onPress={()=>session.run('choose',o.value)}/>)}
      {v.actions.map((a:Action,i:number)=><Button key={a.id} label={a.label} disabled={a.disabled}
        tone={a.id==='erase'?'danger':i?'secondary':'primary'} onPress={()=>session.run(a.id,language)}/>)}
    </>}
  </View>;
}
