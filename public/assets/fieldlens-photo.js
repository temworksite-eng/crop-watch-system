// Analyze the final local preview at a consistent resolution, before any overlays.
// Warnings are optional. Edge contrast can be low on perfectly focused, smooth surfaces.
export const photoEdge = 256;
export const photoTips = Object.freeze({
  dark: 'Very dark photo. Try more light.',
  glare: 'Very bright photo. Try reducing glare.',
  detail: 'Little detail visible. Check focus or move closer.',
  focus: 'Check that the affected area is in focus.',
});
export function photoHint({ width, height, data }) {
  if (width < 3 || height < 3 || data.length !== width * height * 4) return '';
  const luma = i => (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) / 256;
  let total = 0, detail = 0, count = 0;
  for (let y = 2; y < height; y += 2) {
    for (let x = 2; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const v = luma(i);
      total += v;
      detail += Math.abs(v - luma(i - 8)) + Math.abs(v - luma(i - 8 * width));
      count++;
    }
  }
  if (total / count < 45) return photoTips.dark;
  if (total / count > 220) return photoTips.glare;
  if (detail / count < 6) return photoTips.detail;
  return photoTips.focus;
}

// Use only downsampled pixels from the camera image, never the AR overlay.
export function inspectPhoto(image) {
  const width = image.videoWidth || image.naturalWidth || image.width;
  const height = image.videoHeight || image.naturalHeight || image.height;
  if (!width || !height) return '';
  try {
    const ratio = Math.min(1, photoEdge / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return photoHint(ctx.getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    return '';
  }
}
