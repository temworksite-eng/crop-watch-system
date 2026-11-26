import { requireOptionalNativeModule } from 'expo';
export const fieldDevice = requireOptionalNativeModule<{
  powerSaver(): boolean; tapSound(pan:number): void; speechAvailable(): boolean; dictate(locale: string): Promise<string | null>; stopDictation(): void; cancelDictation(): void;
}>('CropWatchFieldDevice');

