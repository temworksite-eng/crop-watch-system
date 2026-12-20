import { dataOf, HttpError } from '../errors.js';
import { sessionId } from './mobile.js';
import { requireContact } from '../contact.js';
import { feedbackActions } from '../../public/assets/fieldlens-visit-feedback.js';

function call(service,req,ids,action,visit=null,revision=null,page=null) {
  return service.rpc('cw_fieldlens_visit_feedback',{
    p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
    p_cases:ids,p_action:action,p_visit:visit,p_revision:revision,p_page:page,
  });
}

// The feedback filter is paged in SQL across all authorized completed visits.
// A failed optional lookup leaves ordinary visits and filters available.
export async function addFeedback(service,req,schedule,page=null) {
  if (!service || !Array.isArray(schedule?.items)) return;
  const rows=schedule.items.filter(item=>item.state==='completed');
  const ids=page?[]:rows.map(item=>item.id);
  try {
    const reply=await call(service,req,ids,'list',null,null,page);
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const result=dataOf(reply);
    if (!Array.isArray(result?.items) || !Number.isSafeInteger(result.total) || result.total<0 ||
        result.items.length>15) throw new HttpError(503,'Refresh the visit.');
    const summary=({response,seen})=>({response,seen});
    if (page) {
      schedule.items=result.items.map(item=>({
        id:item.id,ref:item.ref,crop:item.crop,day:item.day,state:'completed',overdue:false,
        visitFeedback:summary(item),
      }));
      schedule.total=result.total;schedule.page=page;
    } else {
      for (const row of rows) {
        const match=result.items.find(item=>item.id===row.id && item.day===row.day);
        if (match) row.visitFeedback=summary(match);
      }
    }
    schedule.feedbackPending=result.total;
  } catch (error) {
    if (page) throw error instanceof HttpError?error:new HttpError(503,'Refresh the visit.');
  }
}

export function registerVisitFeedback(router,route,requireSession,limit,notify,service,idOf,resolution=false) {
  const handle=write=>async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const id=idOf(req);
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    const {action,visitRevision,revision}=req.body || {};
    if (write) {
      const actions=feedbackActions(req.actor.role);
      if (!actions.length) throw new HttpError(403,'You cannot make that visit change.');
      if (!actions.includes(action) || !Number.isInteger(visitRevision) || visitRevision<1 ||
          visitRevision>2147483647 || !Number.isInteger(revision) || revision<0 || revision>2147483646 ||
          Object.keys(req.body).some(k=>!['action','visitRevision','revision'].includes(k)))
        throw new HttpError(422,'Refresh the visit.');
    }
    const reply=await call(service,req,[id],write?action:'read',write?visitRevision:null,write?revision:null);
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    if (reply.error?.code==='CW409') throw new HttpError(409,'Refresh the visit.');
    const data=dataOf(reply);
    if (!data?.day || !data.visitRevision) throw new HttpError(503,'Refresh the visit.');
    const {day,response,submitted,acknowledged}=data;
    if (write && data.changed) notify?.();
    res.json({day,visitRevision:data.visitRevision,revision:data.revision,response,submitted,acknowledged,
      ...(resolution && acknowledged?{resolutionEnabled:true}:{})});
  };
  router.get(route+'/feedback',requireSession,handle(false));
  router.put(route+'/feedback',requireSession,requireContact,limit,handle(true));
}
