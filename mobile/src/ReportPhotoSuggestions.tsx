import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { api } from './api';
import { loadCache, storeCache } from './device';
import { useCopy } from './copy';
import type { DraftAnalysis, LocalFile, PhotoOffer } from './contracts';
import { Button, Message, Select, s } from './ui';

const lifetime = 24 * 60 * 60_000;
const offerKey = 'photo-suggestion-offer';

export function ReportPhotoSuggestions({ owner, crop, files, online, disabled, selection, change }: {
  owner: string; crop?: string; files: LocalFile[]; online: boolean; disabled: boolean;
  selection?: DraftAnalysis; change: (value?: DraftAnalysis) => Promise<void>;
}) {
  const t = useCopy();
  const [offer, setOffer] = useState<PhotoOffer>();
  const [fileId, setFileId] = useState(selection?.fileId ?? '');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const supported = crop?.trim().toLowerCase() === 'rice';
  const photos = files.filter(file => file.type.startsWith('image/'));

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      setFailed(false);
      if (!supported) return;
      setLoading(true);
      try {
        const result = online ? await api<PhotoOffer>(owner, '/photo-suggestions', { signal: controller.signal })
          : (await loadCache<PhotoOffer>(owner, offerKey, lifetime))?.data;
        if (controller.signal.aborted) return;
        setOffer(result);
        if (online && result) await storeCache(owner, offerKey, result).catch(() => undefined);
      } catch {
        if (!controller.signal.aborted) { setFailed(true); setOffer(undefined); }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void check();
    return () => controller.abort();
  }, [owner, online, supported, attempt]);

  async function save(value?: DraftAnalysis) {
    setSaving(true);
    setFailed(false);
    try { await change(value); }
    catch { setFailed(true); }
    finally { setSaving(false); }
  }

  return <View style={{ gap: 8 }}>
    <Text accessibilityRole="header" style={s.label}>{t('AI Photo Suggestions')}</Text>
    <Text style={s.muted}>{t('Any possible match is unverified until a Technician reviews the report.')}</Text>
    {!supported ? <Message text="Photo analysis currently supports rice leaves only." /> : selection ?
      <>
        <Text style={s.text}>{photos.find(item => item.id === selection.fileId)?.name || t('Report photo')}</Text>
        <Message text="Analysis starts after the report reaches CropWatch." />
        <Button label="Remove analysis request" tone="quiet" disabled={disabled || saving} onPress={() => { void save(); }} />
      </> : <>
        {loading && <Message text="Checking photo analysis availability…" />}
        {!loading && !offer?.available && <Message text={online ? 'Photo analysis is temporarily unavailable.'
          : 'Connect to check photo analysis availability.'} />}
        {offer?.available && offer.model && <>
          {!offer.model.suggestions_available && <Message text="This research model has not passed validation for suggestions." />}
          {!photos.length ? <Message text="Take or add a photo above to prepare analysis." /> : <>
            <Select label="Select report photo" value={fileId} options={photos.map(item => ({ value: item.id, label: item.name }))}
              onChange={setFileId} translateOptions={false} />
            <Message text={online ? 'Analysis starts after the report reaches CropWatch.' : 'Analysis will wait for a connection.'} />
            <Button label="Review photo consent" tone="secondary" disabled={disabled || saving || !photos.some(item => item.id === fileId)}
              onPress={() => {
                const version = offer.model?.version;
                if (!version) return;
                Alert.alert(t('Optional photo research consent'), t('Allow analysis of this photo for this report. Training requires separate consent.'), [
                  { text: t('Cancel'), style: 'cancel' },
                  { text: t('Continue'), onPress: () => { void save({ fileId, modelVersion: version, requestId: randomUUID(), state: 'prepared' }); } },
                ]);
              }} />
          </>}
        </>}
      </>}
    {failed && <Button label="Retry" tone="quiet" disabled={loading || saving} onPress={() => setAttempt(value => value + 1)} />}
  </View>;
}
