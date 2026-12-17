import { createHmac } from 'node:crypto';
import { registerMatchStudy } from './fieldlens-match-study.js';
import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from '../errors.js';
import { viewInput } from '../fieldlens.js';
import { comparePhotos } from '../fieldlens/comparison.js';
import { roleRequired } from '../middleware/session.js';
import { isUuid } from '../validation.js';
import { sessionId } from './mobile.js';

const stale = ()=>new HttpError(409,'Run the comparison again before rating a match.');
const busy = 'Case comparison is temporarily unavailable.';
const path = '/incidents/:id/comparison';
const farmer = roleRequired('farmer'), technician = roleRequired('technician');

export function registerComparison(router, requireSession, service, secret, writeLimit, study=false) {
  const searchLimit = rateLimit({windowMs:60_000,limit:8,keyGenerator:req=>req.actor.id,
    standardHeaders:'draft-8',legacyHeaders:false,message:{error:busy}});
  let running = 0;
  async function withSlot(task) {
    if (running>=2) throw new HttpError(429,busy);
    running++;
    try { return await task(); } finally { running--; }
  }
  if (study) registerMatchStudy(router,requireSession,service,secret,writeLimit,searchLimit,withSlot);
  function access(req,res,next) {
    if (!isUuid(req.params.id)) throw new HttpError(404,'This report is unavailable.');
    res.set('Cache-Control','private, no-store');
    const identity={p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),p_case:req.params.id};
    res.locals.call=async (op,a={})=>{
      const reply=await service.rpc('cw_fieldlens_comparison',{...identity,op,a});
      if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
      return mutationData(reply);
    };
    // Opaque, session-bound handles, invalidated by either assignment or permission change.
    res.locals.handle=(snapshot,id)=>createHmac('sha256',secret)
      .update(JSON.stringify(['comparison-v1',identity,snapshot,id])).digest('hex');
    next();
  }
  router.get(path,requireSession,farmer,access,async(req,res)=>{
    res.json(await res.locals.call('permission'));
  });
  router.put(path,requireSession,farmer,access,writeLimit,async(req,res)=>{
    const {allowed,revision}=req.body || {};
    if (typeof allowed!=='boolean' || !Number.isInteger(revision) || revision<0 || revision>2147483646)
      throw new HttpError(422,'Check the comparison permission.');
    const result=await res.locals.call('save',{allowed,revision});
    res.json({allowed:result.allowed,revision:result.revision});
  });
  router.post(path,requireSession,technician,access,searchLimit,async(req,res)=>{
    const views=viewInput(req.body?.views);
    const {call,handle}=res.locals;
    const stop=new AbortController();
    res.on('close',()=>stop.abort());
    return withSlot(async()=>{
      const pool=await call('search',{views});
      if (!pool.allowed) return res.json({state:'permission',matches:[]});
      if (!pool.candidates.length) return res.json({state:'empty',matches:[]});
      const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(14_000)]);
      const {state,matches,partial}=await comparePhotos(pool,service.storage,signal);
      // Recheck after potentially slow storage and inference. Do not disclose stale results.
      const fresh=await call('search',{views});
      if (!fresh.allowed || pool.snapshot!==fresh.snapshot) throw stale();
      res.json({state,partial,matches:matches.map(({candidate,index,similarity,reason})=>({
        key:handle(pool.snapshot,candidate.id),sign:candidate.sign,index,similarity,reason,
        pair:candidate.photos.length===2,reply:candidate.photos.some(p=>p.reply),
        useful:fresh.candidates.find(c=>c.id===candidate.id).useful,
      }))});
    });
  });
  router.put(path+'/feedback',requireSession,technician,access,writeLimit,async(req,res)=>{
    const {key,useful}=req.body || {};
    const views=viewInput(req.body?.views);
    if (typeof key!=='string' || !/^[0-9a-f]{64}$/.test(key) || typeof useful!=='boolean')
      throw new HttpError(422,'Choose a comparison rating.');
    const {call,handle}=res.locals;
    const pool=await call('search',{views});
    const candidate=pool.allowed && pool.candidates.find(c=>handle(pool.snapshot,c.id)===key);
    if (!candidate) throw stale();
    const saved=await call('feedback',{views,snapshot:pool.snapshot,candidate:candidate.id,useful});
    res.json({useful:saved.useful});
  });
}
