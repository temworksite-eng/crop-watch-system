import { dataOf, HttpError } from '../errors.js';
import { sessionId } from './mobile.js';
import { requireContact } from '../contact.js';
import { isCalendarDate } from '../validation.js';
import { attachDateRequest, attachPreviousDecline, registerDateRequests } from './fieldlens-date-request.js';
import { deadlineData } from '../../public/assets/fieldlens-deadline-guide.js';
import { resolutionSteps } from '../../public/assets/fieldlens-visit-resolution.js';

async function call(service,req,ids,action,body={},page=null) {
  const result=await service.rpc('cw_fieldlens_visit_resolution',{
    p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
    p_cases:ids,p_action:action,p_visit:body.visitRevision??null,p_feedback:body.feedbackRevision??null,
    p_revision:body.revision??null,p_step:body.step??null,p_due:body.due??null,p_page:page,
  });
  if (result.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
  if (result.error?.code==='CW409') throw new HttpError(409,'Refresh the visit.');
  return dataOf(result);
}

export async function addResolution(service,req,schedule,page=null) {
  if (!service || !Array.isArray(schedule?.items)) return;
  const rows=schedule.items.filter(item=>item.state==='completed');
  try {
    const data=await call(service,req,page?[]:rows.map(row=>row.id),'list',{},page);
    if (!Array.isArray(data?.items) || data.items.length>15 || !Number.isSafeInteger(data.total) ||
        !Number.isSafeInteger(data.overdue) || data.overdue<0 || data.overdue>data.total || !isCalendarDate(data.today))
      throw new HttpError(503,'Refresh the visit.');
    const summary=({stage,step,due})=>({stage,step,due,today:data.today});
    if (page) {
      schedule.items=data.items.map(item=>({
        id:item.id,ref:item.ref,crop:item.crop,day:item.day,state:'completed',overdue:false,
        visitFeedback:{response:item.response,seen:true},visitResolution:summary(item),
      }));
      schedule.total=data.total;schedule.page=page;
    } else {
      for (const row of rows) {
        const match=data.items.find(item=>item.id===row.id && item.day===row.day &&
          row.visitFeedback?.seen && row.visitFeedback.response===item.response);
        if (match) row.visitResolution=summary(match);
      }
    }
    schedule.resolutionCount=data.total;
    schedule.resolutionLate=data.overdue;
  } catch (error) {
    // Preserve Phase 7 and Phase 34 rows if the optional lookup is down.
    if (page) throw error instanceof HttpError?error:new HttpError(503,'Refresh the visit.');
  }
}

const validRevision=(n,min)=>Number.isInteger(n) && n>=min && n<=2147483647;
export function registerVisitResolution(router,route,requireSession,limit,notify,service,idOf,guide) {
  if (guide?.dateRequests) registerDateRequests(router,route,requireSession,limit,notify,service,idOf,guide.roles,guide.preferredDates?guide:null);
  if (guide) router.get(route+'/resolution/dates',requireSession,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const role=req.actor.role;
    if (!guide.roles.includes(role)) throw new HttpError(404,'This report is unavailable.');
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    const result=await service.rpc('cw_fieldlens_deadline_guide',{
      p_actor:req.actor.id,p_case:idOf(req),p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      checks:guide.checks && role!=='farmer',plans:guide.plans,
    });
    if (result.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const data=deadlineData(dataOf(result),role);
    if (!data) throw new HttpError(503,'Refresh the visit.');
    res.json(data);
  });
  const handle=write=>async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const id=idOf(req);
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    if (write) {
      const actions=req.actor.role==='technician'?['plan','report']:req.actor.role==='farmer'?['resolve','reopen']:[];
      if (!actions.length) throw new HttpError(403,'You cannot make that visit change.');
      const {action,visitRevision,feedbackRevision,revision,step,due}=req.body || {};
      const fields=['action','visitRevision','feedbackRevision','revision'];
      if (action==='plan') fields.push('step','due');
      if (!actions.includes(action) || !validRevision(visitRevision,1) || !validRevision(feedbackRevision,1) ||
          !validRevision(revision,0) || revision===2147483647 ||
          (action==='plan' && (!resolutionSteps.includes(step) || !isCalendarDate(due))) ||
          Object.keys(req.body).some(k=>!fields.includes(k)))
        throw new HttpError(422,'Refresh the visit.');
    }
    const data=await call(service,req,[id],write?req.body.action:'read',write?req.body:{});
    if (!data?.day || !data.feedbackRevision || !data.visitRevision) throw new HttpError(503,'Refresh the visit.');
    const {day,visitRevision,feedbackRevision,revision,stage,step,due,updated,today}=data;
    if (write && data.changed) notify?.();
    const compare=guide?.roles.includes(req.actor.role) &&
      (stage==='planned' || (req.actor.role==='technician' && ['open','reopened'].includes(stage)));
    const plan={day,visitRevision,feedbackRevision,revision,stage,step,due,updated,today,
      ...(compare?{deadlineGuide:true}:{})};
    if (compare && guide.dateRequests && stage==='planned') await attachDateRequest(service,req,id,plan,guide.preferredDates && guide.dateAlternative,guide.suggestionReply);
    if (guide?.replacementRequests) await attachPreviousDecline(service,req,id,plan);
    if (guide?.dateReview && plan.dateRequest?.state==='pending') plan.dateReview=true;
    if (plan.dateReview && guide.expiredRequests && plan.dateRequest.date<plan.today) plan.expiredRequests=true;
    if (guide?.suggestionCompare && plan.alternative) plan.suggestionCompare=true;
    if (guide?.requestImpact && plan.dateRequest && (plan.dateReview || req.actor.role==='farmer')) plan.requestImpact=true;
    if (plan.requestImpact && guide.preferredWeekdays) plan.preferredWeekdays=true;
    if (plan.requestImpact && guide.visitFreeDates && (req.actor.role==='farmer' ||
        (req.actor.role==='technician' && plan.dateAlternative))) plan.visitFreeDates=true;
    if (plan.visitFreeDates && guide.dateShortlist) plan.dateShortlist=true;
    if (plan.dateShortlist && guide.dateReference) plan.dateReference=true;
    if (plan.dateReference && guide.earlierDates) plan.earlierDates=true;
    if (plan.earlierDates && guide.lighterDates) plan.lighterDates=true;
    if (plan.lighterDates && guide.dateTaskLimit) plan.dateTaskLimit=true;
    if (plan.dateTaskLimit && guide.filterSuggestions) plan.filterSuggestions=true;
    if (plan.filterSuggestions && guide.locateDate) plan.locateDate=true;
    if (plan.locateDate && guide.nearbyDates) plan.nearbyDates=true;
    if (plan.nearbyDates && guide.browseNearby) plan.browseNearby=true;
    if (plan.browseNearby && guide.shortlistSwap) plan.shortlistSwap=true;
    if (plan.shortlistSwap && guide.shortlistPriority) plan.shortlistPriority=true;
    if (plan.shortlistPriority && guide.schedulePriority) plan.schedulePriority=true;
    if (plan.schedulePriority && guide.backupDates) plan.backupDates=true;
    if (guide?.preferredDates && req.actor.role==='farmer' && plan.dateRequest) plan.preferredDates=true;
    if (guide?.declinedDates && plan.preferredDates && plan.suggestionReply) plan.freshDates=true;
    res.json(plan);
  };
  router.get(route+'/resolution',requireSession,handle(false));
  router.put(route+'/resolution',requireSession,requireContact,limit,handle(true));
}
