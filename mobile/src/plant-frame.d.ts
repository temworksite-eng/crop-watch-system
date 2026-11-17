type Frame = {
  quality: Array<'dark' | 'glare' | 'blur'>;
  alignment: 'center' | 'closer' | 'edge' | 'ready';
  box: { x: number; y: number; width: number; height: number } | null;
};
export function inspectPlantFrame(pixels: Uint8Array | Uint8ClampedArray, width: number, height: number): Frame;
export const qualityLabels: Record<string, string>;
export const alignmentLabels: Record<Frame['alignment'], string>;
