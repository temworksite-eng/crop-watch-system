import { FieldContext } from './FieldContext';
import { Text } from './Typography';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, View, ScrollView, useWindowDimensions } from 'react-native';
import { Pressable } from './Interactions';
import geography from '../assets/caraga.json';
import { barangayNameRequired, barangayVerificationNote, inspectBarangay } from '../../public/assets/location-data.js';
import type { Draft, Fields, LocalFile, ServerDraft } from './contracts';
import { useDates, useCopy } from './copy';
import { VoiceNote } from './VoiceNote';
import { FieldLens } from './FieldLens';
import { StudyReport } from './FieldStudy';
import { rice } from '../../public/assets/fieldlens-study.js';
import { Files } from './Files';
import { canCoach } from '../../public/assets/fieldlens-coach.js';
import { observationInput } from './observation';
import { FarmerCoach, ObservationGuide } from './evidence-coach';
import { ActionGrid, Badge, Button, Card, Field, Message, Page, Select, Title, colors, errorText, s } from './ui';

const provinces = [...geography.provinces, ...geography.municipalities.filter(item => item.provinceCode === null)];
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
    if (!provinces.some(item => item.code === fields.province_code)) return 'Choose a Caraga province or the City of Butuan.';
    const municipality = geography.municipalities.find(item => item.code === fields.municipality_code);
    if (!municipality || (municipality.provinceCode ?? municipality.code) !== fields.province_code) {
      return 'Choose a city or municipality in the selected area.';
    }
    const local = geography.barangays.filter(item => item.municipalityCode === municipality.code);
    const address = inspectBarangay(local, fields.barangay_name, fields.barangay_code);
    if (address.error || address.incomplete) return address.error || barangayNameRequired;
  }
  if (step === 1) {
    if ((fields.description || '').trim().length < 10) return 'Describe what you observed in at least 10 characters.';
  }
}

export function DraftList({ folders, drafts, online, refresh, create, open, syncedCount }: {
  folders:()=>void; drafts: Draft[]; online: boolean; refresh: () => Promise<void>; create: () => void; open: (id: string) => void; syncedCount: number;
}) {
  const dateText = useDates();
  const t = useCopy();
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  return <Page>
    <Title title="Report an incident" subtitle="Describe a suspected crop problem for the Municipal Agriculture Office." />
    <Button label="Start a report" onPress={create} />
    <Button label="Archive and trash" icon="archive" tone="quiet" onPress={folders} />
    <Card title="Drafts and uploads">
      <Text style={s.muted}>{t(online ? 'Open a saved draft below. Check your account for additional drafts.' : 'You can keep working on saved drafts while offline.')}</Text>
      <Button label={busy ? 'Checking synced drafts…' : 'Check synced drafts'} tone="secondary" disabled={!online || busy}
        onPress={async () => { setBusy(true); setFeedback(''); try { await refresh(); setFeedback('Synced drafts checked.'); }
          catch (error) { setFeedback(errorText(error)); } finally { setBusy(false); } }} />
      <Message text={feedback} />
      {!drafts.length && <Text style={s.muted}>{t("No drafts saved on this device.")}</Text>}
      {syncedCount >= 50 && <Text style={s.muted}>{t("Showing your most recent 50 synced drafts.")}</Text>}
    </Card>
    {drafts.map(draft => <Card key={draft.id} title={draft.fields.crop?.trim() || 'Untitled incident'}>
      <Badge warm={['failed', 'conflict', 'waiting'].includes(draft.status)}>{t(statusLabel[draft.status])}</Badge>
      <Text style={s.muted}>{draft.receipt?.reference_number || dateText(draft.savedAt)}{draft.version > 0 && !draft.pending && draft.files.every(file => file.stageId) ? ' · ' + t('Synced') : ''}</Text>
      <Button label={draft.status === 'submitted' ? 'View receipt' : 'Open draft'} tone="secondary" onPress={() => open(draft.id)} />
    </Card>)}
  </Page>;
}

