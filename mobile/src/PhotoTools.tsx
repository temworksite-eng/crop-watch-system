import { Image as NativeImage } from 'react-native';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { decode } from 'jpeg-js';
import { photoEdge, photoHint } from '../../public/assets/fieldlens.js';

// Only decode a bounded, native-generated thumbnail in JS. Never rewrite the upload.
export async function checkLocalPhoto(uri: string) {
  let thumbnail: File | undefined;
  try {
    const source = ImageManipulator.manipulate(uri, { maxWidth: photoEdge, maxHeight: photoEdge });
    try {
      const image = await source.renderAsync();
      try {
        thumbnail = new File((await image.saveAsync({ compress: 0.9, format: SaveFormat.JPEG })).uri);
        return photoHint(decode(await thumbnail.bytes(), { useTArray: true, maxResolutionInMP: 1, maxMemoryUsageInMB: 8 }));
      } finally { image.release(); }
    } finally { source.release(); }
  } catch {
    return '';
  } finally {
    if (thumbnail) cleanTemp(thumbnail);
  }
}

export function cleanTemp(file: File) {
  try { if (file.exists) file.delete(); } catch { /* App startup also clears CropWatch upload scratch. */ }
}

export async function preparePhoto(uri: string, width: number, height: number) {
  const limit = 1920;
  const dimensions = width > 0 && height > 0 ? { width, height } : await NativeImage.getSize(uri);
  if (dimensions.width * dimensions.height > 40_000_000) throw new Error('Choose a smaller crop photo for on-device processing.');
  let source = ImageManipulator.manipulate(uri);
  if (Math.max(dimensions.width, dimensions.height) > limit) {
    source = source.resize(dimensions.width >= dimensions.height ? { width: limit } : { height: limit });
  }
  const rendered = await source.renderAsync();
  const result = await rendered.saveAsync({ compress: 0.86, format: SaveFormat.JPEG });
  return result;
}
