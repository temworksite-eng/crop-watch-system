import { HttpError, mutationData } from '../errors.js';
import { sessionId } from './mobile.js';
import { isUuid } from '../validation.js';
import { roleRequired } from '../middleware/session.js';
import { calibrate } from '../fieldlens/calibration.js';
import { choices, observation } from '../../public/assets/fieldlens-study.js';
import { reviewRoot, validExample } from '../../public/assets/fieldlens-question-review.js';

const invalid=()=>new HttpError(422,'Check the approved example and review choices.');
const conflict=()=>new HttpError(409,'The example changed or this order or note is already in use.');
const denied=()=>new HttpError(403,'Check your review assignment.');

function input(body,admin){
  const {action,order,subject,lang,one,two,choice,received,resolution}=body||{};
  if(action==='approve' && admin){
    const note=typeof body.note==='string'?body.note.trim().replace(/\s+/gu,' '):'';
    if(!validExample({...body,note}) || !isUuid(one) || !isUuid(two) || one.toLowerCase()===two.toLowerCase()
        || body.approved!==true || !Number.isInteger(order) || !Number.isInteger(subject))throw invalid();
    // Reproduce the current selector and length band on the approved text only.
    const features=observation(null,note,lang);
    if(!features?.topic)throw invalid();
    return {action,order,subject,lang,one,two,note,approved:true,topic:features.topic,detail:features.detail};
  }
  if(action==='erase' && admin){
    if(![0,1,2].includes(received) || (resolution!==null && !choices.includes(resolution)))throw invalid();
    return {action,received,resolution};
  }
  if(action!==(admin?'resolve':'label'))throw denied();
  if(!choices.includes(choice))throw invalid();
  return {action,choice};
}

export function reviewQueue(rows,admin){
  if(!admin)return {items:rows.map(({id,lang})=>({id,lang}))};
  const complete=[];
  const items=rows.map(({id,order,subject,lang,topic,detail,first,second,resolution})=>{
    let state='waiting';
    if(first && second){
      complete.push({order,subject,lang,topic,detail,first,second,resolution});
      state=first===second?'agreed':resolution?'resolved':'disputed';
    }
    return {id,order,lang,state};
  });
  const pending=items.length-complete.length;
  const agreements=complete.filter(r=>r.first===r.second).length;
  const unresolved=complete.filter(r=>r.first!==r.second && !r.resolution).length;
  // Never compare on a convenient subset while reviews or decisions are pending.
  const evaluation=complete.length && !pending && !unresolved?calibrate(complete).evaluation:null;
  return {items,summary:{total:items.length,subjects:new Set(rows.map(r=>r.subject)).size,
    pending,paired:complete.length,agreements,unresolved,evaluation}};
}

export function registerQuestionReview(router,requireSession,service,limit){
  const staff=roleRequired('administrator','technician');
  async function send(req,res,read){
    const admin=req.actor.role==='administrator';
    const id=req.params.id??null;
    if(id!==null && !isUuid(id))throw invalid();
    const a=read?{action:id?'read':'list'}:input(req.body,admin);
    if(!read && (a.action==='approve')!==(id===null))throw invalid();
    res.set('Cache-Control','private, no-store');
    if(!service)throw new HttpError(503,'Independent review unavailable.');
    const result=await service.rpc('cw_fieldlens_question_review',{
      p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),p_ref:id,a,
    });
    if(result.error?.code==='42501')throw denied();
    if(result.error?.code==='CW409')throw conflict();
    if(result.error?.code==='22023')throw invalid();
    const data=mutationData(result);
    if(a.action==='list')return res.json(reviewQueue(data,admin));
    if(a.action==='read' && !admin)return res.json({id:data.id,lang:data.lang,note:data.note});
    res.json(data);
  }
  for(const path of [reviewRoot,reviewRoot+'/:id']){
    router.get(path,requireSession,staff,(req,res)=>send(req,res,true));
    router.put(path,requireSession,staff,limit,(req,res)=>send(req,res,false));
  }
}
