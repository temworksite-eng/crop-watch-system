import multer from 'multer';
import sharp from 'sharp';
import { AR } from '../../public/assets/vendor/fieldlens-aruco.js';
import { guideLines } from '../../public/assets/fieldlens-ar.js';
import { HttpError, mutationData } from '../errors.js';
import { isUuid } from '../validation.js';
import { sessionId } from './mobile.js';

const denied = () => new HttpError(403, 'Check your access to this photo study.');
const invalid = () => new HttpError(422, 'Check the study choices and use three different camera photos.');
const stale = () => new HttpError(409, 'The study changed. Refresh to continue.');
const receive = multer({ limits: { files: 0, fields: 6, parts: 8, fieldSize: 1_500_000 } }).none();

async function preview(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('/9j/') || raw.length > 1_500_000) throw invalid();
  const bytes = Buffer.from(raw, 'base64');
  if (bytes.toString('base64') !== raw || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw invalid();
  const image = sharp(bytes, { limitInputPixels: 2_000_000, failOn: 'warning' }).rotate();
  const meta = await image.metadata();
  if (meta.format !== 'jpeg' || Math.min(meta.width, meta.height) < 96) throw invalid();
  // The re-encoded previews carry no EXIF, orientation tags, filenames or overlays.
  for (const [size, quality] of [[640, 76], [480, 58]]) {
    const clean = await image.clone().resize(size, size, {fit:'inside', withoutEnlargement:true})
      .jpeg({quality}).toBuffer();
    if (clean.length <= 120_000) return clean.toString('base64');
  }
  throw invalid();
}

async function markerFits(encoded) {
  const {data, info} = await sharp(Buffer.from(encoded, 'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const {width, height} = info;
  const detector = new AR.Detector({dictionaryName:'ARUCO_MIP_36h12', maxHammingDistance:3});
  const markers = detector.detect({width, height, data:new Uint8ClampedArray(data)});
  return guideLines(markers, width, height) !== null;
}

function elapsed(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,6}$/.test(value) || Number(value)>1_800_000) throw invalid();
  return Number(value);
}

export function registerFraming(router, requireSession, service, limit) {
  const path = '/incidents/:id/framing';
  async function execute(req, a) {
    if (!service) throw new HttpError(503, 'Photo study unavailable.');
    if (req.params.id !== undefined && !isUuid(req.params.id)) throw invalid();
    const result = await service.rpc('cw_fieldlens_framing', {
      p_actor:req.actor.id, p_session:sessionId(req.authSession.token, 'Sign in again to continue.'),
      p_case:req.params.id ?? null, a,
    });
    if (result.error?.code === '42501') throw denied();
    if (result.error?.code === 'CW409') throw stale();
    return mutationData(result);
  }
  async function send(req, res, command) {
    const data = await execute(req, command);
    res.set('Cache-Control','private, no-store').json(data);
  }
  router.get('/fieldlens/framing', requireSession, limit, (req, res) => {
    if (req.actor.role === 'administrator') return send(req,res,{action:'summary'});
    if (req.actor.role === 'technician') return send(req,res,{action:'queue'});
    throw denied();
  });
  router.get(path, requireSession, (req, res) => {
    if (!['farmer','technician'].includes(req.actor.role)) throw denied();
    return send(req,res,{action:'read'});
  });
  router.put(path, requireSession, limit, (req, res) => {
    const {action, trial, protocol, a, b} = req.body || {};
    if (req.actor.role === 'farmer') {
      if (action === 'start' && protocol === 'framing-v1') return send(req,res,{action,protocol});
      if (action === 'withdraw' && isUuid(trial)) return send(req,res,{action,trial});
    } else if (req.actor.role === 'technician') {
      if (action === 'rate' && isUuid(trial) && [a,b].every(x=>['yes','no','unsure'].includes(x)))
        return send(req,res,{action,trial,a,b});
    } else throw denied();
    throw invalid();
  });

  // Check enrollment before accepting any media. The write rechecks the same
  // trial, session and assignment after decoding, under the case lock.
  let processing = 0;
  router.post(path, requireSession, limit, async (req, res) => {
    if (req.actor.role !== 'farmer') throw denied();
    if (!req.is('multipart/form-data')) throw invalid();
    const current = await execute(req,{action:'read'});
    if (current?.state !== 'capture') throw stale();
    if (processing >= 3) throw new HttpError(429, 'Please retry in a moment.');
    processing++;
    try {
      let command;
      try {
        await new Promise((resolve,reject)=>receive(req,res,err=>err ? reject(err) : resolve()));
        const {trial,ordinary,guided,referencePhoto,ordinaryPhoto,guidedPhoto} = req.body;
        if (trial !== current.trial) throw stale();
        command = {action:'submit',trial,ordinary:elapsed(ordinary),guided:elapsed(guided),previews:[]};
        for (const photo of [referencePhoto,ordinaryPhoto,guidedPhoto]) command.previews.push(await preview(photo));
        if (new Set(command.previews).size !== 3) throw invalid();
        command.ordinaryAligned = await markerFits(command.previews[1]);
        command.aligned = await markerFits(command.previews[2]);
      } catch (error) {
        throw error instanceof HttpError ? error : invalid();
      }
      return await send(req,res,command);
    } finally {
      processing--;
    }
  });
}
