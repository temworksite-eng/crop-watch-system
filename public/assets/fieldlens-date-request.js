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

export function suggestionReplyData(value,plan) {
  if (!value || plan.alternative || plan.dateRequest?.state!=='kept') return null;
  const {date,declinedAt}=value;
  if (typeof date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date || [plan.due,plan.dateRequest.date].includes(date) ||
      typeof declinedAt!=='string' || !/^\d{4}-\d\d-\d\dT/.test(declinedAt) ||
      !Number.isFinite(Date.parse(declinedAt))) return null;
  return {date,declinedAt};
}

// A farmer may deliberately request the same date they previously declined.
export function previousDeclineData(value,item,due) {
  if (!value || item?.state!=='pending') return null;
  const {date,declinedAt}=value;
  if (typeof date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0,10)!==date || date===due ||
      typeof declinedAt!=='string' || !/^\d{4}-\d\d-\d\dT/.test(declinedAt) ||
      !(Date.parse(declinedAt)<=Date.parse(item.updated))) return null;
  return {date,declinedAt};
}

// Use the Philippine day supplied by the server even on a phone in another zone.
// Waiting starts at the latest request, not at the first proposal or decline.
export function requestTiming(today,due,requested,updated) {
  const sent=Date.parse(updated);
  if (!Number.isFinite(sent) || sent>8640000000000000-8*3600000) return null;
  const start=new Date(sent+8*3600000).toISOString().slice(0,10);
  const days=(Date.parse(today)-Date.parse(start))/86400000;
  if (!Number.isInteger(days) || days<0) return null;
  const eligible=requested>=today && Date.parse(requested)<=Date.parse(today)+30*86400000;
  const reason=!eligible?null:requested===today?'lastDay':due<today?'overduePlan':due===today?'dueNow':null;
  return {reason,days};
}

export function reviewText(timing,c) {
  const wait=timing.days===0?c.sentToday:timing.days===1?c.sinceYesterday:c.waitDays.replace('{n}',String(timing.days));
  return [c[timing.reason],wait].filter(Boolean).join(' · ');
}

export function expiredText(elapsed,c) {
  return elapsed===1?c.yesterday:c.elapsed.replace('{n}',String(elapsed));
}

// Only use the viewer's revision-checked schedule. Keep every eligible day
// available in the manual picker, including a previously declined suggestion.
/** @param {{date:string,count:number}[]} days */
export function recoveryOptions(item,days,due) {
  if (!item?.elapsed || !(item.request || item.suggest) || !days) return [];
  return rankDates(days.filter(d=>item.choices.includes(d.date) && d.date!==item.previous?.date),due);
}

/** @param {{date:string,count:number}[]} days */
export function rankDates(days,due,limit=3) {
  return days.slice().sort((a,b)=>Number(a.date>due)-Number(b.date>due) ||
    a.count-b.count || a.date.localeCompare(b.date)).slice(0,limit);
}

export function recoveryLabel(row,plan,c) {
  const relation=row.date<plan.due?c.before:c.after;
  return row.date===plan.today?c.today+' · '+relation:relation;
}

export function weekdayName(day,lang) {
  const names=lang==='fil'?['Linggo','Lunes','Martes','Miyerkules','Huwebes','Biyernes','Sabado']:
    lang==='ceb'?['Domingo','Lunes','Martes','Miyerkules','Huwebes','Biyernes','Sabado']:
    ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  return names[day];
}

// Philippine calendar dates are already normalized, independent of the device time zone.
export function weekdayId(day) {
  return new Date(day+'T00:00:00Z').getUTCDay();
}

export function weekdayDate(day,lang,label) {
  return weekdayName(weekdayId(day),lang)+', '+label;
}

// Dates have already passed the visit or list projection. These are calendar
// days in the server's Philippine date range, independent of device time.
export function suggestionTiming(day,due,c) {
  const delta=(Date.parse(day)-Date.parse(due))/86400000;
  if (!Number.isInteger(delta) || !delta) return '';
  return delta===1?c.dayAfter:delta===-1?c.dayBefore:
    (delta<0?c.daysBefore:c.daysAfter).replace('{n}',String(Math.abs(delta)));
}

