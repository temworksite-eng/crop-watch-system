import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import multer from 'multer';
import sharp from 'sharp';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { encodePhoto, MAX_PHOTO_BYTES } from '../photos.js';
import { isUuid } from '../validation.js';
export const AVATAR_BUCKET = 'cropwatch-profile-pictures';
export async function profileCard(req, id) {
  if (!isUuid(id)) throw new HttpError(404, 'This profile is unavailable.');
  const rows = dataOf(await req.db.rpc('cw_profile_card', { p_target: id }));
  if (!rows?.[0]) throw new HttpError(404, 'This profile is unavailable or you do not have access to it.');
  return rows[0];
}
export function profileRoutes(clients, requireSession) {
  const router = Router();
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0, parts: 1 },
    fileFilter: (req, file, cb) => cb(['image/jpeg','image/png','image/webp'].includes(file.mimetype) ? null : new HttpError(422, 'Choose a JPG, PNG or WebP profile picture.'), true),
  }).single('picture');
  const limit = rateLimit({windowMs: 15*60*1000, limit: 12, keyGenerator: req=>req.actor.id, standardHeaders:'draft-8',legacyHeaders:false});
  router.get('/profiles/:id', requireSession, async(req,res) => res.json({ person: await profileCard(req,req.params.id), owner: req.params.id === req.actor.id }));
  router.get('/profiles/:id/avatar', requireSession, async(req,res) => {
    const person = await profileCard(req,req.params.id);
    if (!person.avatar_updated_at) throw new HttpError(404, 'No profile picture has been added.');
    const path = mutationData(await clients.service.rpc('cw_avatar_path',{p_target:person.id}));
    if (!path) throw new HttpError(404, 'No profile picture has been added.');
    const file = dataOf(await clients.service.storage.from(AVATAR_BUCKET).download(path), 'The profile picture could not load. Please try again.');
    res.type('image/webp').set('Cache-Control','private, no-store').send(Buffer.from(await file.arrayBuffer()));
  });
  router.post('/account/avatar', requireSession, limit, upload, async(req,res) => {
    if (!req.file) throw new HttpError(422,'Choose a profile picture.');
    const {bytes:original} = await encodePhoto(req.file);
    const bytes = await sharp(original).resize(512,512,{fit:'cover',position:'attention'}).webp({quality:85}).toBuffer();
    const path = req.actor.id+'/'+randomUUID()+'.webp';
    const bucket = clients.service.storage.from(AVATAR_BUCKET);
    const stored = await bucket.upload(path,bytes,{contentType:'image/webp',upsert:false});
    if(stored.error) throw new HttpError(503,'Your picture could not upload. Keep the selected image and try again.');
    let old;
    try { old = mutationData(await clients.service.rpc('cw_save_avatar',{p_actor:req.actor.id,p_path:path,p_bytes:bytes.length})); }
    catch(error) {
      const receipt = await clients.service.rpc('cw_avatar_path',{p_target:req.actor.id});
      if (!receipt.error && receipt.data === path) return res.status(201).json({saved:true});
      // A lost response may have committed. Never remove an object whose commit is uncertain.
      if (!receipt.error) await bucket.remove([path]);
      throw error;
    }
    if (old && old !== path) await bucket.remove([old]);
    res.status(201).json({saved:true});
  });
  router.delete('/account/avatar', requireSession, limit, async(req,res) => {
    const old = mutationData(await clients.service.rpc('cw_save_avatar',{p_actor:req.actor.id,p_path:null,p_bytes:null}));
    if(old) await clients.service.storage.from(AVATAR_BUCKET).remove([old]);
    res.sendStatus(204);
  });
  return router;
}
