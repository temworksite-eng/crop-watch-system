import { Image as NativeImage } from 'react-native';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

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
