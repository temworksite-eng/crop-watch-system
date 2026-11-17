import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { AnalysisPanel } from './AnalysisPanel';
import { useCopy } from './copy';
import { api } from './api';
import type { Case, Profile } from './contracts';
import { Badge, Busy, Button, Card, Field, Message, Select, dateText, errorText, s, useResource } from './ui';

type Finding = { category: string; condition: string; created_at: string; impact?:string };
type ResearchItem = {
  id: string; image_id: string; state: string; consented_at: string; revoked_at?: string;
  model_name?: string; model_version?: string; analyzed_at?: string;
  outcome?: { state?: string; suggestions?: { label: string; confidence: number }[] };
  history: { decision: string; created_at: string }[];
};
type Research = { items: ResearchItem[]; consentAvailable: boolean; inferenceAvailable: boolean };
const categories = ['Pest','Disease','Abiotic stress','Other','Inconclusive'];

export function CaseFields({ data, profile, online }: { data: Case; profile: Profile; online: boolean }) {
  const t=useCopy();
  const [impact,setImpact]=useState('');
  const endpoint = '/incidents/' + data.incident.id;
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const verified = useResource(async () => {
    if (online) return api<{ finding: Finding | null }>(profile.id, endpoint + '/verified-finding');
  }, [profile.id, endpoint, online]);
  const ai = useResource(async () => {
    if (online) return api<Research>(profile.id, endpoint + '/ai-research');
  }, [profile.id, endpoint, online]);
  const images = [
    ...data.attachments.filter(item => !item.action_id && item.content_type.startsWith('image/')).map(item => ({ value: item.id, label: item.original_name })),
    ...data.photos.map((item, index) => ({ value: item.id, label: 'Report photo ' + (index + 1) })),
  ];
  const notice = data.actions.find(item => item.action_type === 'verify')?.message ??
    data.history.find(item => item.to_status === 'Verified')?.remarks;
  async function save(path: string, body: object, refresh: () => void) {
    setBusy(true); setError('');
    try { await api(profile.id, endpoint + path, { method: 'POST', body }); refresh(); }
    catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
  }
  return <>
    <Card title="Technician-verified findings">
      {data.incident.verified_at ? <Badge>Verified · {dateText(data.incident.verified_at)}</Badge> : <Badge warm>Awaiting verification</Badge>}
      {!!notice && <Text style={s.text}>{notice}</Text>}
      {verified.loading && online && <Busy />}
      {verified.data?.finding && <View style={{ gap: 4 }}>
        <Text style={s.label}>{verified.data.finding.category}</Text><Text style={s.text}>{verified.data.finding.condition}</Text>
        {!!verified.data.finding.impact && <Text style={s.muted}>{t('Verified impact')} · {t(verified.data.finding.impact)}</Text>}
      </View>}
      {verified.error && online && <Message text="Structured findings are currently unavailable." />}
      {profile.role === 'technician' && data.incident.verified_at && verified.data && !verified.data.finding && <>
        <Select label="Finding category" value={category} options={categories.map(value => ({ value, label: value }))} onChange={setCategory} />
        <Field label="Verified condition or finding" value={label} maxLength={120} onChangeText={setLabel} />
        <Select label="Verified impact (optional)" options={[{value:'',label:'Unrecorded'},
          ...['Low','Moderate','High'].map(value=>({value,label:value}))]} value={impact} onChange={setImpact} />
        <Button label="Record verified finding" disabled={busy || !online || !category || label.trim().length < 3} onPress={() =>
          Alert.alert('Record this finding?', 'The finding will appear in this case and staff summaries.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Record', onPress: () => {
              void save('/verified-finding', { category, condition: label, impact:impact||null }, verified.refresh);
            } },
          ])} />
      </>}
    </Card>
    {ai.data && <Card title="AI-assisted suggestions">
      <Badge warm>{ai.data.inferenceAvailable ? 'Research module' : 'Research module · Model pending'}</Badge>
      <Text style={s.muted}>A Technician reviews any possible matches. Normal reporting is available without research consent.</Text>
      <AnalysisPanel endpoint={endpoint} profile={profile} online={online} images={images}
        allowedImages={ai.data.items.filter(row => !row.revoked_at).map(row => row.image_id)} afterConsent={ai.refresh} />
      {ai.data.consentAvailable && profile.role === 'farmer' && images.length > 0 && <>
        <Select label="Photo for research consent" options={images} value={photo} onChange={setPhoto} translateOptions={false} />
        <Button label="Review photo consent" tone="secondary" disabled={busy || !photo} onPress={() => Alert.alert(
          'Optional photo research consent',
          'Allow a validated CropWatch research model to analyse this specific photo if the pilot is approved. This choice is separate from permission to train a model. You can withdraw consent from this case.',
          [{ text: 'Keep reporting without AI', style: 'cancel' }, { text: 'Allow analysis', onPress: () => {
            void save('/ai-research/consent', { image_id: photo, allow: true }, ai.refresh);
          } }],
        )} />
      </>}
      {ai.data.items.map(item => <View key={item.id} style={{ gap: 7 }}>
        <Text style={s.label}>{images.find(image => image.value === item.image_id)?.label ?? 'Report photo'} · {item.state}</Text>
        {!!item.model_name && <Text style={s.muted}>{item.model_name} {item.model_version} · {item.analyzed_at ? dateText(item.analyzed_at) : ''}</Text>}
        {item.outcome?.state === 'abstained' && <Text style={s.text}>Unable to determine</Text>}
        {Array.isArray(item.outcome?.suggestions) && item.outcome.suggestions.slice(0, 3).map((candidate, index) =>
          <Text key={index} style={s.text}>{candidate.label} · {Math.round(candidate.confidence * 100)}% model confidence</Text>)}
        {item.history.map((decision, index) => <Text key={decision.created_at + index} style={s.muted}>{decision.decision} · {dateText(decision.created_at)}</Text>)}
        {profile.role === 'technician' && item.outcome && <View style={s.row}>{['agree','disagree','inconclusive'].map(decision =>
          <Button key={decision} label={decision} tone="secondary" disabled={busy} onPress={() => {
            void save('/ai-research/' + item.id + '/review', { decision }, ai.refresh);
          }} />)}</View>}
        {profile.role === 'farmer' && !item.revoked_at && <Button label="Withdraw consent" tone="quiet" disabled={busy} onPress={() => {
          void save('/ai-research/consent', { image_id: item.image_id, allow: false }, ai.refresh);
        }} />}
      </View>)}
    </Card>}
    <Message text={error} error />
  </>;
}
