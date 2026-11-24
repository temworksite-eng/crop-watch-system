import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, Text, View } from 'react-native';
import * as Picker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { LocalFile } from './contracts';
import { useCopy } from './copy';
import { eraseFile, holdFile, withPlainFile } from './device';
import { PhotoGuide, cleanTemp, preparePhoto } from './PhotoTools';
import { Badge, Button, Message, Page, Title, colors, errorText, s } from './ui';

const limits: Record<string, number> = {
  'image/jpeg': 5, 'image/png': 5, 'image/webp': 5, 'video/mp4': 20, 'video/webm': 20,
};
const extensionType: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', mp4: 'video/mp4', webm: 'video/webm',
};
type Candidate = { uri: string; name: string; mimeType?: string | null; width?: number; height?: number };
const safeName = (name: string) => name.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) || 'Attachment';
const temp = (uri: string) => uri.startsWith(Paths.cache.uri.replace(/\/?$/, '/'));
const sizeLabel = (size: number) => size < 1024 ** 2 ? Math.max(1, Math.round(size / 1024)) + ' KB' : (size / 1024 ** 2).toFixed(1) + ' MB';

function PreviewVideo({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri);
  return <VideoView player={player} nativeControls style={{ height: 260, backgroundColor: colors.dark }} />;
}

