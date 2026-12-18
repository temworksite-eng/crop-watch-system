import { HttpError } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';
import { technicianRequest, matchesReply, priorCues, replyChecklist } from '../../public/assets/fieldlens-replies.js';
import { evidencePath, gapTopics } from '../../public/assets/fieldlens-evidence.js';

// A subject number is valid only within one database snapshot. Never serialize
// subjects, raw action text, per-case results or subgroup sizes below the floor.
const floor=5;
function measure(){
  const yes=new Set(),no=new Set();
  let n=0,total=0;
  return {
    add(subject,positive){
      (positive?yes:no).add(subject);
      if(positive)n++;
      total++;
    },
    result(){
      if(!total || (yes.size && yes.size<floor) || (no.size && no.size<floor))return null;
      return {n,total};
    },
  };
}

export function evidenceSummary(cases,days){
  const response=measure(),repeat=measure(),withinDay=measure(),hours=[];
  const gaps=Object.fromEntries(gapTopics.map(key=>[key,measure()]));
  for(const item of cases){
    const {subject,actions}=item;
    if(!Number.isSafeInteger(subject) || subject<1 || !Array.isArray(actions))throw new Error('Invalid evidence snapshot');
    let count=0;
    for(const [index,request] of actions.entries()){
      if(!request.recent || !request.hasText || !technicianRequest(request))continue;
      count++;
      // Only the immediately following exchange in the newest-first history
      // can answer this request. A later request cannot inherit the reply.
      const reply=actions[index-1];
      const answered=reply?.reporter && matchesReply(request,reply);
      response.add(subject,answered);
      if(!answered)continue;
      const elapsed=(Date.parse(reply.created_at)-Date.parse(request.created_at))/3600000;
      hours.push(elapsed);
      withinDay.add(subject,elapsed<=24);
      if(index!==1 || !item.investigating)continue;
      const earlier=priorCues(item,actions,item.legacy||[],request);
      for(const row of replyChecklist(request.message,reply.message||'',Number(reply.photo),'en',earlier)){
        // A manual-review prompt is neither a measured gap nor an answer.
        gaps[row.key]?.add(subject,Boolean(row.question));
      }
    }
    if(count)repeat.add(subject,count>1);
  }
  const replies=response.result();
  let medianHours=null;
  if(replies && hours.length){
    hours.sort((a,b)=>a-b);
    const mid=Math.floor(hours.length/2);
    medianHours=Number(((hours[mid]+hours[Math.floor((hours.length-1)/2)])/2).toFixed(1));
  }
  const topics=Object.fromEntries(gapTopics.map(key=>[key,gaps[key].result()]));
  const repeated=repeat.result();
  if(!replies && !repeated && !Object.values(topics).some(Boolean))return {days,state:'limited'};
  return {days,state:'ready',response:replies,medianHours,withinDay:replies?withinDay.result():null,
    repeat:repeated,gaps:topics};
}

export function registerEvidence(router,requireSession,service,limit){
  router.get(evidencePath,requireSession,roleRequired('administrator'),limit,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const raw=req.query.days??'90';
    if(!['30','90','365'].includes(raw) || Object.keys(req.query).some(key=>key!=='days'))
      throw new HttpError(422,'Choose a 30, 90, or 365 day reporting period.');
    const args={p_actor:req.actor.id,p_session:sessionId(req.authSession?.token,'Sign in again.'),p_days:Number(raw)};
    try{
      const {data,error}=await service.rpc('cw_fieldlens_evidence',args);
      if(error?.code==='42501')throw new HttpError(403,'Check your analytics access.');
      if(error || !Array.isArray(data))throw new Error('Invalid evidence snapshot');
      res.json(evidenceSummary(data,args.p_days));
    }catch(error){
      if(error instanceof HttpError)throw error;
      throw new HttpError(503,'Evidence metrics are unavailable. Try again.');
    }
  });
}
