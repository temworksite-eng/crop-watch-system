import { canCoach } from './fieldlens-coach.js';
import { technicianRequest } from './fieldlens-replies.js';
import { visitControls, visitStates } from './fieldlens-visits.js';
import { recoveryControls, tasks } from './fieldlens-recovery.js';

// Gate on the reporting account, never on study enrollment or allocation.
// An administrator can ask for clarification before a technician is assigned.
export function nextStepsAllowed(incident,profile){
  return profile?.role==='farmer' && !!profile.id && profile.id===incident?.farmer_id &&
    canCoach(incident.crop,'non-rice') &&
    ['Assigned','Under Investigation','Needs More Information','Verified'].includes(incident.status);
}

export function showNextSteps(data,profile){
  const lens=data?.fieldlens;
  return !!(lens?.enabled && lens.nextSteps && !lens.study && nextStepsAllowed(data.incident,profile));
}

const labels={
  title:['FieldLens · Your next steps','FieldLens · Mga susunod mong hakbang','FieldLens · Imong sunod nga mga lakang'],
  respond:['Needs your response','Kailangan mong tumugon','Nagkinahanglan sa imong tubag'],
  question:['Question from MAO','Tanong ng MAO','Pangutana sa MAO'],
  fallback:['Check the latest request in the timeline before replying.',
    'Basahin ang pinakabagong hiling sa talaan bago sumagot.',
    'Basaha ang pinakabag-ong hangyo sa talaan sa dili pa motubag.'],
  appointment:['Field visit','Pagbisita sa bukid','Pagbisita sa uma'],
  proposed:['Proposed date','Mungkahing petsa','Gisugyot nga petsa'],
  confirm:['Review the proposed date','Suriin ang mungkahing petsa','Susiha ang gisugyot nga petsa'],
  change:['Request a new date','Humiling ng bagong petsa','Pangayo og bag-ong petsa'],
  visitLink:['View visit','Tingnan ang pagbisita','Tan-awa ang pagbisita'],
  waiting:['Waiting for a new date','Naghihintay ng bagong petsa','Naghulat sa bag-ong petsa'],
  preferred:['Your preferred date','Petsa na gusto mo','Imong gusto nga petsa'],
  observation:['Recovery task','Gawain sa pagsubaybay','Buluhaton sa pagsubay'],
  submitted:['Update sent for review','Naipadala na ang ulat para suriin','Napadala na ang taho aron susihon'],
  taskLink:['Review task and update','Tingnan ang gawain at mag-ulat','Tan-awa ang buluhaton ug paghatag og balita'],
  planLink:['View recovery plan','Tingnan ang plano','Tan-awa ang plano'],
  due:['Due','Takdang petsa','Takdang petsa'],
  dueToday:['Due today','Ipasa ngayong araw','Isumite karon'],
  today:['Today','Ngayon','Karon'],
  checking:['Checking…','Sinusuri…','Gisusi…'],
  retry:['Refresh to check the latest details','I-refresh para makita ang bagong detalye','I-refresh aron makita ang pinakabag-ong detalye'],
};

export function nextCopy(lang){
  const index=['en','fil','ceb'].indexOf(lang);
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[index]||values[0]]));
}

function pendingQuestion({actions=[],history=[]}){
  // A newer reply or an invalid request invalidates the whole pair. Never
  // recover text from an earlier exchange or use an internal review note.
  const latest=actions.find(a=>['request_info','clarify'].includes(a.action_type));
  if(latest){
    const office=latest.action_type==='request_info' && latest.visibility==='farmer' &&
      latest.actor_role==='administrator' && latest.status_before==='Under Review' &&
      latest.status_after==='Needs More Information';
    return latest.id && latest.actor_id && (technicianRequest(latest)||office)?latest.message?.trim():'';
  }
  const old=history.find(h=>h.from_status==='Needs More Information'||h.to_status==='Needs More Information');
  if(old && !old.case_action_id && old.to_status==='Needs More Information' &&
    ((old.actor_role==='technician' && old.from_status==='Under Investigation') ||
     (old.actor_role==='administrator' && old.from_status==='Under Review')))return old.remarks?.trim();
  return '';
}

// The existing controls are the only writers. Use their server snapshots
// and Philippine calendar days, independent of the phone's time zone.
export function farmerSteps(data,profile,visit,plan,lang,t,date){
  if(!showNextSteps(data,profile))return null;
  const c=nextCopy(lang);
  const rows=[];
  function add(source,title,status,link,text='',kind='info',when=''){
    rows.push({source,title,status,link,text,kind,when});
  }
  function unavailable(source,title,value,link){
    if(value===undefined)add(source,title,c.checking,'','','loading');
    else if(value==='error')add(source,title,c.retry,link,'','error');
    else return false;
    return true;
  }
  const dated=(day,today)=>[day<today?t('Past due'):day===today?c.today:'',date(day)].filter(Boolean).join(' · ');
  if(data.incident.status==='Needs More Information'){
    add('case-actions',c.question,c.respond,t('Reply to MAO'),pendingQuestion(data)||c.fallback,'action');
  }
  if(data.fieldlens.visits && !unavailable('case-visit',c.appointment,visit,c.visitLink) &&
     visit?.active && ['confirmed','proposed','requested'].includes(visit.state)){
    const can=visitControls(visit,'farmer');
    if(visit.state==='requested'){
      // The old date is no longer a confirmed appointment.
      const preferred=visit.preferred?c.preferred+' · '+date(visit.preferred):'';
      add('case-visit',c.appointment,c.waiting,c.visitLink,preferred);
    }else if(visit.day && visit.today){
      const needsDate=can.overdue && can.reschedule;
      const link=can.confirm?c.confirm:needsDate?c.change:c.visitLink;
      const label=can.confirm?c.proposed:t(visitStates[visit.state]);
      const status=needsDate?dated(visit.day,visit.today):label+' · '+dated(visit.day,visit.today);
      add('case-visit',c.appointment,status,link,'',can.confirm||needsDate?'action':'info',visit.day);
    }
  }
  if(data.fieldlens.recovery && !unavailable('case-recovery',c.observation,plan,c.planLink) && plan?.active){
    const latest=plan.items?.[0];
    if(latest?.current && latest.revision===plan.revision){
      if(recoveryControls(plan,'farmer').update && latest.action==='share' && Object.hasOwn(tasks,latest.task) &&
         plan.due && plan.due===latest.due && plan.today){
        const due=plan.due<plan.today?t('Past due'):plan.due===plan.today?c.dueToday:c.due;
        const status=due+' · '+date(plan.due);
        add('case-recovery',t(tasks[latest.task]),status,c.taskLink,latest.message?.trim(),'action',plan.due);
      }else if(plan.state==='review' && latest.action==='update'){
        add('case-recovery',c.observation,c.submitted,c.planLink);
      }
    }
  }
  if(!rows.length)return null;
  const priority={action:0,error:1,info:2,loading:3};
  rows.sort((a,b)=>priority[a.kind]-priority[b.kind] || a.when.localeCompare(b.when));
  return {title:c.title,rows};
}
