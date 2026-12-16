// Common vocabulary and rules for web, Android and the API.
// The server derives the actor and the database enforces the transitions.
export const recovery = {
  title:'FieldLens · Recovery plan', queue:'FieldLens · Recovery follow-up',
  help:'This plan is shared with the farmer and authorized staff. It does not change the case status.',
  private:'Only share observation tasks. Keep internal findings and personal details out of the plan.',
  empty:'No recovery plan for this report yet.', none:'No plans match this view.',
  due:'Farmer update due', task:'Observation task', message:'Instructions for the farmer',
  progress:'What changed since the last check?', detail:'What did you notice?', outcome:'Review for the farmer',
  confirm:'Share this entry with the farmer and case staff? It will stay in the history.',
  next:'Send another task or finish the plan after reviewing the update.',
  helpNeeded:'Contact the assigned technician if conditions worsen or you need urgent help.',
  inactive:'This plan is read-only because the case or assignment changed.',
  stale:'The plan or assignment changed. Refresh the plan and review the latest entry.',
  invalid:'Check the recovery task, date and message before sharing.',
  failed:'The recovery plan is unavailable. Check your connection and try again.',
  reload:'Refresh plan', saved:'Recovery plan updated.', days:'Choose today or the next 30 days in Philippine time.',
  start:'Create recovery plan',
};
export const tasks = {
  compare:'Compare the same plants again', spread:'Check nearby plants for changes',
  photo:'Take a new photo from the same angle', count:'Count affected plants in the same sample',
};
export const progress = {
  better:'Looks better', same:'No visible change', worse:'Looks worse', unsure:'Hard to tell', help:'I need help',
};
export const states = {
  waiting:'Waiting for farmer update', review:'Ready for technician review',
  finished:'Plan completed', withdrawn:'Plan withdrawn', inactive:'Previous assignment or closed case',
};
export const filters={open:'Open plans',overdue:'Past due',urgent:'Worse or needs help',...states,all:'All plans'};
export const actions = {share:'Share task',update:'Send field update',finish:'Complete plan',withdraw:'Withdraw plan'};
export const entries = {share:'Technician task',update:'Farmer update',finish:'Plan completed',withdraw:'Plan withdrawn'};
export function recoveryControls(plan,role) {
  const tech=plan.active && role==='technician', farmer=plan.active && role==='farmer';
  return {
    share:tech && plan.state!=='waiting',
    update:farmer && plan.state==='waiting',
    finish:tech && plan.state==='review',
    withdraw:tech && ['waiting','review'].includes(plan.state),
  };
}
export function recoveryDates(today) {
  const base=Date.parse(today+'T00:00:00Z');
  return Array.from({length:31},(_,i)=>new Date(base+i*86400000).toISOString().slice(0,10));
}
export function recoveryBody(input) {
  const {action,revision,assignment,task,due,change,message}=input || {};
  if (typeof action!=='string' || !Object.hasOwn(actions,action) ||
      !Number.isInteger(revision) || revision<0 || revision>2147483646 ||
      typeof assignment!=='string' || !assignment || assignment.length>64 ||
      typeof message!=='string' || message.length>400 || message.trim().length<3 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message)) return null;
  const core={action,revision,assignment,message:message.trim()};
  if (action==='share') return typeof task==='string' && Object.hasOwn(tasks,task) &&
    typeof due==='string' && /^\d{4}-\d{2}-\d{2}$/.test(due) ? {...core,task,due} : null;
  if (action==='update') {
    const {inspected=null,affected=null}=input;
    if (typeof change!=='string' || !Object.hasOwn(progress,change)) return null;
    if (inspected===null && affected===null) return {...core,change};
    if (!Number.isInteger(inspected) || inspected<1 || inspected>10000 ||
        !Number.isInteger(affected) || affected<0 || affected>inspected) return null;
    return {...core,change,inspected,affected};
  }
  return core;
}

