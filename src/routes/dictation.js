import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import { HttpError } from '../errors.js';
import { roleRequired } from '../middleware/session.js';

const formats = new Map([
  ['audio/webm', { extension: 'webm', header: Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), offset: 0 }],
  ['audio/ogg', { extension: 'ogg', header: Buffer.from('OggS'), offset: 0 }],
  ['audio/mp4', { extension: 'm4a', header: Buffer.from('ftyp'), offset: 4 }],
]);
const unavailable = 'Automatic dictation is unavailable. You can type or try again.';

export function dictationRoutes(key, requireSession) {
  const router = Router();
  const participant = roleRequired('farmer', 'technician', 'administrator');
  const upload = multer({ limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 2 } }).single('audio');
  const limit = rateLimit({
    windowMs: 10 * 60_000, limit: 12, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many recordings. Try again in a few minutes.' },
  });

  router.get('/dictation/config', requireSession, participant, (_req, res) => res.json({ automatic: Boolean(key) }));
  router.post('/dictation', requireSession, participant, (req, res, next) => {
    if (!key) return next(new HttpError(503, unavailable));
    next();
  }, limit, upload, async (req, res) => {
    const format = formats.get(req.file?.mimetype);
    if (!format || !req.file.buffer.subarray(format.offset, format.offset + format.header.length).equals(format.header)) {
      throw new HttpError(400, 'Record a short clip and try again.');
    }
    const body = new FormData();
    body.set('file', new Blob([req.file.buffer], { type: req.file.mimetype }), 'observation.' + format.extension);
    body.set('model_id', 'scribe_v2');
    body.set('tag_audio_events', 'false');
    body.set('timestamps_granularity', 'none');

    const client = new AbortController();
    const cancel = () => { if (!res.writableEnded) client.abort(); };
    res.once('close', cancel);
    try {
      const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
        method: 'POST', headers: { 'xi-api-key': key }, body, redirect: 'error',
        signal: AbortSignal.any([client.signal, AbortSignal.timeout(20_000)]),
      });
      if (!response.ok) throw new Error('Transcription failed');
      const { text } = await response.json();
      if (typeof text !== 'string') throw new Error('Missing transcript');
      if (!client.signal.aborted) res.json({ text: text.trim() });
    } catch {
      if (!client.signal.aborted) throw new HttpError(503, unavailable);
    } finally {
      res.off('close', cancel);
    }
  });
  return router;
}
