import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { acceptPhoto, digest, encodePhoto, storePhoto } from '../photos.js';
import { PHOTO_BUCKET } from '../supabase.js';
import { farmerViews, followUps, readReview } from '../fieldlens.js';
import { requireContact } from '../contact.js';
import { registerPriorities, registerFarmerActions, registerAdminDesk, registerWeek, registerVisitTasks, registerDateInbox, registerDeclinedDates } from './fieldlens-priorities.js';
import { registerRecovery } from './fieldlens-recovery.js';
import { canCoach } from '../../public/assets/fieldlens-coach.js';
import { briefAllowed } from '../../public/assets/fieldlens-brief.js';
import { nextStepsAllowed } from '../../public/assets/fieldlens-next.js';
import { replyRound } from '../../public/assets/fieldlens-replies.js';
import { registerStudy } from './fieldlens-study.js';
import { registerQuestionReview } from './fieldlens-question-review.js';
import { registerFraming } from './fieldlens-framing.js';
import { registerInvestigations } from './fieldlens-investigations.js';
import { registerVisits } from './fieldlens-visits.js';
import { mediaIds } from './media.js';
import { isUuid, validateAction, validateReport } from '../validation.js';
import { csvRows, filteredReports, reportCsv, reportFilters } from './report-filters.js';
import { reportLocation } from '../geography.js';
import { barangayNameRequired, isUnmatchedBarangayName } from '../../public/assets/location-data.js';

const PAGE_SIZE = 15;
const summaryFields = 'id, reference_number, crop, status, observed_on, suspected_type, suspected_issue, verified_at, created_at, updated_at, province_code, municipality_code, barangay_code, barangay_name, barangay:barangays(name)';
const receiptFields = 'id, reference_number, created_at';
const unavailable = () => new HttpError(404, 'This report is unavailable or you do not have access to it.');
const monitoringRoles = roleRequired('administrator', 'technician');

async function monitoringAreas(req) {
  const { crop, status, province, municipality } = reportFilters(req.query);
  const args = { p_crop: crop || null, p_status: status || null, p_province: province || null, p_municipality: municipality || null };
  const batchSize = 500;
  const maxAreas = 2000;
  const areas = [];
  for (let offset = 0; offset <= maxAreas; offset += batchSize) {
    const result = await req.db.rpc('cw_monitoring', args).range(offset, offset + batchSize - 1);
    if (offset && result.error?.code === 'PGRST103') break;
    const rows = dataOf(result);
    areas.push(...rows);
    if (rows.length < batchSize) break;
  }
  return { areas: areas.slice(0, maxAreas).map(area => ({
    id: area.id, report_count: area.report_count, ...reportLocation(area),
  })), truncated: areas.length > maxAreas };
}

async function loadReportsForExport(req, filters) {
  const query = filteredReports(req.db.from('cw_my_reports').select(summaryFields, { count: 'exact' }), filters, req.actor.role);
  const result = await query.limit(500);
  const reports = dataOf(result);
  if (result.count > 500) throw new HttpError(422, 'Narrow the filters to export 500 or fewer reports.');
  return reports;
}

