import { dataOf, HttpError } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';
import { dateInboxData, dateInboxPath, inboxFilters, suggestionPath, suggestionFilters, declinedData, declinedPath, declinedFilters, replacementPath, replacementFilters, reviewPath, reviewFilters } from '../../public/assets/fieldlens-date-inbox.js';
import { addVisitTimes, addVisitCheckins } from './fieldlens-visits.js';

export function registerPriorities(router, requireSession, service, {brief, ...sources}) {
  router.get('/fieldlens/priorities', requireSession, roleRequired('technician'),
    listHandler(service,'cw_fieldlens_priorities',sources,brief));
}

export function registerFarmerActions(router, requireSession, service, sources) {
  router.get('/fieldlens/farmer-actions', requireSession, roleRequired('farmer'),
    listHandler(service,'cw_fieldlens_farmer_actions',sources));
}

export function registerAdminDesk(router, requireSession, service, sources) {
  router.get('/fieldlens/admin-desk', requireSession, roleRequired('administrator'),
    listHandler(service,'cw_fieldlens_admin_desk',sources));
}

function listHandler(service, rpc, sources, brief) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const {filter='action', page='1'} = req.query;
    if (!['action','waiting'].includes(filter) || typeof page !== 'string' ||
        !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000 ||
        Object.keys(req.query).some(key=>!['filter','page'].includes(key)))
      throw new HttpError(422,'Choose a valid list and page.');
    // Farmers can still answer questions and admins can review assignments without optional sources.
    if (rpc==='cw_fieldlens_priorities' && !Object.values(sources).some(Boolean)) return res.json({disabled:true});
    const reply = await service.rpc(rpc, {
      p_actor:req.actor.id, p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      bucket:filter, page_no:Number(page), ...sources,
    });
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const result = dataOf(reply);
    if (!result?.counts || !Array.isArray(result.items)) throw new HttpError(503,'Refresh priorities.');
    res.json({...result, brief, partial:!Object.values(sources).every(Boolean)});
  };
}
// After visits is on demand. An unavailable task source cannot block Home or the planner.
export function registerVisitTasks(router,requireSession,service,roles) {
  router.get('/fieldlens/visit-tasks',requireSession,roleRequired(...roles),async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const {filter='all',page='1'}=req.query;
    if (!['all','farmer','technician'].includes(filter) || typeof page!=='string' ||
        !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000 ||
        Object.keys(req.query).some(key=>!['filter','page'].includes(key)))
      throw new HttpError(422,'Choose a valid list and page.');
    const result=await service.rpc('cw_fieldlens_visit_tasks',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_role:req.actor.role,p_filter:filter,p_page:Number(page),
    });
    if(result.error?.code==='42501')throw new HttpError(403,'Check your access to this case.');
    const data=dataOf(result);
    if(data?.role!==req.actor.role || data.filter!==filter || data.page!==Number(page) ||
        !data.counts || !Array.isArray(data.items) || data.items.length>15)
      throw new HttpError(503,'Refresh the list.');
    res.json(data);
  });
}

export function registerDateInbox(router,requireSession,service,roles,suggestions=false,suggestionCompare=false) {
  const filters=suggestions?suggestionFilters:inboxFilters;
  const rpc=suggestions?'cw_fieldlens_date_suggestions':'cw_fieldlens_date_inbox';
  registerDateList(router,requireSession,service,roles,suggestions?suggestionPath:dateInboxPath,filters,rpc,
    (data,role,filter,page)=>{
      const result=dateInboxData(data,role,filter,page,suggestions);
      if (result && suggestions && suggestionCompare) result.suggestionCompare=true;
      return result;
    });
}

export function registerDeclinedDates(router,requireSession,service,roles,replacements=false,review=false,expiredRequests=false,requestImpact=false,preferredWeekdays=false) {
  if (replacements && review) registerDateList(router,requireSession,service,roles,reviewPath,reviewFilters,
    'cw_fieldlens_date_review',(data,role,filter,page)=>{
      const result=dateInboxData(data,role,filter,page,false,true,true);
      if (result && expiredRequests) result.expiredRequests=true;
      if (result && requestImpact) result.requestImpact=true;
      if (result && preferredWeekdays) result.preferredWeekdays=true;
      return result;
    });
  if (replacements) registerDateList(router,requireSession,service,roles,replacementPath,replacementFilters,
    'cw_fieldlens_replacement_requests',(data,role,filter,page)=>dateInboxData(data,role,filter,page,false,true),{p_case:null});
  registerDateList(router,requireSession,service,roles,declinedPath,declinedFilters,'cw_fieldlens_declined_dates',declinedData);
}

function registerDateList(router,requireSession,service,roles,path,filters,rpc,project,extra={}) {
  router.get(path,requireSession,roleRequired(...roles),async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const {filter=filters[0],page='1'}=req.query;
    if (!filters.includes(filter) || typeof page!=='string' || !/^[1-9]\d{0,6}$/.test(page) ||
        Number(page)>1000000 || Object.keys(req.query).some(k=>!['filter','page'].includes(k)))
      throw new HttpError(422,'Choose a valid list and page.');
    const role=req.actor.role;
    const result=await service.rpc(rpc,{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_role:role,p_filter:filter,p_page:Number(page),...extra,
    });
    if(result.error?.code==='42501')throw new HttpError(403,'Check your access to this case.');
    const data=project(dataOf(result),role,filter,Number(page));
    if(!data)throw new HttpError(503,'Refresh the list.');
    res.json(data);
  });
}

export function registerWeek(router, requireSession, service, roles, sources, withTimes=false, withCheckins=false, deadlineRoles=[]) {
  const handle=deadlines=>async (req,res)=>{
    res.set('Cache-Control','private, no-store');
    const {day='0',page='1',filter='all'}=req.query;
    const keys=deadlines?['day','page','filter']:['day','page'];
    if(typeof day!=='string' || !/^(?:-1|[0-6])$/.test(day) || typeof page!=='string' ||
        !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000 ||
        !['all','deadlines'].includes(filter) || Object.keys(req.query).some(key=>!keys.includes(key)))
      throw new HttpError(422,'Choose a valid day and page.');
    const role=req.actor.role;
    const only=filter==='deadlines';
    const reply=await service.rpc(deadlines?'cw_fieldlens_visit_deadlines':'cw_fieldlens_week',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_role:role,day_offset:Number(day),page_no:Number(page),
      ...(deadlines?{only_deadlines:only}:{visits:sources.visits}),
      plans:!only && sources.plans,checks:!only && role!=='farmer' && sources.checks,
    });
    if(reply.error?.code==='42501')throw new HttpError(403,'Check your access to this case.');
    const result=dataOf(reply);
    if(!Array.isArray(result?.days) || result.days.length!==8 || !Array.isArray(result.items) ||
        (deadlines && (result.role!==role || result.onlyDeadlines!==only || result.page!==Number(page) ||
          result.offset!==Number(day) || result.items.length>15)))
      throw new HttpError(503,'Refresh your weekly planner.');
    if (sources.visits && !only) await Promise.all([
      withTimes && addVisitTimes(service,req,result.items),
      withCheckins && Number(day)===0 && addVisitCheckins(service,req,result.items),
    ]);
    res.json({...result,partial:!only && (!sources.visits || !sources.plans || (role!=='farmer' && !sources.checks))});
  };
  router.get('/fieldlens/week',requireSession,roleRequired(...roles),handle(false));
  if(deadlineRoles.length && sources.visits)
    router.get('/fieldlens/visit-deadlines',requireSession,roleRequired(...deadlineRoles),handle(true));
}
