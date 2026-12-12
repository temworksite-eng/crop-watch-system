import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { acceptMedia, validateMedia, MEDIA_BUCKET, proxyMedia } from '../media.js';
import { attachmentName, uploadOrExisting } from '../media-helpers.js';
import { requireContact } from '../contact.js';
import { HttpError, dataOf, mutationData } from '../errors.js';
import { isUuid } from '../validation.js';
import { readCase } from './incidents.js';

export function mediaIds(value = []) {
  let ids = value;
  if (typeof value === 'string') { try { ids = JSON.parse(value); } catch { ids = null; } }
  if (!Array.isArray(ids) || ids.length > 6 || ids.some(id => !isUuid(id)) || new Set(ids).size !== ids.length) {
    throw new HttpError(422, 'Choose up to 6 different attachments.', { media: 'Choose up to 6 different attachments.' });
  }
  return ids;
}
export async function stagedItems(clients, actor, scope) {
  return dataOf(await clients.service.rpc('cw_staged_media', { p_actor: actor, p_scope: scope }));
}
const publicItem = row => ({ id: row.id, original_name: row.original_name, content_type: row.content_type,
  size_bytes: row.size_bytes, duration_seconds: row.duration_seconds });
export function storageObjectReady(result) {
  if (result.data && !result.error) return true;
  const error = result.error;
  if (Number(error?.statusCode ?? error?.status) === 404 ||
      ['NoSuchKey', 'NoSuchObject'].includes(error?.code) ||
      (Number(error?.statusCode ?? error?.status) === 400 && /^(object|resource) not found\.?$/i.test(error.message))) return false;
  throw new HttpError(503, 'Uploaded attachments could not be checked. Keep this draft and retry.');
}
export async function stageValidatedMedia(clients, owner, scope, incident, name, media, conversation) {
  const [row] = mutationData(await clients.service.rpc('cw_stage_media', {
    p_actor: owner, p_scope: scope, p_incident: incident, p_digest: media.hash,
    p_name: name, p_type: media.contentType, p_size: media.bytes.length, p_duration: media.duration,
    ...(conversation && { p_conversation: conversation }),
  }));
  const bucket = clients.service.storage.from(MEDIA_BUCKET);
  if (!await uploadOrExisting(bucket, row.object_path, media.bytes, media.contentType)) {
    throw new HttpError(503, 'The upload did not finish. Keep this file selected and retry. Your report or case action has not been submitted.');
  }
  return { ...publicItem(row), ready: true };
}
export function mediaRoutes(clients, requireSession) {
  const router = Router();
  const active = new Set();
  const limit = rateLimit({ windowMs: 15 * 60000, limit: 60, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many uploads. Keep your files and try again in a few minutes.' } });
  function slot(req, res, next) {
    if (active.has(req.actor.id) || active.size >= 4) throw new HttpError(429, 'Another upload is in progress. Keep your file and retry shortly.');
    active.add(req.actor.id);
    const release = () => active.delete(req.actor.id);
    res.once('close', release); res.once('finish', release); next();
  }
  router.post('/media/stage', requireSession, requireContact, limit, slot, acceptMedia, async (req, res) => {
    const key = req.body.scope_key; const incident = req.body.incident_id || null;
    const conversation = req.body.conversation_id;
    if (!isUuid(key) || (incident && !isUuid(incident)) || (conversation && (incident || !isUuid(conversation)))) {
      throw new HttpError(422, 'Reload this form before attaching files.');
    }
    if (incident) await readCase(req, incident);
    const media = await validateMedia(req.file);
    const name = attachmentName(req.file.originalname);
    res.status(201).json({ media: await stageValidatedMedia(clients, req.actor.id, key, incident, name, media, conversation) });
  });
  router.get('/media/stage', requireSession, async (req, res) => {
    if (!isUuid(req.query.scope)) throw new HttpError(422, 'Choose a valid draft.');
    const rows = await stagedItems(clients, req.actor.id, req.query.scope);
    const items = [];
    for (const row of rows) {
      if (row.incident_id) await readCase(req, row.incident_id);
      const exists = await clients.service.storage.from(MEDIA_BUCKET).info(row.object_path);
      items.push({ ...publicItem(row), ready: storageObjectReady(exists) });
    }
    res.json({ items });
  });
  router.get('/media/stage/:scope/:id', requireSession, async (req, res) => {
    if (!isUuid(req.params.scope) || !isUuid(req.params.id)) throw new HttpError(404, 'Attachment unavailable.');
    const row = (await stagedItems(clients, req.actor.id, req.params.scope)).find(item => item.id === req.params.id);
    if (!row) throw new HttpError(404, 'Attachment unavailable.');
    if (row.incident_id) await readCase(req, row.incident_id);
    await proxyMedia(req, res, clients, row);
  });
  router.delete('/media/stage/:id', requireSession, async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'Attachment unavailable.');
    const path = mutationData(await clients.service.rpc('cw_remove_staged_media', { p_actor: req.actor.id, p_id: req.params.id }));
    const removed = await clients.service.storage.from(MEDIA_BUCKET).remove([path]);
    if (removed.error) throw new HttpError(503, 'This unsent file could not be removed yet. Keep this form and retry.');
    mutationData(await clients.service.rpc('cw_finish_media_cleanup', { p_ids: [req.params.id] }));
    res.sendStatus(204);
  });
  router.get('/incidents/:id/media/:mediaId', requireSession, async (req, res) => {
    await readCase(req, req.params.id);
    if (!isUuid(req.params.mediaId)) throw new HttpError(404, 'Attachment unavailable.');
    const row = dataOf(await req.db.from('case_attachments').select('object_path,content_type')
      .eq('incident_id', req.params.id).eq('id', req.params.mediaId).maybeSingle());
    if (!row) throw new HttpError(404, 'Attachment unavailable.');
    await proxyMedia(req, res, clients, row);
  });
  return router;
}
