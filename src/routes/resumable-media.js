import { Router, raw } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from '../errors.js';
import { requireContact } from '../contact.js';
import { validateMedia } from '../media.js';
import { roleRequired } from '../middleware/session.js';
import { digest } from '../photos.js';
import { isUuid } from '../validation.js';
import { stageValidatedMedia } from './media.js';

export const QUARANTINE = 'cropwatch-upload-quarantine';
export const PART_BYTES = 1024 ** 2;
const allowed = new Set(['image/jpeg','image/png','image/webp','video/mp4','video/webm']);
export const partKey = (owner,id,part) => owner + '/' + id + '/' + part;
const reportStatus = row => ({ next_part:row.next_part, chunk_bytes:PART_BYTES, ...(row.media_id ? { media_id:row.media_id } : {}) });

function readName(value) {
  const name = typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g,'').slice(0,120) : '';
  return name || 'Attachment';
}

export function resumableMediaRoutes(clients, requireSession) {
  const router = Router();
  const activeFinalizers = new Set();
  const limit = rateLimit({ windowMs:15*60_000,limit:180,keyGenerator:req=>req.actor.id,standardHeaders:'draft-8',
    legacyHeaders:false,message:{error:'Too many upload requests. The draft is still saved.'} });
  const actor = roleRequired('farmer');
  function validate(req, res, next) {
    if (!isUuid(req.params.id)) throw new HttpError(422, 'Choose a valid draft attachment.');
    next();
  }
  const change = async (req, action, data = {}) => mutationData(await clients.service.rpc('cw_resumable_media',{
    p_actor:req.actor.id,p_id:req.params.id,p_action:action,p_data:data,
  }));
  router.post('/media/resume/:id',requireSession,actor,requireContact,limit,validate,async (req,res) => {
    const { scope, size, type, name } = req.body ?? {};
    if (!isUuid(scope) || !allowed.has(type) || !Number.isInteger(size) || size<1 || size>PART_BYTES*(type.startsWith('image/')?5:20)) {
      throw new HttpError(422,'Choose a valid attachment and draft.');
    }
    res.json(reportStatus(await change(req,'open',{ scope,size,type,name:readName(name) })));
  });
  router.put('/media/resume/:id/parts/:part',requireSession,actor,requireContact,limit,validate,
    raw({ limit:PART_BYTES, type:'application/octet-stream' }),async (req,res) => {
      if (!/^(0|[1-9]\d?)$/.test(req.params.part) || !Buffer.isBuffer(req.body) || !req.body.length) {
        throw new HttpError(422,'Choose a valid upload part.');
      }
      const part = Number(req.params.part), key = partKey(req.actor.id,req.params.id,part);
      const details = { part,size:req.body.length,digest:digest(req.body) };
      const pending = await change(req,'reserve',details);
      if (pending.next_part>part) return res.json(reportStatus(pending));
      const bucket = clients.service.storage.from(QUARANTINE);
      const result = await bucket.upload(key,req.body,{ contentType:'application/octet-stream',upsert:false });
      if (result.error) {
        const info = await bucket.info(key);
        if (info.error || !info.data) throw new HttpError(503,'This part could not be stored. Retry the same attachment.');
      }
      res.json(reportStatus(await change(req,'commit',details)));
    });
  router.post('/media/resume/:id/finish',requireSession,actor,requireContact,limit,validate,async (req,res) => {
    const row = await change(req,'prepare');
    if (row.media_id) return res.json(reportStatus(row));
    if (activeFinalizers.has(req.actor.id) || activeFinalizers.size >= 2) {
      throw new HttpError(429,'Another attachment is being checked. Retry shortly.');
    }
    activeFinalizers.add(req.actor.id);
    try {
      const bucket = clients.service.storage.from(QUARANTINE);
      const keys = row.checksums.map((_, part) => partKey(req.actor.id,req.params.id,part));
      const input = [];
      for (let i=0;i<keys.length;i++) {
        const { data,error } = await bucket.download(keys[i],{}, { signal:AbortSignal.timeout(8000),cache:'no-store' });
        const size = Math.min(PART_BYTES,row.size_bytes-i*PART_BYTES);
        if (error || !data || data.size !== size) throw new HttpError(503,'One upload part could not be read. Retry the attachment.');
        const bytes = Buffer.from(await data.arrayBuffer());
        if (digest(bytes) !== row.checksums[i]) throw new HttpError(409,'An upload part changed. Replace the attachment in this draft.');
        input.push(bytes);
      }
      const media = await validateMedia({ buffer:Buffer.concat(input,row.size_bytes),mimetype:row.content_type,size:row.size_bytes });
      const staged = await stageValidatedMedia(clients,req.actor.id,row.scope_key,null,row.original_name,media);
      const done = await change(req,'finished',{ media_id:staged.id });
      await bucket.remove(keys).catch(() => []);
      res.json(reportStatus(done));
    } finally { activeFinalizers.delete(req.actor.id); }
  });
  return router;
}

export async function removeExpiredUploads(service) {
  const expired = mutationData(await service.rpc('cw_resume_cleanup',{ p_limit:25 }));
  let removed = 0;
  for (const row of expired) {
    const keys = Array.from({length:row.parts},(_,part)=>partKey(row.owner_id,row.file_id,part));
    if (keys.length && (await service.storage.from(QUARANTINE).remove(keys)).error) continue;
    mutationData(await service.rpc('cw_resume_cleaned',{ p_owner:row.owner_id,p_file:row.file_id }));
    removed++;
  }
  return removed;
}
