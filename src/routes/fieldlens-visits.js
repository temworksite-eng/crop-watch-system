import { dataOf, HttpError, mutationData } from '../errors.js';
import { sessionId } from './mobile.js';
import { requireContact } from '../contact.js';
import { isCalendarDate, isUuid } from '../validation.js';
import { visitFilters } from '../../public/assets/fieldlens-visits.js';
import { visitHours } from '../../public/assets/fieldlens-visit-time.js';

// A time lookup must never withhold the original visit list or planner.
export async function addVisitTimes(service,req,items) {
  if (!service || !Array.isArray(items)) return;
  const dated=items.map(item=>({
    item,day:item.state==='confirmed'?item.day:item.reasons?.find(r=>r.code==='visit'||r.code==='confirmed')?.date,
  })).filter(row=>row.day);
  if (!dated.length) return;
  try {
    const {data,error}=await service.rpc('cw_fieldlens_visit_time_list',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_cases:dated.map(({item})=>item.id),
    });
    if (error || !Array.isArray(data)) return;
    for (const {item,day} of dated) {
      const time=data.find(d=>d.id===item.id && d.day===day);
      if (time) item.visitTime={slot:time.slot,state:time.state,offeredBy:time.offeredBy};
    }
  } catch { /* Retain date-only behavior on an unavailable optional source. */ }
}

export function registerVisits(router, requireSession, limit, notify, guideService, timeService) {
  const route = '/incidents/:id/visit';
  const visit = async (req, op, a) => mutationData(await req.db.rpc('cw_fieldlens_visits',{op,a}));
  const idOf = req => {
    if (!isUuid(req.params.id)) throw new HttpError(404,'This report is unavailable.');
    return req.params.id;
  };
  router.get('/fieldlens/visits',requireSession,async(req,res)=>{
    const {filter='all',page='1'}=req.query;
    if (typeof filter!=='string' || !Object.hasOwn(visitFilters,filter) ||
        typeof page!=='string' || !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000)
      throw new HttpError(422,'Choose a valid visit filter and page.');
    const schedule=await visit(req,'list',{filter,page:Number(page)});
    await addVisitTimes(timeService,req,schedule?.items);
    res.set('Cache-Control','private, no-store').json(schedule);
  });
  if (guideService) router.get(route+'/dates',requireSession,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
    const reply=await guideService.rpc('cw_fieldlens_visit_guide',{
      p_actor:req.actor.id,p_case:idOf(req),p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
    });
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const result=dataOf(reply);
    if (result?.role!==req.actor.role || !Array.isArray(result?.days) || result.days.length!==31)
      throw new HttpError(503,'Refresh the visit.');
    const {role,revision,today,asOf,days}=result;
    res.json({role,revision,today,asOf,days:days.map(({date,confirmed,proposed})=>({date,confirmed,proposed}))});
  });
  if (timeService) {
    const handle = write => async (req,res)=>{
      res.set('Cache-Control','private, no-store');
      if (Object.keys(req.query).length) throw new HttpError(422,'Choose a report.');
      if (write && !['farmer','technician'].includes(req.actor.role))
        throw new HttpError(403,'You cannot make that visit change.');
      const {action,visitRevision,revision,slot}=req.body || {};
      if (write && (!['offer','agree','clear'].includes(action) ||
          !Number.isInteger(visitRevision) || visitRevision<1 || visitRevision>2147483647 ||
          !Number.isInteger(revision) || revision<0 || revision>2147483646 ||
          (action==='clear'?slot!==null:!visitHours.includes(slot)) ||
          Object.keys(req.body).some(key=>!['action','visitRevision','revision','slot'].includes(key))))
        throw new HttpError(422,'Check the visit time and try again.');
      const reply=await timeService.rpc('cw_fieldlens_visit_time',{
        p_actor:req.actor.id,p_case:idOf(req),p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
        p_action:write?action:'read',p_visit:write?visitRevision:null,p_revision:write?revision:null,p_slot:write?slot:null,
      });
      if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
      if (reply.error?.code==='CW409') throw new HttpError(409,'Refresh the visit and check the time.');
      const data=dataOf(reply);
      if (!data?.asOf || !data.day || !data.visitRevision) throw new HttpError(503,'Refresh the visit.');
      if (write && data.changed) notify?.();
      res.json({day:data.day,asOf:data.asOf,state:data.state,slot:data.slot,offeredBy:data.offeredBy,
        visitRevision:data.visitRevision,revision:data.revision});
    };
    router.get(route+'/time',requireSession,handle(false));
    router.put(route+'/time',requireSession,requireContact,limit,handle(true));
  }
  router.get(route,requireSession,async(req,res)=>{
    res.set('Cache-Control','private, no-store').json({visit:await visit(req,'case',{id:idOf(req)})});
  });
  router.put(route,requireSession,requireContact,limit,async(req,res)=>{
    const id=idOf(req);
    const {action,day=null,revision}=req.body || {};
    const allowed=req.actor.role==='technician' ? ['propose','complete','cancel']
      : req.actor.role==='farmer' ? ['confirm','reschedule'] : [];
    if (!allowed.includes(action)) throw new HttpError(403,'You cannot make that visit change.');
    if (!Number.isInteger(revision) || revision<0 || revision>2147483646 ||
        (action==='propose' && !day) || (day!==null && (!['propose','reschedule'].includes(action) || !isCalendarDate(day))))
      throw new HttpError(422,'Check the visit date and try again.');
    const result=await visit(req,action,{id,day,revision});
    notify?.();
    res.set('Cache-Control','private, no-store').json({visit:result});
  });
}
