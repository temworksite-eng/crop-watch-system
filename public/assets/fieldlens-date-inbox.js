import { weekdayDate, suggestionTiming, previousDeclineData, requestTiming, reviewText, expiredText, dateRequestCopy } from './fieldlens-date-request.js';

// Home is a live, read-only index. All decisions stay on the visit form.
export const dateInboxPath='/fieldlens/date-inbox';
export const inboxFilters=['pending','expired','decisions'];
export const reviewPath='/fieldlens/date-review';
export const reviewFilters=['pending','urgent','replacements','expired','decisions'];
export const replacementPath='/fieldlens/replacement-requests';
export const replacementFilters=['pending','replacements','expired','decisions'];
export const suggestionPath='/fieldlens/date-suggestions';
export const suggestionFilters=['available','today','passed'];

const labels={
  title:['Date requests','Mga kahilingan sa petsa','Mga hangyo sa petsa'],
  urgent:['Review today','Suriin ngayon','Susiha karon'],
  urgentHint:['Requests for today come first, then requests with a deadline due today or overdue. Waiting days follow Philippine dates.',
    'Una ang mga kahilingan para sa araw na ito, kasunod ang mga takda ngayon o lampas na sa takda. Batay sa petsa sa Pilipinas ang tagal ng paghihintay.',
    'Una ang mga hangyo para karon, sunod ang mga takda karon o lapas na sa takda. Ang paghulat gibase sa petsa sa Pilipinas.'],
  urgentEmpty:['No pending requests need review today.','Walang nakabinbing kahilingang kailangang suriin ngayon.','Walay naghulat nga hangyo nga kinahanglang susihon karon.'],
  replacements:['After a decline','Pagkatapos tumanggi','Human sa pagbalibad'],
  previous:['Previously declined','Dating tinanggihan','Gibalibaran kaniadto'],
  sameDay:['Previously declined, now requested','Dating tinanggihan, hinihiling na ngayon','Gibalibaran kaniadto, gihangyo na karon'],
  replacementsHint:['Pending requests after a farmer declined a suggestion on this plan. Follow the latest request. The official deadline still applies.',
    'Mga nakabinbing kahilingan matapos tumanggi ang magsasaka sa mungkahi sa planong ito. Sundin ang pinakabagong kahilingan. Umiiral pa rin ang takda.',
    'Mga hangyo nga naghulat human gibalibaran sa mag-uuma ang sugyot niini nga plano. Sunda ang pinakabag-ong hangyo. Magpabilin ang takda.'],
  pending:['Pending','Nakabinbin','Naghulat'],
  expired:['Date passed','Lumipas na ang petsa','Nilabay na ang petsa'],
  decisions:['Decisions','Mga desisyon','Mga desisyon'],
  expiredHint:['Pending requests whose preferred date has passed. The official deadline still applies.',
    'Mga kahilingang lumipas na ang gustong petsa. Umiiral pa rin ang takdang petsa.',
    'Mga hangyo nga nilabay na ang gustong petsa. Ang takdang petsa gihapon ang sundon.'],
  decisionsHint:['Latest decisions on active plans. Open the visit to see the current plan.',
    'Mga pinakahuling desisyon sa mga aktibong plano. Buksan ang pagbisita para makita ang plano.',
    'Pinakabag-ong mga desisyon sa aktibong plano. Ablihi ang pagbisita aron makita ang plano.'],
  technician:['Open a visit to compare dates and respond. Pending includes dates that have passed.',
    'Buksan ang pagbisita para ihambing ang mga petsa at tumugon. Kasama sa nakabinbin ang lumipas na petsa.',
    'Ablihi ang pagbisita aron itandi ang mga petsa ug motubag. Apil sa naghulat ang nilabay nga petsa.'],
  farmer:['Open the visit to change or withdraw a request. The deadline stays until the technician changes it.',
    'Buksan ang pagbisita para baguhin o bawiin ang kahilingan. Mananatili ang takda hanggang baguhin ng tekniko.',
    'Ablihi ang pagbisita aron usbon o bawion ang hangyo. Magpabilin ang takda hangtod usbon sa teknisyan.'],
  administrator:['View only. Pending includes requests whose preferred date has passed.',
    'Para sa pagtingin lang. Kasama sa nakabinbin ang lumipas na gustong petsa.',
    'Alang lang sa pagtan-aw. Apil sa naghulat ang nilabay nga gustong petsa.'],
  due:['Official deadline','Takdang petsa','Takdang petsa'],
  requested:['Requested','Hiniling','Gihangyo'],
  accepted:['New deadline accepted','Tinanggap ang bagong takda','Gidawat ang bag-ong takda'],
  kept:['Original deadline kept','Pinanatili ang takda','Gipabilin ang takda'],
  review:['Review date request','Suriin ang kahilingan','Susiha ang hangyo'],
  manage:['Manage request','Pamahalaan ang kahilingan','Dumalaa ang hangyo'],
  view:['View request','Tingnan ang kahilingan','Tan-awa ang hangyo'],
  empty:['No date requests in this view.','Walang kahilingan sa petsa rito.','Walay hangyo sa petsa dinhi.'],
  error:['Could not load date requests. Retry or return to After visits.',
    'Hindi makuha ang mga kahilingan sa petsa. Subukang muli o bumalik sa Pagkatapos ng pagbisita.',
    'Dili makuha ang mga hangyo sa petsa. Sulayi pag-usab o balik sa Human sa pagbisita.'],
};

