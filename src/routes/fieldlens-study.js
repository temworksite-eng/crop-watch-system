import { HttpError, mutationData } from '../errors.js';
import { isUuid } from '../validation.js';
import { sessionId } from './mobile.js';
import { studyResults } from '../fieldlens/study.js';

const topics=['other','spots','holes','yellow','wilt'];
const languages=['en','fil','ceb'];
const invalid=()=>new HttpError(422,'Check the study choices and try again.');

// Build a new payload from the finite protocol vocabulary. Never forward notes or client identity.
function action(input,role) {
  const {action,trial,lang,detail,topic,assignment,outcome,best,protocol}=input||{};
  if(role==='farmer'){
    if(action==='join' && languages.includes(lang) && protocol==='rice-v1') return {action,lang,protocol};
    if(action==='leave' && isUuid(trial)) return {action,trial};
    if(action==='show' && isUuid(trial) && languages.includes(lang) &&
       topics.includes(topic) && ['short','medium','long'].includes(detail)) return {action,trial,lang,topic,detail};
  }
  if(role==='technician' && action==='review' && isUuid(trial) &&
     typeof assignment==='string' && assignment.length<=48 && Number.isFinite(Date.parse(assignment)) &&
     ['complete','missing','mandatory'].includes(outcome) && [...topics,'none'].includes(best))
    return {action,trial,assignment,outcome,best};
  throw invalid();
}

export function registerStudy(router,requireSession,service,limit){
  async function send(req,res,role,op) {
    if(req.actor.role!==role) throw new HttpError(403,'Check your access to this study.');
    const ref=req.params.id??null;
    if(ref!==null && !isUuid(ref)) throw invalid();
    const a=op?{action:op}:action(req.body,role);
    if(!service) throw new HttpError(503,'Study unavailable.');
    const reply=await service.rpc('cw_fieldlens_study',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),p_ref:ref,a,
    });
    if(reply.error?.code==='CW409') throw new HttpError(409,'The study changed. Refresh to continue.');
    if(reply.error?.code==='42501') throw new HttpError(403,'Check your access to this study.');
    const value=mutationData(reply);
    res.set('Cache-Control','private, no-store').json(op==='summary'?studyResults(value):value);
  }
  const root='/fieldlens/study';
  for(const [path,role,op] of [[root+'/drafts/:id','farmer','draft'],['/incidents/:id/study','technician','case']]){
    router.get(path,requireSession,(req,res)=>send(req,res,role,op));
    router.put(path,requireSession,limit,(req,res)=>send(req,res,role));
  }
  router.get(root,requireSession,limit,(req,res)=>req.actor.role==='farmer'?
    send(req,res,'farmer','mine'):send(req,res,'administrator','summary'));
  router.put(root,requireSession,limit,(req,res)=>{
    if(req.body?.action!=='withdraw') throw invalid();
    return send(req,res,'farmer','withdraw');
  });
}
