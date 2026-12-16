import { HttpError, mutationData } from '../errors.js';
import { isCalendarDate, isUuid } from '../validation.js';
import { requireContact } from '../contact.js';
import { sessionId } from './mobile.js';
import { filters, recovery, recoveryBody } from '../../public/assets/fieldlens-recovery.js';

export function registerRecovery(router, requireSession, service, limit, notify) {
  const path='/incidents/:id/recovery';
  async function send(req,res,a) {
    const id=a?.action==='list' ? null : req.params.id;
    if (id!==null && !isUuid(id)) throw new HttpError(404,'This report is unavailable.');
    if (!service) throw new HttpError(503,recovery.failed);
    const reply=await service.rpc('cw_fieldlens_recovery',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),p_case:id,a,
    });
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    if (reply.error?.code==='CW409') throw new HttpError(409,recovery.stale);
    if (reply.error?.code==='22023') throw new HttpError(422,recovery.invalid);
    const result=mutationData(reply);
    if (req.method==='PUT') notify?.();
    res.set('Cache-Control','private, no-store').json(result);
  }
  router.get('/fieldlens/recovery',requireSession,async(req,res)=>{
    const {filter='open',page='1'}=req.query;
    if (typeof filter!=='string' || !Object.hasOwn(filters,filter) ||
        typeof page!=='string' || !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000)
      throw new HttpError(422,recovery.invalid);
    return send(req,res,{action:'list',filter,page:Number(page)});
  });
  router.get(path,requireSession,(req,res)=>send(req,res,null));
  router.put(path,requireSession,requireContact,limit,async(req,res)=>{
    const input=recoveryBody(req.body);
    if (!input || (input.due && !isCalendarDate(input.due))) throw new HttpError(422,recovery.invalid);
    if (req.actor.role!==(input.action==='update'?'farmer':'technician'))
      throw new HttpError(403,'Check your access to this case.');
    return send(req,res,input);
  });
}
