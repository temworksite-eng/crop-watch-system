import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { api,ApiError } from './api';
import { queueConsentConfirmedAnalysis, requestPhotoAnalysis } from './analysisQueue';
import { useCopy } from './copy';
import { qualityLabels } from './plant-frame';
import type { Profile } from './contracts';
import { Badge, Busy, Button, Card, Field, Message, Select, dateText, errorText, s, useResource } from './ui';

const names: Record<string, string> = {
  queued: 'Waiting for analysis', running: 'Analyzing photo…', failed: 'Analysis could not finish',
  cancelled: 'Analysis cancelled', complete: 'Analysis complete', abstained: 'Unable to determine',
  image_quality: 'The photo did not pass the quality checks.', low_confidence: 'The model could not distinguish a match.',
  validation_gate: 'This research model has not passed validation for suggestions.', unreadable: 'The image could not be decoded.',
  agree: 'Agree', correct: 'Correct', reject: 'Reject', inconclusive: 'Inconclusive',
  leaf_blight_pattern: 'Leaf blight pattern', brown_spot_pattern: 'Brown spot pattern', leaf_smut_pattern: 'Leaf smut pattern',
};
type Output = { state: 'abstained' | 'suggestions'; reason?: string; quality: string[]; suggestions?: { label: string; confidence: number }[] };
type Review = { decision: string; note?: string; created_at: string };
type Job = { id: string; image_id: string; state: string; model_version: string; outcome?: Output;
  reviews: Review[]; created_at: string; finished_at?: string };
type Model = { version: string; suggestions_available: boolean };
type Analysis = { jobs: Job[]; available: boolean; model?: Model };

function ReviewForm({ job, submit }: { job: Job; submit: (id: string, decision: string, note: string) => Promise<void> }) {
  const [decision, setDecision] = useState('');
  const [note, setNote] = useState('');
  const [writing, setWriting] = useState(false);
  const decisions = job.outcome?.state === 'suggestions' ? ['agree','correct','reject','inconclusive'] : ['inconclusive','reject','correct'];
  return <View style={{ gap: 6 }}>
    <Select label="Technician review" value={decision} onChange={setDecision}
      options={decisions.map(value => ({ label: names[value], value }))} />
    <Field label="Review note" value={note} onChangeText={setNote} maxLength={500} multiline />
    <Button label="Save review" tone="secondary" disabled={writing || !decision || (decision === 'correct' && note.trim().length < 3)}
      onPress={async () => {
        setWriting(true); try { await submit(job.id, decision, note); } finally { setWriting(false); }
      }} />
  </View>;
}

