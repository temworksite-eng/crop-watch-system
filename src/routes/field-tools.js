import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { barangays, municipalities, reportLocation } from '../geography.js';
import { roleRequired } from '../middleware/session.js';
import { requireContact } from '../contact.js';
import { isUuid } from '../validation.js';
import { readCase } from './incidents.js';
import { csvRows, filteredReports, reportFilters } from './report-filters.js';

const sensorRules = {
  soil_moisture: ['%', 0, 100], air_temperature: ['°C', -40, 85],
  relative_humidity: ['%', 0, 100], rainfall: ['mm', 0, 500], soil_ph: ['pH', 0, 14],
};
const diagnosisCategories = ['Pest', 'Disease', 'Abiotic stress', 'Other', 'Inconclusive'];
const hash = (credential) => createHash('sha256').update(credential).digest('hex');
const fieldLimit = () => rateLimit({
  windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many requests. Retry in a minute.' },
});
const staff = roleRequired('technician', 'administrator');
const admin = roleRequired('administrator');
const tech = roleRequired('technician');
const farmer = roleRequired('farmer');

function stationArea(code) {
  const place = barangays.get(code);
  if (!place) return { label: 'Reporting area unavailable', latitude: null, longitude: null };
  return reportLocation({ barangay_code: code, barangay_name: place.name,
    municipality_code: place.municipalityCode, province_code: municipalities.get(place.municipalityCode)?.provinceCode });
}

function readingBatch(body) {
  const { readings, power_percent: power = null } = body ?? {};
  if (!Array.isArray(readings) || readings.length > 12 || (power !== null && (!Number.isInteger(power) || power < 0 || power > 100))) {
    throw new HttpError(422, 'Choose a valid batch or heartbeat.');
  }
  const checked = readings.map((reading) => {
    const { sequence, sensor_type, value, unit, measured_at, quality } = reading ?? {};
    const rule = typeof sensor_type === 'string' && Object.hasOwn(sensorRules, sensor_type) && sensorRules[sensor_type];
    if (!rule || !Number.isSafeInteger(sequence) || sequence < 1 || unit !== rule[0] || !Number.isFinite(value)
        || value < rule[1] || value > rule[2] || !['valid', 'provisional', 'suspect'].includes(quality)
        || typeof measured_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(measured_at)
        || !Number.isFinite(Date.parse(measured_at))
        || new Date(measured_at).toISOString().slice(0, 19) !== measured_at.slice(0, 19)) {
      throw new HttpError(422, 'Check reading sequence, UTC measurement time, unit, value and quality.');
    }
    return { sequence, sensor_type, value, unit, measured_at, quality };
  });
  return { readings: checked, power };
}

export function gatewayRoutes(config, clients) {
  const router = Router();
  router.post('/stations/:id/readings', fieldLimit(), async (req, res) => {
    if (!clients || !config.fieldSensors) throw new HttpError(503, 'The CropWatch sensor pilot is disabled.');
    const token = /^Bearer (cws_[a-f0-9]{64})$/.exec(req.get('authorization') || '')?.[1];
    if (!isUuid(req.params.id) || !token) throw new HttpError(401, 'Station credentials are unavailable.');
    const { readings, power } = readingBatch(req.body);
    const result = await clients.service.rpc('cw_station_ingest', {
      p_id: req.params.id, p_hash: hash(token), p_readings: readings, p_power: power,
    });
    if (result.error?.code === '42501') throw new HttpError(401, 'Station credentials are unavailable.');
    res.json({ accepted_through: mutationData(result) });
  });
  return router;
}

export function analyticsCsv(result) {
  const rows = [['Metric', 'Group', 'Value']];
  for (const [name, value] of Object.entries(result.counts)) rows.push(['Counts', name, value]);
  for (const [name, value] of Object.entries(result.timing)) rows.push(['Timing in hours or sample count', name, value]);
  rows.push(['Reporting period', 'Days', result.days], ['Cases', 'Reassignment events', result.reassignments]);
  const titles = { crop: 'Reports by crop', suspected: 'Farmer suspected category', verified: 'Technician verified category',
    conditions: 'Technician verified condition', status: 'Current case status', period: 'Submission month', workload: 'Open assigned cases' };
  result.groups.forEach(({ kind, label, total }) => rows.push([titles[kind] || kind, label, total]));
  result.geography.forEach(({ label, total }) => rows.push(['Current-year municipality, suppressed below five distinct Farmers', label, total]));
  return csvRows(rows);
}

