import { useEffect, useRef, useState } from 'react';
import { AppState, Image as NativeImage, Linking, Modal, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { decode } from 'jpeg-js';
import { inspectPlantFrame, qualityLabels, alignmentLabels } from './plant-frame';
import { useCopy } from './copy';
import { Button, Message, Page, Select, Title, colors, errorText, s } from './ui';

export const photoGuidance = [
  { value: 'whole', label: 'Whole plant', tip: 'Fit the entire plant in the frame. Include enough background to show its growth stage.' },
  { value: 'leaf', label: 'Affected leaf surface', tip: 'Fill the frame with a leaf and keep the affected area in focus.' },
  { value: 'underside', label: 'Leaf underside', tip: 'Show the reverse side of the affected leaf without covering the affected area.' },
  { value: 'stem', label: 'Stem', tip: 'Show the affected section and where it sits on the plant.' },
  { value: 'fruit', label: 'Fruit or grain symptoms', tip: 'Keep the affected part in the middle and capture the edge of the visible damage.' },
  { value: 'nearby', label: 'Nearby affected plants', tip: 'Step back to show how damage is distributed across plants.' },
  { value: 'scale', label: 'Size reference', tip: 'Place a clean ruler beside the affected area when it is safe to do so.' },
];

export function cleanTemp(file: File) {
  try { if (file.exists) file.delete(); } catch { /* App startup also clears CropWatch upload scratch. */ }
}

export async function preparePhoto(uri: string, width: number, height: number, compress: boolean) {
  const started = Date.now();
  const limit = compress ? 1920 : 128;
  const dimensions = width > 0 && height > 0 ? { width, height } : await NativeImage.getSize(uri);
  if (dimensions.width * dimensions.height > 40_000_000) throw new Error('Choose a smaller crop photo for on-device processing.');
  let source = ImageManipulator.manipulate(uri);
  if (Math.max(dimensions.width, dimensions.height) > limit) {
    source = source.resize(dimensions.width >= dimensions.height ? { width: limit } : { height: limit });
  }
  const rendered = await source.renderAsync();
  const result = await rendered.saveAsync({ compress: compress ? 0.86 : 0.9, format: SaveFormat.JPEG, base64: !compress });
  return { ...result, elapsed: Date.now() - started };
}

async function inspect(uri: string) {
  const sampled = await preparePhoto(uri, 0, 0, false);
  try {
    if (!sampled.base64) throw new Error('Automatic quality checks are unavailable.');
    const buffer = Uint8Array.from(atob(sampled.base64), character => character.charCodeAt(0));
    const { width, height, data } = decode(buffer, { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 8 });
    return inspectPlantFrame(data, width, height);
  } finally { cleanTemp(new File(sampled.uri)); }
}

type CropPhoto = { uri: string; width: number; height: number };

export function PhotoGuide({ onClose, onKeep, ordinary, gallery, scanner }: {
  onClose: () => void; onKeep: (photo: CropPhoto) => void; ordinary: () => void; gallery: () => void; scanner: boolean;
}) {
  const t = useCopy();
  const { height } = useWindowDimensions();
  const camera = useRef<CameraView>(null);
  const alive = useRef(true);
  const locked = useRef(false);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [choice, setChoice] = useState(scanner ? 'leaf' : 'whole');
  const [ready, setReady] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [live, setLive] = useState(false);
  const [torch, setTorch] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<CropPhoto>();
  const [frame, setFrame] = useState<Awaited<ReturnType<typeof inspect>>>();
  const [warnings, setWarnings] = useState<string[]>([]);
  useEffect(() => {
    alive.current = true;
    const subscription = AppState.addEventListener('change', state => {
      setForeground(state === 'active');
      if (state !== 'active') { setReady(false); setTorch(false); }
      else void getPermission().catch(() => undefined);
    });
    return () => { alive.current = false; subscription.remove(); };
  }, [getPermission]);

  useEffect(() => {
    if (!live || !ready || !foreground || photo || busy || unavailable) return;
    let present = true;
    let timer: ReturnType<typeof setTimeout>;
    async function sample() {
      if (!present) return;
      if (!locked.current && camera.current) {
        locked.current = true;
        let result: CropPhoto | undefined;
        try {
          result = await camera.current.takePictureAsync({ quality: 0.16, shutterSound: false, exif: false, pictureRef: false });
          if (result && present) {
            const view = await inspect(result.uri);
            if (present) setFrame(view);
          }
        } catch {
          if (present) { setLive(false); setFrame(undefined); setError('Live guidance is unavailable. You can still take a photo.'); }
        } finally {
          if (result) cleanTemp(new File(result.uri));
          locked.current = false;
        }
      }
      if (present) timer = setTimeout(sample, 2200);
    }
    timer = setTimeout(sample, 600);
    return () => { present = false; clearTimeout(timer); };
  }, [live, ready, foreground, photo, busy, unavailable]);

  function abandon() {
    if (photo) cleanTemp(new File(photo.uri));
    onClose();
  }
  async function take() {
    if (locked.current || !camera.current) return;
    locked.current = true;
    setBusy(true); setError(''); setWarnings([]); setFrame(undefined);
    try {
      const image = await camera.current.takePictureAsync({ quality: 0.93, exif: false, shutterSound: false });
      if (!image?.uri) throw new Error('CropWatch could not capture the photo.');
      if (!alive.current) { cleanTemp(new File(image.uri)); return; }
      setPhoto(image); setReady(false);
      try {
        const result = await inspect(image.uri);
        if (alive.current) setWarnings(result.quality.map(value => qualityLabels[value]));
      } catch { if (alive.current) setWarnings(['Automatic quality checks are unavailable. Check focus and lighting before keeping this photo.']); }
    } catch (failure) { if (alive.current) setError(errorText(failure)); }
    finally { locked.current = false; if (alive.current) setBusy(false); }
  }
  function leaveWith(fallback: () => void) {
    if (photo) cleanTemp(new File(photo.uri));
    fallback();
  }
  const box = live ? frame?.box : undefined;
  return <Modal visible animationType="slide" onRequestClose={abandon}>
    <SafeAreaView style={s.safe}><Page>
      <Title title={scanner ? 'Rice photo scanner' : 'Crop camera guide'} subtitle={scanner
        ? 'Keep the photo as report evidence. Review consent in AI Photo Suggestions.'
        : 'Frame the affected plant for the Technician.'} />
      {!photo && <Select label="What to photograph" value={choice} options={photoGuidance} onChange={setChoice} />}
      {!photo && <Text style={s.muted}>{t(photoGuidance.find(item => item.value === choice)?.tip || '')}</Text>}
      <Message text={error} error />
      {photo ? <>
        <Image source={{ uri: photo.uri }} cachePolicy="none" contentFit="contain" accessibilityLabel={t('Captured crop photo')}
          style={{ width: '100%', height: Math.min(360, height * .53), borderRadius: 16, backgroundColor: colors.dark }} />
        {warnings.map(warning => <Message key={warning} text={warning} />)}
        <Button label="Keep photo" onPress={() => onKeep(photo)} disabled={busy} />
        <Button label="Retake" tone="secondary" disabled={busy} onPress={() => {
          cleanTemp(new File(photo.uri)); setPhoto(undefined); setFrame(undefined);
        }} />
      </> : permission?.granted && !unavailable ? <>
        <View style={{ height: Math.min(450, Math.max(260, height * .54)), borderRadius: 16, overflow: 'hidden', backgroundColor: colors.dark }}>
          {foreground && <CameraView ref={camera} facing="back" mode="picture" enableTorch={torch}
            onCameraReady={() => setReady(true)}
            onMountError={() => { setUnavailable(true); setReady(false); setError('Camera guidance is unavailable on this device. Use the standard camera or gallery.'); }}
            style={StyleSheet.absoluteFill} />}
          <View pointerEvents="none" style={{ position: 'absolute', top: '11%', bottom: '11%', left: '10%', right: '10%',
            borderWidth: 2, borderColor: colors.white, borderRadius: 18 }} />
          {box && <View pointerEvents="none" style={{ position: 'absolute', left: `${box.x * 100}%`, top: `${box.y * 100}%`,
            width: `${box.width * 100}%`, height: `${box.height * 100}%`, borderWidth: 2, borderRadius: 6, borderColor: '#f6c658' }} />}
        </View>
        {live && <Text style={s.muted}>{t('The outline shows visible green areas. Check the photo before keeping it.')}</Text>}
        {live && frame && <Text style={s.label}>{t(qualityLabels[frame.quality[0]] || alignmentLabels[frame.alignment])}</Text>}
        <Button label={busy ? 'Inspecting photo…' : 'Take photo'} onPress={() => { void take(); }} disabled={!ready || busy} icon="photo" />
        <View style={s.row}>
          <Button label={torch ? 'Turn flash off' : 'Turn flash on'} tone="quiet" disabled={!ready || busy} onPress={() => setTorch(!torch)} />
          <Button label={live ? 'Use framing only' : 'Enable live leaf highlighting'} tone="quiet" disabled={!ready || busy}
            onPress={() => { setLive(!live); setFrame(undefined); setError(''); }} />
        </View>
      </> : <>
        <Message text={unavailable ? 'Camera guidance is unavailable on this device. Use the standard camera or gallery.'
          : 'Allow camera access to use framing guidance. Gallery selection is also available.'} />
        {!unavailable && (permission?.canAskAgain === false
          ? <Button label="Open Android settings" tone="secondary" onPress={() => { void Linking.openSettings().catch(problem => setError(errorText(problem))); }} />
          : <Button label="Allow camera access" tone="secondary" onPress={() => { void requestPermission().catch(problem => setError(errorText(problem))); }} />)}
      </>}
      <View style={s.row}>
        <Button label="Choose from gallery" tone="secondary" disabled={busy} onPress={() => leaveWith(gallery)} />
        <Button label="Use standard camera" tone="secondary" disabled={busy} onPress={() => leaveWith(ordinary)} />
      </View>
      <Button label="Continue without guide" tone="quiet" disabled={busy} onPress={abandon} />
    </Page></SafeAreaView>
  </Modal>;
}
