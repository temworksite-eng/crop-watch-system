// The server and both clients use this projection. A requested date is never
// treated as the plan deadline until Phase 35 commits a new plan revision.
export function dateRequestData(data,due) {
  if (!data) return null;
  const {state,date,revision,updated}=data;
  const empty=state==='none',dated=['pending','kept','accepted'].includes(state);
  if ((!dated && !empty && state!=='withdrawn') ||
      !Number.isInteger(revision) || revision<0 || revision>2147483647 || empty!==(revision===0) ||
      (empty?updated!==null:typeof updated!=='string' || !Number.isFinite(Date.parse(updated))) ||
      (dated?typeof date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        new Date(date+'T00:00:00Z').toISOString().slice(0,10)!==date ||
        (state==='accepted')!==(date===due):date!==null)) return null;
  return {state,date,revision,updated};
}

export function dateRequestModel(data,role) {
  if (data.stage!=='planned' || !data.deadlineGuide) return null;
  const item=dateRequestData(data.dateRequest,data.due);
  if (!item) return null;
  const farmer=role==='farmer',pending=item.state==='pending';
  if (!farmer && item.state==='none') return null;
  const start=Date.parse(data.today+'T00:00:00Z');
  const choices=farmer?Array.from({length:31},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10))
    .filter(d=>d!==data.due && (!pending || d!==item.date)):[];
  const expired=pending && item.date<data.today;
  const decide=role==='technician' && pending;
  return {...item,choices,expired,request:farmer,withdraw:farmer && pending,
    accept:decide && !expired && Date.parse(item.date)<=start+30*86400000,keep:decide};
}

export function dateRequestBody(plan,action,date) {
  const item=plan?.dateRequest;
  if (!item || !['request','withdraw','accept','keep'].includes(action) || !item[action] ||
      (action==='request'?!item.choices.includes(date):!!date)) return null;
  const {visitRevision,feedbackRevision,revision}=plan;
  return {action,visitRevision,feedbackRevision,revision,requestRevision:item.revision,
    ...(action==='request'?{date}:{})};
}

const labels={
  title:['Follow-up date request','Kahilingan sa petsa ng follow-up','Hangyo sa petsa sa follow-up'],
  help:['The current deadline stays until the technician changes it. This does not book a visit.',
    'Mananatili ang takdang petsa hanggang baguhin ng tekniko. Hindi ito iskedyul ng pagbisita.',
    'Magpabilin ang takdang petsa hangtod usbon sa teknisyan. Dili kini iskedyul sa pagbisita.'],
  pending:['Requested date','Hiniling na petsa','Gihangyo nga petsa'],
  kept:['Technician kept the original deadline','Pinanatili ng tekniko ang takdang petsa','Gipabilin sa teknisyan ang takdang petsa'],
  accepted:['New deadline confirmed','Nakumpirma ang bagong takdang petsa','Gikumpirma ang bag-ong takdang petsa'],
  withdrawn:['Date request withdrawn','Binawi ang hiniling na petsa','Gibawi ang hangyo sa petsa'],
  expired:['Requested date has passed','Lumipas na ang hiniling na petsa','Nilabay na ang gihangyo nga petsa'],
  date:['Preferred date','Gustong petsa','Gustong petsa'],
  request:['Request a different date','Humiling ng ibang petsa','Pangayo og laing petsa'],
  replace:['Change requested date','Baguhin ang hiniling na petsa','Usba ang gihangyo nga petsa'],
  withdraw:['Withdraw date request','Bawiin ang hiniling na petsa','Bawia ang hangyo sa petsa'],
  accept:['Accept requested date','Tanggapin ang hiniling na petsa','Dawata ang gihangyo nga petsa'],
  keep:['Keep current deadline','Panatilihin ang takdang petsa','Ipabilin ang takdang petsa'],
  confirm:['Send this update?','Ipadala ang pagbabagong ito?','Ipadala kini nga kausaban?'],
  error:['Date requests unavailable. Refresh feedback to retry.','Hindi makuha ang kahilingan. I-refresh ang tugon.','Dili makuha ang hangyo. I-refresh ang tubag.'],
  draft:['Clear your other selection first.','Alisin muna ang ibang pinili.','Kuhaa una ang laing gipili.'],
};
export function dateRequestCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[i]]));
}

export function dateRequestLabel(c,plan,date) {
  const item=plan.dateRequest;
  const day=item.state==='kept'?plan.due:item.date;
  return [c[item.state],day && date(day)].filter(Boolean).join(' · ');
}

export function dateRequestPrompt(c,action,plan,choice,date) {
  const day=action==='request'?choice:action==='keep'?plan.due:plan.dateRequest.date;
  return [date(day),action==='request'?c.help:'',c.confirm].filter(Boolean).join(' · ');
}
