import { HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { requireContact } from '../contact.js';
import { isCalendarDate, isUuid } from '../validation.js';
import { checkPayload, completeCheck, investigation, taskFilters } from '../../public/assets/fieldlens-investigations.js';
import { sessionId } from './mobile.js';

export function registerInvestigations(router, requireSession, service, limit) {
  const path='/incidents/:id/investigations';
  const staff=roleRequired('technician','administrator'), tech=roleRequired('technician');
  async function call(req,res,name,args) {
    const reply=await service.rpc(name,{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),...args,
    });
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    if (reply.error?.code==='CW409') throw new HttpError(409,investigation.stale);
    if (reply.error?.code==='22023') throw new HttpError(422,investigation.stale);
    res.set('Cache-Control','private, no-store').json(mutationData(reply));
  }
  function send(req,res,entry) {
    if (!isUuid(req.params.id)) throw new HttpError(404,'This report is unavailable.');
    return call(req,res,'cw_fieldlens_investigations',{p_case:req.params.id,entry});
  }
  router.get('/fieldlens/investigations',requireSession,staff,(req,res)=>{
    const {filter='open',page='1'}=req.query;
    if (typeof filter!=='string' || !Object.hasOwn(taskFilters,filter) ||
        typeof page!=='string' || !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000)
      throw new HttpError(422,investigation.stale);
    return call(req,res,'cw_investigation_queue',{bucket:filter,page_no:Number(page)});
  });
  router.get(path,requireSession,staff,(req,res)=>send(req,res,null));
  router.post(path,requireSession,tech,requireContact,limit,(req,res)=>{
    const value=req.body;
    if (!completeCheck(value) || !isCalendarDate(value.day) ||
        (value.due!=null && (!isCalendarDate(value.due) || value.due<value.day)) ||
        ((value.inspected!=null || value.affected!=null) &&
          (!Number.isInteger(value.inspected) || !Number.isInteger(value.affected))))
      throw new HttpError(422,investigation.stale);
    return send(req,res,checkPayload(value));
  });
  router.put(path+'/outcome',requireSession,tech,requireContact,limit,(req,res)=>{
    const {assignment,day,outcome}=req.body || {};
    if (typeof assignment!=='string' || !assignment || assignment.length>64 || !isCalendarDate(day) ||
        typeof outcome!=='string' || !outcome.trim() || outcome.length>400) throw new HttpError(422,investigation.stale);
    return send(req,res,{op:'finish',assignment,day,outcome:outcome.trim()});
  });
}