const suggestionsLabels={
  title:['Suggested dates','Mga iminungkahing petsa','Mga gisugyot nga petsa'],
  available:['Available','Maaari pa','Pwede pa'],
  today:['Today','Ngayong araw','Karon'],
  passed:['Passed','Lumipas na','Nilabay na'],
  suggested:['Suggested','Iminungkahi','Gisugyot'],
  farmer:['Available dates include today. Review a date and send a request if it works for you. Your deadline stays until approved.',
    'Kasama ang araw na ito sa maaari pang piliin. Suriin ang petsa at magpadala ng kahilingan kung gusto mo ito. Hindi magbabago ang takda hangga’t walang pag-apruba.',
    'Apil ang karon sa pwede pa. Susiha ang petsa ug ipadala ang hangyo kon angay nimo. Magpabilin ang takda hangtod maaprobahan.'],
  technician:['Available dates include today. Suggestions do not change deadlines or reserve a visit.',
    'Kasama ang araw na ito sa maaari pang piliin. Walang nababagong takda o naiiskedyul na pagbisita sa pagmumungkahi.',
    'Apil ang karon sa pwede pa. Ang sugyot dili makausab sa takda o makaiskedyul og pagbisita.'],
  administrator:['View only. Available dates include today. Official deadlines still apply.',
    'Para sa pagtingin lang. Kasama ang araw na ito sa maaari pang piliin. Umiiral pa rin ang mga takdang petsa.',
    'Alang lang sa pagtan-aw. Apil ang karon sa pwede pa. Ang takdang petsa gihapon ang sundon.'],
  passedHint:['These suggestions have passed. The official deadline still applies.',
    'Lumipas na ang mga mungkahing ito. Umiiral pa rin ang takdang petsa.',
    'Nilabay na kini nga mga sugyot. Ang takdang petsa gihapon ang sundon.'],
  review:['Review follow-up','Suriin ang susunod na hakbang','Susiha ang sunod nga lakang'],
  manage:['Review suggestion','Suriin ang mungkahi','Susiha ang sugyot'],
  another:['Choose another date','Pumili ng ibang petsa','Pagpili og laing petsa'],
  view:['View decision','Tingnan ang desisyon','Tan-awa ang desisyon'],
  empty:['No suggested dates in this view.','Walang iminungkahing petsa rito.','Walay gisugyot nga petsa dinhi.'],
  error:['Could not load suggested dates. Retry or return to After visits.',
    'Hindi makuha ang mga iminungkahing petsa. Subukang muli o bumalik sa Pagkatapos ng pagbisita.',
    'Dili makuha ang mga gisugyot nga petsa. Sulayi pag-usab o balik sa Human sa pagbisita.'],
};

export function dateInboxCopy(lang,suggestions=false) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(suggestions?{...labels,...suggestionsLabels}:labels).map(([k,v])=>[k,v[i]]));
}