export function dateRequestModel(data,role) {
  if (data.stage!=='planned' || !data.deadlineGuide) return null;
  const item=dateRequestData(data.dateRequest,data.due);
  if (!item) return null;
  const farmer=role==='farmer',pending=item.state==='pending';
  if (!farmer && item.state==='none') return null;
  const start=Date.parse(data.today+'T00:00:00Z');
  const suggest=role==='technician' && pending && data.dateAlternative===true;
  const choices=farmer || suggest?Array.from({length:31},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10))
    .filter(d=>d!==data.due && (!pending || d!==item.date)):[];
  const expired=pending && item.date<data.today;
  const decide=role==='technician' && pending;
  const alt=data.alternative;
  const alternative=item.state==='kept' && typeof alt==='string' && /^\d{4}-\d\d-\d\d$/.test(alt) &&
    Number.isFinite(Date.parse(alt)) && new Date(alt).toISOString().slice(0,10)===alt &&
    ![data.due,item.date].includes(alt)?alt:null;
  const reply=suggestionReplyData(data.suggestionReply,data);
  const decline=farmer && !!alternative && data.canDeclineSuggestion===true && !data.suggestionReply;
  const freshDates=farmer && !!reply && data.freshDates===true;
  const previous=previousDeclineData(data.previousDecline,item,data.due);
  const timing=pending && data.dateReview===true && requestTiming(data.today,data.due,item.date,item.updated);
  const elapsed=expired && timing && data.expiredRequests===true?(start-Date.parse(item.date))/86400000:0;
  const compare=!!alternative && !data.suggestionReply && data.suggestionCompare===true;
  const impact=data.requestImpact===true && (farmer || (pending && !!timing));
  const finder=impact && data.visitFreeDates===true && ((farmer && data.preferredDates===true) || suggest);
  const weekdays=impact && data.preferredWeekdays===true;
  const shortlist=finder && weekdays && data.dateShortlist===true;
  const reference=shortlist && data.dateReference===true;
  const earlier=reference && data.earlierDates===true;
  const lighter=earlier && data.lighterDates===true;
  const limited=lighter && data.dateTaskLimit===true;
  const suggestions=limited && data.filterSuggestions===true;
  const locate=suggestions && data.locateDate===true;
  const nearby=locate && data.nearbyDates===true;
  const browse=nearby && data.browseNearby===true;
  const swap=browse && data.shortlistSwap===true;
  const priority=swap && data.shortlistPriority===true;
  const schedule=priority && data.schedulePriority===true;
  return {...item,...(schedule && data.backupDates===true?{backupDates:true}:{}),...(schedule?{schedulePriority:true}:{}),
    ...(priority?{shortlistPriority:true}:{}),...(swap?{shortlistSwap:true}:{}),...(browse?{browseNearby:true}:{}),...(nearby?{nearbyDates:true}:{}),...(locate?{locateDate:true}:{}),...(suggestions?{filterSuggestions:true}:{}),...(limited?{dateTaskLimit:true}:{}),...(lighter?{lighterDates:true}:{}),...(earlier?{earlierDates:true}:{}),...(reference?{dateReference:true}:{}),...(shortlist?{dateShortlist:true}:{}),...(weekdays?{preferredWeekdays:true}:{}),...(finder?{visitFreeDates:true}:{}),...(impact?{requestImpact:true}:{}),...(compare?{suggestionCompare:true}:{}),...(elapsed?{elapsed}:{}),...(timing?{timing}:{}),...(previous?{previous}:{}),choices,expired,suggest,alternative,decline,reply,freshDates,request:farmer,withdraw:farmer && pending,
    accept:decide && !expired && Date.parse(item.date)<=start+30*86400000,keep:decide};
}

export function dateRequestBody(plan,action,date) {
  const item=plan?.dateRequest;
  const dated=action==='request' || action==='suggest';
  if (!item || !['request','withdraw','accept','keep','suggest','decline'].includes(action) || !item[action] ||
      (dated?!item.choices.includes(date):!!date)) return null;
  const {visitRevision,feedbackRevision,revision}=plan;
  return {action,visitRevision,feedbackRevision,revision,requestRevision:item.revision,
    ...(action==='decline'?{date:item.alternative}:dated?{date}:{})};
}

// Rank only the technician's own Phase 38 counts. A suggestion is a draft.
export function alternativeOption(item,guide) {
  if (!item?.suggest || item.elapsed || !guide?.best) return null;
  const distance=day=>Math.abs(Date.parse(day.date)-Date.parse(item.date));
  return guide.days.filter(day=>item.choices.includes(day.date) && day.date!==item.previous?.date).sort((a,b)=>
    a.count-b.count || distance(a)-distance(b) || Date.parse(a.date)-Date.parse(b.date))[0] || null;
}

