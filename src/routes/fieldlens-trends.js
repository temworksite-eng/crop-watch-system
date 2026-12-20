import { HttpError } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';
import { trendsPath, validTrends } from '../../public/assets/fieldlens-trends.js';

export function registerTrends(router, requireSession, service, limit){
  router.get(trendsPath, requireSession, roleRequired('administrator'), limit, async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const raw=req.query.days??'90';
    if(!['30','90','365'].includes(raw) || Object.keys(req.query).some(key=>key!=='days'))
      throw new HttpError(422,'Choose a 30, 90, or 365 day reporting period.');
    const args={p_actor:req.actor.id,p_session:sessionId(req.authSession?.token,'Sign in again.'),p_days:Number(raw)};
    let result;
    try{result=await service.rpc('cw_fieldlens_trends',args);}
    catch{throw new HttpError(503,'Evidence trends are unavailable. Try again.');}
    if(result?.error?.code==='42501')throw new HttpError(403,'Check your analytics access.');
    if(!result || result.error || !validTrends(result.data,args.p_days))
      throw new HttpError(503,'Evidence trends are unavailable. Try again.');
    res.json(result.data);
  });
}
