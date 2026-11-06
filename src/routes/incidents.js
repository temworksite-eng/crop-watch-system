import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { acceptPhoto, digest, encodePhoto, storePhoto } from '../photos.js';
import { PHOTO_BUCKET } from '../supabase.js';
import { isUuid, statuses, validateAction, validateReport } from '../validation.js';

const PAGE_SIZE = 15;
const summaryFields = 'id, reference_number, crop, status, observed_on, suspected_type, created_at, updated_at, barangay:barangays(name)';
const receiptFields = 'id, reference_number, created_at';
const unavailable = () => new HttpError(404, 'This report is unavailable or you do not have access to it.');

export async function readCase(req, id) {
  if (!isUuid(id)) throw unavailable();
  const incident = dataOf(await req.db.from('incidents')
    .select(`${summaryFields}, farmer_id, description`).eq('id', id).maybeSingle());
  if (!incident) throw unavailable();
  return incident;
}

function receiptResult(receipt) {
  return { id: receipt.id, reference_number: receipt.reference_number, created_at: receipt.created_at };
}

async function findSubmission(req, key) {
  return dataOf(await req.db.from('incidents').select(`${receiptFields}, submission_hash`)
    .eq('farmer_id', req.actor.id).eq('submission_key', key).maybeSingle());
}

