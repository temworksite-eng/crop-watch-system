import { useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import geography from '../assets/caraga.json';
import type { Draft, Fields, LocalFile, ServerDraft } from './contracts';
import { useCopy } from './copy';
import { VoiceNote } from './VoiceNote';
import { Files } from './Files';
import { ReportPhotoSuggestions } from './ReportPhotoSuggestions';
import { Badge, Button, Card, Field, Message, Page, Select, Title, colors, dateText, errorText, s } from './ui';

const provinces = [...geography.provinces, ...geography.municipalities.filter(item => item.provinceCode === null)];
const typeChoices = ['Possible pest', 'Possible disease', 'Not sure', 'Others'];
const steps = ['Incident details', 'Add photo', 'Review and submit'];
const crops = ['Rice', 'Corn', 'Banana', 'Coconut', 'Cacao', 'Vegetables'];
export const statusLabel = {
  saved: 'Saved on this device', waiting: 'Waiting to upload', submitting: 'Submitting', submitted: 'Submitted',
  failed: 'Failed — retry available', conflict: 'Conflict requires review',
};

function validateStep(fields: Fields, step: number) {
  if (step === 0) {
    if ((fields.crop || '').trim().length < 2) return 'Enter the crop name.';
    const date = new Date((fields.observed_on || '') + 'T00:00:00Z');
    const today = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (!fields.observed_on || Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== fields.observed_on
        || fields.observed_on < '1900-01-01' || fields.observed_on > today) return 'Enter a valid observation date as YYYY-MM-DD.';
    if (!fields.province_code || !fields.municipality_code || (fields.barangay_name || '').trim().length < 2) {
      return 'Choose a province or Butuan City, a municipality, and your barangay.';
    }
  }
  if (step === 1) {
    if (!typeChoices.includes(fields.suspected_type || '')) return 'Choose a suspected issue category.';
    if (fields.suspected_type === 'Others' && (fields.suspected_issue || '').trim().length < 2) return 'Describe the other issue.';
    if ((fields.description || '').trim().length < 10) return 'Describe what you observed in at least 10 characters.';
  }
}

export function DraftList({ drafts, online, refresh, create, open, syncedCount,analysisWaiting,cancelAnalysis }: {
  drafts: Draft[]; online: boolean; refresh: () => Promise<void>; create: () => void; open: (id: string) => void; syncedCount: number; analysisWaiting:number; cancelAnalysis:() => Promise<void>;
}) {
  const t = useCopy();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  return <Page>
    <Title title="Report an incident" subtitle="Describe a suspected crop problem for the Municipal Agriculture Office." />
    <Button label="Start a report" onPress={create} />
    <Card title="Drafts and uploads">
      <Text style={s.muted}>{t(online ? 'Open a saved draft below. Check your account for additional drafts.' : 'You can keep working on saved drafts while offline.')}</Text>
      <Button label={busy ? 'Checking synced drafts…' : 'Check synced drafts'} tone="secondary" disabled={!online || busy}
        onPress={async () => { setBusy(true); setFeedback(''); try { await refresh(); setFeedback('Synced drafts checked.'); }
          catch (error) { setFeedback(errorText(error)); } finally { setBusy(false); } }} />
      <Message text={feedback} />
      {!drafts.length && <Text style={s.muted}>No drafts saved on this device.</Text>}
      {syncedCount >= 50 && <Text style={s.muted}>Showing your most recent 50 synced drafts.</Text>}
    </Card>
    {analysisWaiting>0 && <Card title="Pending photo analysis">
      <Text style={s.text}>{t('Requests saved on this device')} · {analysisWaiting}</Text>
      <Button label="Cancel queued analysis requests" tone="quiet" onPress={() => Alert.alert(t('Cancel queued analysis requests'),
        t('This clears unsubmitted analysis requests on this device.'),[
          { text:t('Back'),style:'cancel' },{ text:t('Confirm'),onPress:() => { void cancelAnalysis().catch(error => setFeedback(errorText(error))); } },
        ])} />
    </Card>}
    {drafts.map(draft => <Card key={draft.id} title={draft.fields.crop?.trim() || 'Untitled incident'}>
      <Badge warm={['failed', 'conflict', 'waiting'].includes(draft.status)}>{statusLabel[draft.status]}</Badge>
      <Text style={s.muted}>{draft.receipt?.reference_number || dateText(draft.savedAt)}{draft.version > 0 && !draft.pending && draft.files.every(file => file.stageId) ? ' · ' + t('Synced') : ''}</Text>
      <Button label={draft.status === 'submitted' ? 'View receipt' : 'Open draft'} tone="secondary" onPress={() => open(draft.id)} />
    </Card>)}
  </Page>;
}

export function Report({ owner, draft, online, progress, guideEnabled, edit, close, sync, queue, discard, findServer, useServer, openCase, cancelPhoto }: {
  owner: string; draft: Draft; online: boolean; progress?: string; guideEnabled: boolean;
  edit: (changes: Partial<Pick<Draft, 'fields' | 'files' | 'analysis'>>) => Promise<void>; close: () => void;
  sync: (draft: Draft) => Promise<void>; queue: (draft: Draft) => Promise<void>;
  discard: (draft: Draft) => Promise<void>; findServer: (draft: Draft) => Promise<ServerDraft | undefined>;
  useServer: (draft: Draft, server: ServerDraft) => Promise<void>; openCase: (id: string) => void;
  cancelPhoto: (draft: Draft) => Promise<void>;
}) {
  const t = useCopy();
  const [step, setStep] = useState(0);
  const [otherCrop, setOtherCrop] = useState(!!draft.fields.crop && !crops.includes(draft.fields.crop));
  const [fields, setFields] = useState<Fields>(draft.fields);
  const fieldsRef = useRef(fields);
  const [message, setMessage] = useState('');
  const [remote, setRemote] = useState<ServerDraft>();
  const [working, setBusy] = useState(false);
  const [preparingFile, setPreparingFile] = useState(false);
  const busy = working || preparingFile;
  const [editingFailed, setEditingFailed] = useState(false);
  useEffect(() => {
    if (JSON.stringify(fieldsRef.current) !== JSON.stringify(draft.fields) && !draft.pending) {
      fieldsRef.current = draft.fields;
      setFields(draft.fields);
    }
  }, [draft.fields, draft.pending]);
  const blocked = ['waiting', 'submitting', 'conflict', 'submitted'].includes(draft.status)
    || (draft.status === 'failed' && !editingFailed);
  const municipalities = geography.municipalities.filter(item => (item.provinceCode ?? item.code) === fields.province_code);
  const local = geography.barangays.filter(item => item.municipalityCode === fields.municipality_code);
  const displayArea = [
    fields.barangay_name, municipalities.find(item => item.code === fields.municipality_code)?.name,
    provinces.find(item => item.code === fields.province_code)?.name,
  ].filter((value, index, all) => value && all.indexOf(value) === index).join(' · ');
  async function update(values: Fields) {
    if (busy) return;
    const next = { ...fieldsRef.current, ...values };
    fieldsRef.current = next;
    setFields(next);
    try { await edit({ fields: next }); }
    catch (error) { setMessage(errorText(error)); }
  }
  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage('');
    try { await work(); } catch (error) { setMessage(errorText(error)); }
    finally { setBusy(false); }
  }
  function next() {
    const error = validateStep(fields, 0) || validateStep(fields, 1);
    if (error) { setMessage(error); return; }
    setMessage(''); setStep(value => value + 1);
  }
  const set = (key: keyof Fields) => (value: string) => { void update({ [key]: value }); };
  const changeFiles = (files: LocalFile[]) => edit({ files });

  return <Page>
    <Title title={draft.status === 'submitted' ? 'Report received' : 'Report an incident'}
      subtitle={draft.status !== 'saved' ? undefined : draft.version > 0 && !draft.pending && draft.files.every(file => file.stageId)
        ? 'Draft synced to your account.' : 'Edits are saved automatically on this phone.'} />
    <Badge warm={['failed', 'conflict', 'waiting'].includes(draft.status)}>{statusLabel[draft.status]}</Badge>
    <Message text={message || draft.error} error={Boolean(draft.error || (message && !['Saved on this device.', 'Draft synced to your account.'].includes(message)))} />
    {draft.receipt && <Card title={draft.receipt.reference_number}>
      <Text style={s.text}>{draft.status === 'submitted' ? 'The agriculture office received your report.' : 'A report with this reference already exists.'}</Text>
      {draft.status === 'submitted' && draft.analysis && <View style={{ gap: 5 }}>
        <Text style={s.label}>{t('AI Photo Suggestions')}</Text>
        <Message text={({
          prepared: 'Analysis starts after the report reaches CropWatch.',
          waiting: online ? 'Photo analysis request saved for retry on this device.' : 'Analysis will wait for a connection.',
          requested: 'Waiting for analysis', failed: 'Open the submitted report to review and retry photo analysis.',
          cancelled: 'Analysis cancelled',
        })[draft.analysis.state]} />
        {draft.analysis.state === 'waiting' && <Button label="Remove analysis request" tone="quiet" disabled={busy}
          onPress={() => { void run(() => cancelPhoto(draft)); }} />}
      </View>}
      <Button label="Open submitted report" onPress={() => openCase(draft.receipt!.id)} />
    </Card>}
    {draft.status === 'submitted' ? null : <>
      {draft.status === 'conflict' && <Card title="Review the versions">
        <Text style={s.muted}>Your saved copy is below. Check the synced version before replacing yours.</Text>
        <Button label="Check synced version" tone="secondary" disabled={!online || busy || !!draft.receipt}
          onPress={() => { void run(async () => { const value = await findServer(draft); setRemote(value);
            if (!value) setMessage('A synced draft is no longer available. Look in My Reports before starting a new report.'); }); }} />
        {remote && <View style={{ gap: 7 }}>
          <Text style={s.label}>Synced copy · {dateText(remote.updated_at)}</Text>
          <Text style={s.text}>{remote.snapshot.fields.crop || 'Untitled'} · {remote.snapshot.fields.barangay_name || 'Area incomplete'}</Text>
          <Text style={s.muted}>{remote.snapshot.fields.observed_on || 'Date incomplete'} · {remote.snapshot.fields.suspected_type || 'Category incomplete'}</Text>
          <Text style={s.text}>{remote.snapshot.fields.suspected_issue}</Text>
          <Text style={s.text}>{remote.snapshot.fields.description}</Text>
          {remote.snapshot.files.map(file => <Text style={s.muted} key={file.id}>{file.name}</Text>)}
          <Button label="Use the synced copy" disabled={busy} onPress={() => Alert.alert('Replace this device’s draft?', 'The synced version will replace your current fields and file list.',
            [{ text: 'Keep my copy', style: 'cancel' }, { text: 'Use synced copy', onPress: () => { void run(async () => {
              await useServer(draft, remote); fieldsRef.current = remote.snapshot.fields; setFields(remote.snapshot.fields); setRemote(undefined);
            }); } }])} />
        </View>}
      </Card>}
      {blocked ? <Card title="Saved report">
        <Text style={s.text}>{fields.crop || 'Crop incomplete'} · {fields.observed_on || 'Date incomplete'}</Text>
        <Text style={s.muted}>{displayArea || 'Area incomplete'} · {fields.suspected_type || 'Category incomplete'}</Text>
        {!!fields.suspected_issue && <Text style={s.text}>{fields.suspected_issue}</Text>}
        <Text style={s.text}>{fields.description}</Text>
        <Files owner={owner} files={draft.files} change={changeFiles} disabled progress={progress} />
        {draft.status === 'waiting' && <Message text="CropWatch will send this report when you reconnect with the app open." />}
        {draft.status === 'failed' && <View style={s.row}>
          <Button label="Retry submission" disabled={!online || busy} onPress={() => { void run(() => queue(draft)); }} />
          <Button label="Edit saved report" tone="secondary" disabled={busy} onPress={() => {
            setEditingFailed(true);
            setStep(0);
          }} />
        </View>}
      </Card> : <>
        <Card title={steps[step]}>
          <View style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>{steps.map((title, index) =>
            <View key={title} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <View style={{ width: 31, height: 31, borderRadius: 16, backgroundColor: index === step ? colors.pine : colors.sage,
                alignItems: 'center', justifyContent: 'center' }}><Text style={[s.label, index === step && { color: colors.white }]}>{index + 1}</Text></View>
              <Text style={[s.muted, { textAlign: 'center' }]}>{t(title)}</Text>
            </View>)}</View>
          {step === 0 && <>
            <Select label="Crop" value={otherCrop ? 'other' : fields.crop}
              options={[...crops.map(value => ({ value, label: value })), { value: 'other', label: 'Other crop' }]}
              onChange={value => { setOtherCrop(value === 'other'); void update({ crop: value === 'other' ? '' : value }); }} />
            {otherCrop && <Field label="Other crop name" value={fields.crop || ''} maxLength={80} onChangeText={set('crop')} />}
            <Field label="Date observed (YYYY-MM-DD)" value={fields.observed_on || ''} keyboardType="numbers-and-punctuation" maxLength={10} onChangeText={set('observed_on')} placeholder="YYYY-MM-DD" />
            <Select label="Province or Butuan City" value={fields.province_code} options={provinces.map(item => ({ value: item.code, label: item.name }))}
              onChange={value => {
                const group = provinces.find(item => item.code === value);
                void update({ province_code: value, municipality_code: group && 'provinceCode' in group ? value : '', barangay_code: '', barangay_name: '' });
              }} />
            <Select label="City or municipality" value={fields.municipality_code} search options={municipalities.map(item => ({ value: item.code, label: item.name }))}
              disabled={!fields.province_code} onChange={value => { void update({ municipality_code: value, barangay_code: '', barangay_name: '' }); }} />
            <Select label="Barangay suggestions" search options={local.map(item => ({ value: item.code, label: item.name }))}
              value={fields.barangay_code} disabled={!local.length} onChange={value => {
                const item = local.find(area => area.code === value);
                if (item) void update({ barangay_code: item.code, barangay_name: item.name });
              }} />
            <Field label="Barangay name" value={fields.barangay_name || ''} maxLength={120} onChangeText={value => { void update({ barangay_code: '', barangay_name: value }); }} />
            <Field label="Approximate landmark (optional)" value={fields.location_notes || ''} maxLength={300} onChangeText={set('location_notes')} />
            <Text style={s.muted}>A barangay and nearby landmark are enough.</Text>
            <Select label="What do you suspect?" options={typeChoices.map(value => ({ value, label: value }))} value={fields.suspected_type}
              onChange={value => { void update({ suspected_type: value, suspected_issue: '' }); }} />
            {fields.suspected_type === 'Others' && <Field label="Describe the other issue" value={fields.suspected_issue || ''} maxLength={120} onChangeText={set('suspected_issue')} />}
            {fields.suspected_type && fields.suspected_type !== 'Others' && <Field label="Suspected concern (optional)"
              value={fields.suspected_issue || ''} maxLength={120} onChangeText={set('suspected_issue')} />}
            <Text style={s.muted}>Describe what you observed. A Technician records verified findings separately.</Text>
            <Field label="Symptoms (optional)" maxLength={500} value={fields.symptoms || ''} onChangeText={set('symptoms')} />
            <Field label="What did you observe?" multiline maxLength={2000} value={fields.description || ''} onChangeText={set('description')} />
            <VoiceNote description={fields.description || ''} change={set('description')} />
          </>}
          {step === 1 && <>
            <Files owner={owner} files={draft.files} change={changeFiles} disabled={working} onBusyChange={setPreparingFile} guideEnabled={guideEnabled} crop={fields.crop} />
            <ReportPhotoSuggestions owner={owner} crop={fields.crop} files={draft.files} online={online} disabled={busy} selection={draft.analysis}
              change={analysis => edit({ analysis })} />
          </>}
          {step === 2 && <>
            <Text style={s.text}>{fields.crop} · {fields.observed_on}</Text>
            <Text style={s.text}>{displayArea}</Text>
            {!!fields.location_notes && <Text style={s.muted}>{fields.location_notes}</Text>}
            <Badge warm>{fields.suspected_issue || fields.suspected_type}</Badge>
            <Text style={s.text}>{fields.description}</Text>
            {!!fields.symptoms && <Text style={s.muted}>{fields.symptoms}</Text>}
            <Files owner={owner} files={draft.files} change={changeFiles} disabled />
            <Text style={s.muted}>The agriculture office can review the report and its attachments after receiving them.</Text>
            <Text style={s.muted}>{t(draft.analysis ? 'Analysis starts after the report reaches CropWatch.'
              : 'Photo analysis is optional. You can submit this report without it.')}</Text>
            <Message text={online ? 'CropWatch shows a reference number when the server receives the report.'
              : 'Offline. This report will wait on this device until CropWatch reconnects.'} />
          </>}
          <View style={s.row}>
            {step > 0 && <Button label="Previous step" tone="quiet" disabled={busy} onPress={() => setStep(value => value - 1)} />}
            {step < 2 ? <Button label="Continue" disabled={busy} onPress={next} />
              : <Button label={online ? 'Submit report' : 'Queue report'} disabled={busy} onPress={() => {
                const error = validateStep(fields, 0) || validateStep(fields, 1);
                if (error) { setMessage(error); return; }
                void run(() => queue({ ...draft, fields: fieldsRef.current }));
              }} />}
          </View>
        </Card>
        <Button label="Save and close" tone="secondary" disabled={busy} onPress={() => { void run(async () => {
          await edit({ fields: fieldsRef.current }); close();
        }); }} />
        <Button label="Sync draft to my account" tone="quiet" disabled={busy || !online} onPress={() => { void run(async () => {
          await sync({ ...draft, fields: fieldsRef.current }); setMessage('Draft synced to your account.');
        }); }} />
      </>}
      {draft.status !== 'submitting' && <Button label="Discard draft" tone="danger" disabled={busy || (draft.version > 0 && !online)}
        onPress={() => Alert.alert('Discard draft?', 'This removes the saved draft and its device attachments.',
          [{ text: 'Keep draft', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => { void run(() => discard(draft)); } }])} />}
    </>}
  </Page>;
}
