import { knowledgeDrafts } from './knowledge.js';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { encodePhoto } from '../photos.js';
import { barangays, municipalities, provinces } from '../geography.js';
import { HttpError, mutationData } from '../errors.js';
import { followUps } from '../fieldlens.js';
import { isCalendarDate, isUuid } from '../validation.js';

const base = '/field-tools/advisories';
const bucketName = 'cropwatch-advisory-files';
const acceptFile = multer({ storage: multer.memoryStorage(), limits:{fileSize:5*1024*1024,files:1,fields:1,parts:3} }).single('file');
const isArea = value => municipalities.has(value) || barangays.has(value) || provinces.has(value);
const optionalDay = value => value === '' || isCalendarDate(value);
const reference = value => value === '' || (typeof value === 'string' && value.length <= 500
  && /^https:\/\/(?:[a-z0-9-]+\.)*(?:gov\.ph|irri\.org|fao\.org)\/[^\s]*$/u.test(value));
const call = async (req, op, a = {}) => mutationData(await req.db.rpc('cw_bulletins', { op, a }));
function requireId(id) {
  if (!isUuid(id)) throw new HttpError(404, 'Advisory unavailable.');
  return id;
}
function validateDraft(body, id) {
  const { title, message, category, crop, revision, priority = 'normal', area = '', expires = '', publish = '',
    reference: official = '', attachment = '' } = body;
  if (typeof title !== 'string' || typeof message !== 'string' || typeof category !== 'string' || typeof crop !== 'string'
      || /[\x00-\x1f\x7f]/.test(title) || /[\x00-\x08\x0b-\x1f\x7f]/.test(message)
      || title.trim().length < 3 || title.trim().length > 100 || message.trim().length < 10 || message.trim().length > 1200
      || category.length < 2 || category.length > 60 || crop.trim().length < 2 || crop.trim().length > 80
      || !['normal', 'important', 'warning', 'urgent'].includes(priority) || (area !== '' && !isArea(area))
      || !optionalDay(expires) || !optionalDay(publish) || !reference(official) || !reference(attachment)) {
    throw new HttpError(422, 'Check the title, message, crop, category, area, dates and official HTTPS links.');
  }
  return { id, title: title.trim(), message: message.trim(), category, crop: crop.trim(), revision, priority, area,
    expires, publish, reference: official, attachment };
}