export function incidentRoutes(clients, requireSession) {
  const router = Router();
  const farmerOnly = roleRequired('farmer');
  const limitSubmissions = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 20, keyGenerator: (req) => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many submissions. Keep your draft and try again in a few minutes.' },
  });

  router.get('/barangays', requireSession, farmerOnly, async (req, res) => {
    const barangays = dataOf(await req.db.from('barangays').select('id, name').eq('active', true).order('name'));
    res.json({ barangays, submissionKey: randomUUID() });
  });

  router.get('/technicians', requireSession, roleRequired('administrator'), async (req, res) => {
    const technicians = dataOf(await req.db.from('profiles').select('id, full_name')
      .eq('role', 'technician').order('full_name'));
    res.json({ technicians });
  });

  router.get('/overview', requireSession, async (req, res) => {
    const count = (group) => {
      const query = req.db.from('incidents').select('id', { count: 'exact', head: true });
      return group.length ? query.in('status', group) : query;
    };
    const results = await Promise.all([
      count([]),
      count(req.actor.role === 'administrator' ? ['Submitted', 'Under Review'] : ['Assigned', 'Under Investigation', ...(req.actor.role === 'farmer' ? ['Submitted', 'Under Review'] : [])]),
      count(['Resolved', 'Rejected']),
    ]);
    for (const result of results) dataOf(result);
    res.json({ total: results[0].count, active: results[1].count, closed: results[2].count });
  });

  router.get('/incidents', requireSession, async (req, res) => {
    const { status = '', q = '', page = '1' } = req.query;
    if (typeof status !== 'string' || (status && !statuses.includes(status))) throw new HttpError(422, 'Choose a valid status filter.');
    if (typeof q !== 'string' || !/^[\p{L}\p{N} .-]{0,60}$/u.test(q)) {
      throw new HttpError(422, 'Search with letters, numbers, spaces, hyphens or periods.');
    }
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)) throw new HttpError(422, 'Choose a valid page.');
    const start = (Number(page) - 1) * PAGE_SIZE;
    let query = req.db.from('incidents').select(summaryFields, { count: 'exact' })
      .order('updated_at', { ascending: false }).order('id').range(start, start + PAGE_SIZE - 1);
    if (status) query = query.eq('status', status);
    const term = q.trim();
    if (term) query = query.or(`reference_number.ilike.*${term}*,crop.ilike.*${term}*`);
    const result = await query;
    if (result.error?.code === 'PGRST103' && Number(page) > 1) {
      return res.json({ incidents: [], page: Number(page), pages: 1, total: 0 });
    }
    const incidents = dataOf(result);
    res.json({ incidents, page: Number(page), pages: Math.max(1, Math.ceil(result.count / PAGE_SIZE)), total: result.count });
  });

  router.get('/submissions/:key', requireSession, farmerOnly, async (req, res) => {
    if (!isUuid(req.params.key)) throw unavailable();
    const receipt = await findSubmission(req, req.params.key.toLowerCase());
    if (!receipt) throw unavailable();
    res.json({ report: receiptResult(receipt) });
  });

  router.post('/incidents', requireSession, farmerOnly, limitSubmissions, acceptPhoto, async (req, res) => {
    const input = validateReport(req.body);
    const fileHash = req.file ? digest(req.file.buffer) : null;
    const fingerprint = digest(JSON.stringify([input, fileHash]));
    const existing = await findSubmission(req, input.submission_key);
    if (existing) {
      if (existing.submission_hash !== fingerprint) {
        throw new HttpError(409, 'This submission is already saved. Open My Reports to find its reference.');
      }
      return res.json({ report: receiptResult(existing), replayed: true });
    }

    const barangay = dataOf(await req.db.from('barangays').select('id')
      .eq('id', input.barangay_id).eq('active', true).maybeSingle());
    if (!barangay) throw new HttpError(422, 'Choose an active prototype barangay.', { barangay_id: 'Select a barangay from the list.' });

    const photo = req.file ? await encodePhoto(req.file) : null;
    if (photo) {
      const path = `${req.actor.id}/${input.submission_key}/${photo.hash}.webp`;
      await storePhoto(clients.service.storage.from(PHOTO_BUCKET), path, photo.bytes);
    }
    const [result] = mutationData(await clients.service.rpc('cw_create_incident', {
      p_farmer: req.actor.id, p_key: input.submission_key, p_hash: fingerprint, p_barangay: input.barangay_id,
      p_crop: input.crop, p_observed_on: input.observed_on, p_suspected_type: input.suspected_type,
      p_description: input.description, p_photo_digest: photo?.hash ?? null, p_photo_bytes: photo?.bytes.length ?? null,
    }));
    res.status(result.replayed ? 200 : 201).json({ report: receiptResult(result), replayed: result.replayed });
  });

  router.get('/incidents/:id', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const staff = req.actor.role !== 'farmer';
    const [photoResult, historyResult, findingResult, assignmentResult] = await Promise.all([
      req.db.from('incident_photos').select('id, created_at').eq('incident_id', incident.id),
      req.db.from('status_history').select('from_status, to_status, rejection_reason, created_at')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      req.db.from('findings').select('kind, assessment, recommendations, farmer_message, created_at')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      staff ? req.db.from('assignments').select('technician_id, assigned_by, remarks, assigned_at')
        .eq('incident_id', incident.id).maybeSingle() : { data: null, error: null },
    ]);
    const assignment = dataOf(assignmentResult);
    let reporter = null;
    if (staff) {
      const ids = [incident.farmer_id, assignment?.technician_id, assignment?.assigned_by].filter(Boolean);
      const people = dataOf(await clients.service.from('profiles').select('id, full_name').in('id', ids));
      const names = new Map(people.map((person) => [person.id, person.full_name]));
      reporter = names.get(incident.farmer_id);
      if (assignment) {
        assignment.technician_name = names.get(assignment.technician_id);
        assignment.administrator_name = names.get(assignment.assigned_by);
      }
    }
    res.json({
      incident, reporter, assignment, photos: dataOf(photoResult),
      history: dataOf(historyResult), findings: dataOf(findingResult),
    });
  });

  router.post('/incidents/:id/actions', requireSession, async (req, res) => {
    const action = validateAction(req.body, req.actor.role);
    const incident = await readCase(req, req.params.id);
    const status = mutationData(await clients.service.rpc('cw_staff_action', {
      p_actor: req.actor.id, p_incident: incident.id, ...action,
    }));
    res.json({ status });
  });

  router.get('/incidents/:id/photos/:photoId', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    if (!isUuid(req.params.photoId)) throw unavailable();
    const photo = dataOf(await clients.service.from('incident_photos').select('object_path, content_type')
      .eq('incident_id', incident.id).eq('id', req.params.photoId).maybeSingle());
    if (!photo) throw unavailable();

    // The short-lived storage URL stays on the server. A copied CropWatch photo
    // URL still requires the reader to pass this same case authorization check.
    const signed = dataOf(await clients.service.storage.from(PHOTO_BUCKET).createSignedUrl(photo.object_path, 60),
      'CropWatch could not open this photo. Please try again.');
    let bytes;
    try {
      const upstream = await fetch(signed.signedUrl, { signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!upstream.ok) throw new Error('Storage returned an error');
      bytes = Buffer.from(await upstream.arrayBuffer());
    } catch {
      throw new HttpError(503, 'CropWatch could not open this photo. Please try again.');
    }
    res.type(photo.content_type).send(bytes);
  });

  return router;
}
