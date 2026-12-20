import { dataOf, HttpError } from '../errors.js';
import { sessionId } from './mobile.js';
import { requireContact } from '../contact.js';
import { isCalendarDate } from '../validation.js';
import { preferredData } from '../../public/assets/fieldlens-preferred-dates.js';
import { dateRequestData } from '../../public/assets/fieldlens-date-request.js';
import { resolutionSteps } from '../../public/assets/fieldlens-visit-resolution.js';

const valid=(n,min)=>Number.isInteger(n) && n>=min && n<=2147483647;

async function readOrChange(service,req,id,body) {
  const result=await service.rpc('cw_fieldlens_date_request',{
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
  return {changed,plan:{day,visitRevision,feedbackRevision,revision,stage,step,due,updated,today,
    deadlineGuide:true,dateRequest}};
}

// Keep the original visit form available if this optional read fails. A
// concurrent plan change must never attach a preference to the wrong deadline.
export async function attachDateRequest(service,req,id,plan) {
  try {
    const {plan:current}=await readOrChange(service,req,id);
    if (['visitRevision','feedbackRevision','revision','today','day','due','step'].every(k=>plan[k]===current[k])) {
      plan.dateRequest=current.dateRequest;
      return;
    }
  } catch (error) {
    if (error.status===401 || error.status===403) throw error;
  }
  plan.dateRequestUnavailable=true;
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
  const handle=write=>async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const role=req.actor.role;
    if (!roles.includes(role)) throw new HttpError(404,'This report is unavailable.');
    const id=idOf(req);
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    if (write) {
      const {action,visitRevision,feedbackRevision,revision,requestRevision,date}=req.body || {};
      const actions=role==='farmer'?['request','withdraw']:role==='technician'?['accept','keep']:[];
      if (!actions.includes(action)) throw new HttpError(403,'You cannot make that visit change.');
      const fields=['action','visitRevision','feedbackRevision','revision','requestRevision'];
      if (action==='request') fields.push('date');
      if (![visitRevision,feedbackRevision,revision].every(n=>valid(n,1)) ||
          !valid(requestRevision,0) || requestRevision===2147483647 ||
          (action==='request' && !isCalendarDate(date)) || Object.keys(req.body).some(k=>!fields.includes(k)))
        throw new HttpError(422,'Refresh the visit.');
    }
    const {changed,plan}=await readOrChange(service,req,id,write?req.body:null);
    if (write && changed===true) notify?.();
    if (preferredDates && role==='farmer') plan.preferredDates=true;
    res.json(plan);
  };
  router.get(route+'/resolution/date-request',requireSession,handle(false));
  router.put(route+'/resolution/date-request',requireSession,requireContact,limit,handle(true));
}
