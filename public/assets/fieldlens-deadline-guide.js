// Validate and project the same minimal response on the server and both clients.
const fields=['confirmed','proposed','followups','checks','plans'];
const validDay=value=>typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
const revisionOk=(n,min)=>Number.isInteger(n) && n>=min && n<=2147483647;

export function deadlineData(data,role,preferred=false) {
  const {today,asOf,visitRevision,feedbackRevision,revision,days}=data || {};
  const tech=role==='technician',full=tech || preferred;
  if (!['technician','farmer','administrator'].includes(role) || data?.role!==role ||
      !validDay(today) || typeof asOf!=='string' || !/^\d{4}-\d\d-\d\dT/.test(asOf) ||
      !Number.isFinite(Date.parse(asOf)) ||
      new Date(Date.parse(asOf)+8*3600000).toISOString().slice(0,10)!==today ||
      !revisionOk(visitRevision,1) || !revisionOk(feedbackRevision,1) || !revisionOk(revision,tech?0:1) ||
      !Array.isArray(days) || days.length!==(full?31:1)) return null;
  const rows=[];
  for (const row of days) {
    if (!validDay(row?.date) || (full && Date.parse(row.date)!==Date.parse(today)+rows.length*86400000) ||
        (role==='farmer' && row.checks!==0) || fields.some(k=>!revisionOk(row[k],0))) return null;
    const {date,confirmed,proposed,followups,checks,plans}=row;
    rows.push({date,confirmed,proposed,followups,checks,plans});
  }
  return {role,today,asOf,visitRevision,feedbackRevision,revision,days:rows};
}

export function deadlineModel(data,role,plan) {
  const guide=deadlineData(data,role);
  if (!guide) throw new Error('Invalid schedule.');
  if (!plan?.deadlineGuide || guide.today!==plan.today || guide.visitRevision!==plan.visitRevision ||
      guide.feedbackRevision!==plan.feedbackRevision || guide.revision!==plan.revision ||
      (!plan.plan && guide.days[0].date!==plan.due)) return null;
  const days=guide.days.map(row=>({...row,count:fields.reduce((n,k)=>n+row[k],0)}));
  // Strictly less keeps the earliest date in a tie. Never prefill a plan.
  const best=plan.plan?days.slice(0,7).reduce((a,b)=>b.count<a.count?b:a):null;
  return {days,best,asOf:guide.asOf};
}

const labels={
  compare:['Compare follow-up dates','Ihambing ang mga petsa','Itandi ang mga petsa'],
  show:['Check the due date','Tingnan ang takdang petsa','Tan-awa ang takdang petsa'],
  loading:['Checking schedule…','Sinusuri ang iskedyul…','Gisusi ang iskedyul…'],
  refresh:['Refresh schedule','I-refresh ang iskedyul','I-refresh ang iskedyul'],
  error:['Schedule unavailable. Try again.','Hindi makuha ang iskedyul. Subukan muli.','Dili makuha ang iskedyul. Sulayi pag-usab.'],
  stale:['The plan or date changed. Refresh feedback.','Nagbago ang plano o petsa. I-refresh ang tugon.','Nausab ang plano o petsa. I-refresh ang tubag.'],
  technician:['Fewest other tasks in the next 7 days, starting today. Check availability before sharing.',
    'Pinakakaunting ibang gawain sa 7 araw mula ngayon. Tiyaking puwede ang petsa bago ibahagi.',
    'Pinakagamay og ubang buluhaton sa 7 ka adlaw sugod karon. Siguroha nga puwede ang petsa una ipaambit.'],
  farmer:['Your other tasks on this date','Iba mo pang gawain sa petsang ito','Uban nimong buluhaton niining petsaha'],
  administrator:['Other tasks for this technician on the due date','Iba pang gawain ng tekniko sa takdang petsa','Ubang buluhaton sa teknisyan sa takdang petsa'],
  best:['Suggested date','Mungkahing petsa','Gisugyot nga petsa'],
  selected:['Selected date','Napiling petsa','Napiling petsa'],
  use:['Use','Gamitin ang','Gamita ang'],
  tasks:['Other tasks','Ibang gawain','Ubang buluhaton'],
  confirmed:['Confirmed visits','Kumpirmadong pagbisita','Gikumpirmang pagbisita'],
  proposed:['Proposed visits','Mungkahing pagbisita','Gisugyot nga pagbisita'],
  followups:['Visit follow-ups','Mga follow-up sa pagbisita','Mga follow-up sa pagbisita'],
  checks:['Field checks','Pagsusuri sa bukid','Pagsusi sa uma'],
  plans:['Recovery updates','Balita sa pagbangon','Balita sa pagbangon'],
  updated:['Checked','Sinuri','Gisusi'],
};
export function deadlineCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[i]]));
}
export function deadlineSummary(c,row) {
  return [c.tasks+' · '+row.count,...fields.filter(k=>row[k]>0).map(k=>c[k]+' × '+row[k])].join('  /  ');
}
export function deadlineOption(guide,index,date) {
  return guide?.best?date+' ('+guide.days[index].count+')':date;
}
