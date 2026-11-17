import sharp from 'sharp';

export const MAX_ANALYSIS_BYTES = 10 * 1024 * 1024;
const pixelLimit = 25_000_000;
const sizeLimit = 192;

export class InvalidAnalysisImage extends Error {}

const fraction = (count, total) => total ? count / total : 0;
const bin = (value, width, count) => Math.max(0, Math.min(count - 1, Math.floor(value / width)));

function visibleFeatures(pixels, width, height) {
  const count = width * height;
  const gray = new Float64Array(count);
  const leaf = new Uint8Array(count);
  const colors = [Array(10).fill(0), Array(10).fill(0), Array(10).fill(0), Array(10).fill(0), Array(10).fill(0)];
  let light = 0, bright = 0, total = 0, edge = 0, pale = 0;
  let left = width, top = height, right = 0, bottom = 0;
  for (let i = 0; i < count; i++) {
    const r = pixels[i * 3], g = pixels[i * 3 + 1], b = pixels[i * 3 + 2];
    const x = i % width, y = Math.floor(i / width);
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    const chroma = high - low;
    const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    gray[i] = luma;
    light += luma;
    if (luma > 249) bright++;
    if (x < width / 10 || x >= width * 0.9 || y < height / 10 || y >= height * 0.9) {
      edge++;
      if (chroma < 48 && luma >= 138) pale++;
    }
    if (chroma < 19 || b >= (r + g) / 2 - 8 || luma < 25) continue;
    leaf[i] = 1;
    total++;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
    colors[0][bin(r - g + 80, 16, 10)]++;
    colors[1][bin(g - b, 14, 10)]++;
    colors[2][bin(luma, 26, 10)]++;
    colors[3][bin(chroma, 23, 10)]++;
    colors[4][bin((r - b) / (g - b + 15) + 0.4, 0.21, 10)]++;
  }
  let sharpness = 0, centers = 0, gradient = 0, darkSpots = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!(leaf[i] && leaf[i - 1] && leaf[i + 1] && leaf[i - width] && leaf[i + width])) continue;
      const near = (gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width]) / 4;
      sharpness += (gray[i] - near) ** 2;
      gradient += (Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + width] - gray[i - width])) / 2;
      if (near - gray[i] > 9) darkSpots++;
      centers++;
    }
  }
  const features = colors.flat().map(value => Math.sqrt(fraction(value, total)));
  features.push(Math.log1p(fraction(sharpness, centers)), Math.log1p(fraction(gradient, centers)), fraction(darkSpots, centers));
  const defects = [];
  if (light / count < 58) defects.push('dark');
  if (bright / count > 0.83) defects.push('glare');
  if (total / count < 0.045 || centers < 25 || right - left < 12 || bottom - top < 7) defects.push('framing');
  if (centers >= 25 && sharpness / centers < 1.8) defects.push('blur');
  if (pale / edge < 0.56 || total / count > 0.74) defects.push('background');
  return { features, defects };
}

export async function prepareAnalysisImage(bytes) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > MAX_ANALYSIS_BYTES) throw new InvalidAnalysisImage();
  try {
    const image = sharp(bytes, { failOn: 'warning', limitInputPixels: pixelLimit, sequentialRead: true });
    const meta = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(meta.format) || (meta.pages ?? 1) !== 1) throw new InvalidAnalysisImage();
    const { data, info } = await image.autoOrient().resize(sizeLimit, sizeLimit, { fit: 'inside' })
      .flatten({ background: '#ffffff' }).removeAlpha().toColourspace('srgb').raw()
      .timeout({ seconds: 6 }).toBuffer({ resolveWithObject: true });
    const result = visibleFeatures(data, info.width, info.height);
    if (Math.min(meta.width, meta.height) < 96 || Math.max(meta.width, meta.height) < 250) result.defects.unshift('small');
    return result;
  } catch (error) {
    if (error instanceof InvalidAnalysisImage) throw error;
    if (/timeout/i.test(error.message)) throw error;
    throw new InvalidAnalysisImage();
  }
}
