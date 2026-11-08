import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { digest, encodePhoto, storePhoto } from '../photos.js';
import { acceptReportMedia, acceptActionMedia, prepareMedia, uploadMedia } from '../media.js';
import { PHOTO_BUCKET } from '../supabase.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isUuid, validateAction, validateReport } from '../validation.js';
import { filteredReports, reportCsv, reportFilters } from './report-filters.js';
import { reportLocation } from '../geography.js';

const PAGE_SIZE = 15;
const summaryFields = 'id, reference_number, crop, status, observed_on, suspected_type, suspected_issue, verified_at, created_at, updated_at, province_code, municipality_code, barangay_code, barangay_name, barangay:barangays(name)';
const receiptFields = 'id, reference_number, created_at';
const unavailable = () => new HttpError(404, 'This report is unavailable or you do not have access to it.');

export async function readCase(req, id) {
  if (!isUuid(id)) throw unavailable();
  const incident = dataOf(await req.db.from('incidents')
    .select(`${summaryFields}, farmer_id, description, symptoms, location_notes`).eq('id', id).maybeSingle());
  if (!incident) throw unavailable();
  return { ...incident, location: reportLocation(incident) };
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
      .eq('role', 'technician').eq('active', true).order('full_name'));
    res.json({ technicians });
  });

  router.get('/overview', requireSession, async (req, res) => {
    res.json(dataOf(await req.db.rpc('cw_dashboard_summary')));
  });

  router.get('/work-summary', requireSession, async (req, res) => {
    const choices = req.actor.role === 'farmer' ? ['needs-info']
      : req.actor.role === 'administrator' ? ['action', 'unassigned', 'unmatched', 'follow-up', 'needs-info']
      : ['action', 'follow-up', 'needs-info'];
    const totals = await Promise.all(choices.map(async (work) => {
      const result = await filteredReports(req.db.from('incidents').select('id', { count: 'exact', head: true }),
        reportFilters({ work }), req.actor.role);
      dataOf(result);
      return [work, result.count];
    }));
    res.json({ totals: Object.fromEntries(totals) });
  });

  router.get('/report-areas', requireSession, async (req, res) => {
    const columns = req.actor.role === 'administrator' ? 'id, name, active, latitude, longitude' : 'id, name';
    const areas = dataOf(await req.db.from('barangays').select(columns).order('name'));
    res.json({ areas });
  });

  router.get('/monitoring', requireSession, roleRequired('administrator', 'technician'), async (req, res) => {
    const { crop, status, province, municipality } = reportFilters(req.query);
    const batchSize = 500;
    const maxAreas = 2000;
    const areas = [];
    for (let offset = 0; offset <= maxAreas; offset += batchSize) {
      const result = await req.db.rpc('cw_monitoring', {
        p_crop: crop || null, p_status: status || null, p_province: province || null, p_municipality: municipality || null,
      }).range(offset, offset + batchSize - 1);
      if (offset && result.error?.code === 'PGRST103') break;
      const rows = dataOf(result);
      areas.push(...rows);
      if (rows.length < batchSize) break;
    }
    res.json({ areas: areas.slice(0, maxAreas).map((area) => ({
      id: area.id, report_count: area.report_count, ...reportLocation(area),
    })), truncated: areas.length > maxAreas });
  });

  router.get('/incidents/export', requireSession, roleRequired('administrator', 'technician'), async (req, res) => {
    const query = filteredReports(req.db.from('incidents').select(summaryFields, { count: 'exact' }), reportFilters(req.query), req.actor.role);
    const result = await query.limit(500);
    const incidents = dataOf(result);
    if (result.count > 500) throw new HttpError(422, 'Narrow the filters to export 500 or fewer reports.');
    res.attachment('cropwatch-reports.csv').type('text/csv').send(reportCsv(incidents));
  });

  router.get('/incidents', requireSession, async (req, res) => {
    const filters = reportFilters(req.query);
    const { page } = filters;
    const start = (page - 1) * PAGE_SIZE;
    const query = filteredReports(req.db.from('incidents').select(summaryFields, { count: 'exact' }), filters, req.actor.role);
    const result = await query.range(start, start + PAGE_SIZE - 1);
    if (result.error?.code === 'PGRST103' && page > 1) {
      return res.json({ incidents: [], page, pages: 1, total: 0 });
    }
    const incidents = dataOf(result);
    res.json({ incidents: incidents.map((incident) => ({ ...incident, location: reportLocation(incident) })),
      page, pages: Math.max(1, Math.ceil(result.count / PAGE_SIZE)), total: result.count });
  });

  router.get('/submissions/:key', requireSession, farmerOnly, async (req, res) => {
    if (!isUuid(req.params.key)) throw unavailable();
    const receipt = await findSubmission(req, req.params.key.toLowerCase());
    if (!receipt) throw unavailable();
    res.json({ report: receiptResult(receipt) });
  });

  router.post('/incidents', requireSession, farmerOnly, limitSubmissions, acceptReportMedia, async (req, res) => {
    const input = validateReport(req.body);
    const files = req.files?.photo || [];
    const videoFiles = req.files?.video || [];
    const media = await prepareMedia(videoFiles);
    const hashes = files.map((file) => digest(file.buffer));
    const fingerprint = digest(JSON.stringify([input, hashes.length > 1 ? hashes : hashes[0] ?? null, media.map((item) => item.hash)]));
    const existing = await findSubmission(req, input.submission_key);
    if (existing) {
      if (existing.submission_hash !== fingerprint) {
        throw new HttpError(409, 'This submission is already saved. Open My Reports to find its reference.');
      }
      return res.json({ report: receiptResult(existing), replayed: true });
    }

    if (input.barangay_id) {
      const barangay = dataOf(await req.db.from('barangays').select('id')
        .eq('id', input.barangay_id).eq('active', true).maybeSingle());
      if (!barangay) throw new HttpError(422, 'This saved reporting area is unavailable. Select your Caraga location.');
    }

    const photos = [];
    for (const file of files) {
      const photo = await encodePhoto(file);
      if (!photos.some((entry) => entry.hash === photo.hash)) photos.push(photo);
    }
    const bucket = clients.service.storage.from(PHOTO_BUCKET);
    for (const photo of photos) {
      const path = req.actor.id + '/' + input.submission_key + '/' + photo.hash + '.webp';
      await storePhoto(bucket, path, photo.bytes);
    }
    const mediaRefs = await uploadMedia(clients.service.storage.from('cropwatch-case-media'), req.actor.id, input.submission_key, media);
    const [result] = mutationData(await clients.service.rpc('cw_submit_report_media', {
      p_farmer: req.actor.id, p_key: input.submission_key, p_hash: fingerprint, p_barangay: input.barangay_id,
      p_crop: input.crop, p_observed_on: input.observed_on, p_suspected_type: input.suspected_type, p_description: input.description,
      p_details: {
        suspected_issue: input.suspected_issue, symptoms: input.symptoms, location_notes: input.location_notes,
        province_code: input.province_code, municipality_code: input.municipality_code, barangay_code: input.barangay_code,
        barangay_name: input.barangay_name,
      },
      p_photos: photos.map((photo) => ({ digest: photo.hash, bytes: photo.bytes.length })),
      p_media: mediaRefs,
    }));
    res.status(result.replayed ? 200 : 201).json({ report: receiptResult(result), replayed: result.replayed });
  });

  router.get('/incidents/:id', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const staff = req.actor.role !== 'farmer';
    const [photoResult, historyResult, findingResult, assignmentResult, noteResult, eventResult, mediaResult] = await Promise.all([
      req.db.from('incident_photos').select('id, created_at').eq('incident_id', incident.id).order('created_at').order('id'),
      req.db.from('status_history').select('from_status, to_status, rejection_reason, remarks, actor_role, changed_by, created_at')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      req.db.from('findings').select('kind, assessment, recommendations, farmer_message, created_at')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      staff ? req.db.from('assignments').select('technician_id, assigned_by, remarks, assigned_at')
        .eq('incident_id', incident.id).maybeSingle() : { data: null, error: null },
      staff ? req.db.from('case_notes').select('author_id, message, created_at').eq('incident_id', incident.id)
        .order('created_at', { ascending: false }) : { data: [], error: null },
      req.db.from('case_events').select('id, actor_id, action, message, recommendations, created_at, visibility')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }),
      req.db.from('case_media').select('id, event_id, content_type, size_bytes, created_at')
        .eq('incident_id', incident.id).order('created_at'),
    ]);
    const history = dataOf(historyResult);
    const notes = dataOf(noteResult);
    const assignment = dataOf(assignmentResult);
    const events = dataOf(eventResult);
    const media = dataOf(mediaResult);
    let reporter = null;
    const contacts = { farmer: null, technician: null };
    if (staff) {
      const ids = [...new Set([incident.farmer_id, assignment?.technician_id, assignment?.assigned_by,
        ...history.map((entry) => entry.changed_by), ...notes.map((entry) => entry.author_id), ...events.map((entry) => entry.actor_id)].filter(Boolean))];
      const people = dataOf(await clients.service.from('profiles').select('id, full_name').in('id', ids));
      const names = new Map(people.map((person) => [person.id, person.full_name]));
      reporter = names.get(incident.farmer_id);
      history.forEach((entry) => { entry.actor_name = names.get(entry.changed_by); });
      notes.forEach((entry) => { entry.author_name = names.get(entry.author_id); });
      events.forEach((entry) => { entry.author_name = names.get(entry.actor_id); });
      if (assignment) {
        assignment.technician_name = names.get(assignment.technician_id);
        assignment.administrator_name = names.get(assignment.assigned_by);
      }
    }
    const phoneIds = [staff ? incident.farmer_id : null, assignment?.technician_id].filter(Boolean);
    if (phoneIds.length) {
      const numbers = dataOf(await clients.service.from('account_preferences').select('profile_id, phone').in('profile_id', phoneIds));
      const byUser = new Map(numbers.map(({ profile_id, phone }) => [profile_id, phone]));
      if (staff) contacts.farmer = byUser.get(incident.farmer_id) || null;
      if (assignment) contacts.technician = byUser.get(assignment.technician_id) || null;
    }
    res.json({
      incident, reporter, contacts, assignment, photos: dataOf(photoResult), media, events,
      history, notes, findings: dataOf(findingResult),
    });
  });

  router.post('/incidents/:id/actions', requireSession, acceptActionMedia, async (req, res) => {
    const action = validateAction(req.body, req.actor.role);
    const incident = await readCase(req, req.params.id);
    const key = req.body?.action_key || randomUUID();
    if (!isUuid(key)) throw new HttpError(422, 'The case action key is invalid. Refresh and try again.');
    const media = await prepareMedia(req.files || []);
    const mediaRefs = await uploadMedia(clients.service.storage.from('cropwatch-case-media'), req.actor.id, key, media);
    const status = mutationData(await clients.service.rpc('cw_record_case_action', {
      p_actor: req.actor.id, p_incident: incident.id, ...action, p_key: key, p_media: mediaRefs,
    }));
    res.json({ status });
  });


  // Media never gets a public Storage URL. Re-check the active caller's case
  // membership using RLS before fetching the private object server-side.
  router.get('/incidents/:id/media/:mediaId', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    if (!isUuid(req.params.mediaId)) throw unavailable();
    const visible = dataOf(await req.db.from('case_media').select('id, content_type')
      .eq('incident_id', incident.id).eq('id', req.params.mediaId).maybeSingle());
    if (!visible) throw unavailable();
    const item = dataOf(await clients.service.from('case_media').select('object_path, content_type')
      .eq('incident_id', incident.id).eq('id', visible.id).maybeSingle());
    if (!item) throw unavailable();
    const signed = dataOf(await clients.service.storage.from('cropwatch-case-media').createSignedUrl(item.object_path, 60));
    const requestedRange = req.get('range');
    if (requestedRange && !/^bytes=\d*-\d*$/.test(requestedRange)) {
      return res.status(416).end();
    }
    let upstream;
    try {
      upstream = await fetch(signed.signedUrl, { redirect: 'error', signal: AbortSignal.timeout(45000),
        headers: requestedRange ? { Range: requestedRange } : {} });
      if (![200, 206].includes(upstream.status) || !upstream.body) throw new Error('Storage media unavailable');
    } catch { throw new HttpError(503, 'This attachment could not be opened. Try again.'); }
    res.set({ 'Content-Type': visible.content_type, 'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline' });
    for (const header of ['content-range', 'content-length']) {
      if (upstream.headers.has(header)) res.set(header, upstream.headers.get(header));
    }
    res.status(upstream.status);
    try { await pipeline(Readable.fromWeb(upstream.body), res); }
    catch (error) { if (!res.headersSent) throw error; else res.destroy(error); }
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
