import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from '../errors.js';
import { municipalities } from '../geography.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';
import { evaluateReplay, protocol, replayPath, replayWindow } from '../../public/assets/fieldlens-replay.js';

export function registerReplay(router, requireSession, service) {
  const limit=rateLimit({
    windowMs:60_000, limit:10, keyGenerator:req=>req.actor.id, standardHeaders:'draft-8',
    legacyHeaders:false, message:{error:'Wait before running another comparison.'},
  });
  router.post(replayPath,requireSession,roleRequired('administrator'),limit,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const {area,through,confirmed}=req.body || {};
    if(confirmed!==true || req.body?.protocol!==protocol || !municipalities.has(area))
      throw new HttpError(422,'Select an area and confirm permission for the replay.');
    const changed=()=>new HttpError(409,'The replay period changed. Refresh analytics.');
    if(through!==replayWindow().through) throw changed();
    if(!service) throw new HttpError(503,'Replay unavailable.');
    const reply=await service.rpc('cw_fieldlens_replay',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_area:area,p_through:through,p_confirmed:true,p_protocol:protocol,
    });
    if(reply.error?.code==='CW409') throw changed();
    if(reply.error?.code==='42501') throw new HttpError(403,'Check your access to analytics.');
    const rows=mutationData(reply);
    if(!Array.isArray(rows)) throw new HttpError(503,'Replay unavailable.');
    res.json(evaluateReplay(rows,through));
  });
}