export function AnalysisPanel({ endpoint, profile, online, images, crop, afterConsent }: {
  endpoint: string; profile: Profile; online: boolean; images: { value: string; label: string }[];
  crop: string; afterConsent: () => void;
}) {
  const t = useCopy();
  const [photo, setPhoto] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const result = useResource(() => online
    ? api<Analysis>(profile.id, endpoint + '/analysis') : Promise.resolve(undefined), [endpoint, profile.id, online]);
  const jobs = result.data?.jobs ?? [];
  const pending = jobs.some(job => job.state === 'queued' || job.state === 'running');
  useEffect(() => {
    if (!online || result.loading || !pending) return;
    const timer = setTimeout(result.refresh, 7000);
    return () => clearTimeout(timer);
  }, [online, result.loading, pending]);

  async function enqueue() {
    const model = result.data?.model;
    if (!model || !photo) return;
    const id = randomUUID();
    setBusy(true); setMessage('');
    try {
      try { await requestPhotoAnalysis(profile.id, endpoint, photo, id, model.version); }
      catch (problem) {
        if (problem instanceof ApiError && (problem.status===0 || problem.status===429 || problem.status>=500)) {
          await queueConsentConfirmedAnalysis(profile.id,endpoint,photo,{ id, version: model.version });
          setMessage('Photo analysis request saved for retry on this device.');
        } else throw problem;
      }
      result.refresh(); afterConsent();
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  async function manage(job: Job, action: 'cancel' | 'retry') {
    setBusy(true); setMessage('');
    try {
      await api(profile.id, endpoint + '/analysis/' + job.id, { method: 'PATCH', body: { action } });
      result.refresh();
    } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  if (!online) return <Message text="Connect to view or request photo analysis." />;
  if (result.error) return <><Message text="Analysis is currently unavailable." error />
    <Button label="Retry" tone="quiet" onPress={result.refresh} /></>;
  return <View style={{ gap: 9 }}>
    {result.loading && !busy && <Busy label="Loading analysis…" />}
    {profile.role === 'farmer' && result.data && !result.data.available && <Message text={crop.trim().toLowerCase() === 'rice'
      ? 'Photo analysis is temporarily unavailable.' : 'Photo analysis currently supports rice leaves only.'} />}
    {result.data?.available && images.length > 0 && <>
      <Badge warm>{t('Research pilot for rice leaves')} · {result.data.model?.version}</Badge>
      {!result.data.model?.suggestions_available && <Message text="This research model has not passed validation for suggestions." />}
      <Select label="Select report photo" value={photo} options={images} onChange={setPhoto} translateOptions={false} />
      <Button label="Request photo analysis" tone="secondary" disabled={!photo || busy} onPress={() =>
        Alert.alert(t('Optional photo research consent'), t('Allow analysis of this photo for this report. Training requires separate consent.'), [
          { text:t('Cancel'),style:'cancel' }, { text:t('Continue'),onPress:() => { void enqueue(); } },
        ])} />
    </>}
    {jobs.map(job => <Card key={job.id}>
      <Text style={s.label}>{images.find(row => row.value === job.image_id)?.label || t('Report photo')}</Text>
      <Badge warm>{t(job.outcome?.state === 'abstained' ? 'Unable to determine' : names[job.state])}</Badge>
      <Text style={s.muted}>{job.model_version} · {dateText(job.finished_at ?? job.created_at)}</Text>
      {job.outcome?.reason && <Text style={s.text}>{t(names[job.outcome.reason] || 'Photo quality warning')}</Text>}
      {job.outcome?.quality.map(value => <Text key={value} style={s.muted}>{t(qualityLabels[value] || 'Photo quality warning')}</Text>)}
      {profile.role === 'farmer' && ['queued','running'].includes(job.state) &&
        <Button label="Cancel analysis" tone="quiet" disabled={busy} onPress={() => { void manage(job,'cancel'); }} />}
      {profile.role === 'farmer' && result.data?.available && ['failed','cancelled'].includes(job.state) &&
        <Button label="Retry analysis" tone="secondary" disabled={busy} onPress={() => { void manage(job,'retry'); }} />}
      {job.outcome?.suggestions?.map(row => <Text key={row.label} style={s.text}>
        {t(names[row.label])} · {Math.round(row.confidence * 100)}% {t('model confidence')}
      </Text>)}
      {job.reviews.map((row,i) => <View key={row.created_at + i}>
        <Text style={s.muted}>{t(names[row.decision])} · {dateText(row.created_at)}</Text>
        {!!row.note && <Text style={s.text}>{row.note}</Text>}
      </View>)}
      {profile.role === 'technician' && job.outcome && <ReviewForm job={job} submit={async (id, decision, note) => {
        setMessage('');
        try {
          await api(profile.id, endpoint + '/analysis/' + id + '/review', { method:'POST', body:{ decision, note } });
          result.refresh();
        } catch (error) { setMessage(errorText(error)); }
      }} />}
    </Card>)}
    {pending && <Button label="Refresh analysis" tone="quiet" disabled={result.loading} onPress={result.refresh} />}
    <Message text={message} error />
  </View>;
}

export function AnalysisSettings({ owner, online }: { owner: string; online: boolean }) {
  const t = useCopy();
  const [rollout, setRollout] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const result = useResource(() => online ? api<{ model: Model; setting: { enabled: boolean; rollout:number } | null; configured: boolean }>(
    owner, '/field-tools/analysis',
  ) : Promise.resolve(undefined), [owner, online]);
  const value = result.data;
  function confirm(enabled: boolean) {
    Alert.alert(t('Confirm module setting'), t(enabled ? 'Set research rollout' : 'Pause analysis'), [
      { text:t('Cancel'),style:'cancel' }, { text:t('Confirm'),onPress:async () => {
        setSaving(true); setError('');
        try {
          await api(owner, '/field-tools/analysis', { method:'PATCH', body:{ enabled, rollout:enabled ? Number(rollout) : 0, confirmed:true } });
          result.refresh();
        } catch (problem) { setError(errorText(problem)); } finally { setSaving(false); }
      } },
    ]);
  }
  return <Card title="Rice leaf research model">
    {online && result.loading && <Busy />}
    <Message text={error || result.error} error />
    {value && <>
      <Text style={s.label}>{value.model.version}</Text>
      <Message text="This research model has not passed validation for suggestions." />
      <Badge warm>{t(value.setting ? value.setting.enabled ? 'Enabled' : 'Paused' : 'Model registration required')}</Badge>
      {value.configured && value.setting && <>
        <Text style={s.muted}>{t('Research rollout (%)')}: {value.setting.rollout}</Text>
        <Field label="Research rollout (%)" value={rollout} keyboardType="number-pad" maxLength={3} onChangeText={setRollout} />
        <Button label="Set research rollout" tone="secondary" disabled={saving || !/^\d{1,3}$/.test(rollout) || +rollout < 1 || +rollout > 100}
          onPress={() => confirm(true)} />
        {value.setting.enabled && <Button label="Pause analysis" tone="quiet" disabled={saving} onPress={() => confirm(false)} />}
      </>}
    </>}
  </Card>;
}
