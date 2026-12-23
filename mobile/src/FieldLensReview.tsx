import { Pressable } from './Interactions';
import { caseGuidance } from '../../public/assets/fieldlens-comparison.js';
import { FieldComparison } from './FieldComparison';
import { FieldContext } from './FieldContext';
import { useState } from 'react';
import { Alert, Modal, SafeAreaView, View } from 'react-native';
import { Image } from 'expo-image';
import { defaultViews, signs } from '../../public/assets/fieldlens-review.js';
import { FieldGuide } from './FieldLens';
import { guideSlug, reportedAnswer } from '../../public/assets/fieldlens.js';
import { observations } from '../../public/assets/fieldlens-followups.js';
import { api, apiUrl, getAccess } from './api';
import type { Case, PhotoReview, Profile, ReviewPhoto } from './contracts';
import { useCopy, useDates } from './copy';
import { Text } from './Typography';
import { Button, Busy, Card, colors, errorText, Message, s, Select, useResource } from './ui';

export function FieldLensReview({ data, profile, online, onMatch, onReview }: {
  data: Case; profile: Profile; online: boolean; onMatch?:(sign?:string)=>void; onReview?:(review:PhotoReview)=>void;
}) {
  const t = useCopy();
  const dateText = useDates();
  const { views = [], unavailable } = data.fieldlens || {};
  const answer = reportedAnswer(data.incident.description);
  const [saved, setSaved] = useState<PhotoReview>();
  const review = data.fieldlens?.review || saved;
  const [selection, setSelection] = useState<string[]>(() => defaultViews(views));
  const [sign, setSign] = useState('');
  const [preview, setPreview] = useState('');
  const [ready, setReady] = useState<Record<string,boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selected = review?.views || selection;
  const base = '/incidents/' + data.incident.id;
  const token = useResource(async () => views.length ? (await getAccess(profile.id)).access_token : undefined,
    [profile.id, base, views.length]);
  const canRecord = !review && !unavailable && views.length > 0 && profile.role === 'technician'
    && data.assignment?.technician_id === profile.id && ['Under Investigation','Verified'].includes(data.incident.status);
  const label = (item: ReviewPhoto) => t(item.reply ? 'Reply photo' : 'Report photo') + ' ' + (views.indexOf(item) + 1);
  const choices = views.map(item => ({ value:item.ref, label:label(item) }));
  const source = (ref: string) => ({ uri: apiUrl(base + '/' + ref), headers:{ Authorization:'Bearer ' + token.data } });
  function change(next: string[]) {
    setSelection(next.filter(Boolean));
    setReady(current => Object.fromEntries(Object.entries(current).filter(([ref]) => next.includes(ref))));
    setSign(''); setError('');
  }
  async function record() {
    setBusy(true); setError('');
    try {
      const result = await api<{ review: PhotoReview }>(profile.id, base + '/fieldlens',
        { method:'POST', body:{ sign, views:selected } });
      setSaved({ ...result.review, reviewer:profile.full_name });
      onReview?.(result.review);
    } catch (problem) { setError(errorText(problem)); } finally { setBusy(false); }
  }
  return <Card title="FieldLens · Photo review">
    <Text style={s.muted}>{t('Staff only')} · {t('Record only what is visible. Diagnosis and case verification stay separate.')}</Text>
    {data.fieldlens?.advisories?.map((row,index)=><View key={index} style={{backgroundColor:colors.sage,padding:12,borderRadius:12,gap:6}}>
      <Text style={s.label}>{t('Farmer’s advisory response')}</Text>
      <Text style={s.text}>{row.title}</Text>
      <Text style={s.muted}>{t(observations[row.observation])}</Text>
    </View>)}
    {answer && <View style={{ backgroundColor:colors.sage, borderRadius:12, padding:12, gap:4 }}>
      <Text style={s.label}>{answer.question}</Text>
      <Text style={s.text}>{answer.answer}</Text>
    </View>}
    <FieldGuide slug={guideSlug(data.incident.crop, answer?.question, review?.sign)} />
    <FieldContext owner={profile.id} code={data.incident.location?.municipalityCode} online={online} />
    {unavailable && <Message text="Photo review is temporarily unavailable." />}
    {review && <View style={{ backgroundColor:colors.sage, borderRadius:12, padding:12 }}>
      <Text style={s.label}>{t('Review recorded')} · {t(signs[review.sign])}</Text>
      <Text style={s.muted}>{review.reviewer || t('Technician')} · {dateText(review.created_at)}</Text>
    </View>}
    {!views.length && <Text style={s.muted}>{t('No farmer photos are available yet.')}</Text>}
    {!review && views.length > 1 && <>
      <Select label="First photo" value={selected[0]} disabled={busy} options={choices}
        onChange={first => { if (first !== selected[0]) change([first,first === selected[1] ? selected[0] : selected[1]]); }} />
      <Select label="Compare with" value={selected[1] || ''} disabled={busy}
        options={[{ value:'',label:t('One photo only') }, ...choices.filter(option => option.value !== selected[0])]}
        onChange={second => { if (second !== (selected[1] || '')) change([selected[0],second]); }} />
    </>}
    {token.loading && !!views.length && <Busy />}
    {!!token.data && <View style={{ flexDirection:'row', gap:10 }}>
      {selected.map(ref => {
        const item = views.find(row => row.ref === ref);
        if (!item) return <Text key={ref} style={s.muted}>{t('Photo unavailable')}</Text>;
        const reply = item.actionId && data.actions.find(action => action.id === item.actionId)?.message;
        return <View key={ref} style={{ flex:1, gap:5 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={label(item)} onPress={() => setPreview(ref)}>
            <Image source={source(ref)} cachePolicy="none" contentFit="contain" recyclingKey={ref}
              style={{ width:'100%', aspectRatio:1.25, borderRadius:12, backgroundColor:colors.sage }}
              onLoad={() => setReady(current => ({ ...current, [ref]:true }))}
              onError={() => setReady(current => ({ ...current, [ref]:false }))} />
          </Pressable>
          <Text style={s.label}>{label(item)}</Text>
          <Text style={s.muted}>{dateText(item.created_at)}</Text>
          {!!reply && <Text style={s.text}>{reply}</Text>}
        </View>;
      })}
    </View>}
    {(!!token.error || selected.some(ref => ready[ref] === false)) &&
      <Button label="Retry photo preview" tone="secondary" onPress={() => { setReady({}); token.refresh(); }} />}
    {!!preview && !!token.data && <Modal visible onRequestClose={() => setPreview('')}>
      <SafeAreaView style={{ flex:1, padding:18 }}>
        <Image source={source(preview)} cachePolicy="none" contentFit="contain" style={{ flex:1 }} />
        <Button label="Close attachment" onPress={() => setPreview('')} />
      </SafeAreaView>
    </Modal>}
    {data.fieldlens?.comparison && online && profile.role==='technician' && data.assignment?.technician_id===profile.id
      && selected.length>0 && selected.every(ref=>views.some(item=>item.ref===ref)) &&
      <FieldComparison onMatch={onMatch} key={selected.join(',')+(review?.sign || '')} owner={profile.id} base={base} views={selected} guidance={caseGuidance(data,profile.id)}
        names={selected.map(ref=>label(views.find(item=>item.ref===ref)!))} disabled={busy} />}
    {canRecord && <>
      <Select label="Visible sign" value={sign} options={Object.entries(signs).map(([value,name]) => ({ value,label:name }))}
        onChange={setSign} disabled={busy} />
      <Message text={error} error />
      <Button label="Record photo review" disabled={!online || !token.data || busy || !sign || !selected.length || !selected.every(ref => ready[ref])}
        onPress={() => Alert.alert(t('Record this photo review?'),
          t('This saves one final staff review for this case. You can request another photo before saving.'), [
            { text:t('Cancel'), style:'cancel' }, { text:t('Record photo review'), onPress:() => { void record(); } },
          ])} />
    </>}
  </Card>;
}
