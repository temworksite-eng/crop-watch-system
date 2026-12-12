import { Text } from './Typography';
import { useState } from 'react';
import { Alert, View } from 'react-native';
import { useDates, useCopy } from './copy';
import { api } from './api';
import type { Case, Profile } from './contracts';
import { Badge, Busy, Button, Card, Field, Message, Select, errorText, s, useResource } from './ui';

type Finding = { category: string; condition: string; created_at: string; impact?:string };
const categories = ['Pest','Disease','Abiotic stress','Other','Inconclusive'];

export function CaseFields({ data, profile, online }: { data: Case; profile: Profile; online: boolean }) {
  const dateText = useDates();
  const t=useCopy();
  const [impact,setImpact]=useState('');
  const endpoint = '/incidents/' + data.incident.id;
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const verified = useResource(async () => {
    if (online) return api<{ finding: Finding | null }>(profile.id, endpoint + '/verified-finding');
  }, [profile.id, endpoint, online]);
  const notice = data.actions.find(item => item.action_type === 'verify')?.message ??
    data.history.find(item => item.to_status === 'Verified')?.remarks;
  async function save(path: string, body: object, refresh: () => void) {
    setBusy(true); setError('');
    try { await api(profile.id, endpoint + path, { method: 'POST', body }); refresh(); }
    catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
  }
  return <>
    <Card title="Technician-verified findings">
      {data.incident.verified_at ? <Badge>{t("Verified")} · {dateText(data.incident.verified_at)}</Badge> : <Badge warm>{t("Awaiting verification")}</Badge>}
      {!!notice && <Text style={s.text}>{notice}</Text>}
      {verified.loading && online && <Busy />}
      {verified.data?.finding && <View style={{ gap: 4 }}>
        <Text style={s.label}>{t(verified.data.finding.category)}</Text><Text style={s.text}>{verified.data.finding.condition}</Text>
        {!!verified.data.finding.impact && <Text style={s.muted}>{t('Verified impact')} · {t(verified.data.finding.impact)}</Text>}
      </View>}
      {verified.error && online && <Message text="Structured findings are currently unavailable." />}
      {profile.role === 'technician' && data.incident.verified_at && verified.data && !verified.data.finding && <>
        <Select label="Finding category" value={category} options={categories.map(value => ({ value, label: value }))} onChange={setCategory} />
        <Field label="Verified condition or finding" value={label} maxLength={120} onChangeText={setLabel} />
        <Select label="Verified impact (optional)" options={[{value:'',label:'Unrecorded'},
          ...['Low','Moderate','High'].map(value=>({value,label:value}))]} value={impact} onChange={setImpact} />
        <Button label="Record verified finding" disabled={busy || !online || !category || label.trim().length < 3} onPress={() =>
          Alert.alert(t('Record this finding?'), t('The finding will appear in this case and staff summaries.'), [
            { text: t('Cancel'), style: 'cancel' }, { text: t('Record'), onPress: () => {
              void save('/verified-finding', { category, condition: label, impact:impact||null }, verified.refresh);
            } },
          ])} />
      </>}
    </Card>
    <Message text={error} error />
  </>;
}
