import { dataOf, HttpError } from '../errors.js';
import { sessionId } from './mobile.js';
import { requireContact } from '../contact.js';
import { isCalendarDate } from '../validation.js';
import { preferredData } from '../../public/assets/fieldlens-preferred-dates.js';
import { dateRequestData, suggestionReplyData, previousDeclineData } from '../../public/assets/fieldlens-date-request.js';
import { resolutionSteps } from '../../public/assets/fieldlens-visit-resolution.js';

const valid=(n,min)=>Number.isInteger(n) && n>=min && n<=2147483647;

async function readOrChange(service,req,id,body,withAlternative=false,withReply=false) {
  const rpc=withReply?'cw_fieldlens_suggestion_reply':
    withAlternative?'cw_fieldlens_date_alternative':'cw_fieldlens_date_request';
  const result=await service.rpc(rpc,{
    p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
    p_case:id,p_action:body?.action??'read',p_visit:body?.visitRevision??null,
    p_feedback:body?.feedbackRevision??null,p_plan:body?.revision??null,
    p_revision:body?.requestRevision??null,p_date:body?.date??null,
  });
  if (result.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
  if (result.error?.code==='CW409') throw new HttpError(409,'Refresh the visit.');
  const data=dataOf(result);
  const {day,visitRevision,feedbackRevision,revision,stage,step,due,updated,today,changed}=data || {};
  const dateRequest=dateRequestData(data?.dateRequest,due);
  if (!dateRequest || stage!=='planned' || !valid(visitRevision,1) || !valid(feedbackRevision,1) ||
      !valid(revision,1) || !resolutionSteps.includes(step) || ![day,due,today].every(d=>isCalendarDate(d)) ||
      typeof updated!=='string' || !Number.isFinite(Date.parse(updated))) throw new HttpError(503,'Refresh the visit.');
  const plan={day,visitRevision,feedbackRevision,revision,stage,step,due,updated,today,
    deadlineGuide:true,dateRequest};
  if (withAlternative) {
    const {alternative}=data;
    if ((alternative!==null && (!isCalendarDate(alternative) || dateRequest.state!=='kept' ||
        [due,dateRequest.date].includes(alternative))) || (body?.action==='suggest' && alternative!==body.date))
      throw new HttpError(503,'Refresh the visit.');
    if (alternative) plan.alternative=alternative;
    if (req.actor.role==='technician' && dateRequest.state==='pending') plan.dateAlternative=true;
  }
  if (withReply) {
    const reply=suggestionReplyData(data.suggestionReply,plan);
    if ((data.suggestionReply!==null && !reply) ||
        (body && (!reply || reply.date!==body.date || dateRequest.revision!==body.requestRevision+1 ||
          revision!==body.revision || feedbackRevision!==body.feedbackRevision || visitRevision!==body.visitRevision ||
          typeof changed!=='boolean'))) throw new HttpError(503,'Refresh the visit.');
    if (reply) plan.suggestionReply=reply;
    if (plan.alternative && req.actor.role==='farmer') plan.canDeclineSuggestion=true;
  }
  return {changed,plan};
}

// Only optional reads can fall back. Never turn a failed suggestion into an ordinary keep.
async function readRequest(service,req,id,enabled,replies) {
  if (enabled && replies) {
    try { return await readOrChange(service,req,id,null,true,true); }
    catch (error) { if ([401,403,409].includes(error.status)) throw error; }
  }
  if (enabled) {
    try { return await readOrChange(service,req,id,null,true); }
    catch (error) { if ([401,403,409].includes(error.status)) throw error; }
  }
  return readOrChange(service,req,id);
}

// Keep the original visit form available if this optional read fails. A
// concurrent plan change must never attach a preference to the wrong deadline.
export async function attachDateRequest(service,req,id,plan,enabled=false,replies=false) {
  try {
    const {plan:current}=await readRequest(service,req,id,enabled,replies);
    if (['visitRevision','feedbackRevision','revision','today','day','due','step'].every(k=>plan[k]===current[k])) {
      plan.dateRequest=current.dateRequest;
      if (current.dateAlternative) plan.dateAlternative=true;
      if (current.alternative) plan.alternative=current.alternative;
      if (current.canDeclineSuggestion) plan.canDeclineSuggestion=true;
      if (current.suggestionReply) plan.suggestionReply=current.suggestionReply;
      return;
    }
  } catch (error) {
    if (error.status===401 || error.status===403) throw error;
  }
  plan.dateRequestUnavailable=true;
}

// Optional context never changes a decision or makes a saved request look unsaved.
// Require every revision to match in case the plan changed between reads.
export async function attachPreviousDecline(service,req,id,plan) {
  const item=plan.dateRequest;
  if (item?.state!=='pending' || item.revision<2) return;
  try {
    const role=req.actor.role;
    const result=await service.rpc('cw_fieldlens_replacement_requests',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_role:role,p_filter:'context',p_page:1,p_case:id,
    });
    const data=dataOf(result),row=data?.items?.[0];
    if (data?.role!==role || data.filter!=='context' || data.items?.length!==1 ||
        row?.id!==id || row.state!=='pending' || row.requested!==item.date || row.due!==plan.due ||
        row.requestRevision!==item.revision || row.updated!==item.updated ||
        !['visitRevision','feedbackRevision','revision'].every(k=>row[k]===plan[k])) return;
    const prior=previousDeclineData(row.previousDecline,item,plan.due);
    if (prior) plan.previousDecline=prior;
  } catch {
    // The Phase 39 request remains usable if this separate lookup is unavailable.
  }
}

