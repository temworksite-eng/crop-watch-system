import { modelBenchmark } from '../analysis.js';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { barangays, municipalities, reportLocation } from '../geography.js';
import { roleRequired } from '../middleware/session.js';
import { requireContact } from '../contact.js';
import { isUuid } from '../validation.js';
import { signedHeaders, matchesGatewaySignature, credentialHash } from '../station-signature.js';
import sensorRules from '../../pilots/sensor/catalog.json' with { type: 'json' };
import { readCase } from './incidents.js';
import { csvRows, filteredReports, reportFilters } from './report-filters.js';

const diagnosisCategories = ['Pest', 'Disease', 'Abiotic stress', 'Other', 'Inconclusive'];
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

function gatewayHealth(body) {
  const health = body?.health ?? {};
  const rules = {
    firmware: value => typeof value === 'string' && /^[a-zA-Z0-9 ._+/-]{1,64}$/.test(value),
    signal_dbm: value => Number.isInteger(value) && value >= -160 && value <= 0,
    queue_depth: value => Number.isInteger(value) && value >= 0 && value <= 1_000_000,
    buffer_full: value => typeof value === 'boolean',
  };
  if (typeof health !== 'object' || Array.isArray(health) || Object.entries(health).some(([key, value]) =>
    !Object.hasOwn(rules, key) || !rules[key](value))) throw new HttpError(422, 'Check the gateway health fields.');
  return health;
}

