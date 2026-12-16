import { HttpError, mutationData } from '../errors.js';
import { requireContact } from '../contact.js';
import { isCalendarDate, isUuid } from '../validation.js';
import { visitFilters } from '../../public/assets/fieldlens-visits.js';

export function registerVisits(router, requireSession, limit, notify) {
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
    res.set('Cache-Control','private, no-store').json(await visit(req,'list',{filter,page:Number(page)}));
  });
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