export function Report({ owner, study, coach, draft, online, progress, edit, close, sync, queue, moveDraft, findServer, useServer, openCase }: {
  owner: string; study?: boolean; coach?: 'all' | 'non-rice'; draft: Draft; online: boolean; progress?: string;
  edit: (changes: Partial<Pick<Draft, 'fields' | 'files'>>) => Promise<void>; close: () => void;
  sync: (draft: Draft) => Promise<void>; queue: (draft: Draft) => Promise<void>;
  moveDraft: (draft: Draft, folder:'archive'|'trash') => Promise<void>; findServer: (draft: Draft) => Promise<ServerDraft | undefined>;
  useServer: (draft: Draft, server: ServerDraft) => Promise<void>; openCase: (id: string) => void;
}) {
  const dateText = useDates();
  const t = useCopy();
  const [step, setStep] = useState(0);
  const { width, fontScale } = useWindowDimensions();
  const largeText = (width - 60) / fontScale < 242;
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    Keyboard.dismiss();
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [step, draft.status]);
  const [otherCrop, setOtherCrop] = useState(!!draft.fields.crop && !crops.includes(draft.fields.crop));
  const [fields, setFields] = useState<Fields>(draft.fields);
  const fieldsRef = useRef(fields);
  const [guidedEdit,setGuidedEdit]=useState(false);
  const checks=useRef(new Map<string,string>());
  const coaching=!draft.attempted && canCoach(fields.crop,coach,!!study || !online);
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
  const [choosingArea,setChoosingArea] = useState(false);
  const region = useRef({ card: 0, field: 0 });
  useEffect(() => {
    if (!choosingArea) return;
    const reveal = () => scroll.current?.scrollTo({
      y: Math.max(0, region.current.card + region.current.field - 14), animated: false,
    });
    const listener = Keyboard.addListener('keyboardDidShow', reveal);
    const frame = requestAnimationFrame(reveal);
    return () => { listener.remove(); cancelAnimationFrame(frame); };
  }, [choosingArea]);
  const local = geography.barangays.filter(item => item.municipalityCode === fields.municipality_code);
  const areaQuery = (fields.barangay_name || '').trim().toLocaleLowerCase();
  const suggestions = local.filter(area => area.name.toLocaleLowerCase().includes(areaQuery));
  const address = inspectBarangay(local, fields.barangay_name, fields.barangay_code);
  const verificationNote = local.length && !address.error && !address.incomplete && !address.match
    ? barangayVerificationNote(geography.barangays, fields.municipality_code || '', address.name) : '';
  const displayArea = [
    address.name, municipalities.find(item => item.code === fields.municipality_code)?.name,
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
    if (error) { setMessage(error); scroll.current?.scrollTo({ y: 0, animated: true }); return; }
    setGuidedEdit(false);
    setMessage(''); setStep(value => value + 1);
  }
  const set = (key: keyof Fields) => (value: string) => { void update({ [key]: value }); };
  const changeFiles = (files: LocalFile[]) => edit({ files });

  return <Page scrollRef={scroll}>
    <Title title={draft.status === 'submitted' ? 'Report received' : 'Report an incident'}
      subtitle={draft.status !== 'saved' ? undefined : draft.version > 0 && !draft.pending && draft.files.every(file => file.stageId)
        ? 'Draft synced to your account.' : 'Edits are saved automatically on this phone.'} />
    <Badge warm={['failed', 'conflict', 'waiting'].includes(draft.status)}>{t(statusLabel[draft.status])}</Badge>
    <Message text={message || draft.error} error={Boolean(draft.error || (message && !['Saved on this device.', 'Draft synced to your account.'].includes(message)))} />
    {draft.receipt && <Card title={draft.receipt.reference_number}>
      <Text style={s.text}>{t(draft.status === 'submitted' ? 'The agriculture office received your report.' : 'A report with this reference already exists.')}</Text>
      <Button label="Open submitted report" onPress={() => openCase(draft.receipt!.id)} />
    </Card>}
    {draft.status === 'submitted' ? null : <>
      {draft.status === 'conflict' && <Card title="Review the versions">
        <Text style={s.muted}>{t("Your saved copy is below. Check the synced version before replacing yours.")}</Text>
        <Button label="Check synced version" tone="secondary" disabled={!online || busy || !!draft.receipt}
          onPress={() => { void run(async () => { const value = await findServer(draft); setRemote(value);
            if (!value) setMessage('A synced draft is no longer available. Look in My Reports before starting a new report.'); }); }} />
        {remote && <View style={{ gap: 7 }}>
          <Text style={s.label}>{t("Synced copy")} · {dateText(remote.updated_at)}</Text>
          <Text style={s.text}>{remote.snapshot.fields.crop || t('Untitled')} · {remote.snapshot.fields.barangay_name || t('Area incomplete')}</Text>
          <Text style={s.muted}>{remote.snapshot.fields.observed_on ? dateText(remote.snapshot.fields.observed_on) : t('Date incomplete')}</Text>
          <Text style={s.text}>{remote.snapshot.fields.description}</Text>
          {remote.snapshot.files.map(file => <Text style={s.muted} key={file.id}>{file.name}</Text>)}
          <Button label="Use the synced copy" disabled={busy} onPress={() => Alert.alert(t('Replace this device’s draft?'), t('The synced version will replace your current fields and file list.'),
            [{ text: t('Keep my copy'), style: 'cancel' }, { text: t('Use synced copy'), onPress: () => { void run(async () => {
              await useServer(draft, remote); fieldsRef.current = remote.snapshot.fields; setFields(remote.snapshot.fields); setRemote(undefined);
            }); } }])} />
        </View>}
      </Card>}
      {blocked ? <Card title="Saved report">
        <Text style={s.text}>{fields.crop || t('Crop incomplete')} · {fields.observed_on ? dateText(fields.observed_on) : t('Date incomplete')}</Text>
        <Text style={s.muted}>{displayArea || t('Area incomplete')}</Text>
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
        <Card title={steps[step]} onLayout={e => { region.current.card = e.nativeEvent.layout.y; }}>
          <View accessible accessibilityRole="progressbar" accessibilityLabel={t(steps[step])}
            accessibilityValue={{ min: 1, now: step + 1, max: steps.length,
              text: t('Step {step} of {total}', { step: step + 1, total: steps.length }) }}
            style={{ flexDirection: 'row', gap: 7, alignItems: 'flex-start' }}>{steps.map((title, index) =>
            <View key={title} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <View style={{ width: 31, height: 31, borderRadius: 16, backgroundColor: index === step ? colors.pine : colors.sage,
                alignItems: 'center', justifyContent: 'center' }}><Text style={[s.label, index === step && { color: colors.white }]}>{index + 1}</Text></View>
              <Text style={[s.muted, { textAlign: 'center' }]}>{t(title)}</Text>
            </View>)}</View>
          {step === 0 && <>
            <View style={{flexDirection: largeText ? 'column' : 'row', gap: 9, alignItems: largeText ? 'stretch' : 'flex-end'}}>
              <View style={!largeText && {flex: 1, minWidth: 0}}>
                <Select label="Crop" compact value={otherCrop ? 'other' : fields.crop}
                  options={[...crops.map(value => ({ value, label: value })), { value: 'other', label: 'Other crop' }]}
                  onChange={value => { setOtherCrop(value === 'other'); void update({ crop: value === 'other' ? '' : value }); }} />
              </View>
              <View style={!largeText && {flex: 1.1, minWidth: 0}}>
                <Field label="Date observed" compact value={fields.observed_on || ''} keyboardType="number-pad"
                  accessibilityLabel="Date observed (YYYY-MM-DD)" selectTextOnFocus maxLength={10}
                  onChangeText={value => set('observed_on')(observationInput(value))} placeholder="YYYY-MM-DD" />
              </View>
            </View>
            {otherCrop && <Field label="Other crop name" value={fields.crop || ''} maxLength={80} onChangeText={set('crop')} />}
            <Select label="Province or Butuan City" value={fields.province_code} options={provinces.map(item => ({ value: item.code, label: item.name }))}
              onChange={value => {
                const group = provinces.find(item => item.code === value);
                void update({ province_code: value, municipality_code: group && 'provinceCode' in group ? value : '', barangay_code: '', barangay_name: '' });
              }} />
            <Select label="City or municipality" value={fields.municipality_code} search options={municipalities.map(item => ({ value: item.code, label: item.name }))}
              disabled={!fields.province_code} onChange={value => { void update({ municipality_code: value, barangay_code: '', barangay_name: '' }); }} />
            <View style={s.field} onLayout={e => { region.current.field = e.nativeEvent.layout.y; }}>
              <Field label="Barangay" value={fields.barangay_name || ''} maxLength={120} editable={!!fields.municipality_code}
                onFocus={() => setChoosingArea(true)} onBlur={() => setChoosingArea(false)}
                onChangeText={value => {
                  setChoosingArea(true);
                  void update({ barangay_code: '', barangay_name: value });
                }} />
              {(!address.match || choosingArea) && !!suggestions.length &&
                <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{maxHeight:154}}
                  contentContainerStyle={{gap:4}}>
                  {suggestions.map(area => <Pressable key={area.code} accessibilityRole="button"
                    onPress={() => {
                      setChoosingArea(false);
                      Keyboard.dismiss();
                      void update({barangay_code:area.code,barangay_name:area.name});
                    }} style={{backgroundColor:colors.sage,borderRadius:11,padding:12,minHeight:48}}>
                    <Text style={s.text}>{area.name}</Text>
                  </Pressable>)}
                </ScrollView>}
            </View>
            <Message text={verificationNote} />
            {guidedEdit && coaching && <ObservationGuide text={fields.description||''}/>}
            <VoiceNote description={fields.description || ''} change={set('description')} />
            {study && online && rice(fields.crop || '')
              ? <StudyReport owner={owner} id={draft.id} crop={fields.crop || ''} description={fields.description || ''} change={set('description')}/>
              : <FieldLens crop={fields.crop || ''} description={fields.description || ''} change={set('description')} />}
            <FieldContext owner={owner} code={fields.municipality_code} online={online} />
          </>}
          {step === 1 && <>
            <Files owner={owner} files={draft.files} change={changeFiles} fieldLens disabled={working} onBusyChange={setPreparingFile}
              onPhotoCheck={coaching?(id,hint)=>checks.current.set(id,hint):undefined}/>
          </>}
          {step === 2 && <>
            <Text style={s.text}>{fields.crop} · {dateText(fields.observed_on)}</Text>
            <Text style={s.text}>{displayArea}</Text>
            <Message text={verificationNote} />
            <Text style={s.text}>{fields.description}</Text>
            {coaching && <FarmerCoach owner={owner} text={fields.description||''} files={draft.files} checks={checks.current}
              busy={busy} edit={()=>{setGuidedEdit(true);setStep(0);}} manage={()=>setStep(1)}/>}
            <Files owner={owner} files={draft.files} change={changeFiles} disabled />
            <Text style={s.muted}>{t("The agriculture office can review the report and its attachments after receiving them.")}</Text>
            <Message text={online ? 'CropWatch shows a reference number when the server receives the report.'
              : 'Offline. This report will wait on this device until CropWatch reconnects.'} />
          </>}
          <ActionGrid>
            {step > 0 && <Button label="Previous step" tone="quiet" disabled={busy} onPress={() => setStep(value => value - 1)} />}
            {step < 2 ? <Button label="Continue" disabled={busy} onPress={next} />
              : <Button label={online ? 'Submit report' : 'Queue report'} disabled={busy} onPress={() => {
                const error = validateStep(fields, 0) || validateStep(fields, 1);
                if (error) { setMessage(error); scroll.current?.scrollTo({ y: 0, animated: true }); return; }
                void run(() => queue({ ...draft, fields: fieldsRef.current }));
              }} />}
          </ActionGrid>
        </Card>
        <ActionGrid>
          <Button label="Save and close" tone="secondary" disabled={busy} onPress={() => { void run(async () => {
            await edit({ fields: fieldsRef.current }); close();
          }); }} />
          <Button label="Sync draft to my account" tone="quiet" disabled={busy || !online} onPress={() => { void run(async () => {
            await sync({ ...draft, fields: fieldsRef.current }); setMessage('Draft synced to your account.');
          }); }} />
        </ActionGrid>
      </>}
      {draft.status !== 'submitting' && <ActionGrid>
        {(['archive','trash'] as const).map(folder=><Button key={folder} icon={folder} tone="quiet"
          label={folder==='archive'?'Archive':'Move to trash'} disabled={busy}
          onPress={()=>void run(()=>moveDraft({...draft,fields:blocked?draft.fields:fieldsRef.current},folder))} />)}
      </ActionGrid>}
    </>}
  </Page>;
}
