import { createHash } from 'node:crypto';
import multer from 'multer';
import sharp from 'sharp';
import { HttpError } from './errors.js';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

const inputFormats = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const acceptPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES + 1, files: 3, fields: 14, fieldSize: 12000, parts: 18 },
  fileFilter: (req, file, done) => {
    if (!Object.hasOwn(inputFormats, file.mimetype)) {
      return done(invalidPhoto('Choose a JPG, PNG or WebP image.'));
    }
    done(null, true);
  },
}).array('photo', 3);

function invalidPhoto(message, status = 422) {
  return new HttpError(status, message, { photo: message });
}

export async function encodePhoto(file) {
  if (file.size > MAX_PHOTO_BYTES) throw invalidPhoto('Choose a photo that is 5 MB or smaller.', 413);
  try {
    const image = sharp(file.buffer, { limitInputPixels: 24_000_000, failOn: 'warning' });
    const info = await image.metadata();
    if (info.format !== inputFormats[file.mimetype] || info.pages > 1) {
      throw new Error('Unsupported image encoding');
    }
    const bytes = await image.rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 84 }).toBuffer();
    if (bytes.length > MAX_PHOTO_BYTES) throw new Error('Encoded image too large');
    return { bytes, hash: digest(bytes) };
  } catch {
    throw invalidPhoto('This photo could not be opened. Choose a still JPG, PNG or WebP image under 24 megapixels.');
  }
}

export async function storePhoto(bucket, path, bytes, contentType = 'image/webp') {
  const { error } = await bucket.upload(path, bytes, { contentType, upsert: false });
  if (!error) return;
  // A duplicate click or a lost response can leave the exact same private object.
  const { data, error: lookupError } = await bucket.info(path);
  if (lookupError || !data) {
    throw invalidPhoto('The photo could not be uploaded. Keep it attached and try submitting again.', 503);
  }
}
