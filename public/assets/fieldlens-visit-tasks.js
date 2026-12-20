// Home only links to the completed visit. The visit form rechecks permissions
// and current revisions before offering any action.
export const visitTasksPath='/fieldlens/visit-tasks';
export const taskFilters=['all','technician','farmer'];

const labels={
  title:['After visits','Pagkatapos ng pagbisita','Human sa pagbisita'],
  all:['All open','Lahat ng bukas','Tanang bukas'],
  farmer:['With farmer','Sa magsasaka','Sa mag-uuma'],
  technician:['With technician','Sa teknisyan','Sa teknisyan'],
  mine:['Your turn','Ikaw naman','Imong turno'],
  hint:['Open the visit to review the latest update. Dates use Philippine time.',
    'Buksan ang pagbisita para makita ang pinakabagong balita. Oras ng Pilipinas ang gamit.',
    'Ablihi ang pagbisita aron makita ang bag-ong balita. Oras sa Pilipinas ang gigamit.'],
  staffHint:['View only. Choose a visit to review progress. Dates use Philippine time.',
    'Para sa pagtingin lang. Pumili ng pagbisita para suriin ang progreso. Oras ng Pilipinas ang gamit.',
    'Alang lang sa pagtan-aw. Pilia ang pagbisita aron masusi ang kahimtang. Oras sa Pilipinas ang gigamit.'],
  empty:['No open requests here.','Walang bukas na kahilingan dito.','Walay bukas nga hangyo dinhi.'],
  error:['Could not load visit tasks. Retry or go back to your list.',
    'Hindi makuha ang mga gawain sa pagbisita. Subukang muli o bumalik sa listahan.',
    'Dili makuha ang mga buluhaton sa pagbisita. Sulayi pag-usab o balik sa lista.'],
  overdue:['Overdue plans','Mga planong lampas na sa takda','Mga plano nga lapas na sa takda'],
  visit:['Visit','Pagbisita','Pagbisita'],
  due:['Due','Takda','Takda'],
  pending:['Awaiting technician review','Hinihintay ang pagsusuri ng teknisyan','Naghulat sa pagsusi sa teknisyan'],
  open:['Waiting for a plan','Naghihintay ng plano','Naghulat sa plano'],
  reopened:['More help requested','Humiling ng dagdag na tulong','Nangayo og dugang tabang'],
  planned:['Technician follow-up','Follow-up ng teknisyan','Follow-up sa teknisyan'],
  reported:['Awaiting farmer confirmation','Hinihintay ang kumpirmasyon ng magsasaka','Naghulat sa kumpirmasyon sa mag-uuma'],
  review:['Review the request','Suriin ang kahilingan','Susiha ang hangyo'],
  plan:['Share a plan','Magbahagi ng plano','Ipaambit ang plano'],
  revise:['More help requested · Share a new plan','Kailangan pa ng tulong · Magbahagi ng bagong plano','Kinahanglan pa og tabang · Ipaambit ang bag-ong plano'],
  work:['Follow up on the plan','Isagawa ang plano','Buhata ang plano'],
  confirm:['Did the follow-up resolve your concern?','Nalutas ba ng follow-up ang alalahanin mo?','Nasulbad ba sa follow-up ang imong kabalaka?'],
};

export function visitTaskCopy(lang,role) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  const copy=Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]]));
  if(role==='technician' || role==='farmer')copy[role]=copy.mine;
  return copy;
}

function validDay(day){
  if(typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day))return false;
  const stamp=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(stamp) && new Date(stamp).toISOString().slice(0,10)===day;
}

const actions={pending:'review',open:'plan',reopened:'revise',planned:'work',reported:'reported'};
export function visitTaskModel(data,filter,page,c,date,role) {
  const {counts,items,asOf,today}=data;
  const stamp=Date.parse(asOf);
  if(!['administrator','technician','farmer'].includes(role) || data.role!==role ||
      !taskFilters.includes(filter) || data.filter!==filter || !Number.isSafeInteger(page) || page<1 ||
      data.page!==page || !validDay(today) || !Number.isFinite(stamp) ||
      new Date(stamp+8*3600000).toISOString().slice(0,10)!==today ||
      ![...taskFilters,'overdue'].every(k=>Number.isSafeInteger(counts?.[k]) && counts[k]>=0) ||
      counts.technician+counts.farmer!==counts.all || counts.overdue>counts.technician ||
      !Array.isArray(items) || items.length!==Math.max(0,Math.min(15,counts[filter]-(page-1)*15)) ||
      new Set(items.map(x=>x.id)).size!==items.length)
    throw new Error('Incomplete visit tasks.');
  const t=visitTaskCopy(c.timeLanguage,role);
  const rows=items.map(({id,ref,crop,stage,day,due})=>{
    const owner=stage==='reported'?'farmer':'technician';
    if(typeof id!=='string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id) ||
        typeof ref!=='string' || !ref.trim() || !Object.hasOwn(actions,stage) ||
        !validDay(day) || day>today || (stage==='planned'?!validDay(due):due!==null) ||
        (role==='farmer' && (typeof crop!=='string' || !crop.trim() || /^(rice|palay|humay)$/i.test(crop.trim()))) ||
        (filter!=='all' && filter!==owner))throw new Error('Invalid visit task.');
    const key=role==='technician'?actions[stage]:role==='farmer' && owner==='farmer'?'confirm':stage;
    const late=!!due && due<today;
    const when=due?[late?c.past:due===today?c.today:t.due,date(due,'date')]:[];
    const title=[t[key],...when].join(' · ');
    return {id,ref:role==='farmer'?crop+' · '+ref:ref,visitDate:t.visit+' · '+date(day,'date'),
      reasons:[{title,source:'case-visit',urgent:late || stage==='reopened' || (owner==='farmer' && role==='farmer')}]};
  });
  const hint=role==='administrator'?t.staffHint:t.hint;
  return {rows,counts,pages:Math.max(1,Math.ceil(counts[filter]/15)),brief:false,partial:false,
    hint,updated:c.refreshed+' · '+date(asOf,'both')};
}
