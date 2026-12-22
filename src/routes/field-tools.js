import { registerKnowledge } from './knowledge.js';
import { registerReplay } from './fieldlens-replay.js';
import { registerResearch } from './fieldlens-research.js';
import { registerTrends } from './fieldlens-trends.js';
import { registerEvidence } from './fieldlens-evidence.js';
import { replayWindow } from '../../public/assets/fieldlens-replay.js';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { municipalities, reportLocation } from '../geography.js';
import { roleRequired } from '../middleware/session.js';
import { requireContact } from '../contact.js';
import { isUuid } from '../validation.js';
import { registerAdvisoryRoutes } from './advisories.js';
import { readCase } from './incidents.js';
import { registerComparison } from './fieldlens-comparison.js';
import { fieldContext } from '../fieldlens/context.js';
import { readReview, reviewInput, reviewSummary, readPatterns, savePlan } from '../fieldlens.js';
import { csvRows, filteredReports, reportFilters } from './report-filters.js';

const diagnosisCategories = ['Pest', 'Disease', 'Abiotic stress', 'Other', 'Inconclusive'];
const fieldLimit = () => rateLimit({
  windowMs: 60_000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false,
  message: { error: 'Too many requests. Retry in a minute.' },
});
const staff = roleRequired('technician', 'administrator');
const admin = roleRequired('administrator');
const tech = roleRequired('technician');
const mapReportFields = 'id,reference_number,crop,status,created_at,province_code,municipality_code,barangay_code,barangay_name,barangay:barangays(name)';

function mapReportsQuery(req, filters) {
  return filteredReports(req.db.from('cw_my_reports').select(mapReportFields, { count: 'exact' }), filters, req.actor.role);
}

export function analyticsCsv(result) {
  const rows = [['Metric', 'Group', 'Value']];
  for (const [name, value] of Object.entries(result.counts)) if (name !== 'has_symptoms') rows.push(['Counts', name, value]);
  for (const [name, value] of Object.entries(result.timing)) rows.push(['Timing in hours or sample count', name, value]);
  rows.push(['Reporting period', 'Days', result.days], ['Cases', 'Reassignment events', result.reassignments]);
  const titles = { crop: 'Reports by crop', verified: 'Technician verified category',
    conditions: 'Technician verified condition', status: 'Current case status', period: 'Submission month', workload: 'Open assigned cases' };
  result.groups.filter(row => row.kind !== 'suspected').forEach(({ kind, label, total }) => rows.push([titles[kind] || kind, label, total]));
  result.geography.forEach(({ label, total }) => rows.push(['Current-year municipality, suppressed below five distinct Farmers', label, total]));
  return csvRows(rows);
}