export function recoverySample(row) {
  if (!Number.isInteger(row?.inspected) || !Number.isInteger(row.affected)) return '';
  return row.affected+' / '+row.inspected+' ('+(row.affected*100/row.inspected).toFixed(1)+'%)';
}
export function sampleInput(value) {
  return value==='' ? null : /^\d{1,5}$/.test(value) ? Number(value) : NaN;
}
// A saved field check can refresh the suggestion without replacing an open editor.
export function recoveryCheck(log) {
  const row=log.items.find(item=>item.current);
  if (!log.assignment || !row) return null;
  const {day,sign,extent,evidence,followup,inspected,affected,visit}=row;
  return {assignment:log.assignment,baseline:{day,sign,extent,evidence,followup,inspected,affected,visit}};
}
export function latestBaseline(plan,check) {
  return plan.active && check && check.assignment===plan.assignment &&
    (!plan.baseline || plan.baseline.day<check.baseline.day) ? check.baseline : plan.baseline;
}
export function suggestTask(check) {
  if (!check) return '';
  if (check.followup==='photos' || check.evidence==='different') return 'photo';
  if (check.inspected) return 'count';
  if (check.extent==='wide' || check.extent==='patch') return 'spread';
  return 'compare';
}

// Keep sample comparisons descriptive. These are self-reported counts, not a diagnosis.
export const planCopy = {
  context:'Before sharing a task', check:'Latest field check', suggestion:'Suggested observation task',
  confirmLabel:'Review and share', reason:'Reason for withdrawal',
  previous:'Previous farmer sample',
  note:'Add a short message (3–400 characters).', filter:'Filter recovery plans',
  more:'Earlier shared entries', refresh:'Refresh recovery list',
  sample:'Optional sample counts', hint:'An update reports what you saw. It does not confirm recovery.',
  view:'Open the report to review the plan. Only reports you can access appear here.',
  reviewHelp:'Review photo comparisons, visit details and area conditions before choosing a task.',
};
export function planHighlights(plan) {
  const latest=plan.items[0];
  const active=['waiting','review'].includes(plan.state);
  const task=active ? plan.items.find(row=>row.action==='share') : null;
  let previous=null;
  if (plan.state==='review' && latest?.inspected) {
    for (const row of plan.items.slice(1)) {
      if (!row.current || row.action==='finish' || row.action==='withdraw') break;
      if (row.action==='update' && row.inspected) { previous=row;break; }
    }
  }
  return {latest,task,previous,overdue:plan.state==='waiting' && plan.due<plan.today,
    urgent:plan.state==='review' && ['worse','help'].includes(latest?.change)};
}

// A summary is scoped to one assignment and one plan, even after completion.
// Return only the fields needed to draw it. Never mix staff checks with farmer counts.
export const summaryCopy={
  title:'Recovery summary', updates:'Farmer updates', latest:'Latest five updates',
  affected:'Change in the last two counts', missing:'No sample count',
  caution:'Compare counts only if you checked the same plants in the same way.',
  different:'The sample sizes differ. Review each count separately.',
  first:'The farmer can send the first update after checking the plants.',
  waiting:'The farmer checks the plants and sends an update.',
  review:'The technician reviews the update and decides whether another check is needed.',
  urgent:'The technician should review this update promptly. Contact the agriculture office for urgent help.',
  finished:'The technician completed this plan. The report status is separate.',
  withdrawn:'This task was withdrawn. No farmer update is due.',
};
export function recoverySummary(plan) {
  const {state,items}=plan;
  if (!items?.[0]?.current || !['waiting','review','finished','withdrawn'].includes(state)) return null;
  const rows=[];
  let count=0;
  for(const row of items){
    if(!row.current || (row!==items[0] && ['finish','withdraw'].includes(row.action))) break;
    if(row.action!=='update') continue;
    count++;
    if(rows.length===5) continue;
    const {revision,recorded,change,inspected,affected,task}=row;
    const valid=Number.isInteger(inspected) && inspected>0 && inspected<=10000 &&
      Number.isInteger(affected) && affected>=0 && affected<=inspected;
    rows.push({revision,recorded,change,task,sample:valid?recoverySample(row):'',
      inspected:valid?inspected:null, affected:valid?affected:null,
      percent:valid?affected*100/inspected:null});
  }
  const [last,previous]=rows;
  const pair=last?.sample && previous?.sample;
  const different=!!pair && last.inspected!==previous.inspected;
  // A numeric delta is appropriate only for consecutive count tasks of equal size.
  const delta=pair && !different && last.task==='count' && previous.task==='count'
    ? last.affected-previous.affected : null;
  const urgent=state==='review' && ['help','worse'].includes(last?.change);
  const next=urgent?summaryCopy.urgent:state==='waiting' && !count?summaryCopy.first:summaryCopy[state];
  return {count,rows:rows.reverse(),delta:delta===null?'':(delta>0?'+':'')+delta+' / '+last.inspected,
    different,next,due:state==='waiting'?plan.due:null};
}