export function registerDateRequests(router,route,requireSession,limit,notify,service,idOf,roles,preferredDates=null) {
  if (preferredDates && roles.includes('farmer')) router.get(route+'/resolution/preferred-dates',requireSession,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    if (req.actor.role!=='farmer') throw new HttpError(403,'Check your access to this case.');
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    const result=await service.rpc('cw_fieldlens_preferred_dates',{
      p_actor:req.actor.id,p_case:idOf(req),p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      plans:preferredDates.plans,
    });
    if (result.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const data=preferredData(dataOf(result));
    if (!data) throw new HttpError(503,'Refresh the visit.');
    res.json(data);
  });
  const enabled=preferredDates?.dateAlternative===true && roles.includes('technician') && roles.includes('farmer');
  const replies=enabled && preferredDates?.suggestionReply===true;
  const handle=(write,suggest=false,reply=false)=>async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const role=req.actor.role;
    if (!roles.includes(role)) throw new HttpError(404,'This report is unavailable.');
    const id=idOf(req);
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    if (write) {
      const {action,visitRevision,feedbackRevision,revision,requestRevision,date}=req.body || {};
      const actions=reply?(role==='farmer'?['decline']:[]):suggest?(role==='technician'?['suggest']:[]):
        role==='farmer'?['request','withdraw']:role==='technician'?['accept','keep']:[];
      if (!actions.includes(action)) throw new HttpError(403,'You cannot make that visit change.');
      const fields=['action','visitRevision','feedbackRevision','revision','requestRevision'];
      const dated=reply || suggest || action==='request';
      if (dated) fields.push('date');
      if (![visitRevision,feedbackRevision,revision].every(n=>valid(n,1)) ||
          !valid(requestRevision,reply?1:0) || requestRevision===2147483647 ||
          (dated && !isCalendarDate(date)) || Object.keys(req.body).some(k=>!fields.includes(k)))
        throw new HttpError(422,'Refresh the visit.');
    }
    const {changed,plan}=write?await readOrChange(service,req,id,req.body,suggest || reply,reply):
      await readRequest(service,req,id,enabled,replies);
    if (write && changed===true) notify?.();
    if (replies && preferredDates?.replacementRequests) await attachPreviousDecline(service,req,id,plan);
    if (replies && preferredDates?.dateReview && plan.dateRequest.state==='pending') plan.dateReview=true;
    if (plan.dateReview && preferredDates.expiredRequests && plan.dateRequest.date<plan.today) plan.expiredRequests=true;
    if (preferredDates?.suggestionCompare && plan.alternative) plan.suggestionCompare=true;
    if (preferredDates?.requestImpact && plan.dateRequest && (plan.dateReview || req.actor.role==='farmer')) plan.requestImpact=true;
    if (plan.requestImpact && preferredDates.preferredWeekdays) plan.preferredWeekdays=true;
    if (plan.requestImpact && preferredDates.visitFreeDates && (req.actor.role==='farmer' ||
        (req.actor.role==='technician' && plan.dateAlternative))) plan.visitFreeDates=true;
    if (plan.visitFreeDates && preferredDates.dateShortlist) plan.dateShortlist=true;
    if (plan.dateShortlist && preferredDates.dateReference) plan.dateReference=true;
    if (plan.dateReference && preferredDates.earlierDates) plan.earlierDates=true;
    if (plan.earlierDates && preferredDates.lighterDates) plan.lighterDates=true;
    if (plan.lighterDates && preferredDates.dateTaskLimit) plan.dateTaskLimit=true;
    if (plan.dateTaskLimit && preferredDates.filterSuggestions) plan.filterSuggestions=true;
    if (plan.filterSuggestions && preferredDates.locateDate) plan.locateDate=true;
    if (plan.locateDate && preferredDates.nearbyDates) plan.nearbyDates=true;
    if (plan.nearbyDates && preferredDates.browseNearby) plan.browseNearby=true;
    if (plan.browseNearby && preferredDates.shortlistSwap) plan.shortlistSwap=true;
    if (plan.shortlistSwap && preferredDates.shortlistPriority) plan.shortlistPriority=true;
    if (plan.shortlistPriority && preferredDates.schedulePriority) plan.schedulePriority=true;
    if (plan.schedulePriority && preferredDates.backupDates) plan.backupDates=true;
    if (preferredDates && role==='farmer') plan.preferredDates=true;
    if (preferredDates?.declinedDates && role==='farmer' && plan.suggestionReply) plan.freshDates=true;
    res.json(plan);
  };
  if (replies) router.put(route+'/resolution/suggestion-reply',requireSession,requireContact,limit,handle(true,false,true));
  if (enabled) router.put(route+'/resolution/date-alternative',requireSession,requireContact,limit,handle(true,true));
  router.get(route+'/resolution/date-request',requireSession,handle(false));
  router.put(route+'/resolution/date-request',requireSession,requireContact,limit,handle(true));
}
