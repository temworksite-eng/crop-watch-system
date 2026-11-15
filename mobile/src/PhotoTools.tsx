import { useRef, useState } from 'react';
import { Image as NativeImage, Modal, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { SafeAreaView } from 'react-native-safe-area-context';
import { decode } from 'jpeg-js';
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

export async function qualityWarnings(uri: string) {
  const sampled = await preparePhoto(uri, 0, 0, false);
  try {
    if (!sampled.base64) return [];
    const bytes = Uint8Array.from(atob(sampled.base64), ch => ch.charCodeAt(0));
    const { width, height, data } = decode(bytes, { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 8 });
    const gray = new Float32Array(width * height);
    let dark = 0, glare = 0, mean = 0;
    for (let i = 0; i < gray.length; i++) {
      const offset = i * 4;
      const value = gray[i] = data[offset] * 0.2126 + data[offset + 1] * 0.7152 + data[offset + 2] * 0.0722;
      if (value < 35) dark++;
      if (value > 246) glare++;
      mean += value;
    }
    const warnings = [];
    if (dark / gray.length > 0.6 || mean / gray.length < 37) warnings.push('This image looks dark. Try brighter, indirect light.');
    if (glare / gray.length > 0.28) warnings.push('Bright areas may hide details. Try a different angle or shade.');
    let energy = 0, samples = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      energy += (gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i]) ** 2;
      samples++;
    }
    if (!warnings.length && samples > 0 && energy / samples < 14) warnings.push('Details may be blurred. Hold the phone steady and try again.');
    return warnings;
  } finally { cleanTemp(new File(sampled.uri)); }
}

export function PhotoGuide({ onClose, onKeep, ordinary }: {
  onClose: () => void; onKeep: (photo: { uri: string; width: number; height: number }) => void; ordinary: () => void;
}) {
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [choice, setChoice] = useState('whole');
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [photo, setPhoto] = useState<{ uri: string; width: number; height: number }>();
  const [warnings, setWarnings] = useState<string[]>([]);
  function abandon() {
    if (photo) cleanTemp(new File(photo.uri));
    onClose();
  }
  async function take() {
    setBusy(true); setError(''); setWarnings([]);
    try {
      const image = await camera.current?.takePictureAsync({ quality: 0.93, exif: false });
      if (!image?.uri) throw new Error('CropWatch could not capture the photo.');
      setPhoto(image);
      try { setWarnings(await qualityWarnings(image.uri)); }
      catch { setWarnings(['Automatic quality checks are unavailable. Check focus and lighting before keeping this photo.']); }
    } catch (failure) { setError(errorText(failure)); } finally { setBusy(false); }
  }
  return <Modal visible animationType="slide" onRequestClose={abandon}>
    <SafeAreaView style={s.safe}><Page>
      <Title title="Crop photography guide" subtitle="Frame the affected plant for the Technician." />
      {!photo && <Select label="What to photograph" value={choice} options={photoGuidance} onChange={setChoice} />}
      {!photo && <Text style={s.text}>{photoGuidance.find(item => item.value === choice)?.tip}</Text>}
      <Message text={error} error />
      {photo ? <>
        <Image source={{ uri: photo.uri }} cachePolicy="none" contentFit="contain" accessibilityLabel="Captured crop photo"
          style={{ width: '100%', height: 270, borderRadius: 16, backgroundColor: colors.dark }} />
        {warnings.map(warning => <Message key={warning} text={warning} />)}
        <Button label="Keep photo" onPress={() => onKeep(photo)} disabled={busy} />
        <Button label="Retake" tone="secondary" disabled={busy} onPress={() => {
          cleanTemp(new File(photo.uri)); setPhoto(undefined); setReady(false);
        }} />
      </> : permission?.granted ? <>
        <View style={{ height: 305, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.dark }}>
          <CameraView ref={camera} facing="back" mode="picture" onCameraReady={() => setReady(true)}
            onMountError={() => setError('Camera guidance is unavailable on this device. Use the standard camera or gallery.')}
            style={{ flex: 1 }} />
          <View pointerEvents="none" style={{ position: 'absolute', top: '16%', bottom: '16%', left: '12%', right: '12%',
            borderWidth: 2, borderColor: colors.white, borderRadius: 18 }} />
        </View>
        <Button label={busy ? 'Inspecting photo…' : 'Take photo'} onPress={() => { void take(); }} disabled={!ready || busy} icon="photo" />
      </> : <>
        <Message text="Allow camera access to use framing guidance. Gallery selection is also available." />
        <Button label="Allow camera access" tone="secondary" disabled={permission?.canAskAgain === false}
          onPress={() => { void requestPermission().catch(problem => setError(errorText(problem))); }} />
      </>}
      <Button label="Use standard camera" tone="secondary" disabled={busy} onPress={() => {
        if (photo) cleanTemp(new File(photo.uri));
        ordinary();
      }} />
      <Button label="Continue without guide" tone="quiet" disabled={busy} onPress={abandon} />
    </Page></SafeAreaView>
  </Modal>;
}
