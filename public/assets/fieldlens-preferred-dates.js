import { deadlineData, deadlineCopy, deadlineSummary } from './fieldlens-deadline-guide.js';
import { dateRequestCopy, recoveryOptions, rankDates } from './fieldlens-date-request.js';

// Farmer-only projection. Phase 38's single-day farmer response stays unchanged.
export function preferredData(data) {
  const snapshot=deadlineData(data,'farmer',true);
  const {due,requestRevision}=data || {};
  if (!snapshot || !Number.isInteger(requestRevision) || requestRevision<0 || requestRevision>2147483647 ||
      typeof due!=='string' || !/^\d{4}-\d\d-\d\d$/.test(due) || !Number.isFinite(Date.parse(due)) ||
      new Date(due).toISOString().slice(0,10)!==due) return null;
  return {...snapshot,due,requestRevision};
}

export function preferredModel(data,plan) {
  const result=preferredData(data);
  if (!result) throw new Error('Invalid farmer schedule.');
  const item=plan?.dateRequest;
  if (!plan?.preferredDates || !item?.request || item.revision!==result.requestRevision ||
      ['due','today','visitRevision','feedbackRevision','revision'].some(key=>plan[key]!==result[key])) return null;
  const days=result.days.map(d=>({...d,count:d.confirmed+d.proposed+d.plans+d.followups}));
  // Keep the picker chronological. Rank only dates allowed by the Phase 39 form.
  const skipped=item.suggestionCompare?[item.date,item.alternative]:
    item.freshDates && item.reply?[item.date,item.reply.date]:[];
  const options=days.filter(day=>item.choices.includes(day.date) && !skipped.includes(day.date));
  const suggestions=item.elapsed?recoveryOptions(item,days,plan.due):
    item.suggestionCompare?rankDates(options,plan.due):
    options.slice().sort((a,b)=>a.count-b.count ||
    Math.abs(Date.parse(a.date)-Date.parse(plan.due))-Math.abs(Date.parse(b.date)-Date.parse(plan.due)) ||
    Date.parse(a.date)-Date.parse(b.date)).slice(0,3);
  return {days,suggestions,asOf:result.asOf,fresh:!!item.freshDates && !!item.reply};
}

const labels={
  compareOffer:['Compare suggested date','Ihambing ang mungkahing petsa','Itandi ang gisugyot nga petsa'],
  otherDays:['Other dates','Iba pang petsa','Ubang petsa'],
  alternatives:['Other dates before the deadline come first, then fewer tasks and earlier days. You can still choose manually.',
    'Una ang bago ang takda, saka ang may mas kaunting gawain at mas maagang petsa. Maaari ka pa ring pumili.',
    'Una ang sa dili pa ang takda, dayon ang mas gamay og buluhaton ug mas sayo nga petsa. Makapili gihapon ka.'],
  sameLoad:['Same number of tasks as on the due date','Pareho ang bilang ng gawain sa takdang petsa','Pareho ang gidaghanon sa buluhaton sa takdang petsa'],
  oneMore:['1 more task than on the due date','1 gawain ang dagdag kumpara sa takdang petsa','1 ka buluhaton ang labaw kay sa takdang petsa'],
  oneFewer:['1 fewer task than on the due date','1 gawain ang bawas kumpara sa takdang petsa','1 ka buluhaton ang kulang kay sa takdang petsa'],
  more:['{n} more tasks than on the due date','{n} gawain ang dagdag kumpara sa takdang petsa','{n} ka buluhaton ang labaw kay sa takdang petsa'],
  fewer:['{n} fewer tasks than on the due date','{n} gawain ang bawas kumpara sa takdang petsa','{n} ka buluhaton ang kulang kay sa takdang petsa'],
  outside:['Outside the 31-day schedule','Wala sa 31 araw na iskedyul','Gawas sa 31 ka adlaw nga iskedyul'],
  compare:['Compare my dates','Ihambing ang mga petsa ko','Itandi ang akong mga petsa'],
  fresh:['Other dates to consider','Iba pang petsang mapagpipilian','Ubang petsa nga kapilian'],
  exclusions:['These suggestions skip your last request and the date you declined. You can still choose either manually if eligible.',
    'Hindi kasama ang huli mong hiniling at ang tinanggihan mo. Maaari mo pa ring piliin ang mga ito kung puwede pa.',
    'Wala giapil ang ulahi nimong gihangyo ug ang imong gibalibaran. Mahimo gihapon nimong pilion kini kon pwede pa.'],
  title:['Suggested dates','Mga mungkahing petsa','Mga gisugyot nga petsa'],
  why:['Fewest other tasks over the next 31 days, starting today. Ties favor dates closest to the deadline, then earlier dates.',
    'Pinakakaunting ibang gawain sa 31 araw mula ngayon. Kung tabla, uunahin ang malapit sa takdang petsa, saka ang mas maaga.',
    'Pinakagamay og ubang buluhaton sa 31 ka adlaw sugod karon. Kon patas, unahon ang duol sa takdang petsa, dayon ang mas sayo.'],
  scope:['Only your CropWatch tasks are counted. Check your availability before sending.',
    'Mga gawain mo lang sa CropWatch ang binilang. Tiyaking puwede ka bago ipadala.',
    'Imong mga buluhaton ra sa CropWatch ang giihap. Siguroha nga bakante ka una ipadala.'],
  deadline:['Official deadline','Takdang petsa','Takdang petsa'],
  error:['Could not compare dates. Retry or choose a date below.',
    'Hindi maihambing ang mga petsa. Subukang muli o pumili sa ibaba.',
    'Dili matandi ang mga petsa. Sulayi pag-usab o pagpili sa ubos.'],
};

export function preferredCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return {...deadlineCopy(lang),...Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]]))};
}

// The offer and deadline may fall outside the schedule. A missing workload
// is unknown, never zero. Both rows come from one farmer-only snapshot.
export function offerRows(result,plan,lang,date) {
  const item=plan?.dateRequest;
  if (!item?.suggestionCompare || !item.request || !result) return [];
  const c=preferredCopy(lang),copy=dateRequestCopy(lang);
  const due=result.days.find(d=>d.date===plan.due);
  const offered=result.days.find(d=>d.date===item.alternative);
  const difference=due && offered?offered.count-due.count:null;
  const note=difference===null?'':difference===0?c.sameLoad:
    difference===1?c.oneMore:difference===-1?c.oneFewer:
    (difference>0?c.more:c.fewer).replace('{n}',String(Math.abs(difference)));
  return [
    {title:c.deadline+' · '+date(plan.due),summary:due?deadlineSummary(c,due):c.outside,note:''},
    {title:copy.offered+' · '+date(item.alternative),summary:offered?deadlineSummary(c,offered):c.outside,note},
  ];
}

export function preferredRows(result,plan,selected,lang,date) {
  const c=preferredCopy(lang),item=plan.dateRequest;
  const targets=item.suggestionCompare?[[c.selected,selected]]:[[c.deadline,plan.due],[dateRequestCopy(lang).pending,item.state==='pending'?item.date:null],
    [c.selected,selected]];
  return targets.flatMap(([title,value])=>{
    const row=result.days.find(d=>d.date===value);
    return row?[{title:title+' · '+date(value),summary:deadlineSummary(c,row)}]:[];
  });
}

export function preferredOption(result,value,date) {
  const row=result?.days.find(day=>day.date===value);
  return date(value)+(row?' ('+row.count+')':'');
}