export function fieldRoutes(config, requireSession) {
  const router = Router();
  const writeLimit = fieldLimit();

  const permitted = { sensors: config.fieldSensors, aiConsent: config.aiConsent, photoGuide: config.photoGuide };
  const availability = async (req) => mutationData(await req.db.rpc('cw_field_preferences'));
  router.get('/field-tools', requireSession, async (req, res) => {
    const enabled = await availability(req);
    res.json({
      analytics: req.actor.role !== 'farmer', sensors: Boolean(permitted.sensors && enabled.sensors && req.actor.role !== 'farmer'),
      aiConsent: Boolean(permitted.aiConsent && enabled.aiConsent), aiInference: false,
      photoGuide: Boolean(permitted.photoGuide && enabled.photoGuide),
    });
  });
  router.get('/field-tools/settings', requireSession, admin, async (req, res) => {
    res.json({ configured: permitted, enabled: await availability(req), validatedModel: false });
  });
  router.patch('/field-tools/settings', requireSession, admin, writeLimit, async (req, res) => {
    const { module, enabled, confirmed } = req.body ?? {};
    if (typeof module !== 'string' || !Object.hasOwn(permitted, module) || typeof enabled !== 'boolean' || confirmed !== true) {
      throw new HttpError(422, 'Confirm a valid module change.');
    }
    if (enabled && !permitted[module]) throw new HttpError(503, 'Configure this module on the server before enabling it.');
    mutationData(await req.db.rpc('cw_set_field_preference', { p_module: module, p_enabled: enabled }));
    res.sendStatus(204);
  });
  async function analytics(req) {
    const raw = req.query.days ?? '90';
    if (!['30', '90', '365'].includes(raw)) throw new HttpError(422, 'Choose a 30, 90, or 365 day reporting period.');
    const result = mutationData(await req.db.rpc('cw_case_analytics', { p_days: Number(raw) }));
    result.geography = result.geography.map(row => ({ ...row, label: municipalities.get(row.label)?.name || row.label }));
    return result;
  }
  router.get('/analytics', requireSession, staff, writeLimit, async (req, res) => res.json(await analytics(req)));
  router.get('/analytics/export', requireSession, staff, writeLimit, async (req, res) => {
    res.attachment('cropwatch-report-analytics.csv').type('text/csv; charset=utf-8').send(analyticsCsv(await analytics(req)));
  });

  router.get('/map-reports', requireSession, async (req, res) => {
    const filters = reportFilters({ status: req.query.status ?? '', page: req.query.page ?? '1' });
    const pageSize = 50;
    const start = (filters.page - 1) * pageSize;
    const result = await filteredReports(req.db.from('incidents').select(
      'id,reference_number,crop,status,created_at,province_code,municipality_code,barangay_code,barangay_name,barangay:barangays(name)',
      { count: 'exact' }), filters, req.actor.role).range(start, start + pageSize - 1);
    if (result.error?.code === 'PGRST103' && filters.page > 1) return res.json({ items: [], pages: 1 });
    const items = dataOf(result).map(({ id, reference_number, crop, status, created_at, ...area }) =>
      ({ id, reference_number, crop, status, created_at, location: reportLocation(area) }));
    res.json({ items, pages: Math.max(1, Math.ceil(result.count / pageSize)) });
  });

  router.get('/incidents/:id/verified-finding', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const finding = dataOf(await req.db.from('verified_diagnoses').select('category,condition,created_at').eq('incident_id', incident.id).maybeSingle());
    res.json({ finding });
  });
  router.post('/incidents/:id/verified-finding', requireSession, tech, requireContact, writeLimit, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const { category, condition } = req.body ?? {};
    if (!incident.verified_at) throw new HttpError(409, 'Verify the case before recording a structured finding.');
    if (!diagnosisCategories.includes(category) || typeof condition !== 'string' || condition.trim().length < 3
        || condition.trim().length > 120 || /[\x00-\x1f\x7f]/.test(condition)) {
      throw new HttpError(422, 'Choose a category and enter a finding of 3 to 120 characters.');
    }
    mutationData(await req.db.rpc('cw_record_verified_finding', {
      p_case: incident.id, p_category: category, p_condition: condition.trim(),
    }));
    res.sendStatus(204);
  });

  const pilot = async (req, res, next) => {
    if (!config.fieldSensors || !(await availability(req)).sensors) throw new HttpError(503, 'The CropWatch sensor pilot is disabled.');
    next();
  };
  async function stations(req, id) {
    const result = mutationData(await req.db.rpc('cw_stations', { p_id: id }));
    return result.map(row => ({ ...row, location: stationArea(row.area_code) }));
  }
  router.get('/stations', requireSession, staff, pilot, async (req, res) => res.json({ stations: await stations(req, null) }));
  router.get('/stations/:id', requireSession, staff, pilot, async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'This station is unavailable.');
    const [station] = await stations(req, req.params.id);
    if (!station) throw new HttpError(404, 'This station is unavailable.');
    res.json({ station });
  });
  router.post('/stations', requireSession, admin, pilot, writeLimit, async (req, res) => {
    const { name, area_code, sample_seconds, calibration = {} } = req.body ?? {};
    const known = barangays.get(area_code);
    if (typeof name !== 'string' || name.trim().length < 3 || name.trim().length > 80 || !known
        || !Number.isInteger(sample_seconds) || sample_seconds < 60 || sample_seconds > 86_400
        || !calibration || typeof calibration !== 'object' || Array.isArray(calibration)
        || Object.entries(calibration).some(([type, note]) =>
          !Object.hasOwn(sensorRules, type) || typeof note !== 'string' || note.trim().length > 220)) {
      throw new HttpError(422, 'Enter a station name, catalog barangay, sampling interval and calibration notes.');
    }
    const credential = 'cws_' + randomBytes(32).toString('hex');
    const id = mutationData(await req.db.rpc('cw_station_manage', {
      p_id: null, p_action: 'register', p_name: name.trim(), p_area: area_code, p_sample: sample_seconds,
      p_calibration: calibration, p_hash: hash(credential),
    }));
    res.status(201).json({ id, credential });
  });
  router.post('/stations/:id/actions', requireSession, admin, pilot, writeLimit, async (req, res) => {
    const { action, confirmed } = req.body ?? {};
    if (!isUuid(req.params.id) || !['activate', 'deactivate', 'rotate', 'revoke'].includes(action) || confirmed !== true) {
      throw new HttpError(422, 'Confirm a valid station action.');
    }
    const credential = action === 'rotate' ? 'cws_' + randomBytes(32).toString('hex') : null;
    const id = mutationData(await req.db.rpc('cw_station_manage', {
      p_id: req.params.id, p_action: action, p_name: null, p_area: null, p_sample: null,
      p_calibration: null, p_hash: credential ? hash(credential) : null,
    }));
    res.json({ id, ...(credential ? { credential } : {}) });
  });

  router.get('/incidents/:id/ai-research', requireSession, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    const items = mutationData(await req.db.rpc('cw_ai_research', { p_case: id }));
    res.json({ items, consentAvailable: Boolean(config.aiConsent && (await availability(req)).aiConsent), inferenceAvailable: false });
  });
  router.post('/incidents/:id/ai-research/consent', requireSession, farmer, writeLimit, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    const { image_id, allow } = req.body ?? {};
    if (!isUuid(image_id) || typeof allow !== 'boolean') throw new HttpError(422, 'Choose a report photo and consent choice.');
    if (allow && !config.aiConsent) throw new HttpError(503, 'CropWatch research consent is disabled.');
    mutationData(await req.db.rpc('cw_ai_consent', { p_case: id, p_image: image_id, p_allow: allow }));
    res.sendStatus(204);
  });
  router.post('/incidents/:id/ai-research/:research/review', requireSession, tech, writeLimit, async (req, res) => {
    const { id } = await readCase(req, req.params.id);
    if (!isUuid(req.params.research)) throw new HttpError(422, 'Choose a research result.');
    mutationData(await req.db.rpc('cw_ai_review', { p_case: id, p_research: req.params.research, p_decision: req.body?.decision ?? null }));
    res.sendStatus(204);
  });

  return router;
}