const labels={
  dayBefore:['1 day before deadline','1 araw bago ang takda','1 ka adlaw sa dili pa ang takda'],
  dayAfter:['1 day after deadline','1 araw matapos ang takda','1 ka adlaw human sa takda'],
  daysBefore:['{n} days before deadline','{n} araw bago ang takda','{n} ka adlaw sa dili pa ang takda'],
  daysAfter:['{n} days after deadline','{n} araw matapos ang takda','{n} ka adlaw human sa takda'],
  yesterday:['Requested date passed yesterday','Kahapon lumipas ang hiniling na petsa','Kagahapon nilabay ang gihangyo nga petsa'],
  elapsed:['Requested date passed {n} days ago','{n} araw nang lumipas ang hiniling na petsa','{n} ka adlaw na ang milabay sukad sa gihangyo nga petsa'],
  recover:['Compare replacement dates','Ihambing ang mga kapalit na petsa','Itandi ang mga petsa nga ikapuli'],
  ranked:['Dates before the deadline come first, then days with fewer of your tasks, then earlier dates.',
    'Una ang mga petsa bago ang takda, saka ang mas kaunti mong gawain, at ang mas maagang petsa.',
    'Una ang mga petsa sa dili pa ang takda, dayon ang mas gamay nimong buluhaton, ug ang mas sayong petsa.'],
  before:['Before deadline','Bago ang takda','Sa dili pa ang takda'],
  after:['After deadline','Pagkatapos ng takda','Human sa takda'],
  today:['Today','Ngayon','Karon'],
  recoverFarmer:['Change or withdraw request','Baguhin o bawiin ang kahilingan','Usba o bawia ang hangyo'],
  recoverTech:['Suggest a date or keep deadline','Magmungkahi ng petsa o panatilihin ang takda','Isugyot ang petsa o ipabilin ang takda'],
  recoverAdmin:['View expired request','Tingnan ang lumipas na kahilingan','Tan-awa ang nilabay nga hangyo'],
  lastDay:['Last day to approve','Huling araw ng pag-apruba','Kataposang adlaw sa pag-apruba'],
  overduePlan:['Deadline overdue','Lampas na sa takda','Lapas na sa takda'],
  dueNow:['Deadline today','Takda ngayon','Takda karon'],
  sentToday:['Sent today','Ipinadala ngayon','Gipadala karon'],
  sinceYesterday:['Waiting since yesterday','Naghihintay mula kahapon','Naghulat sukad kagahapon'],
  waitDays:['Waiting {n} days','{n} araw nang naghihintay','{n} ka adlaw nang naghulat'],
  reviewFarmer:['Your technician needs to approve the change. You can still change or withdraw your request.',
    'Kailangang aprubahan ng tekniko ang pagbabago. Maaari mo pang baguhin o bawiin ang kahilingan.',
    'Kinahanglang aprobahan sa teknisyan ang kausaban. Mahimo pa nimong usbon o bawion ang hangyo.'],
  reviewTechnician:['Check availability before deciding. A requested date that has passed cannot be approved.',
    'Suriin ang iskedyul bago magpasya. Hindi maaaprubahan ang petsang lumipas na.',
    'Susiha ang iskedyul sa dili pa mohukom. Dili maaprobahan ang nilabay nga petsa.'],
  reviewAdmin:['View only. The assigned technician decides this request.',
    'Para sa pagtingin lang. Ang nakatalagang tekniko ang magpapasya.',
    'Alang lang sa pagtan-aw. Ang giatas nga teknisyan ang mohukom.'],
  previous:['Previously declined','Dating tinanggihan','Gibalibaran kaniadto'],
  changedMind:['The farmer now requests this date. Review the new request.',
    'Hinihiling na ng magsasaka ang petsang ito. Suriin ang bagong kahilingan.',
    'Gihangyo na sa mag-uuma kining petsaha. Susiha ang bag-ong hangyo.'],
  mineAgain:['You have now requested this date.','Hinihiling mo na ang petsang ito.','Gihangyo na nimo kining petsaha.'],
  different:['The current request is for a different date.','Ibang petsa ang hinihiling ngayon.','Lahi ang petsang gihangyo karon.'],
  skipPrevious:['The shortcut skips the previously declined date.',
    'Nilalaktawan ng mungkahi ang dating tinanggihang petsa.',
    'Laktawan sa sugyot ang petsang gibalibaran kaniadto.'],
  repeatWarning:['The farmer previously declined this date. Check with them before suggesting it again.',
    'Tinanggihan na ng magsasaka ang petsang ito. Tanungin muna siya bago muling imungkahi ito.',
    'Gibalibaran na sa mag-uuma kining petsaha. Pangutan-a una siya sa dili pa kini isugyot pag-usab.'],
  decline:['Decline suggestion','Tanggihan ang mungkahi','Balibari ang sugyot'],
  declineHelp:['The technician will be notified. You can still request another date.',
    'Aabisuhan ang tekniko. Maaari ka pa ring humiling ng ibang petsa.',
    'Pahibaloon ang teknisyan. Mahimo ka gihapong mohangyo og laing petsa.'],
  declined:['Farmer declined the suggestion','Tinanggihan ng magsasaka ang mungkahi','Gibalibaran sa mag-uuma ang sugyot'],
  declinedByYou:['You declined the suggestion','Tinanggihan mo ang mungkahi','Gibalibaran nimo ang sugyot'],
  alternative:['Alternative date','Alternatibong petsa','Laing petsa'],
  farmerOffer:['Use this date or choose another. The deadline changes only after approval.',
    'Gamitin ang petsang ito o pumili ng iba. Magbabago lamang ang takdang petsa kapag naaprubahan.',
    'Gamita kining petsaha o pagpili og lain. Mausab lang ang takdang petsa kon maaprobahan.'],
  clearOffer:['Clear this selection to make another decision.',
    'Alisin ang piniling petsa para makapili ng ibang pasya.',
    'Kuhaa ang piniling petsa aron makahimo og laing desisyon.'],
  suggest:['Keep deadline and suggest date','Panatilihin ang takdang petsa at magmungkahi','Ipabilin ang takdang petsa ug mosugyot'],
  offered:['Technician suggested','Mungkahi ng tekniko','Gisugyot sa teknisyan'],
  passed:['This suggestion has passed.','Lumipas na ang mungkahing petsa.','Nilabay na ang gisugyot nga petsa.'],
  offerHelp:['The farmer can request this date. The deadline stays in place until approval.',
    'Maaaring hilingin ng magsasaka ang petsang ito. Mananatili ang takdang petsa hanggang maaprubahan.',
    'Mahimong hangyoon sa mag-uuma kining petsaha. Magpabilin ang takdang petsa hangtod maaprobahan.'],
  useOffer:['Use suggested date','Gamitin ang mungkahing petsa','Gamita ang gisugyot nga petsa'],
  lightest:['Fewest other tasks, closest to the requested date','Pinakakaunting ibang gawain, pinakamalapit sa hiniling na petsa','Pinakagamay og ubang buluhaton, labing duol sa gihangyo nga petsa'],
  unchanged:['Deadline stays','Mananatiling takda','Magpabilin ang takdang petsa'],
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
  const item=plan.dateRequest;
  if (item.suggestionCompare && action==='request') {
    return [c.offered+' · '+date(item.alternative),c.date+' · '+date(choice),
      suggestionTiming(choice,plan.due,c),c.unchanged+' · '+date(plan.due),c.help,c.confirm].join('\n');
  }
  if (item.elapsed) {
    const replacing=action==='request' || action==='suggest';
    return [c.pending+' · '+date(item.date),c.unchanged+' · '+date(plan.due),
      replacing && (action==='request'?c.date:c.alternative)+' · '+date(choice)+' · '+recoveryLabel({date:choice},plan,c),
      action==='suggest' && item.previous?.date===choice && c.repeatWarning,
      action==='suggest'?c.offerHelp:action==='request'?c.help:c[action],c.confirm].filter(Boolean).join('\n');
  }
  if (action==='decline') return [c.offered+' · '+date(plan.dateRequest.alternative),
    c.unchanged+' · '+date(plan.due),c.declineHelp,c.confirm].join('\n');
  if (action==='suggest') return [c.unchanged+' · '+date(plan.due),c.alternative+' · '+date(choice),
    ...(plan.dateRequest.previous?.date===choice?[c.repeatWarning]:[]),c.offerHelp,c.confirm].join('\n');
  const day=action==='request'?choice:action==='keep'?plan.due:plan.dateRequest.date;
  return [date(day),action==='request'?c.help:'',c.confirm].filter(Boolean).join(' · ');
}