export function registerAdvisoryRoutes(router, requireSession, limit, clients, fieldLens = false, followups = false, knowledge = false) {
  router.get(base, requireSession, async (req, res) => {
    const board = await call(req, 'list');
    if (knowledge && req.actor.role==='technician' && board.permissions?.length) {
      board.knowledge=await knowledgeDrafts(clients.service,req).catch(()=>[]);
    }
    if (fieldLens && (req.actor.role === 'administrator' || (req.actor.role === 'technician' && board.permissions?.length))) {
      // A missing optional migration must not hide the usual board or approval actions.
      try {
        board.fieldlens = mutationData(await req.db.rpc('cw_fieldlens_advisories', { op:'list', a:{} }));
      } catch { board.fieldlens = null; }
    }
    if (followups && ['technician','administrator'].includes(req.actor.role)) {
      board.followups = await followUps(req.db,'outcomes').catch(()=>null);
    }
    res.set('Cache-Control', 'no-store').json(board);
  });
  router.put(base + '/area', requireSession, limit, async (req, res) => {
    const { city = null, village = null } = req.body || {};
    if ((city !== null && !municipalities.has(city)) || (village !== null && (!city || barangays.get(village)?.municipalityCode !== city))) {
      throw new HttpError(422, 'Choose a Caraga municipality and a barangay within it.');
    }
    await call(req, 'subscribe', { city, village });
    res.sendStatus(204);
  });
  router.post(base + '/permissions', requireSession, limit, async (req, res) => {
    const { profile, scope, enabled, review } = req.body ?? {};
    if (!isUuid(profile) || (scope !== 'region' && !isArea(scope)) || typeof enabled !== 'boolean' || typeof review !== 'boolean') {
      throw new HttpError(422, 'Choose a technician and an authorized reporting area.');
    }
    res.json(await call(req, 'permission', { profile, scope, enabled, review }));
  });
  router.post(base + '/categories', requireSession, limit, async (req, res) => {
    const { category, enabled } = req.body ?? {};
    if (typeof category !== 'string' || category.trim().length < 2 || category.trim().length > 60 || typeof enabled !== 'boolean') {
      throw new HttpError(422, 'Enter a category name and visibility.');
    }
    res.json(await call(req, 'category', { category: category.trim(), enabled }));
  });
  router.get(base + '/:id', requireSession, async (req, res) => {
    const result = await call(req, 'detail', { id: requireId(req.params.id) });
    if (!result.items.length) throw new HttpError(404, 'Advisory unavailable.');
    const item = result.items[0];
    const payload = { item };
    if (followups && req.actor.role==='farmer' && item.state==='published') {
      const own = await followUps(req.db,'mine',{id:item.id}).catch(()=>({unavailable:true}));
      if (own) payload.followup = own;
    }
    res.set('Cache-Control', 'no-store').json(payload);
  });
  if (followups) router.put(base + '/:id/follow-up', requireSession, limit, async (req,res) => {
    if (req.actor.role !== 'farmer') throw new HttpError(403,'Only farmers can respond to advisories.');
    const id = requireId(req.params.id);
    const { observation, report = null, revision } = req.body || {};
    if (!['seen','clear','unsure'].includes(observation) || (report !== null && (!isUuid(report) || observation==='clear'))
        || !Number.isInteger(revision) || revision < 0 || revision > 2147483646) {
      throw new HttpError(422,'Choose an observation and a matching report.');
    }
    const followup = await followUps(req.db,'save',{id,observation,report,revision});
    res.set('Cache-Control','no-store').json({followup});
  });
  router.post(base, requireSession, limit, async (req, res) => {
    const id = requireId(req.body?.id);
    const draft = validateDraft(req.body, id);
    if (req.body.brief !== undefined) {
      if (!fieldLens) throw new HttpError(404, 'FieldLens advisory requests are unavailable.');
      if (req.actor.role !== 'technician') throw new HttpError(403, 'Only an authorized technician can prepare an advisory.');
      if (!isUuid(req.body.brief)) throw new HttpError(422, 'Choose an advisory request.');
      const a = { ...draft, priority:'normal', brief:req.body.brief };
      return res.status(201).json({ id:mutationData(await req.db.rpc('cw_fieldlens_advisories', { op:'draft', a })) });
    }
    res.status(201).json({ id: await call(req, 'draft', draft) });
  });
  router.patch(base + '/:id', requireSession, limit, async (req, res) => {
    const id = requireId(req.params.id);
    res.json({ id: await call(req, 'edit', validateDraft(req.body ?? {}, id)) });
  });
  router.get(base + '/:id/attachment', requireSession, limit, async (req,res) => {
    const { items:[item] } = await call(req, 'detail', { id:requireId(req.params.id) });
    if (!item?.attachment_path) throw new HttpError(404, 'Attachment unavailable.');
    const job = await clients.service.storage.from(bucketName).createSignedUrl(item.attachment_path, 60, { download: item.attachment_name });
    if (job.error) throw new HttpError(503, 'The attachment could not be opened.');
    res.set('Cache-Control','no-store').json({ url:job.data.signedUrl });
  });
  router.post(base + '/:id/attachment', requireSession, limit, (req,res,next) => {
    if (req.actor.role !== 'technician') return next(new HttpError(403,'Only an authorized technician can attach a file.'));
    next();
  }, acceptFile, async (req,res) => {
    const id = requireId(req.params.id);
    const { items:[item] } = await call(req, 'detail', { id });
    const revision = Number(req.body?.revision);
    const file = req.file;
    if (!item?.editable || item.state !== 'draft' || item.revision !== revision) throw new HttpError(409,'Open the current draft before attaching a file.');
    if (!file) throw new HttpError(422,'Choose an image or PDF document.');
    let bytes, type, suffix;
    if (file.mimetype === 'application/pdf' && file.buffer.subarray(0,5).toString() === '%PDF-') {
      bytes=file.buffer; type='application/pdf'; suffix='pdf';
    } else if (['image/jpeg','image/png','image/webp'].includes(file.mimetype)) {
      ({bytes}=await encodePhoto(file)); type='image/webp'; suffix='webp';
    } else throw new HttpError(422,'Choose a JPG, PNG, WebP or PDF file.');
    const path = id + '/' + randomUUID() + '.' + suffix;
    const name = (file.originalname.replace(/[^a-zA-Z0-9 _.-]/g,'').replace(/\.[^.]*$/,'').slice(0,90) || 'Advisory attachment') + '.' + suffix;
    const bucket = clients.service.storage.from(bucketName);
    const upload = await bucket.upload(path,bytes,{contentType:type,upsert:false});
    if (upload.error) throw new HttpError(503,'The attachment could not be saved.');
    let result;
    try { result = await call(req,'attach',{id,revision,path,name}); }
    catch (error) {
      // A server timeout can leave an ambiguous commit. Preserve the object for reconciliation.
      if (error.status && error.status < 500) await bucket.remove([path]);
      throw error;
    }
    if (result.previous) await bucket.remove([result.previous]);
    res.sendStatus(204);
  });
  router.post(base + '/:id/:action', requireSession, limit, async (req, res) => {
    const id = requireId(req.params.id);
    const { action } = req.params;
    const { revision, enabled, confirmed } = req.body ?? {};
    if (action === 'bookmark' && typeof enabled === 'boolean') {
      res.json(await call(req, action, { id, enabled }));
      return;
    }
    if (!['review', 'approve', 'return', 'archive'].includes(action) || confirmed !== true
        || (action !== 'archive' && (!Number.isInteger(revision) || revision < 1))) {
      throw new HttpError(422, 'Confirm the action on the current advisory.');
    }
    res.json({ id: await call(req, action, { id, revision }) });
  });
}