function day(value){
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value))return false;
  const n=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===value;
}
const time=v=>typeof v==='string' && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v));

function validList(data,role,filter,page,filters){
  const {asOf,today,counts,items}=data || {};
  if(!['technician','administrator','farmer'].includes(role) || data?.role!==role ||
      !filters.includes(filter) || data.filter!==filter || data.page!==page ||
      !Number.isSafeInteger(page) || page<1 || page>1000000 || !day(today) || !time(asOf) ||
      new Date(Date.parse(asOf)+8*3600000).toISOString().slice(0,10)!==today ||
      !filters.every(k=>Number.isSafeInteger(counts?.[k]) && counts[k]>=0) ||
      !Array.isArray(items) ||
      items.length!==Math.max(0,Math.min(15,counts[filter]-(page-1)*15)) ||
      new Set(items.map(x=>x?.id)).size!==items.length)return false;
  return true;
}
function validReport(row,role){
  const {id,ref,crop,due,requested}=row || {};
  return typeof id==='string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) &&
    typeof ref==='string' && !!ref.trim() && day(due) && day(requested) &&
    (role!=='farmer' || (typeof crop==='string' && !!crop.trim() && !/^(rice|palay|humay)$/i.test(crop.trim())));
}

// Validate and project before exposing a row via either API or displaying it.
export function dateInboxData(data,role,filter,page,suggestions=false,replacements=false,review=false){
  if (review && (!replacements || suggestions))return null;
  const filters=suggestions?suggestionFilters:review?reviewFilters:replacements?replacementFilters:inboxFilters;
  if(!validList(data,role,filter,page,filters))return null;
  const {asOf,today,counts,items}=data;
  if(suggestions?counts.today>counts.available:counts.expired>counts.pending)return null;
  if (replacements && counts.replacements>counts.pending)return null;
  if (review && counts.urgent+counts.expired>counts.pending)return null;
  let urgentRows=0;
  const rows=[];
  for(const row of items){
    const {id,ref,crop,due,requested,state,updated,suggested}=row || {};
    if(!validReport(row,role) || !time(updated) ||
        (suggestions ? (state!=='kept' || !day(suggested) || suggested===due || suggested===requested ||
          (filter==='passed')!==(suggested<today) || (filter==='today' && suggested!==today)) :
          (filter==='decisions'?!['kept','accepted'].includes(state):state!=='pending')) ||
        (state==='accepted')!==(requested===due) || (filter==='expired' && requested>=today))
      return null;
    if(review && state==='pending'){
      const timing=requestTiming(today,due,requested,updated);
      if(!timing || Date.parse(updated)>Date.parse(asOf) || (filter==='urgent' && !timing.reason))return null;
      if(timing.reason)urgentRows++;
      if(filter==='urgent' && rows.length){
        const prev=rows[rows.length-1];
        if((prev.requested!==today && requested===today) ||
            ((prev.requested===today)===(requested===today) &&
             (prev.due>due || (prev.due===due && Date.parse(prev.updated)>Date.parse(updated)))))return null;
      }
    }
    const previousDecline=replacements && previousDeclineData(row.previousDecline,row,due);
    if(replacements && ((filter==='replacements' || row.previousDecline!=null) && !previousDecline ||
        previousDecline && Date.parse(updated)>Date.parse(asOf)))return null;
    rows.push({id,ref,due,requested,state,updated,...(previousDecline?{previousDecline}:{}),
      ...(suggestions?{suggested}:{}),...(role==='farmer'?{crop}:{})});
  }
  if(review && (urgentRows>counts.urgent || (filter==='pending' &&
      rows.length-urgentRows>counts.pending-counts.urgent)))return null;
  if(replacements){
    const matched=rows.filter(row=>row.previousDecline).length;
    if(matched>counts.replacements || (filter==='pending' &&
      rows.length-matched>counts.pending-counts.replacements))return null;
  }
  if(suggestions && filter==='available'){
    const todayOnPage=Math.max(0,Math.min(15,counts.today-(page-1)*15));
    if(rows.some((row,index)=>(index<todayOnPage)!==(row.suggested===today)))return null;
  }
  return {asOf,today,role,filter,page,counts:Object.fromEntries(filters.map(k=>[k,counts[k]])),items:rows};
}

