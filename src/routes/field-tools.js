import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { barangays, municipalities, reportLocation } from '../geography.js';
import { roleRequired } from '../middleware/session.js';
import { requireContact } from '../contact.js';
import { isUuid } from '../validation.js';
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
  async function analytics(req) {
    const raw = req.query.days ?? '90';
    if (!['30', '90', '365'].includes(raw)) throw new HttpError(422, 'Choose a 30, 90, or 365 day reporting period.');
    const args = { p_days:Number(raw) };
    const result = mutationData(await req.db.rpc('cw_case_analytics',args));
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

  return router;
}
