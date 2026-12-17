import { createHmac } from 'node:crypto';
import { HttpError, mutationData } from '../errors.js';
import { comparePhotos } from '../fieldlens/comparison.js';
import { roleRequired } from '../middleware/session.js';
import { isUuid } from '../validation.js';
import { sessionId } from './mobile.js';

const path='/incidents/:id/match-study';
const stale=()=>new HttpError(409,'Refresh the photo-match study.');
const revision=n=>Number.isInteger(n) && n>=0 && n<2147483647;
const summary=c=>({sign:c.sign,pair:c.photos.length===2,reply:c.photos.some(p=>p.reply)});
const mac=(secret,values)=>createHmac('sha256',secret).update(JSON.stringify(values)).digest('hex');

// Only the public evidence summary reaches a rater. Indistinguishable
// suggestions get one shared vote even if different reports were retrieved.
export function blindPair(secret,actor,pool,ai,recent) {
  const a=summary(ai), b=summary(recent);
  const shared=JSON.stringify(a)===JSON.stringify(b);
  const flip=parseInt(mac(secret,['match-order-v1',actor.p_case])[0],16)<8;
  const cards=shared?[a]:flip?[b,a]:[a,b];
  const key=mac(secret,['match-v1',actor,pool.snapshot,ai.id,recent.id,cards]);
  return {cards,key,shared,flip};
}

export function registerMatchStudy(router,requireSession,service,secret,writeLimit,searchLimit,withSlot) {
  const farmer=roleRequired('farmer'), tech=roleRequired('technician');
  function access(req,res,next) {
    res.set('Cache-Control','private, no-store');
    if (req.params.id!==undefined && !isUuid(req.params.id)) throw new HttpError(404,'Report unavailable.');
    const actor={p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      p_case:req.params.id??null};
    res.locals.blind=(pool,ai,recent)=>blindPair(secret,actor,pool,ai,recent);
    res.locals.study=async(op,a={})=>{
      if (!service) throw new HttpError(503,'Study unavailable.');
      const result=await service.rpc('cw_fieldlens_match_study',{...actor,op,a});
      if (result.error?.code==='CW409') throw stale();
      if (result.error?.code==='42501') throw new HttpError(403,'Check study access.');
      return mutationData(result);
    };
    next();
  }
  router.get('/analytics/fieldlens/match-study',requireSession,roleRequired('administrator'),access,
    async(req,res)=>res.json(await res.locals.study('summary')));
  router.get(path,requireSession,farmer,access,async(req,res)=>res.json(await res.locals.study('permission')));
  router.put(path,requireSession,farmer,access,writeLimit,async(req,res)=>{
    const {allowed,revision:rev,comparisonRevision}=req.body||{};
    if (typeof allowed!=='boolean' || !revision(rev) || !revision(comparisonRevision))
      throw new HttpError(422,'Check study permission.');
    res.json(await res.locals.study('save',{allowed,revision:rev,comparisonRevision}));
  });
  router.post(path,requireSession,tech,access,searchLimit,async(req,res)=>withSlot(async()=>{
    const {study,blind}=res.locals;
    const stop=new AbortController();
    res.on('close',()=>stop.abort());
    const pool=await study('search');
    if (pool.state!=='ready') return res.json({state:pool.state});
    if (pool.candidates.length<2 || !pool.candidates.some(c=>c.sign===pool.sign)) return res.json({state:'empty'});
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(14_000)]);
    const result=await comparePhotos(pool,service.storage,signal,true);
    const fresh=await study('search');
    if (fresh.state!=='ready' || fresh.snapshot!==pool.snapshot) throw stale();
    if (result.state!=='ready') return res.json({state:result.state});
    const {cards,key}=blind(pool,result.ai,result.recent);
    res.json({state:'ready',cards,key});
  }));
  router.put(path+'/ratings',requireSession,tech,access,writeLimit,async(req,res)=>{
    const {key,votes}=req.body||{};
    if (typeof key!=='string' || !/^[a-f0-9]{64}$/.test(key) || !Array.isArray(votes) ||
        ![1,2].includes(votes.length) || !votes.every(v=>['yes','no','unsure'].includes(v)))
      throw new HttpError(422,'Rate every suggestion.');
    const {study,blind}=res.locals;
    const pool=await study('search');
    if (pool.state!=='ready') throw stale();
    // Recover the authenticated pair from at most ten candidates. No photo
    // download, fresh inference, client-provided case IDs or persistent token.
    for (const recent of pool.candidates.filter(c=>c.sign===pool.sign)) {
      for (const ai of pool.candidates) {
        const pair=blind(pool,ai,recent);
        if (key!==pair.key) continue;
        if (votes.length!==pair.cards.length) throw new HttpError(422,'Rate every suggestion.');
        const [first,second=first]=votes;
        return res.json(await study('rate',{snapshot:pool.snapshot,ai:ai.id,recent:recent.id,
          shared:pair.shared,aiVote:pair.flip?second:first,recentVote:pair.flip?first:second}));
      }
    }
    throw stale();
  });
}