export function dateInboxModel(data,filter,page,c,date,role,suggestions=false,replacements=false,review=false){
  const result=dateInboxData(data,role,filter,page,suggestions,replacements,review);
  if(!result)throw new Error('Invalid date requests.');
  const {today,asOf,counts}=result,t=dateInboxCopy(c.timeLanguage,suggestions);
  const compare=suggestions && data.suggestionCompare===true;
  const calendar=day=>review && data.requestImpact===true && data.preferredWeekdays===true?
    weekdayDate(day,c.timeLanguage,date(day,'date')):date(day,'date');
  const timingCopy=(review || compare) && dateRequestCopy(c.timeLanguage);
  const rows=result.items.map(({id,ref,crop,due,requested,state,updated,suggested,previousDecline})=>{
    const pending=state==='pending',expired=pending && requested<today;
    const timing=review && pending && requestTiming(today,due,requested,updated);
    const elapsed=expired && timing && data.expiredRequests===true?(Date.parse(today)-Date.parse(requested))/86400000:0;
    const deadline=[t.due,calendar(due),due<today?c.past:due===today?c.today:''].filter(Boolean).join(' · ');
    const choice=elapsed?expiredText(elapsed,timingCopy)+' · '+calendar(requested):
      [t.requested,calendar(requested),expired?t.expired:''].filter(Boolean).join(' · ');
    const impact=timing && data.requestImpact===true && requested>=today &&
      Date.parse(requested)<=Date.parse(today)+30*86400000;
    const passed=suggestions && suggested<today;
    const label=elapsed?(role==='technician'?timingCopy.recoverTech:role==='farmer'?timingCopy.recoverFarmer:timingCopy.recoverAdmin):
      role==='technician'?t.review:role==='farmer'?(passed?t.another:t.manage):t.view;
    return {id,ref:role==='farmer'?crop+' · '+ref:ref,visitDate:deadline,
      suggestion:previousDecline?(previousDecline.date===requested?t.sameDay:t.previous)+' · '+date(previousDecline.date,'date'):
        suggestions?[t.suggested,date(suggested,'date'),passed?t.passed:suggested===today?t.today:''].filter(Boolean).join(' · '):undefined,
      ...(compare?{timing:suggestionTiming(suggested,due,timingCopy)}:timing?{timing:reviewText(timing,timingCopy)}:{}),
      preference:state==='accepted'?undefined:impact?choice+' · '+suggestionTiming(requested,due,timingCopy):choice,
      changed:c.refreshed+' · '+date(updated,'both'),
      reasons:[{source:'case-visit',title:pending || suggestions?label:t[state],urgent:due<today || expired || passed || !!timing?.reason}]};
  });
  const hint=filter==='urgent'?t.urgentHint:filter==='replacements'?t.replacementsHint:suggestions?(filter==='passed'?t.passedHint:t[role]):filter==='pending'?t[role]:filter==='expired'?t.expiredHint:t.decisionsHint;
  return {rows,counts,pages:Math.max(1,Math.ceil(counts[filter]/15)),brief:false,partial:false,
    hint,updated:c.refreshed+' · '+date(asOf,'both')};
}

export const declinedPath='/fieldlens/declined-dates';
export const declinedFilters=['declined','late','soon'];

