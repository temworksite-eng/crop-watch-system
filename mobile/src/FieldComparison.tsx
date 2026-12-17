import { useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import { comparison as c, comparisonError, comparisonStates, evidenceLabels } from '../../public/assets/fieldlens-comparison.js';
import { questionForSign } from '../../public/assets/fieldlens.js';
import { signs } from '../../public/assets/fieldlens-review.js';
import { api } from './api';
import { CopyLanguage, useCopy } from './copy';
import { Text } from './Typography';
import { Button, Busy, Card, colors, Message, Select, s, useResource } from './ui';

type Permission = { allowed:boolean; revision:number };
type Match = {
  key:string; sign:keyof typeof signs; similarity:number; index:number;
  reason:'question'|'review'|null; pair:boolean; reply:boolean; useful:boolean|null;
};
type Results = { state:keyof typeof comparisonStates; partial?:boolean; matches:Match[] };
type Props = {owner:string; base:string; onChange?:()=>void};

export function ComparisonPermission({owner,base,onChange}:Props) {
  const path=base+'/comparison';
  const resource=useResource(signal=>api<Permission>(owner,path,{signal}),[owner,path]);
  if (resource.loading) return <Busy />;
  if (!resource.data) return <Card title={c.permission}>
    <Message text={c.error} error />
    <Button label={c.refresh} tone="quiet" onPress={resource.refresh} />
  </Card>;
  return <PermissionForm initial={resource.data} refresh={resource.refresh} owner={owner} base={base} onChange={onChange} />;
}

function PermissionForm({owner,base,initial,refresh,onChange}:Props & {initial:Permission;refresh:()=>void}) {
  const t=useCopy();
  const [permission,setPermission]=useState(initial);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const {allowed,revision}=permission;
  async function save() {
    if (busy || error) return;
    onChange?.();
    setBusy(true);
    try {
      setPermission(await api<Permission>(owner,base+'/comparison',{method:'PUT',body:{allowed:!allowed,revision}}));
    } catch (problem) { setError(comparisonError(problem)); }
    finally { setBusy(false); }
  }
  return <Card title={c.permission}>
    <Text style={s.label} accessibilityLiveRegion="polite">{t(allowed?c.on:c.off)}</Text>
    <Text style={s.text}>{t(c.consent)}</Text>
    <Text style={s.muted}>{t(c.privacy)}</Text>
    <Message text={error} error />
    <Button label={allowed?c.withdraw:c.allow} disabled={busy || !!error} onPress={save} tone="secondary" />
    <Button label={c.refresh} disabled={busy} tone="quiet" onPress={refresh} />
  </Card>;
}

export function FieldComparison({owner,base,views,names,guidance,disabled,onMatch}:Props & {onMatch?:(sign?:string)=>void;views:string[];names:string[];guidance:string[];disabled:boolean}) {
  const t=useCopy();
  const language=useContext(CopyLanguage);
  const [result,setResult]=useState<Results>();
  const [index,setIndex]=useState(0);
  const match=result?.matches[index];
  useEffect(()=>{
    onMatch?.(match?.sign);
    return ()=>onMatch?.(undefined);
  },[match?.sign,onMatch]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const path=base+'/comparison';
  async function run(match?:Match,useful?:boolean) {
    if (busy || disabled) return;
    setBusy(true);setError('');
    try {
      if (match && result) {
        const saved=await api<{useful:boolean}>(owner,path+'/feedback',{method:'PUT',body:{views,key:match.key,useful}});
        setResult({...result,matches:result.matches.map(m=>m===match?{...m,useful:saved.useful}:m)});
      } else {
        setIndex(0);setResult(undefined);
        setResult(await api<Results>(owner,path,{method:'POST',body:{views}}));
      }
    } catch (problem) { setResult(undefined);setError(comparisonError(problem)); }
    finally { setBusy(false); }
  }
  return <View style={{gap:10}}>
    <Text style={s.subhead} accessibilityRole="header">{t(c.title)}</Text>
    <Text style={s.muted}>{t(c.help)}</Text>
    <Button label={result?c.again:c.search} tone="secondary" disabled={disabled || busy} onPress={()=>run()} />
    {result && <Button label={c.clear} tone="quiet" disabled={busy} onPress={()=>setResult(undefined)} />}
    {busy && <Busy label={result?'Saving…':c.loading} />}
    <Message text={error} error />
    {result && <>
      <Message text={comparisonStates[result.state]} />
      {result.partial && <Text style={s.muted}>{t(c.partial)}</Text>}
      {result.matches.length>0 && <Text style={s.text}>{t(c.caution)}</Text>}
      {result.matches.length>1 && <Select label={c.choose} value={String(index)} translateOptions={false}
        disabled={disabled || busy} onChange={value=>setIndex(Number(value))}
        options={result.matches.map((m,i)=>({value:String(i),label:(i+1)+' · '+t(signs[m.sign])}))} />}
      {match && <View key={match.key} style={{padding:12,borderRadius:12,gap:8,backgroundColor:colors.sage}}>
        <Text style={s.label}>{index+1} · {t(signs[match.sign])}</Text>
        <Text style={s.label}>{t(c.similarity)} · {match.similarity.toFixed(2)} / 1</Text>
        <View style={{height:5,borderRadius:4,backgroundColor:colors.white}}>
          <View style={{height:5,borderRadius:4,backgroundColor:colors.pine,width:`${match.similarity*100}%`}} />
        </View>
        <Text style={s.text}>{t(c.current)} · {names[match.index]}</Text>
        <Text style={s.text}>{t(c.earlier)} · {evidenceLabels(match).map(x=>t(x)).join(' · ')}</Text>
        {views.length===1 && match.pair && <Text style={s.text}>{t(c.angle)}</Text>}
        <Text style={s.text}>{t(c.check)} · {questionForSign(match.sign,language)}</Text>
        <Text style={s.muted}>{t(c.rate)}</Text>
        {[true,false].map(yes=><Button key={String(yes)} label={yes?c.yes:c.no}
          selected={match.useful===yes} tone={match.useful===yes?'primary':'quiet'}
          disabled={disabled || busy} onPress={()=>run(match,yes)} />)}
        {typeof match.useful==='boolean' && <Text style={s.label} accessibilityLiveRegion="polite">
          {t(c.rated)} · {t(match.useful?c.yes:c.no)}
        </Text>}
      </View>}
      {match && guidance.map(text=><Text key={text} style={s.muted}>{t(text)}</Text>)}
    </>}
  </View>;
}