export async function readCase(req, id) {
  if (!isUuid(id)) throw unavailable();
  const incident = dataOf(await req.db.from('cw_my_reports')
    .select(`${summaryFields}, observed_to, farmer_id, description, symptoms, location_notes`).eq('id', id).maybeSingle());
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

export function incidentRoutes(clients, requireSession, notify, fieldLensReview = false, fieldLensFollowups = false, fieldLensVisits = false, fieldLensComparison = false, fieldLensInvestigations = false, fieldLensKnowledge = false, fieldLensRecovery = false, fieldLensStudy = false, fieldLensFraming = false, fieldLensMatchStudy = false, fieldLensQuestionReview = false, fieldLensCoach = false, fieldLensReplies = false, fieldLensReplyAssistant = false, fieldLensCaseBrief = false, fieldLensNextSteps = false, fieldLensPriorities = false, fieldLensFarmerActions = false, fieldLensAdminDesk = false, fieldLensWeek = false, fieldLensVisitGuide = false, fieldLensVisitTime = false, fieldLensVisitCheckin = false, fieldLensVisitFeedback = false, fieldLensVisitResolution = false, fieldLensVisitTasks = false, fieldLensVisitDeadlines = false, fieldLensDeadlineGuide = false, fieldLensDateRequest = false, fieldLensDateInbox = false, fieldLensPreferredDates = false, fieldLensDateAlternative = false, fieldLensDateSuggestions = false, fieldLensSuggestionReply = false, fieldLensDeclinedDates = false, fieldLensReplacementRequests = false, fieldLensDateReview = false, fieldLensExpiredRequests = false, fieldLensSuggestionCompare = false, fieldLensRequestImpact = false, fieldLensVisitFreeDates = false, fieldLensPreferredWeekdays = false, fieldLensDateShortlist = false, fieldLensDateReference = false, fieldLensEarlierDates = false, fieldLensLighterDates = false, fieldLensDateTaskLimit = false, fieldLensFilterSuggestions = false, fieldLensLocateDate = false, fieldLensNearbyDates = false, fieldLensBrowseNearby = false, fieldLensShortlistSwap = false, fieldLensShortlistPriority = false, fieldLensSchedulePriority = false, fieldLensBackupDates = false) {
  const router = Router();
  const farmerOnly = roleRequired('farmer');
  const limitSubmissions = rateLimit({
    windowMs: 10 * 60 * 1000, limit: 20, keyGenerator: (req) => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many submissions. Keep your draft and try again in a few minutes.' },
  });

  const limitActions = rateLimit({
    windowMs: 60_000, limit: 30, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before recording another case update.' },
  });

  const adminDesk = fieldLensReview && fieldLensAdminDesk;
  if (adminDesk) registerAdminDesk(router, requireSession, clients.service, {
    visits:fieldLensVisits, checks:fieldLensInvestigations, plans:fieldLensRecovery,
  });
  const farmerActions = fieldLensReview && fieldLensNextSteps && fieldLensFarmerActions;
  if (farmerActions) registerFarmerActions(router, requireSession, clients.service, {
    visits: fieldLensVisits, plans: fieldLensRecovery,
  });
  const taskRoles = fieldLensReview && fieldLensVisits && fieldLensVisitFeedback &&
    fieldLensVisitResolution && fieldLensVisitTasks ? Object.entries({
      farmer:farmerActions, technician:fieldLensPriorities, administrator:adminDesk,
    }).filter(([,enabled])=>enabled).map(([role])=>role) : [];
  if (taskRoles.length) registerVisitTasks(router, requireSession, clients.service, taskRoles);
  const weekRoles = fieldLensReview && fieldLensWeek ? Object.entries({
    farmer:farmerActions && (fieldLensVisits || fieldLensRecovery),
    technician:fieldLensPriorities && (fieldLensVisits || fieldLensRecovery || fieldLensInvestigations),
    administrator:adminDesk && (fieldLensVisits || fieldLensRecovery || fieldLensInvestigations),
  }).filter(([,enabled])=>enabled).map(([role])=>role) : [];
  const deadlineRoles = fieldLensVisitDeadlines ? weekRoles.filter(role=>taskRoles.includes(role)) : [];
  const inboxRoles = fieldLensDateInbox && fieldLensDateRequest && fieldLensDeadlineGuide ? deadlineRoles : [];
  const alternatives = fieldLensDateAlternative && fieldLensPreferredDates &&
    inboxRoles.includes('farmer') && inboxRoles.includes('technician');
  const suggestionRoles = fieldLensDateSuggestions && alternatives ? inboxRoles : [];
  const declineRoles = fieldLensDeclinedDates && fieldLensSuggestionReply ? suggestionRoles : [];
  const replacementRoles = fieldLensReplacementRequests ? declineRoles : [];
  const dateReview = fieldLensDateReview && replacementRoles.length>0;
  const expiredRequests = dateReview && fieldLensExpiredRequests;
  const suggestionCompare = expiredRequests && fieldLensSuggestionCompare;
  const requestImpact = suggestionCompare && fieldLensRequestImpact;
  const visitFreeDates = requestImpact && fieldLensVisitFreeDates;
  const preferredWeekdays = visitFreeDates && fieldLensPreferredWeekdays;
  if (declineRoles.length) registerDeclinedDates(router,requireSession,clients.service,declineRoles,replacementRoles.length>0,dateReview,expiredRequests,requestImpact,preferredWeekdays);
  if (inboxRoles.length) registerDateInbox(router,requireSession,clients.service,inboxRoles);
  if (suggestionRoles.length) registerDateInbox(router,requireSession,clients.service,suggestionRoles,true,suggestionCompare);
  if (weekRoles.length) registerWeek(router, requireSession, clients.service, weekRoles, {
    visits:fieldLensVisits, checks:fieldLensInvestigations, plans:fieldLensRecovery,
  },fieldLensVisitTime && fieldLensVisits,fieldLensReview && fieldLensVisitCheckin && fieldLensVisits,deadlineRoles);
  if (fieldLensReview && fieldLensPriorities) registerPriorities(router, requireSession, clients.service, {
    visits: fieldLensVisits, checks: fieldLensInvestigations, plans: fieldLensRecovery, replies: fieldLensReplies,
    brief: fieldLensCaseBrief,
  });
  if (fieldLensRecovery) registerRecovery(router, requireSession, clients.service, limitActions, notify);
  if (fieldLensStudy && fieldLensReview) registerStudy(router, requireSession, clients.service, limitActions);
  const questionReview=fieldLensQuestionReview && fieldLensStudy && fieldLensReview;
  if (questionReview) registerQuestionReview(router, requireSession, clients.service, limitActions);
  if (fieldLensFraming && fieldLensReview) registerFraming(router, requireSession, clients?.service, limitActions);
  if (fieldLensInvestigations) registerInvestigations(router, requireSession, clients.service, limitActions);
  if (fieldLensVisits) registerVisits(router, requireSession, limitActions, notify,
    fieldLensReview && fieldLensVisitGuide ? clients.service : null,
    fieldLensReview && fieldLensVisitTime ? clients.service : null,
    fieldLensReview && fieldLensVisitCheckin ? clients.service : null,
    fieldLensReview && fieldLensVisitFeedback ? clients.service : null,
    fieldLensReview && fieldLensVisitFeedback && fieldLensVisitResolution ? clients.service : null,
    fieldLensDeadlineGuide && deadlineRoles.length ? {
      roles:deadlineRoles, checks:fieldLensInvestigations, plans:fieldLensRecovery, dateRequests:fieldLensDateRequest,
      preferredDates:fieldLensPreferredDates && inboxRoles.includes('farmer'),
      dateAlternative:alternatives,
      suggestionReply:fieldLensSuggestionReply && suggestionRoles.length>0,
      declinedDates:declineRoles.includes('farmer'),
      replacementRequests:replacementRoles.length>0, dateReview, expiredRequests, suggestionCompare, requestImpact,
      visitFreeDates, preferredWeekdays, dateShortlist: preferredWeekdays && fieldLensDateShortlist,
      dateReference: fieldLensDateReference, earlierDates: fieldLensDateReference && fieldLensEarlierDates,
      lighterDates: fieldLensEarlierDates && fieldLensLighterDates,
      dateTaskLimit: fieldLensLighterDates && fieldLensDateTaskLimit,
      filterSuggestions: fieldLensDateTaskLimit && fieldLensFilterSuggestions,
      locateDate: fieldLensFilterSuggestions && fieldLensLocateDate,
      nearbyDates: fieldLensLocateDate && fieldLensNearbyDates,
      browseNearby: fieldLensNearbyDates && fieldLensBrowseNearby,
      shortlistSwap: fieldLensBrowseNearby && fieldLensShortlistSwap,
      shortlistPriority: fieldLensShortlistSwap && fieldLensShortlistPriority,
      schedulePriority: fieldLensShortlistPriority && fieldLensSchedulePriority,
      backupDates: fieldLensSchedulePriority && fieldLensBackupDates,
    } : null);

  router.get('/barangays', requireSession, farmerOnly, async (req, res) => {
    const barangays = dataOf(await req.db.from('barangays').select('id, name').eq('active', true).order('name'));
    res.json({ barangays, submissionKey: randomUUID(), ...(fieldLensStudy && fieldLensReview ? {fieldlensStudy:true} : {}) });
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
      const result = await filteredReports(req.db.from('cw_my_reports').select('id', { count: 'exact', head: true }),
        reportFilters({ work }), req.actor.role);
      dataOf(result);
      return [work, result.count];
    }));
    res.json({ totals: Object.fromEntries(totals),
      ...(inboxRoles.includes(req.actor.role) ? {fieldlensDateInbox:true} : {}),
      ...(suggestionRoles.includes(req.actor.role) ? {fieldlensDateSuggestions:true} : {}),
      ...(declineRoles.includes(req.actor.role) ? {fieldlensDeclinedDates:true} : {}),
      ...(replacementRoles.includes(req.actor.role) ? {fieldlensReplacementRequests:true} : {}),
      ...(dateReview && replacementRoles.includes(req.actor.role) ? {fieldlensDateReview:true} : {}),
      ...(deadlineRoles.includes(req.actor.role) ? {fieldlensVisitDeadlines:true} : {}),
      ...(taskRoles.includes(req.actor.role) ? {fieldlensVisitTasks:true} : {}),
      ...(weekRoles.includes(req.actor.role) ? {fieldlensWeek:true} : {}),
      ...(adminDesk && req.actor.role==='administrator' ? {fieldlensAdminDesk:true} : {}),
      ...(farmerActions && req.actor.role==='farmer' ? {fieldlensFarmerActions:true} : {}),
      ...(fieldLensReview && fieldLensPriorities && req.actor.role==='technician' ? {fieldlensPriorities:true} : {}) });
  });

  router.get('/report-areas', requireSession, async (req, res) => {
    const columns = req.actor.role === 'administrator' ? 'id, name, active, latitude, longitude' : 'id, name';
    const areas = dataOf(await req.db.from('barangays').select(columns).order('name'));
    res.json({ areas });
  });

  router.get('/monitoring', requireSession, monitoringRoles, async (req, res) => {
    res.json(await monitoringAreas(req));
  });

  router.get('/monitoring/export', requireSession, monitoringRoles, async (req, res) => {
    const { crop, status, province, municipality } = reportFilters(req.query);
    const reports = await loadReportsForExport(req, { crop, status, province, municipality, sort: 'newest' });
    const cropOnly = Boolean(crop) && !status && !province && !municipality;
    const csv = cropOnly ? csvRows([['Crop'], ...reports.map((report) => [report.crop])]) : reportCsv(reports);
    res.attachment('cropwatch-monitoring-reports.csv').type('text/csv; charset=utf-8').send('\uFEFF' + csv);
  });

  router.get('/incidents/export', requireSession, monitoringRoles, async (req, res) => {
    const reports = await loadReportsForExport(req, reportFilters(req.query));
    res.attachment('cropwatch-reports.csv').type('text/csv').send(reportCsv(reports));
  });

  router.get('/incidents', requireSession, async (req, res) => {
    const filters = reportFilters(req.query);
    const { page } = filters;
    const start = (page - 1) * PAGE_SIZE;
    const query = filteredReports(req.db.from('cw_my_reports').select(summaryFields + ',pinned_at', { count: 'exact' })
      .order('pinned_at', { ascending:false, nullsFirst:false }), filters, req.actor.role);
    const result = await query.range(start, start + PAGE_SIZE - 1);
    if (result.error?.code === 'PGRST103' && page > 1) {
      return res.json({ incidents: [], page, pages: 1, total: 0 });
    }
    const incidents = dataOf(result);
    res.json({ ...(fieldLensVisits ? {fieldlensVisits:true} : {}),
      ...(fieldLensRecovery ? {fieldlensRecovery:true} : {}),
      ...(fieldLensStudy && fieldLensReview && req.actor.role!=='technician' ? {fieldlensStudy:true} : {}),
      ...(questionReview && req.actor.role!=='farmer' ? {fieldlensQuestionReview:true} : {}),
      ...(fieldLensFraming && fieldLensReview && req.actor.role!=='farmer' ? {fieldlensFraming:true} : {}),
      ...(fieldLensInvestigations && req.actor.role!=='farmer' ? {fieldlensInvestigations:true} : {}),
      incidents: incidents.map((incident) => ({ ...incident, location: reportLocation(incident) })),
      page, pages: Math.max(1, Math.ceil(result.count / PAGE_SIZE)), total: result.count });
  });

  router.get('/submissions/:key', requireSession, farmerOnly, async (req, res) => {
    if (!isUuid(req.params.key)) throw unavailable();
    const receipt = await findSubmission(req, req.params.key.toLowerCase());
    if (!receipt) throw unavailable();
    res.json({ report: receiptResult(receipt) });
  });

  router.post('/incidents', requireSession, farmerOnly, requireContact, limitSubmissions, acceptPhoto, async (req, res) => {
    const input = validateReport(req.body);
    const version = req.body.draft_version;
    const versioned = req.mobileBearer || version !== undefined;
    if (versioned && (!Number.isInteger(version) || version < 1 || version >= 2147483647)) {
      throw new HttpError(422, 'Sync the current version of this draft before submitting.');
    }
    const files = req.files || [];
    const media = mediaIds(req.body.media_ids);
    if (files.length + media.length > 6) throw new HttpError(422, 'Attach up to 6 files.');
    const hashes = files.map((file) => digest(file.buffer));
    const fingerprint = digest(JSON.stringify([input, req.body.media_ids !== undefined ? { photos: hashes, media } : hashes.length > 1 ? hashes : hashes[0] ?? null]));
    const existing = await findSubmission(req, input.submission_key);
    if (existing) {
      if (existing.submission_hash !== fingerprint) {
        throw new HttpError(409, 'This submission is already saved. Open My Reports to find its reference.');
      }
      return res.json({ report: receiptResult(existing), replayed: true });
    }

    // A saved report must still replay with its original payload and reference.
    if (input.municipality_code && !input.barangay_code && !isUnmatchedBarangayName(input.barangay_name)) {
      throw new HttpError(422, 'Check the marked fields and try again.', { barangay_name: barangayNameRequired });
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
    const [result] = mutationData(await clients.service.rpc(versioned ? 'cw_mobile_submit_report' : 'cw_submit_report_with_attachments', {
      p_farmer: req.actor.id, p_key: input.submission_key, p_hash: fingerprint, p_barangay: input.barangay_id,
      p_crop: input.crop, p_observed_on: input.observed_on, p_suspected_type: input.suspected_type, p_description: input.description,
      p_details: {
        suspected_issue: input.suspected_issue, symptoms: input.symptoms, location_notes: input.location_notes,
        province_code: input.province_code, municipality_code: input.municipality_code, barangay_code: input.barangay_code,
        barangay_name: input.barangay_name, observed_to: input.observed_to,
      },
      p_photos: photos.map((photo) => ({ digest: photo.hash, bytes: photo.bytes.length })), p_media: media,
      ...(versioned ? { p_version: version } : {}),
    }));
    res.status(result.replayed ? 200 : 201).json({ report: receiptResult(result), replayed: result.replayed });
  });

  router.get('/incidents/:id', requireSession, async (req, res) => {
    const incident = await readCase(req, req.params.id);
    const staff = req.actor.role !== 'farmer';
    const [photoResult, historyResult, findingResult, assignmentResult, noteResult, actionResult, attachmentResult, contactResult, visual, advisories] = await Promise.all([
      req.db.from('incident_photos').select('id, created_at').eq('incident_id', incident.id).order('created_at').order('id'),
      req.db.from('status_history').select('from_status, to_status, rejection_reason, remarks, actor_role, changed_by, created_at, case_action_id')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      req.db.from('findings').select('kind, assessment, recommendations, farmer_message, created_at, case_action_id')
        .eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id', { ascending: false }),
      req.db.rpc('cw_case_assignment', {p_incident:incident.id}),
      staff ? req.db.from('case_notes').select('author_id, message, created_at, case_action_id').eq('incident_id', incident.id)
        .order('created_at', { ascending: false }) : { data: [], error: null },
      req.db.from('case_actions').select('id,actor_id,actor_role,action_type,visibility,message,recommendations,related_action_id,target_id,status_before,status_after,created_at').eq('incident_id', incident.id).order('created_at', { ascending: false }).order('id'),
      req.db.from('case_attachments').select('id,action_id,uploaded_by,original_name,content_type,size_bytes,duration_seconds,created_at').eq('incident_id', incident.id).order('created_at').order('id'),
      req.db.rpc('cw_case_contacts', { p_incident: incident.id }),
      fieldLensReview && staff ? readReview(req.db, incident.id).then(review => ({ review }), () => ({ unavailable: true })) : null,
      fieldLensFollowups && staff ? followUps(req.db,'case',{id:incident.id}).catch(()=>null) : null,
    ]);
    const history = dataOf(historyResult);
    const notes = dataOf(noteResult);
    const assignment = dataOf(assignmentResult)[0] || null;
    const actions = dataOf(actionResult);
    const contacts = dataOf(contactResult);
    const actorIds = [...new Set(actions.map(row => row.actor_id))];
    const actionPeople = actorIds.length ? dataOf(await clients.service.from('profiles').select('id,full_name').in('id', actorIds)) : [];
    const actionNames = new Map(actionPeople.map(row => [row.id, row.full_name]));
    actions.forEach(row => { row.actor_name = actionNames.get(row.actor_id) || 'CropWatch participant'; });
    let reporter = null;
    if (staff) {
      const ids = [...new Set([incident.farmer_id, assignment?.technician_id, assignment?.assigned_by,
        ...history.map((entry) => entry.changed_by), ...notes.map((entry) => entry.author_id)].filter(Boolean))];
      const people = dataOf(await clients.service.from('profiles').select('id, full_name').in('id', ids));
      const names = new Map(people.map((person) => [person.id, person.full_name]));
      reporter = names.get(incident.farmer_id);
      history.forEach((entry) => { entry.actor_name = names.get(entry.changed_by); });
      notes.forEach((entry) => { entry.author_name = names.get(entry.author_id); });
      if (assignment) {
        assignment.technician_name = names.get(assignment.technician_id);
        assignment.administrator_name = names.get(assignment.assigned_by);
      }
    }
    const relatedIds = [...new Set([incident.farmer_id, assignment?.technician_id, assignment?.assigned_by].filter(Boolean))];
    const people = (await Promise.all(relatedIds.map(async id => dataOf(await req.db.rpc('cw_profile_card', {p_target:id}))[0] || null))).filter(Boolean);
    if (assignment) { assignment.technician_name = people.find(p=>p.id===assignment.technician_id)?.full_name || 'Technician unavailable'; assignment.administrator_name = people.find(p=>p.id===assignment.assigned_by)?.full_name || 'Administrator unavailable'; }
    const photos = dataOf(photoResult), attachments = dataOf(attachmentResult);
    const fieldlens = fieldLensReview ? { enabled: true } : undefined;
    if (fieldlens && fieldLensInvestigations && staff) fieldlens.investigations = true;
    if (fieldlens?.investigations && fieldLensKnowledge) fieldlens.knowledge = true;
    if (fieldlens && fieldLensRecovery) fieldlens.recovery = true;
    if (fieldlens && fieldLensNextSteps && nextStepsAllowed(incident,req.actor)) fieldlens.nextSteps = true;
    if (fieldlens && canCoach(incident.crop,fieldLensCoach,fieldLensStudy)) {
      if (fieldLensCaseBrief && fieldLensReplyAssistant && fieldLensReplies && briefAllowed(incident,assignment,req.actor))
        fieldlens.caseBrief = true;
      if (req.actor.role==='technician' && assignment?.technician_id===req.actor.id &&
          ['Assigned','Under Investigation'].includes(incident.status)) fieldlens.coach = true;
      if (fieldLensReplies && replyRound({incident,assignment,actions},req.actor)) fieldlens.replies = true;
      if (fieldLensReplyAssistant && fieldlens.replies && fieldlens.coach && incident.status==='Under Investigation')
        fieldlens.replyAssistant = true;
    }
    if (fieldlens && fieldLensStudy && req.actor.role==='technician' && assignment?.technician_id===req.actor.id &&
        /^(rice|palay|humay)$/i.test(incident.crop.trim())) fieldlens.study = true;
    if (fieldlens && fieldLensFraming && (req.actor.role==='farmer' ||
        (req.actor.role==='technician' && assignment?.technician_id===req.actor.id))) fieldlens.framing = true;
    if (fieldlens && fieldLensVisits) {
      fieldlens.visits = true;
      if (incident.crop?.trim() && !/^(rice|palay|humay)$/i.test(incident.crop.trim())) {
        if (fieldLensVisitGuide) fieldlens.visitGuide = true;
        if (fieldLensVisitTime) fieldlens.visitTime = true;
        if (fieldLensVisitCheckin) fieldlens.visitCheckin = true;
        if (fieldLensVisitFeedback) fieldlens.visitFeedback = true;
      }
    }
    if (fieldlens && fieldLensComparison && (!staff || (req.actor.role === 'technician'
        && assignment?.technician_id === req.actor.id
        && ['Assigned','Under Investigation','Needs More Information','Verified'].includes(incident.status)))) {
      fieldlens.comparison = true;
      if (fieldLensMatchStudy) fieldlens.matchStudy = true;
    }
    if (visual) {
      Object.assign(fieldlens, visual, { views: farmerViews(incident, photos, attachments, actions) });
      if (advisories?.length) fieldlens.advisories = advisories;
      if (visual.review) visual.review.reviewer = actionNames.get(visual.review.reviewer_id) ||
        people.find(person => person.id === visual.review.reviewer_id)?.full_name;
    }
    res.json({
      people, incident, reporter, assignment, photos, fieldlens,
      history, notes, findings: dataOf(findingResult), actions, attachments, contacts,
    });
  });

  router.get('/incidents/:id/actions/:key', requireSession, async (req, res) => {
    await readCase(req, req.params.id);
    if (!isUuid(req.params.key)) throw unavailable();
    const result = dataOf(await req.db.from('case_actions').select('id,status_after').eq('incident_id', req.params.id).eq('actor_id', req.actor.id).eq('action_key', req.params.key).maybeSingle());
    if (!result) throw unavailable();
    res.json({ action_id: result.id, status: result.status_after });
  });

  router.post('/incidents/:id/actions', requireSession, requireContact, limitActions, async (req, res) => {
    const action = validateAction(req.body, req.actor.role);
    const incident = await readCase(req, req.params.id);
    if (!isUuid(req.body.action_key)) throw new HttpError(422, 'Reload this case form before recording an action.');
    const media = mediaIds(req.body.media_ids);
    const related = req.body.related_action_id || null;
    const hash = digest(JSON.stringify([action, related, media]));
    const [result] = mutationData(await clients.service.rpc('cw_case_action', {
      p_actor: req.actor.id, p_incident: incident.id, p_key: req.body.action_key, p_hash: hash, ...action,
      p_related: related, p_media: media,
    }));
    notify?.();
    res.json(result);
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