export function fieldRoutes(config, requireSession, clients) {
  const router = Router();
  const writeLimit = fieldLimit();
  const evidence=config.fieldLensEvidence && config.fieldLensReview && config.fieldLensCoach &&
    config.fieldLensReplies && config.fieldLensReplyAssistant;
  if(evidence)registerEvidence(router,requireSession,clients?.service,fieldLimit());
  const trends=evidence && config.fieldLensTrends;
  if(trends)registerTrends(router,requireSession,clients?.service,fieldLimit());
  const replay=config.fieldLensReplay && config.fieldLensPatterns && config.fieldLensInvestigations && config.fieldLensReview;
  if (replay) registerReplay(router,requireSession,clients?.service);
  if (config.fieldLensResearch && config.fieldLensReview)
    registerResearch(router,config,requireSession,clients?.service,fieldLimit());

  if (config.fieldLensKnowledge) registerKnowledge(router, requireSession, clients?.service, writeLimit, fieldLimit());
  const matchStudy=config.fieldLensMatchStudy && config.fieldLensComparison && config.fieldLensReview;
  if (config.fieldLensComparison) registerComparison(router, requireSession, clients?.service, config.secretKey, writeLimit, matchStudy);
  if (config.fieldLensContext) router.get('/fieldlens/context/:code', requireSession,
    roleRequired('farmer', 'technician', 'administrator'), fieldLimit(), async (req, res) => {
      const context = await fieldContext(req.params.code);
      if (!context) throw new HttpError(404, 'Unknown municipality.');
      res.set('Cache-Control', 'no-store').json(context);
    });

  // Older installed clients may still open their notification settings.
  router.get('/push/quiet-hours', requireSession, (req,res) => res.json({ quiet:null }));
  router.patch('/push/quiet-hours', requireSession, writeLimit, (req,res) => res.json({ quiet:null }));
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
  registerAdvisoryRoutes(router, requireSession, writeLimit, clients, config.fieldLensAdvisories, config.fieldLensFollowups, config.fieldLensKnowledge);
  if (config.fieldLensAdvisories) router.post('/analytics/fieldlens/:key/advisory', requireSession, admin,
    requireContact, writeLimit, async (req, res) => {
      const { key } = req.params;
      const { revision, confirmed } = req.body || {};
      if (!/^[a-f0-9]{32}$/.test(key) || !Number.isInteger(revision) || revision < 1 || revision > 2147483647 || confirmed !== true) {
        throw new HttpError(422, 'Confirm the request for the saved follow-up.');
      }
      mutationData(await req.db.rpc('cw_fieldlens_advisories', { op:'request', a:{ key, revision } }));
      res.sendStatus(204);
    });
  async function analytics(req) {
    const raw = req.query.days ?? '90';
    if (!['30', '90', '365'].includes(raw)) throw new HttpError(422, 'Choose a 30, 90, or 365 day reporting period.');
    const args = { p_days:Number(raw) };
    const result = mutationData(await req.db.rpc('cw_case_analytics',args));
    if (config.fieldLensReview && req.actor.role === 'administrator' && req.path === '/analytics') {
      result.fieldlens = await reviewSummary(req.db).catch(() => null);
      if (config.fieldLensPatterns) result.fieldlensPatterns = await readPatterns(req.db).catch(() => null);
      if (config.fieldLensAdvisories) result.fieldlensAdvisories = true;
      if (replay) result.fieldlensReplay = replayWindow();
      if (matchStudy) result.fieldlensMatchStudy = true;
      if (config.fieldLensResearch) result.fieldlensResearch = true;
      if (evidence) result.fieldlensEvidence = true;
      if (trends) result.fieldlensTrends = true;
    }
    // Older installed apps still read historical metrics. Current screens and exports omit them.
    result.geography = result.geography.map(row => ({ ...row, label: municipalities.get(row.label)?.name || row.label }));
    return result;
  }
  router.get('/analytics', requireSession, staff, writeLimit, async (req, res) => {
    res.set('Cache-Control','no-store').json(await analytics(req));
  });
  if (config.fieldLensPatterns) router.put('/analytics/fieldlens/:key', requireSession, admin, requireContact, writeLimit, async (req, res) => {
    const pattern = await savePlan(req.db, req.params.key, req.body);
    res.set('Cache-Control','no-store').json({ pattern });
  });
  router.get('/analytics/export', requireSession, staff, writeLimit, async (req, res) => {
    res.attachment('cropwatch-report-analytics.csv').type('text/csv; charset=utf-8').send(analyticsCsv(await analytics(req)));
  });

  router.get('/map-reports', requireSession, async (req, res) => {
    const filters = reportFilters({ status: req.query.status ?? '', page: req.query.page ?? '1' });
    const pageSize = 50;
    const start = (filters.page - 1) * pageSize;
    const result = await mapReportsQuery(req, filters).range(start, start + pageSize - 1);
    if (result.error?.code === 'PGRST103' && filters.page > 1) return res.json({ items: [], pages: 1 });
    const items = dataOf(result).map(({ id, reference_number, crop, status, created_at, ...area }) =>
      ({ id, reference_number, crop, status, created_at, location: reportLocation(area) }));
    res.json({ items, pages: Math.max(1, Math.ceil(result.count / pageSize)) });
  });

  router.get('/map-reports/export', requireSession, writeLimit, async (req, res) => {
    const filters = reportFilters({ status: req.query.status ?? '' });
    const result = await mapReportsQuery(req, filters).limit(500);
    const reports = dataOf(result);
    if (result.count > 500) throw new HttpError(422, 'Narrow the filters to export 500 or fewer reports.');
    const csv = csvRows([
      ['Reference', 'Crop', 'Case status', 'Province', 'City or municipality', 'Barangay', 'Submitted timestamp'],
      ...reports.map(report => {
        const area = reportLocation(report);
        return [report.reference_number, report.crop, report.status, area.province, area.municipality, area.barangay, report.created_at];
      }),
    ]);
    res.json({ csv: '\uFEFF' + csv });
  });

  if (config.fieldLensReview) router.post('/incidents/:id/fieldlens', requireSession, tech, requireContact, writeLimit, async (req, res) => {
    const input = reviewInput(req.body);
    const incident = await readCase(req, req.params.id);
    mutationData(await req.db.rpc('cw_record_fieldlens', { p_case: incident.id, ...input }));
    const review = await readReview(req.db, incident.id);
    if (!review) throw new HttpError(409, 'Refresh this case to check the saved review.');
    res.set('Cache-Control','no-store').json({ review });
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