export function gatewayRoutes(config, clients) {
  const router = Router();
  const stationLimit = rateLimit({
    windowMs: 60_000, limit: 90, keyGenerator: req => req.params.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Station syncing is temporarily throttled.' },
  });
  async function authenticate(req, res, next) {
    if (!clients || !config.fieldSensors) throw new HttpError(503, 'The CropWatch sensor pilot is disabled.');
    const signed = signedHeaders(req);
    if (signed) {
      const key = dataOf(await clients.service.rpc('cw_station_verify_key', { p_id: signed.id }));
      if (matchesGatewaySignature(key, signed, req.gatewayBytes)) {
        req.stationAuth = { key, signed };
        return next();
      }
    } else if (config.legacyGateway && !req.get('x-cw-signature')) {
      const token = /^Bearer (cws_[a-f0-9]{64})$/.exec(req.get('authorization') || '')?.[1];
      if (isUuid(req.params.id) && token) {
        req.stationAuth = { key: credentialHash(token) };
        return next();
      }
    }
    throw new HttpError(401, 'Station signature is unavailable. Check the gateway clock and credential.');
  }
  router.post('/stations/:id/readings', fieldLimit(), authenticate, stationLimit, async (req, res) => {
    const { readings, power } = readingBatch(req.body);
    const { key, signed } = req.stationAuth;
    const params = { p_id: req.params.id, p_hash: key, p_readings: readings, p_power: power };
    const result = signed ? await clients.service.rpc('cw_station_ingest_signed', { ...params,
      p_nonce: signed.nonce, p_sent: new Date(Number(signed.time)*1000).toISOString(), p_health: gatewayHealth(req.body),
    }) : await clients.service.rpc('cw_station_ingest', params);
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
  result.operations?.groups.forEach(({ kind,label,total }) => rows.push([kind,label,total]));
  result.operations?.stations.forEach(({ label,observed_hours,expected_hours }) => {
    rows.push(['Hours with gateway contact',label,observed_hours], ['Estimated hours in station observation window',label,expected_hours]);
  });
  result.operations?.benchmark.classes.forEach(({ label,precision,recall,f1,support }) => {
    for (const [metric,value] of Object.entries({precision,recall,f1,support})) rows.push(['Research benchmark '+metric,label,value]);
  });
  return csvRows(rows);
}

export function fieldRoutes(config, requireSession) {
  const router = Router();
  const writeLimit = fieldLimit();

  const permitted = { sensors: config.fieldSensors, aiConsent: config.aiConsent, photoGuide: config.photoGuide };
  const availability = async (req) => mutationData(await req.db.rpc('cw_field_preferences'));
  router.get('/push/quiet-hours', requireSession, async (req,res) => {
    res.json({ quiet:mutationData(await req.db.rpc('cw_quiet_hours', { p_write:false,p_start:null,p_end:null })) });
  });
  router.patch('/push/quiet-hours', requireSession, writeLimit, async (req,res) => {
    const { start, end } = req.body ?? {};
    if (!(start === null && end === null) && (!Number.isInteger(start) || !Number.isInteger(end)
      || start < 0 || start > 1439 || end < 0 || end > 1439 || start === end)) {
      throw new HttpError(422, 'Choose different quiet-hour start and end times.');
    }
    res.json({ quiet:mutationData(await req.db.rpc('cw_quiet_hours', { p_write:true,p_start:start,p_end:end })) });
  });
  router.get('/field-tools/support',requireSession,async(req,res)=>{
    res.set('Cache-Control','no-store').json({items:dataOf(await req.db.rpc('cw_support',{op:'list',a:{}}))});
  });
  router.post('/field-tools/support',requireSession,writeLimit,async(req,res)=>{
    const {id,category,message}=req.body || {};
    if(!isUuid(id) || !['problem','feedback'].includes(category) || typeof message!=='string'
      || message.trim().length<10 || message.trim().length>1200) throw new HttpError(422,'Describe your question or issue in 10 to 1,200 characters.');
    res.status(201).json({id:mutationData(await req.db.rpc('cw_support',{op:'send',a:{id,category,message}}))});
  });
  router.post('/field-tools/support/:id/resolve',requireSession,admin,writeLimit,async(req,res)=>{
    if(!isUuid(req.params.id)) throw new HttpError(422,'Invalid support reference.');
    mutationData(await req.db.rpc('cw_support',{op:'resolve',a:{id:req.params.id}})); res.status(204).end();
  });
  router.get('/field-tools/advisories', requireSession, async (req,res) => {
    res.set('Cache-Control','no-store').json(dataOf(await req.db.rpc('cw_bulletins',{op:'list',a:{}})));
  });
  router.put('/field-tools/advisories/area', requireSession, writeLimit, async (req,res) => {
    const { city = null, village = null } = req.body || {};
    if ((city !== null && !municipalities.has(city)) || (village !== null && (!city || barangays.get(village)?.municipalityCode !== city))) {
      throw new HttpError(422,'Choose a Caraga municipality and a barangay within it.');
    }
    mutationData(await req.db.rpc('cw_bulletins',{op:'subscribe',a:{city,village}})); res.status(204).end();
  });
  router.post('/field-tools/advisories/:id/archive', requireSession, admin, writeLimit, async (req,res) => {
    if (!isUuid(req.params.id) || req.body?.confirmed !== true) throw new HttpError(422,'Confirm this advisory archive.');
    res.json({ id:mutationData(await req.db.rpc('cw_bulletins',{op:'archive',a:{id:req.params.id}})) });
  });
  async function saveBulletin(req,res) {
    const { id, title, message, confirmed } = req.body ?? {};
    if (!isUuid(id) || confirmed !== true || typeof title !== 'string' || typeof message !== 'string'
      || /[\x00-\x1f\x7f]/.test(title) || /[\x00-\x08\x0b-\x1f\x7f]/.test(message)
      || title.trim().length < 3 || title.trim().length > 100 || message.trim().length < 10 || message.trim().length > 1200) {
      throw new HttpError(422, 'Confirm the advisory title and message.');
    }
    const { audience = 'all', priority = 'normal', area = '', expires = '', reference = '', revision } = req.body;
    const edit = req.method === 'PATCH';
    if ((edit && (id !== req.params.id || !Number.isInteger(revision) || revision < 1)) ||
        (reference !== '' && (typeof reference !== 'string' || reference.length > 500 ||
        !/^https:\/\/(?:[a-z0-9-]+\.)*(?:gov\.ph|irri\.org|fao\.org)\/[^\s]*$/u.test(reference)))) {
      throw new HttpError(422,'Choose an official HTTPS reference on gov.ph, irri.org or fao.org and a current advisory.');
    }
    if (!['all','farmer','technician','administrator'].includes(audience) || !['normal','important','urgent'].includes(priority)
      || (area !== '' && !municipalities.has(area) && !barangays.has(area))
      || (expires !== '' && (typeof expires !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(expires) || !Number.isFinite(Date.parse(expires))
      || new Date(expires).toISOString().slice(0,10) !== expires))) throw new HttpError(422,'Check the advisory area, audience, priority and expiry.');
    res.status(edit ? 200 : 201).json({ id:mutationData(await req.db.rpc('cw_bulletins',{op:edit?'edit':'publish',a:{id,title,message,audience,priority,area,expires,reference,revision}})) });
  }
  router.post('/field-tools/advisories',requireSession,admin,writeLimit,saveBulletin);
  router.patch('/field-tools/advisories/:id',requireSession,admin,writeLimit,saveBulletin);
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
    const args = { p_days:Number(raw) };
    const [baseline, ops] = await Promise.all([req.db.rpc('cw_case_analytics',args),req.db.rpc('cw_operations_analytics',args)]);
    const result = mutationData(baseline);
    const operations = mutationData(ops);
    operations.groups = operations.groups.map(row => ({ ...row, label:row.kind==='barangay'?(barangays.get(row.label)?.name || row.label):row.label }));
    result.operations = { ...operations,benchmark:modelBenchmark };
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
    const finding = dataOf(await req.db.from('verified_diagnoses').select('category,condition,impact,created_at').eq('incident_id', incident.id).maybeSingle());
    res.json({ finding });
  });
  router.post('/incidents/:id/verified-finding', requireSession, tech, requireContact, writeLimit, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const { category, condition, impact = null } = req.body ?? {};
    if (!incident.verified_at) throw new HttpError(409, 'Verify the case before recording a structured finding.');
    if (impact !== null && !['Low','Moderate','High'].includes(impact)) throw new HttpError(422,'Choose a verified impact rating.');
    if (!diagnosisCategories.includes(category) || typeof condition !== 'string' || condition.trim().length < 3
        || condition.trim().length > 120 || /[\x00-\x1f\x7f]/.test(condition)) {
      throw new HttpError(422, 'Choose a category and enter a finding of 3 to 120 characters.');
    }
    mutationData(await req.db.rpc('cw_verified_finding_impact', {
      p_case: incident.id, p_category: category, p_condition: condition.trim(), p_impact:impact,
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
    const id = mutationData(await req.db.rpc('cw_station_manage', {
      p_id: null, p_action: 'register', p_name: name.trim(), p_area: area_code, p_sample: sample_seconds,
      p_calibration: calibration, p_hash: null,
    }));
    res.status(201).json({ id });
  });
  router.post('/stations/:id/actions', requireSession, admin, pilot, writeLimit, async (req, res) => {
    const { action, confirmed } = req.body ?? {};
    if (!isUuid(req.params.id) || !['activate', 'deactivate', 'revoke'].includes(action) || confirmed !== true) {
      throw new HttpError(422, 'Confirm a valid station action.');
    }
    const id = mutationData(await req.db.rpc('cw_station_manage', {
      p_id: req.params.id, p_action: action, p_name: null, p_area: null, p_sample: null,
      p_calibration: null, p_hash: null,
    }));
    res.json({ id });
  });
  const assignments = (req, technician = null, active = null) => req.db.rpc('cw_station_assignment', {
    p_station: req.params.id, p_technician: technician, p_active: active,
  });
  router.get('/stations/:id/assignments', requireSession, admin, pilot, async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'This station is unavailable.');
    res.json({ staff: mutationData(await assignments(req)) });
  });
  router.put('/stations/:id/assignments', requireSession, admin, pilot, writeLimit, async (req, res) => {
    const { technician, active, confirmed } = req.body ?? {};
    if (!isUuid(req.params.id) || !isUuid(technician) || typeof active !== 'boolean' || confirmed !== true) {
      throw new HttpError(422, 'Confirm a valid Technician assignment.');
    }
    res.json({ staff: mutationData(await assignments(req, technician, active)) });
  });

  router.post('/stations/:id/operations', requireSession, staff, pilot, writeLimit, async (req, res) => {
    const { action, ...payload } = req.body ?? {};
    if (!isUuid(req.params.id) || !['maintenance','threshold','configure','acknowledge','resolve'].includes(action)
      || (['acknowledge','resolve'].includes(action) && !isUuid(payload.alert_id))) throw new HttpError(422, 'Choose a station operation.');
    if (['maintenance','threshold','configure'].includes(action)
      && (req.actor.role !== 'administrator' || payload.confirmed !== true)) {
      throw new HttpError(403, 'Station changes require Administrator confirmation.');
    }
    if (action === 'threshold' && (!Number.isFinite(payload.low) || !Number.isFinite(payload.high)
      || typeof payload.sensor_type !== 'string' || !Object.hasOwn(sensorRules, payload.sensor_type))) {
      throw new HttpError(422, 'Choose a valid reading limit and unit.');
    }
    mutationData(await req.db.rpc('cw_station_operate', { p_id: req.params.id, p_action: action, p_payload: payload }));
    res.sendStatus(204);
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
