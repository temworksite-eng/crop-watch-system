import { RefreshSource } from './Refresh';
import { useContext, useState } from 'react';
import { View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { draftHelp, evidenceHelp, languages, localDraft, states } from '../../public/assets/fieldlens-advisories.js';
import { signs } from '../../public/assets/fieldlens-review.js';
import { api } from './api';
import { CopyLanguage, useCopy, useDates } from './copy';
import { FieldContext } from './FieldContext';
import { Text } from './Typography';
import { Button, Card, Message, Select, colors, errorText, s } from './ui';

export type Brief = {
  id:string; area:string; crop:string; sign:keyof typeof signs; earlier:string; recent:string;
  state:keyof typeof states; requestedAt:string; advisoryId:string|null;
};

type Props = {
  owner:string; author:boolean; entries:Brief[] | null; categories:string[]; names:Map<string,string>;
  detail?:boolean; open:(id:string)=>void; refresh:()=>void;
};

export function FieldAdvisories({owner,author,entries,categories,names,detail,open,refresh}: Props) {
  const t = useCopy();
  const date = useDates();
  const currentLanguage = useContext(CopyLanguage);
  const [id,select] = useState('');
  const [language,changeLanguage] = useState<string>(currentLanguage);
  const [category,changeCategory] = useState('');
  const [busy,setBusy] = useState(false);
  const [problem,setProblem] = useState('');
  const [ids] = useState(()=>new Map<string,string>());
  const entry = entries?.find(x=>x.id===id) ?? entries?.[0];
  const name = (b:Brief) => [names.get(b.area),t(b.crop),t(signs[b.sign]),t(states[b.state])].join(' · ');
  const draft = author && entry?.state==='requested' && !detail
    ? localDraft(entry,names.get(entry.area),language,categories) : null;
  const selected = categories.includes(category) ? category : draft?.category || '';
  async function save() {
    if (!draft || !entry || !selected || busy) return;
    setBusy(true); setProblem('');
    if (!ids.has(entry.id)) ids.set(entry.id,randomUUID());
    try {
      const response = await api<{id:string}>(owner,'/field-tools/advisories',{
        method:'POST',body:{...draft,id:ids.get(entry.id),category:selected},
      });
      open(response.id);
      refresh();
    } catch(error) {setProblem(errorText(error));}
    finally {setBusy(false);}
  }
  return <Card title="FieldLens · Local advisories">
    {!entry ? <Message text={entries ? 'No local advisory requests yet.' : 'Advisory requests are temporarily unavailable.'} /> : <>
      {!detail && entries && entries.length > 1 && <Select label="Advisory request" search translateOptions={false} value={entry.id} disabled={busy}
        options={(entries || []).map(b=>({value:b.id,label:name(b)}))}
        onChange={value=>{select(value);setProblem('');changeCategory('');changeLanguage(currentLanguage);}} />}
      <Text style={s.label}>{name(entry)}</Text>
      <Text style={s.muted}>{t('Review months')} · {entry.earlier} → {entry.recent}{'\n'}{t('Requested')} · {date(entry.requestedAt,'both')}</Text>
      <Text style={s.text}>{t(evidenceHelp)}</Text>
      <FieldContext online owner={owner} code={entry.area} />
      {!detail && !!entry.advisoryId && <Button label="Open advisory" tone="secondary" onPress={()=>open(entry.advisoryId!)} />}
      {draft && <>
        <Select label="Message language" value={language} options={languages} translateOptions={false} disabled={busy} onChange={changeLanguage} />
        <View style={{gap:8,backgroundColor:colors.sage,padding:14,borderRadius:12}}>
          <Text style={s.label}>{draft.title}</Text>
          <Text style={s.text}>{draft.message}</Text>
        </View>
        <Select label="Category" value={selected} options={[{value:'',label:'Choose a category'},
          ...categories.map(value=>({value,label:value}))]} disabled={busy} onChange={changeCategory} />
        <Text style={s.muted}>{t(draftHelp)}</Text>
        {!!problem && <Message error text={problem} />}
        <Button label="Save local draft" onPress={save} disabled={busy || !selected} />
      </>}
    </>}
    {!detail && <RefreshSource reload={refresh} disabled={busy} />}
  </Card>;
}
