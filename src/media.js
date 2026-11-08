import { createHash } from 'node:crypto';
import multer from 'multer';
import { HttpError } from './errors.js';
import { encodePhoto, storePhoto } from './photos.js';

export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_ACTION_FILES = 5;
const videoMime = new Set(['video/mp4', 'video/webm']);
const imageMime = new Set(['image/jpeg', 'image/png', 'image/webp']);
const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 5, fields: 16, fieldSize: 12000, parts: 24 },
  fileFilter: (req, file, callback) => callback(
    imageMime.has(file.mimetype) || videoMime.has(file.mimetype)
      ? null : new HttpError(422, 'Use JPG, PNG, WebP, MP4 or WebM files.'), true),
});
export const acceptReportMedia = uploader.fields([{ name: 'photo', maxCount: 3 }, { name: 'video', maxCount: 2 }]);
export const acceptActionMedia = uploader.array('evidence', MAX_ACTION_FILES);

export function validateVideo(file) {
  if (!videoMime.has(file.mimetype) || !file.size || file.size > MAX_VIDEO_BYTES) {
    throw new HttpError(422, 'Choose an MP4 or WebM video of 20 MB or less.');
  }
  const bytes = file.buffer;
  const mp4 = bytes.length > 12 && bytes.toString('ascii', 4, 8) === 'ftyp';
  const webm = bytes.length > 8 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  if ((file.mimetype === 'video/mp4' && !mp4) || (file.mimetype === 'video/webm' && !webm)) {
    throw new HttpError(422, 'The video file type does not match its contents.');
  }
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex'),
    type: file.mimetype, ext: mp4 ? 'mp4' : 'webm' };
}
export async function prepareMedia(files = []) {
  if (files.length > MAX_ACTION_FILES) throw new HttpError(422, 'Attach no more than five files.');
  const items = [];
  for (const file of files) {
    const item = imageMime.has(file.mimetype)
      ? { ...await encodePhoto(file), type: 'image/webp', ext: 'webp' }
      : validateVideo(file);
    if (!items.some((value) => value.hash === item.hash)) items.push(item);
  }
  return items;
}
export async function uploadMedia(bucket, actor, key, media) {
  const refs = [];
  for (const file of media) {
    const path = `${actor}/${key}/${file.hash}.${file.ext}`;
    await storePhoto(bucket, path, file.bytes, file.type);
    refs.push({ path, type: file.type, bytes: file.bytes.length });
  }
  return refs;
}