export function Files({ owner, files, change, disabled, progress, guideEnabled = false, crop, onBusyChange }: {
  owner: string; files: LocalFile[]; change: (files: LocalFile[]) => Promise<void>;
  disabled?: boolean; progress?: string; guideEnabled?: boolean; crop?: string; onBusyChange?: (busy: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const t = useCopy();
  const [message, setMessage] = useState('');
  const [info, setInfo] = useState('');
  const [guide, setGuide] = useState<'evidence' | 'rice'>();
  const [optimize, setOptimize] = useState(false);
  const [replacement, setReplacement] = useState<LocalFile>();
  const [preview, setPreview] = useState<{ uri: string; file: LocalFile }>();
  const release = useRef<() => void>(() => {});
  useEffect(() => () => release.current(), []);

  async function hold(assets: Candidate[]) {
    const added: LocalFile[] = [];
    const warnings = [];
    const kept = [];
    const prior = replacement ? files.filter(item => item.id !== replacement.id) : files;
    try {
      let total = prior.reduce((sum, item) => sum + item.size, 0);
      for (const asset of replacement ? assets.slice(0, 1) : assets) {
        const original = new File(asset.uri);
        let copy: File | undefined;
        try {
          let type = asset.mimeType && Object.hasOwn(limits, asset.mimeType)
            ? asset.mimeType : extensionType[asset.name.split('.').at(-1)?.toLowerCase() ?? ''];
          let name = asset.name;
          let file = original;
          const before = original.size;
          if (!before || before > 40 * 1024 ** 2) { warnings.push('Choose a file smaller than 40 MB.'); continue; }
          if (type?.startsWith('image/') && optimize && before >= 450 * 1024) {
            try {
              const result = await preparePhoto(asset.uri, asset.width || 0, asset.height || 0, true);
              copy = new File(result.uri);
              if (copy.size && copy.size < before && copy.size <= limits['image/jpeg'] * 1024 ** 2) {
                file = copy; type = 'image/jpeg'; name = asset.name.replace(/\.[^.]+$/, '') + '-upload.jpg';
                kept.push('Prepared ' + sizeLabel(before) + ' → ' + sizeLabel(copy.size) + ' in ' + result.elapsed + ' ms.');
              }
            } catch { warnings.push('Photo compression was unavailable. CropWatch checked the original attachment.'); }
          }
          const size = file.size;
          if (!type || !size || size > limits[type] * 1024 ** 2) {
            warnings.push(asset.name + ' must be a JPG, PNG, WebP, MP4 or WebM within the attachment limit.');
            continue;
          }
          if (prior.length + added.length >= 6 || total + size > 40 * 1024 ** 2) {
            warnings.push('You can attach up to six files with a combined size of 40 MB.');
            continue;
          }
          added.push(await holdFile(owner, { uri: file.uri, name: safeName(name), type, size }));
          total += size;
        } finally { if (copy) cleanTemp(copy); if (temp(asset.uri)) cleanTemp(original); }
      }
      if (added.length) await change([...prior, ...added]);
    } catch (error) {
      for (const item of added) {
        try { eraseFile(owner, item); } catch { /* Preserve the save error. */ }
      }
      throw error;
    }
    if (added.length) {
      if (replacement) {
        try { eraseFile(owner, replacement); } catch { warnings.push('The previously encrypted file could not be removed.'); }
      }
      setReplacement(undefined);
    }
    setMessage([...new Set(warnings)].join(' '));
    setInfo(kept.join(' '));
  }
  async function run(work: () => Promise<void>) {
    setBusy(true); onBusyChange?.(true); setMessage(''); setInfo('');
    try { await work(); } catch (error) { setMessage(errorText(error)); } finally { setBusy(false); onBusyChange?.(false); }
  }
  const pick = () => run(async () => {
    const result = await Picker.getDocumentAsync({ type: ['image/*', 'video/*'], multiple: !replacement, copyToCacheDirectory: true });
    if (!result.canceled) await hold(result.assets);
  });
  const camera = (video = false) => run(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera access is off. Allow it in Android settings or choose a file from your gallery.');
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: video ? ['videos'] : ['images'], quality: 1, exif: false,
      videoMaxDuration: video ? 180 : undefined });
    if (!result.canceled) await hold(result.assets.map(asset => ({
      ...asset, name: asset.fileName || (video ? 'Crop video.mp4' : 'Crop photo.jpg'),
    })));
  });
  function closePreview() {
    setPreview(undefined); release.current();
  }
  async function openPreview(item: LocalFile) {
    await run(() => withPlainFile(owner, item, file => new Promise<void>(resolve => {
      release.current = resolve; setPreview({ uri: file.uri, file: item });
    })));
  }
  return <View style={{ gap: 8 }}>
    <Text style={s.label}>Photos and videos</Text>
    <Text style={s.muted}>Images up to 5 MB. Videos up to 20 MB and 3 minutes. Up to 40 MB total.</Text>
    {files.map(item => <View key={item.id} style={{ gap: 5, paddingVertical: 6 }}>
      <Text style={s.text}>{item.name} · {sizeLabel(item.size)}</Text>
      <Badge warm={Boolean(item.error || (!item.stageId && !item.local))}>
        {t(item.error && !item.local && !item.stageId ? 'Attachment unavailable' : item.local ? 'On this device' : item.stageId ? 'Uploaded for this draft' : 'No local copy')}
      </Badge>
      <View style={s.row}>
        {item.local && <Button label="Preview" icon="photo" tone="secondary" disabled={busy} onPress={() => { void openPreview(item); }} />}
        {!disabled && <>
          <Button label="Replace" tone="quiet" disabled={busy} onPress={() => setReplacement(item)} />
          <Button label="Remove" tone="quiet" disabled={busy} onPress={() => Alert.alert('Remove attachment?', item.name, [
            { text: 'Keep file', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => {
              void run(async () => { await change(files.filter(file => file.id !== item.id)); eraseFile(owner, item); setReplacement(undefined); });
            } },
          ])} />
        </>}
      </View>
      <Message text={item.error} error />
    </View>)}
    {!disabled && <>
      {replacement && <View style={s.row}><Badge warm>Replacing {replacement.name}</Badge>
        <Button label="Cancel replacement" tone="quiet" onPress={() => setReplacement(undefined)} /></View>}
      <Button label={optimize ? 'Upload compressed copies ✓' : 'Use compressed copies for upload'} tone="quiet"
        disabled={busy} onPress={() => setOptimize(!optimize)} />
      {optimize && <Text style={s.muted}>The gallery file stays as it is. Preview the upload copy to check that symptoms are visible.</Text>}
      <Button label={busy && !preview ? 'Preparing attachments…' : 'Add photos or videos'} icon="photo" tone="secondary"
        onPress={() => { void pick(); }} disabled={busy || (!replacement && files.length >= 6)} />
      <Button label="Take a photo" tone="secondary" onPress={() => { void camera(); }} disabled={busy || (!replacement && files.length >= 6)} />
      <Button label="Record a video" tone="secondary" onPress={() => { void camera(true); }} disabled={busy || (!replacement && files.length >= 6)} />
      {guideEnabled && <Button label="Open photography guide" tone="quiet" onPress={() => setGuide('evidence')} disabled={busy || (!replacement && files.length >= 6)} />}
      {crop?.trim().toLowerCase() === 'rice' && <Button label="Open rice photo scanner" tone="secondary" icon="leaf"
        onPress={() => setGuide('rice')} disabled={busy || (!replacement && files.length >= 6)} />}
    </>}
    {guide && <PhotoGuide scanner={guide === 'rice'} onClose={() => setGuide(undefined)}
      gallery={() => { setGuide(undefined); void pick(); }} ordinary={() => { setGuide(undefined); void camera(); }}
      onKeep={asset => { setGuide(undefined); void run(() => hold([{ ...asset, mimeType: 'image/jpeg', name: 'Guided crop photo.jpg' }])); }} />}
    {preview && <Modal visible animationType="slide" onRequestClose={closePreview}><SafeAreaView style={s.safe}>
      <Page><Title title={preview.file.name} />
        {preview.file.type.startsWith('video/') ? <PreviewVideo uri={preview.uri} /> :
          <Image source={{ uri: preview.uri }} cachePolicy="none" contentFit="contain" accessibilityLabel={preview.file.name}
            style={{ height: 320, width: '100%', backgroundColor: colors.sage, borderRadius: 14 }} />}
        <Button label="Close preview" onPress={closePreview} />
      </Page>
    </SafeAreaView></Modal>}
    <Message text={progress || message || info} error={Boolean(message && !progress)} />
  </View>;
}
