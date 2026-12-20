// Home is a live, read-only index. All decisions stay on the visit form.
export const dateInboxPath='/fieldlens/date-inbox';
export const inboxFilters=['pending','expired','decisions'];

const labels={
  title:['Date requests','Mga kahilingan sa petsa','Mga hangyo sa petsa'],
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

export function dateInboxCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]]));
}

function day(value){
  if(typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value))return false;
  const n=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===value;
}
const time=v=>typeof v==='string' && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v));

// Validate and project before exposing a row via either API or displaying it.
export function dateInboxData(data,role,filter,page){
  const {asOf,today,counts,items}=data || {};
  if(!['technician','administrator','farmer'].includes(role) || data?.role!==role ||
      !inboxFilters.includes(filter) || data.filter!==filter || data.page!==page ||
      !Number.isSafeInteger(page) || page<1 || page>1000000 || !day(today) || !time(asOf) ||
      new Date(Date.parse(asOf)+8*3600000).toISOString().slice(0,10)!==today ||
      !inboxFilters.every(k=>Number.isSafeInteger(counts?.[k]) && counts[k]>=0) ||
      counts.expired>counts.pending || !Array.isArray(items) ||
      items.length!==Math.max(0,Math.min(15,counts[filter]-(page-1)*15)) ||
      new Set(items.map(x=>x?.id)).size!==items.length)return null;
  const rows=[];
  for(const row of items){
    const {id,ref,crop,due,requested,state,updated}=row || {};
    if(typeof id!=='string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) ||
        typeof ref!=='string' || !ref.trim() || !day(due) || !day(requested) || !time(updated) ||
        (filter==='decisions'?!['kept','accepted'].includes(state):state!=='pending') ||
        (state==='accepted')!==(requested===due) || (filter==='expired' && requested>=today) ||
        (role==='farmer' && (typeof crop!=='string' || !crop.trim() || /^(rice|palay|humay)$/i.test(crop.trim()))))
      return null;
    rows.push({id,ref,due,requested,state,updated,...(role==='farmer'?{crop}:{})});
  }
  const {pending,expired,decisions}=counts;
  return {asOf,today,role,filter,page,counts:{pending,expired,decisions},items:rows};
}

export function dateInboxModel(data,filter,page,c,date,role){
  const result=dateInboxData(data,role,filter,page);
  if(!result)throw new Error('Invalid date requests.');
  const {today,asOf,counts}=result,t=dateInboxCopy(c.timeLanguage);
  const rows=result.items.map(({id,ref,crop,due,requested,state,updated})=>{
    const pending=state==='pending',expired=pending && requested<today;
    const deadline=[t.due,date(due,'date'),due<today?c.past:due===today?c.today:''].filter(Boolean).join(' · ');
    const choice=[t.requested,date(requested,'date'),expired?t.expired:''].filter(Boolean).join(' · ');
    const label=role==='technician'?t.review:role==='farmer'?t.manage:t.view;
    return {id,ref:role==='farmer'?crop+' · '+ref:ref,visitDate:deadline,
      preference:state==='accepted'?undefined:choice,changed:c.refreshed+' · '+date(updated,'both'),
      reasons:[{source:'case-visit',title:pending?label:t[state],urgent:due<today || expired}]};
  });
  const hint=filter==='pending'?t[role]:filter==='expired'?t.expiredHint:t.decisionsHint;
  return {rows,counts,pages:Math.max(1,Math.ceil(counts[filter]/15)),brief:false,partial:false,
    hint,updated:c.refreshed+' · '+date(asOf,'both')};
}
