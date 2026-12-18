import { canCoach, coachCopy, technicianCues } from './fieldlens-coach.js';
import { earlierMentions, guidedRound, replyChecklist, replyCopy, technicianRequest } from './fieldlens-replies.js';
import { visitControls, visitError, visitStates } from './fieldlens-visits.js';

// Share the gate between the case API and both clients. Exclude the entire
// study crop even if the study switch changes. Never consult enrollment.
export function briefAllowed(incident,assignment,profile){
  return profile?.role==='technician' && !!profile.id && profile.id===assignment?.technician_id &&
    !!incident?.farmer_id && canCoach(incident.crop,'non-rice') &&
    ['Assigned','Under Investigation','Needs More Information','Verified'].includes(incident.status);
}

const labels={
  title:['FieldLens · Case brief','FieldLens · Buod ng kaso','FieldLens · Sumaryo sa kaso'],
  show:['Open brief','Buksan ang buod','Ablihi ang sumaryo'],
  hide:['Hide brief','Itago ang buod','Itago ang sumaryo'],
  report:['Farmer’s observation','Obserbasyon ng magsasaka','Obserbasyon sa mag-uuma'],
  observed:['Observed','Napansin','Namatikdan'],
  oneImage:['1 photo','1 larawan','1 ka litrato'],
  noImages:['No photos','Walang larawan','Walay litrato'],
  images:['photos','larawan','ka litrato'],
  original:['Open report','Buksan ang ulat','Ablihi ang taho'],
  seeRequest:['Open request','Buksan ang hiling','Ablihi ang hangyo'],
  seeReply:['Open reply','Buksan ang sagot','Ablihi ang tubag'],
  actions:['Review in case actions','Suriin sa mga aksyon sa kaso','Susiha sa mga aksyon sa kaso'],
  older:['Earlier replies','Mga naunang sagot','Miaging mga tubag'],
  visit:['Field visit','Pagbisita sa bukid','Pagbisita sa uma'],
  seeVisit:['Open visit','Buksan ang pagbisita','Ablihi ang pagbisita'],
  unscheduled:['No date proposed','Wala pang mungkahing petsa','Wala pay gisugyot nga petsa'],
  pending:['Waiting for the farmer','Hinihintay ang sagot ng magsasaka','Naghulat sa tubag sa mag-uuma'],
  gaps:['Still to check','Kailangan pang suriin','Kinahanglan pang susihon'],
  evidence:['Check the report for','Hanapin sa ulat','Susiha sa taho'],
  matched:['All requested topics have possible matches','May posibleng tugma sa lahat ng paksa','Adunay posibleng tugma ang tanang hilisgutan'],
  reviewSources:['Review the original records','Suriin ang mga orihinal na tala','Susiha ang orihinal nga mga rekord'],
  instructions:['Check the original wording and photos before deciding. Hints can miss details.',
    'Suriin ang orihinal na mensahe at mga larawan bago magpasya. Maaaring may hindi napansin ang gabay.',
    'Susiha ang orihinal nga mensahe ug mga litrato una mohukom. Mahimong may wala makit-i sa giya.'],
};

export function briefCopy(lang){
  const index=['en','fil','ceb'].indexOf(lang);
  return {...replyCopy(lang),...Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[index]||values[0]]))};
}

export function photoCount(count,c){
  if(count==null)return '';
  return count===0?c.noImages:count===1?c.oneImage:count+' '+c.images;
}

function excerpt(text){
  const chars=Array.from((text||'').trim().replace(/\s+/gu,' '));
  return chars.length>140?chars.slice(0,139).join('')+'…':chars.join('');
}

// Only project the text and source needed by a record link. No contacts,
// media URLs, staff notes or draft text are carried into the brief.
export function caseBrief(data,profile,lang){
  const {incident,assignment,fieldlens,actions=[],history=[]}=data;
  if(!fieldlens?.enabled || !fieldlens.caseBrief || fieldlens.study || !briefAllowed(incident,assignment,profile))return null;
  const c=briefCopy(lang);
  const views=fieldlens.views;
  const counts=new Map();
  for(const view of views||[]){
    if(view.reply && view.actionId)counts.set(view.actionId,(counts.get(view.actionId)||0)+1);
  }
  const report={title:c.report,link:c.original,source:'case-report',date:incident.observed_on,
    text:excerpt(incident.description),photos:views?.filter(v=>v.reply===false).length};
  const replies=actions.filter(a=>a.id && a.action_type==='clarify' && a.visibility==='farmer' &&
    a.actor_role==='farmer' && a.actor_id===incident.farmer_id).map(a=>({
      title:c.response,link:c.seeReply,source:'action-'+a.id,date:a.created_at,text:excerpt(a.message),
      photos:views?(counts.get(a.id)||0):undefined,
    }));
  history.forEach((h,index)=>{
    if(!h.case_action_id && h.from_status==='Needs More Information' && h.actor_role==='farmer' &&
       h.changed_by===incident.farmer_id && h.remarks?.trim()){
      replies.push({title:c.response,link:c.seeReply,source:'history-'+index,date:h.created_at,
        text:excerpt(h.remarks),photos:undefined});
    }
  });
  replies.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));

  const latest=actions.find(a=>a.action_type==='request_info'||a.action_type==='clarify');
  const waiting=incident.status==='Needs More Information' && technicianRequest(latest) &&
    latest.id && latest.actor_id && latest.message?.trim();
  const round=guidedRound(data,profile);
  const request=waiting?latest:round?.request;
  const records=[report];
  let focus=c.reviewSources;
  let topics=[];
  if(request){
    records.push({title:c.question,link:c.seeRequest,source:'action-'+request.id,
      date:request.created_at,text:excerpt(request.message),photos:undefined});
    // Only the latest valid pair can suggest gaps. An older reply must
    // never appear as an answer to a new or still outstanding request.
    const prior=round?.reply ? round.earlier || earlierMentions(data,request) : null;
    const rows=replyChecklist(request.message,round?.reply?.message||'',round?.photos||0,lang,prior);
    topics=rows.filter(row=>!row.present && !prior?.[row.key])
      .map(row=>row.key==='manual'?c.manualReview:row.title);
    if(round?.reply){
      const index=replies.findIndex(r=>r.source==='action-'+round.reply.id);
      if(index>=0)records.push(...replies.splice(index,1));
    }
    focus=waiting?c.pending:topics.length?c.gaps:c.matched;
  }else{
    if(replies.length)records.push(...replies.splice(0,1));
    const cues=!latest && technicianCues(data,profile);
    if(cues){
      const copy=coachCopy(lang);
      topics=Object.keys(cues).filter(key=>!cues[key] && (key!=='photo'||views)).map(key=>copy[key]);
      if(topics.length)focus=c.evidence;
    }
  }
  return {c,focus,topics,records,older:replies,review:!!round?.reply};
}

// Use the same visit snapshot and date formatter as the existing visit form.
// A missing or failed read must never be described as an unscheduled visit.
export function briefVisit(visit,c,t,date){
  if(visit===null)return '';
  if(visit===undefined)return t('Loading visit…');
  if(visit==='error')return t(visitError);
  if(!visit.state)return c.unscheduled;
  return [t(visitStates[visit.state]),visit.day && date(visit.day),
    visitControls(visit,'technician').overdue && t('Past due'),
    visit.preferred && (t('Farmer’s preferred date')+' '+date(visit.preferred))].filter(Boolean).join(' · ');
}