const declinedLabels={
  title:['Declined dates','Mga tinanggihang petsa','Mga gibalibaran nga petsa'],
  declined:['All declines','Lahat ng tinanggihan','Tanang gibalibaran'],
  late:['Overdue','Lampas sa takda','Lapas sa takda'],
  soon:['Next 7 days','Susunod na 7 araw','Sunod nga 7 ka adlaw'],
  declinedDate:['Declined','Tinanggihan','Gibalibaran'],
  replied:['Reply','Tugon','Tubag'],
  farmer:['Your deadline still applies. Open the visit to compare other dates or leave the plan unchanged.',
    'Umiiral pa rin ang takda. Buksan ang pagbisita para ihambing ang ibang petsa o panatilihin ang plano.',
    'Magpabilin ang takda. Ablihi ang pagbisita aron itandi ang laing mga petsa o ipadayon ang plano.'],
  technician:['Check the deadline and the farmer’s reply before updating the follow-up plan.',
    'Suriin ang takda at tugon ng magsasaka bago baguhin ang plano.',
    'Susiha ang takda ug tubag sa mag-uuma sa dili pa usbon ang plano.'],
  administrator:['View only. A declined suggestion leaves the official deadline unchanged.',
    'Para sa pagtingin lang. Hindi nagbabago ang takda kapag tinanggihan ang mungkahi.',
    'Alang lang sa pagtan-aw. Dili mausab ang takda kon balibaran ang sugyot.'],
  timing:['Ordered by deadline. Next 7 days includes today.',
    'Nakaayos ayon sa takda. Kasama ang araw na ito sa susunod na 7 araw.',
    'Gihan-ay sumala sa takda. Apil ang karon sa sunod nga 7 ka adlaw.'],
  manage:['Review other dates','Suriin ang ibang petsa','Susiha ang laing mga petsa'],
  review:['Review follow-up','Suriin ang susunod na hakbang','Susiha ang sunod nga lakang'],
  view:['View reply','Tingnan ang tugon','Tan-awa ang tubag'],
  empty:['No declined dates in this view.','Walang tinanggihang petsa rito.','Walay gibalibaran nga petsa dinhi.'],
  error:['Could not load declined dates. Retry or return to After visits.',
    'Hindi makuha ang mga tinanggihang petsa. Subukang muli o bumalik sa Pagkatapos ng pagbisita.',
    'Dili makuha ang mga gibalibaran nga petsa. Sulayi pag-usab o balik sa Human sa pagbisita.'],
};

export function declinedCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries({due:labels.due,requested:labels.requested,...declinedLabels})
    .map(([k,v])=>[k,v[i]]));
}

export function declinedData(data,role,filter,page){
  if(!validList(data,role,filter,page,declinedFilters))return null;
  const {asOf,today,counts:{declined,late,soon},items}=data;
  if(late+soon>declined)return null;
  const rows=[];
  for(const row of items){
    if(!validReport(row,role))return null;
    const {id,ref,crop,due,requested,suggested,declinedAt}=row;
    const days=(Date.parse(due)-Date.parse(today))/86400000;
    const index=(page-1)*15+rows.length;
    const group=filter!=='declined'?filter:index<late?'late':index<late+soon?'soon':'later';
    if(!day(suggested) || new Set([suggested,requested,due]).size!==3 || !time(declinedAt) ||
        Date.parse(declinedAt)>Date.parse(asOf) || (rows.length && rows[rows.length-1].due>due) ||
        group!==(days<0?'late':days<7?'soon':'later'))return null;
    rows.push({id,ref,due,requested,suggested,declinedAt,...(role==='farmer'?{crop}:{})});
  }
  return {asOf,today,role,filter,page,counts:{declined,late,soon},items:rows};
}

export function declinedModel(data,filter,page,c,date,role){
  const result=declinedData(data,role,filter,page);
  if(!result)throw new Error('Invalid declined dates.');
  const {today,asOf,counts}=result,t=declinedCopy(c.timeLanguage);
  const title=role==='farmer'?t.manage:role==='technician'?t.review:t.view;
  const rows=result.items.map(({id,ref,crop,due,requested,suggested,declinedAt})=>({
    id,ref:role==='farmer'?crop+' · '+ref:ref,
    visitDate:[t.due,date(due,'date'),due<today?c.past:due===today?c.today:''].filter(Boolean).join(' · '),
    suggestion:t.declinedDate+' · '+date(suggested,'date'),
    preference:t.requested+' · '+date(requested,'date'),changed:t.replied+' · '+date(declinedAt,'both'),
    reasons:[{source:'case-visit',title,urgent:due<today}],
  }));
  return {rows,counts,pages:Math.max(1,Math.ceil(counts[filter]/15)),brief:false,partial:false,
    hint:t[role]+' '+t.timing,updated:c.refreshed+' · '+date(asOf,'both')};
}
