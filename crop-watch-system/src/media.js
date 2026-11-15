import multer from 'multer';
import { Readable } from 'node:stream';
import { encodePhoto, digest } from './photos.js';
import { dataOf, HttpError } from './errors.js';

export const MEDIA_BUCKET = 'cropwatch-case-media';
export const MAX_MEDIA_FILES = 6;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024;
export const MAX_MEDIA_TOTAL = 40 * 1024 * 1024;
const types = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
const invalid = (message, status = 422) => new HttpError(status, message, { media: message });
export const acceptMedia = multer({ storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1, fields: 4, fieldSize: 200, parts: 5 },
  fileFilter(req, file, done) {
    done(types.includes(file.mimetype) ? null : invalid('Choose JPG, PNG, WebP, MP4, or WebM files.'), types.includes(file.mimetype));
  },
}).single('file');

// Parse bounded ISO BMFF boxes rather than trusting a filename or browser MIME.
function boxes(bytes, start = 0, end = bytes.length) {
  const output = [];
  let offset = start;
  while (offset < end) {
    if (offset + 8 > end || output.length > 10000) throw new Error('Invalid MP4 box');
    let size = bytes.readUInt32BE(offset); let header = 8;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (size === 1) { if (offset + 16 > end) throw new Error('Missing box size'); size = Number(bytes.readBigUInt64BE(offset + 8)); header = 16; }
    if (size === 0) size = end - offset;
    if (!Number.isSafeInteger(size) || size < header || offset + size > end) throw new Error('Invalid box size');
    output.push({ type, start: offset + header, end: offset + size }); offset += size;
  }
  return output;
}
function mp4Duration(bytes) {
  const root = boxes(bytes);
  const ftyp = root.find(b => b.type === 'ftyp'); const moov = root.find(b => b.type === 'moov');
  if (!ftyp || ftyp.end - ftyp.start < 8 || !moov || !root.some(b => b.type === 'mdat' && b.end > b.start)) throw new Error('Missing MP4 media');
  const brands = bytes.toString('ascii', ftyp.start, ftyp.end);
  if (!/isom|iso[2-9]|mp4[12]|avc1|M4V /.test(brands)) throw new Error('Unsupported MP4 brand');
  const children = boxes(bytes, moov.start, moov.end); const mvhd = children.find(b => b.type === 'mvhd');
  if (!mvhd || mvhd.end - mvhd.start < 20) throw new Error('Missing duration');
  const v1 = bytes[mvhd.start] === 1;
  if (v1 && mvhd.end - mvhd.start < 32) throw new Error('Invalid duration');
  const scale = bytes.readUInt32BE(mvhd.start + (v1 ? 20 : 12));
  const duration = v1 ? Number(bytes.readBigUInt64BE(mvhd.start + 24)) : bytes.readUInt32BE(mvhd.start + 16);
  const hasVideo = children.filter(b => b.type === 'trak').some(trak => {
    const mdia = boxes(bytes, trak.start, trak.end).find(b => b.type === 'mdia');
    const hdlr = mdia && boxes(bytes, mdia.start, mdia.end).find(b => b.type === 'hdlr');
    return hdlr && hdlr.end - hdlr.start >= 12 && bytes.toString('ascii', hdlr.start + 8, hdlr.start + 12) === 'vide';
  });
  if (!hasVideo || !scale) throw new Error('No video track');
  return duration / scale;
}
function vint(bytes, offset, id = false) {
  const first = bytes[offset]; if (!first) throw new Error('Invalid EBML integer');
  let length = 1; while (length <= 8 && !(first & (1 << (8 - length)))) length++;
  if (length > 8 || offset + length > bytes.length || (id && length > 4)) throw new Error('Invalid EBML length');
  let value = id ? first : first & ((1 << (8 - length)) - 1);
  let unknown = !id && value === (1 << (8 - length)) - 1;
  for (let i = 1; i < length; i++) { value = value * 256 + bytes[offset + i]; unknown &&= bytes[offset + i] === 255; }
  return { value, length, unknown };
}
function ebml(bytes, start = 0, end = bytes.length) {
  const items = []; let offset = start;
  while (offset < end) {
    if (items.length > 10000) throw new Error('Too many EBML elements');
    const id = vint(bytes, offset, true); const size = vint(bytes, offset + id.length);
    const content = offset + id.length + size.length; const finish = size.unknown ? end : content + size.value;
    if (!Number.isSafeInteger(finish) || finish > end || finish <= offset) throw new Error('Invalid EBML element');
    items.push({ id: id.value, start: content, end: finish }); offset = finish;
  }
  return items;
}
function uint(bytes, item) {
  if (!item || item.end - item.start > 8) throw new Error('Invalid EBML number');
  let n = 0; for (let i = item.start; i < item.end; i++) n = n * 256 + bytes[i]; return n;
}
function webmDuration(bytes) {
  const root = ebml(bytes); const header = root.find(b => b.id === 0x1a45dfa3);
  const segment = root.find(b => b.id === 0x18538067);
  const doc = header && ebml(bytes, header.start, header.end).find(b => b.id === 0x4282);
  if (!doc || bytes.toString('ascii', doc.start, doc.end) !== 'webm' || !segment) throw new Error('Not WebM');
  const children = ebml(bytes, segment.start, segment.end); const info = children.find(b => b.id === 0x1549a966);
  const tracks = children.find(b => b.id === 0x1654ae6b);
  if (!info || !tracks || !children.some(b => b.id === 0x1f43b675)) throw new Error('Missing WebM media');
  const metadata = ebml(bytes, info.start, info.end); const duration = metadata.find(b => b.id === 0x4489);
  const scale = metadata.find(b => b.id === 0x2ad7b1);
  if (!duration || ![4, 8].includes(duration.end - duration.start)) throw new Error('Missing WebM duration');
  const hasVideo = ebml(bytes, tracks.start, tracks.end).filter(b => b.id === 0xae).some(track => {
    const entries = ebml(bytes, track.start, track.end); return uint(bytes, entries.find(b => b.id === 0x83)) === 1;
  });
  if (!hasVideo) throw new Error('No video track');
  const value = duration.end - duration.start === 4 ? bytes.readFloatBE(duration.start) : bytes.readDoubleBE(duration.start);
  return value * (scale ? uint(bytes, scale) : 1000000) / 1e9;
}
export async function validateMedia(file) {
  if (!file?.buffer?.length || !types.includes(file.mimetype)) throw invalid('Choose a supported image or video.');
  if (file.mimetype.startsWith('image/')) {
    const image = await encodePhoto(file);
    return { ...image, contentType: 'image/webp', extension: 'webp', duration: null };
  }
  if (file.size > MAX_VIDEO_BYTES) throw invalid('Each video must be 20 MB or smaller.', 413);
  let duration;
  try { duration = file.mimetype === 'video/mp4' ? mp4Duration(file.buffer) : webmDuration(file.buffer); }
  catch { throw invalid('This video could not be read. Choose a complete MP4 or WebM video with a video track and duration.'); }
  if (!Number.isFinite(duration) || duration <= 0 || duration > 180) throw invalid('Choose a video no longer than 3 minutes.');
  return { bytes: file.buffer, hash: digest(file.buffer), contentType: file.mimetype,
    extension: file.mimetype === 'video/mp4' ? 'mp4' : 'webm', duration };
}
export async function proxyMedia(req, res, clients, item) {
  const signed = dataOf(await clients.service.storage.from(MEDIA_BUCKET).createSignedUrl(item.object_path, 60));
  const range = req.headers.range;
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) throw new HttpError(416, 'Choose a valid media range.');
  let upstream;
  try { upstream = await fetch(signed.signedUrl, { headers: range ? { Range: range } : {}, redirect: 'error', signal: AbortSignal.timeout(60000) }); }
  catch { throw new HttpError(503, 'This attachment could not load. Please try again.'); }
  if (upstream.status === 416) return res.sendStatus(416);
  if (![200,206].includes(upstream.status) || !upstream.body) throw new HttpError(503, 'This attachment could not load. Please try again.');
  res.status(upstream.status).set({ 'Content-Type': item.content_type, 'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
  for (const header of ['content-length','content-range']) if (upstream.headers.has(header)) res.set(header, upstream.headers.get(header));
  const stream = Readable.fromWeb(upstream.body);
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy()); stream.pipe(res);
}
