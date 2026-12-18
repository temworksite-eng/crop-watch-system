import { Text } from './Typography';
import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, View } from 'react-native';
import * as Picker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { File, Paths } from 'expo-file-system';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { LocalFile } from './contracts';
import { useCopy } from './copy';
import { eraseFile, holdFile, withCameraPhoto, withPlainFile } from './device';
import { checkLocalPhoto, cleanTemp, preparePhoto } from './PhotoTools';
import { GuidedCamera } from './GuidedCamera';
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

export function Files({ owner, files, change, disabled, progress, onBusyChange, fieldLens = false, onPhotoCheck }: {
  onPhotoCheck?: (id:string,hint:string)=>void;
  owner: string; files: LocalFile[]; change: (files: LocalFile[]) => Promise<void>;
  disabled?: boolean; progress?: string; onBusyChange?: (busy: boolean) => void; fieldLens?: boolean;
}) {
  const [guided, setGuided] = useState(false);
  const [hints, setHints] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const t = useCopy();
  const [message, setMessage] = useState('');
  const [info, setInfo] = useState('');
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
              const result = await preparePhoto(asset.uri, asset.width || 0, asset.height || 0);
              copy = new File(result.uri);
              if (copy.size && copy.size < before && copy.size <= limits['image/jpeg'] * 1024 ** 2) {
                file = copy; type = 'image/jpeg'; name = asset.name.replace(/\.[^.]+$/, '') + '-upload.jpg';
                kept.push(t('Prepared {oldSize} → {size}.', { oldSize:sizeLabel(before), size:sizeLabel(copy.size) }));
              }
            } catch { warnings.push('Photo compression was unavailable. CropWatch checked the original attachment.'); }
          }
          const size = file.size;
          if (!type || !size || size > limits[type] * 1024 ** 2) {
            warnings.push(t('{file} must be a JPG, PNG, WebP, MP4 or WebM within the attachment limit.', { file: asset.name }));
            continue;
          }
          if (prior.length + added.length >= 6 || total + size > 40 * 1024 ** 2) {
            warnings.push('You can attach up to six files with a combined size of 40 MB.');
            continue;
          }
          const item = await holdFile(owner, { uri: file.uri, name: safeName(name), type, size });
          added.push(item);
          if (fieldLens && type.startsWith('image/')) {
            const hint = await checkLocalPhoto(file.uri);
            onPhotoCheck?.(item.id,hint);
            if (hint) setHints(current => ({ ...current, [item.id]: hint }));
          }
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
    setMessage([...new Set(warnings)].join('\n'));
    setInfo(kept.join('\n'));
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
  const guide = () => run(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Camera access is off. Allow it in Android settings or choose a file from your gallery.');
    setGuided(true);
  });
  function saveGuidedPhoto(base64: string) {
    setGuided(false);
    void run(() => withCameraPhoto(base64, photo =>
      hold([{ uri: photo.uri, name: 'Crop photo.jpg', mimeType: 'image/jpeg' }])));
  }
  function closePreview() {
    setPreview(undefined); release.current();
  }
  async function openPreview(item: LocalFile) {
    await run(() => withPlainFile(owner, item, file => new Promise<void>(resolve => {
      release.current = resolve; setPreview({ uri: file.uri, file: item });
      if (fieldLens && item.type.startsWith('image/') && !hints[item.id]) {
        void checkLocalPhoto(file.uri).then(hint => {
          onPhotoCheck?.(item.id,hint);
          setHints(current => ({ ...current, [item.id]: hint }));
        });
      }
    })));
  }
  return <View style={{ gap: 8 }}>
    <Text style={s.label}>{t("Photos and videos")}</Text>
    <Text style={s.muted}>{t("Images up to 5 MB. Videos up to 20 MB and 3 minutes. Up to 40 MB total.")}</Text>
    {files.map(item => <View key={item.id} style={{ gap: 5, paddingVertical: 6 }}>
      <Text style={s.text}>{item.name} · {sizeLabel(item.size)}</Text>
      {!!hints[item.id] && <Text style={s.muted}>FieldLens · {t(hints[item.id])}</Text>}
      <Badge warm={Boolean(item.error || (!item.stageId && !item.local))}>
        {t(item.error && !item.local && !item.stageId ? 'Attachment unavailable' : item.local ? 'On this device' : item.stageId ? 'Uploaded for this draft' : 'No local copy')}
      </Badge>
      <View style={s.row}>
        {item.local && <Button label="Preview" icon="photo" tone="secondary" disabled={busy} onPress={() => { void openPreview(item); }} />}
        {!disabled && <>
          <Button label="Replace" tone="quiet" disabled={busy} onPress={() => setReplacement(item)} />
          <Button label="Remove" tone="quiet" disabled={busy} onPress={() => Alert.alert(t('Remove attachment?'), item.name, [
            { text: t('Keep file'), style: 'cancel' }, { text: t('Remove'), style: 'destructive', onPress: () => {
              void run(async () => { await change(files.filter(file => file.id !== item.id)); eraseFile(owner, item); setReplacement(undefined); });
            } },
          ])} />
        </>}
      </View>
      <Message text={item.error} error />
    </View>)}
    {!disabled && <>
      {replacement && <View style={s.row}><Badge warm>{t('Replacing {name}', { name: replacement.name })}</Badge>
        <Button label="Cancel replacement" tone="quiet" onPress={() => setReplacement(undefined)} /></View>}
      <Button label="Use compressed copies for upload" selected={optimize} tone={optimize ? 'secondary' : 'quiet'}
        disabled={busy} onPress={() => setOptimize(!optimize)} />
      {optimize && <Text style={s.muted}>{t("The gallery file stays as it is. Preview the upload copy to check that symptoms are visible.")}</Text>}
      <Button label={busy && !preview ? 'Preparing attachments…' : 'Add photos or videos'} icon="photo" tone="secondary"
        onPress={() => { void pick(); }} disabled={busy || (!replacement && files.length >= 6)} />
      <Button label="Take a photo" tone="secondary" onPress={() => { void camera(); }} disabled={busy || (!replacement && files.length >= 6)} />
      {fieldLens && <Button label="FieldLens · AR framing" tone="secondary" onPress={() => { void guide(); }}
        disabled={busy || (!replacement && files.length >= 6)} />}
      <Button label="Record a video" tone="secondary" onPress={() => { void camera(true); }} disabled={busy || (!replacement && files.length >= 6)} />
    </>}
    {guided && !disabled && <GuidedCamera close={() => setGuided(false)} save={saveGuidedPhoto}
      fail={() => { setGuided(false); setMessage('Guided camera unavailable. Use Take a photo or choose a file.'); }} />}
    {preview && <Modal visible animationType="slide" onRequestClose={closePreview}><SafeAreaView style={s.safe}>
      <Page><Title title={preview.file.name} />
        {preview.file.type.startsWith('video/') ? <PreviewVideo uri={preview.uri} /> :
          <Image source={{ uri: preview.uri }} cachePolicy="none" contentFit="contain" accessibilityLabel={preview.file.name}
            style={{ height: 320, width: '100%', backgroundColor: colors.sage, borderRadius: 14 }} />}
        {!!hints[preview.file.id] && <Text style={s.muted}>FieldLens · {t(hints[preview.file.id])}</Text>}
        <Button label="Close preview" onPress={closePreview} />
      </Page>
    </SafeAreaView></Modal>}
    <Message text={progress || message || info} error={Boolean(message && !progress)} />
  </View>;
}
