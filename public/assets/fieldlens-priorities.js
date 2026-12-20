import { visitTimeLabel } from './fieldlens-visit-time.js';
import { checkinLabel } from './fieldlens-visit-checkin.js';
export { reviewPath, reviewFilters, replacementFilters, replacementPath, declinedFilters, declinedPath, declinedCopy, declinedModel, suggestionFilters, suggestionPath, inboxFilters, dateInboxModel, dateInboxCopy, dateInboxPath } from './fieldlens-date-inbox.js';
export { taskFilters, visitTaskModel, visitTaskCopy, visitTasksPath } from './fieldlens-visit-tasks.js';

// The server owns order and permissions. Only these known sections are linkable.
const targets={
  help:'recovery',worse:'recovery',review:'recovery',updateDue:'recovery',
  visit:'visit',confirm:'visit',reschedule:'visit',check:'investigation',record:'investigation',
  reply:'actions',answerDue:'actions',
};
const labels={
  allWork:['All tasks','Lahat ng gawain','Tanang buluhaton'],
  deadlineOnly:['Visit follow-ups','Mga follow-up sa pagbisita','Mga follow-up sa pagbisita'],
  deadlineHint:['These are deadlines for the technician’s next step after a visit. Open After visits for requests without a deadline.',
    'Ito ang takda ng susunod na hakbang ng teknisyan. Sa Pagkatapos ng pagbisita makikita ang mga kahilingang walang takda.',
    'Kini ang takda sa sunod nga lakang sa teknisyan. Tan-awa sa Human sa pagbisita ang mga hangyo nga walay takda.'],
  deadlineMissing:['Follow-up deadlines are unavailable. Other scheduled tasks are shown. Refresh to retry.',
    'Hindi makita ang takda ng mga follow-up. Iba pang gawain ang nakikita. I-refresh para subukang muli.',
    'Dili makita ang takda sa mga follow-up. Gipakita ang ubang buluhaton. I-refresh aron sulayan pag-usab.'],
  deadlineEmpty:['No visit follow-ups due for this selection.','Walang nakatakdang follow-up sa pagbisita rito.','Walay gitakdang follow-up sa pagbisita dinhi.'],
  deadlineError:['Could not load follow-up deadlines. Retry or choose All tasks.',
    'Hindi makuha ang mga takda. Subukang muli o piliin ang Lahat ng gawain.',
    'Dili makuha ang mga takda. Sulayi pag-usab o pilia ang Tanang buluhaton.'],
  visitDeadline:['Complete the visit follow-up','Isagawa ang follow-up sa pagbisita','Buhata ang follow-up sa pagbisita'],
  monitorDeadline:['Technician follow-up due','Takda ng follow-up ng teknisyan','Takda sa follow-up sa teknisyan'],
  week:['Weekly planner','Lingguhang plano','Senemanang plano'],
  back:['Back to list','Bumalik sa listahan','Balik sa lista'],
  weekHint:['Reports per day in Philippine time. Choose a day to see its tasks.',
    'Mga ulat bawat araw sa oras ng Pilipinas. Pumili ng araw para makita ang mga gawain.',
    'Mga taho matag adlaw sa oras sa Pilipinas. Pagpili og adlaw aron makita ang mga buluhaton.'],
  weekEmpty:['No dated tasks for this selection.','Walang nakatakdang gawain dito.','Walay gitakdang buluhaton dinhi.'],
  weekError:['Could not load the planner. Retry or go back to your list.',
    'Hindi maipakita ang plano. Subukang muli o bumalik sa listahan.',
    'Dili mapakita ang plano. Sulayi pag-usab o balik sa lista.'],
  weekdays:['Sun Mon Tue Wed Thu Fri Sat','Lin Lun Mar Miy Huw Biy Sab','Dom Lun Mar Miy Huw Biy Sab'],
  title:['FieldLens · Today’s priorities','FieldLens · Mga priyoridad ngayon','FieldLens · Mga prayoridad karon'],
  action:['Your work','Gawain mo','Imong buluhaton'],
  waiting:['Waiting for farmer','Hinihintay ang magsasaka','Naghulat sa mag-uuma'],
  brief:['Open case brief','Buksan ang buod ng kaso','Ablihi ang sumaryo sa kaso'],
  open:['Open report','Buksan ang ulat','Ablihi ang taho'],
  help:['Farmer needs help','Kailangan ng tulong ng magsasaka','Nanginahanglan og tabang ang mag-uuma'],
  worse:['Farmer reports worsening conditions','Lumalala ayon sa magsasaka','Misamot sumala sa mag-uuma'],
  review:['Review recovery update','Suriin ang ulat sa paggaling','Susiha ang taho sa pagkaayo'],
  visit:['Confirmed visit','Kumpirmadong pagbisita','Gikumpirmang pagbisita'],
  record:['Record field check after visit','Itala ang pagsusuri pagkatapos ng pagbisita','Irekord ang pagsusi human sa pagbisita'],
  check:['Field follow-up','Balikan ang pagsusuri','Sunda ang pagsusi'],
  reply:['Farmer replied','Tumugon ang magsasaka','Mitubag ang mag-uuma'],
  reschedule:['Farmer requests a new date','Humiling ng bagong petsa ang magsasaka','Nangayo og laing petsa ang mag-uuma'],
  confirm:['Visit confirmation','Pagkumpirma ng pagbisita','Pagkumpirma sa pagbisita'],
  answerDue:['Reply to question','Sagot sa tanong','Tubag sa pangutana'],
  updateDue:['Recovery update','Ulat sa paggaling','Taho sa pagkaayo'],
  past:['Past due','Lampas sa takda','Lapas na sa takdang petsa'],
  today:['Today','Ngayon','Karon'],
  soon:['Upcoming','Paparating','Umaabot'],
  refreshed:['Updated','Na-update','Gi-update'],
  refresh:['Refresh priorities','I-refresh ang mga priyoridad','I-refresh ang mga prayoridad'],
  loading:['Checking assignments…','Sinusuri ang mga gawain…','Gisusi ang mga buluhaton…'],
  error:['Could not check priorities. Your other lists are still available.','Hindi masuri ang mga priyoridad. Magagamit pa rin ang ibang listahan.','Dili masusi ang mga prayoridad. Magamit gihapon ang ubang listahan.'],
  offline:['Reconnect to check priorities.','Kumonekta muli para makita ang mga priyoridad.','Konektar pag-usab aron masusi ang mga prayoridad.'],
  partial:['Some features are off. Only enabled tasks are shown.','May mga tampok na naka-off. Mga nakabukas lang ang ipinapakita.','May mga bahin nga gipalong. Ang gipagana lang ang gipakita.'],
  empty:['No matching work in this list.','Walang tugmang gawain sa listahang ito.','Walay katugbang nga buluhaton niini nga lista.'],
  more:['Show all on this page','Ipakita ang lahat sa pahinang ito','Ipakita ang tanan niini nga panid'],
  less:['Show fewer','Ipakita ang mas kaunti','Ipakita ang mas gamay'],
  previous:['Previous','Nakaraan','Miagi'],
  next:['Next','Susunod','Sunod'],
};
const farmerLabels={
  title:['FieldLens · Farmer action center','FieldLens · Mga gawain ng magsasaka','FieldLens · Mga buluhaton sa mag-uuma'],
  action:['To do','Gagawin','Buhaton'],
  waiting:['Scheduled & sent','Naka-iskedyul at naipadala','Gikatakda ug gipadala'],
  hint:['One card per report. Check My Reports for other updates.','Isang card bawat ulat. Tingnan ang Aking mga Ulat para sa iba pang balita.','Usa ka kard matag taho. Tan-awa ang Akong mga Taho para sa uban pang balita.'],
  question:['Reply to the office','Sumagot sa tanggapan','Tubag sa opisina'],
  proposal:['Review the proposed visit','Suriin ang mungkahing pagbisita','Susiha ang gisugyot nga pagbisita'],
  missed:['Request a new visit date','Humiling ng bagong petsa ng pagbisita','Pangayo og bag-ong petsa sa pagbisita'],
  newDate:['Waiting for a new visit date','Naghihintay ng bagong petsa ng pagbisita','Naghulat sa bag-ong petsa sa pagbisita'],
  confirmed:labels.visit,
  submitted:['Update sent for review','Naipadala na ang ulat para suriin','Napadala na ang taho aron susihon'],
  compare:['Compare the same plants again','Ihambing muli ang mga dating halaman','Itandi pag-usab ang mao rang mga tanom'],
  spread:['Check nearby plants for changes','Suriin ang mga pagbabago sa mga katabing halaman','Susiha ang mga kausaban sa duol nga mga tanom'],
  photo:['Take a photo from the same angle','Kunan muli ng larawan mula sa parehong anggulo','Pagkuha og hulagway gikan sa mao rang anggulo'],
  count:['Count affected plants in the same sample','Bilangin ang mga apektadong halaman sa parehong sampol','Ihapa ang apektadong mga tanom sa mao rang sampol'],
  refresh:['Refresh list','I-refresh ang listahan','I-refresh ang lista'],
  loading:['Checking your reports…','Sinusuri ang mga ulat mo…','Gisusi ang imong mga taho…'],
  error:['Could not check your reports. Try again or open My Reports.','Hindi masuri ang mga ulat mo. Subukan muli o buksan ang Aking mga Ulat.','Dili masusi ang imong mga taho. Sulayi pag-usab o ablihi ang Akong mga Taho.'],
  offline:['Reconnect to check your reports.','Kumonekta muli para masuri ang mga ulat mo.','Konektar pag-usab aron masusi ang imong mga taho.'],
  empty:['No reports in this list.','Walang ulat sa listahang ito.','Walay taho niini nga lista.'],
};
export const farmerActionsPath='/fieldlens/farmer-actions';
const farmerTargets={
  question:'actions',proposal:'visit',confirmed:'visit',missed:'visit',newDate:'visit',
  compare:'recovery',spread:'recovery',photo:'recovery',count:'recovery',submitted:'recovery',
};

const officeLabels={
  title:['FieldLens · Admin follow-up desk','FieldLens · Pagsubaybay ng tanggapan','FieldLens · Pagsubay sa opisina'],
  action:['Needs attention','Kailangang asikasuhin','Kinahanglang tagdon'],
  waiting:['Next 7 days','Susunod na 7 araw','Sunod nga 7 ka adlaw'],
  hint:['One card per report. Upcoming tasks stay here if the report also needs attention.',
    'Isang card bawat ulat. Kasama rito ang mga susunod na gawain kung may dapat asikasuhin ngayon.',
    'Usa ka kard matag taho. Magpabilin dinhi ang umaabot nga mga buluhaton kon may angay tagdon karon.'],
  upcoming:['Tomorrow through the next seven days. Check Needs attention for reports with earlier work.',
    'Mula bukas hanggang sa ikapitong araw. Tingnan din ang mga ulat na kailangang asikasuhin ngayon.',
    'Sugod ugma hangtod sa ikapitong adlaw. Tan-awa usab ang mga taho nga kinahanglang tagdon karon.'],
  intake:['Start report review','Simulan ang pagsusuri ng ulat','Sugdi ang pagsusi sa taho'],
  assign:['Review technician assignment','Suriin ang pagtatalaga ng teknisyan','Susiha ang pagtudlo sa teknisyan'],
  transfer:['Assigned technician unavailable','Hindi magagamit ang nakatalagang teknisyan','Dili magamit ang gitudlong teknisyan'],
  proposal:['Visit awaiting confirmation','Pagbisitang naghihintay ng kumpirmasyon','Pagbisita nga naghulat sa kumpirmasyon'],
  record:['Visit without a field check','Pagbisitang walang naitalang pagsusuri','Pagbisita nga walay narekord nga pagsusi'],
  updateDue:['Farmer update due','Takdang ulat ng magsasaka','Takdang taho sa mag-uuma'],
  review:['Recovery update for review','Ulat sa paggaling na susuriin','Taho sa pagkaayo nga susihon'],
  refresh:farmerLabels.refresh,
  loading:['Checking office follow-ups…','Sinusuri ang mga dapat balikan…','Gisusi ang mga angay balikan…'],
  error:['Could not check follow-ups. Try again or open Review Reports.','Hindi masuri ang mga dapat balikan. Subukang muli o buksan ang mga ulat.','Dili masusi ang mga angay balikan. Sulayi pag-usab o ablihi ang mga taho.'],
  offline:['Reconnect to check follow-ups.','Kumonekta muli para masuri ang mga dapat balikan.','Konektar pag-usab aron masusi ang mga angay balikan.'],
  empty:farmerLabels.empty,
};
const officeTargets={
  intake:'actions',assign:'actions',transfer:'actions',proposal:'visit',visit:'visit',reschedule:'visit',
  record:'investigation',check:'investigation',help:'recovery',worse:'recovery',review:'recovery',updateDue:'recovery',
};

export function priorityPath(role){
  if(role==='administrator')return '/fieldlens/admin-desk';
  if(role==='farmer')return farmerActionsPath;
  if(role==='technician')return '/fieldlens/priorities';
  throw new Error('Unknown list.');
}

export function priorityCopy(lang,role='technician'){
  const index=Math.max(0,['en','fil','ceb'].indexOf(lang));
  const overrides=role==='administrator'?officeLabels:role==='farmer'?farmerLabels:null;
  const result=Object.fromEntries(Object.entries({...labels,...overrides}).map(([key,values])=>[key,values[index]]));
  result.timeLanguage=lang;
  return result;
}

export function priorityReason(reason,today,c,date){
  const {code,count}=reason;
  if(!Object.hasOwn(targets,code))throw new Error('Unknown priority.');
  const waiting=['confirm','answerDue','updateDue'].includes(code);
  const urgent=['help','worse'].includes(code);
  const late=reason.date && reason.date<today;
  const when=reason.date?[late?c.past:reason.date===today?c.today:c.soon,date(reason.date,'date')]:[];
  const title=[...(waiting?[c.waiting]:[]),c[code]+(count>1?' × '+count:''),...when].join(' · ');
  return {title,source:'case-'+targets[code],urgent:urgent || (late && !waiting)};
}

function farmerReason({code,date:day},today,c,date){
  const undated=['question','newDate','submitted'].includes(code);
  if(!Object.hasOwn(farmerTargets,code) || (undated ? day!==null : !/^\d{4}-\d\d-\d\d$/.test(day)))
    throw new Error('Unknown farmer action.');
  const late=!!day && day<today;
  const when=day?[late?c.past:day===today?c.today:c.soon,date(day,'date')]:[];
  return {title:[c[code],...when].join(' · '),source:'case-'+farmerTargets[code],urgent:late || code==='question'};
}

function officeReason({code,date:day,count},today,c,date){
  const dated=['visit','proposal','record','check','updateDue'].includes(code);
  if(!Object.hasOwn(officeTargets,code) || !Number.isSafeInteger(count) || count<1 ||
      (dated ? !/^\d{4}-\d\d-\d\d$/.test(day) : day!==null))throw new Error('Unknown office task.');
  const late=dated && day<today;
  const when=dated?[late?c.past:day===today?c.today:c.soon,date(day,'date')]:[];
  const title=[c[code]+(count>1?' × '+count:''),...when].join(' · ');
  return {title,source:'case-'+officeTargets[code],urgent:late || ['help','worse','transfer'].includes(code)};
}

// Avoid showing an empty list when a proxy, older server or incomplete read
// returned something other than a complete snapshot.
export function priorityModel(snapshot,filter,page,c,date,role='technician'){
  if(snapshot?.disabled===true)return null;
  const {counts,items,today,asOf,brief,partial}=snapshot;
  if(!Array.isArray(items)||!['action','waiting'].every(key=>Number.isSafeInteger(counts?.[key])&&counts[key]>=0)||
    !/^\d{4}-\d\d-\d\d$/.test(today)||!Number.isFinite(Date.parse(asOf))||snapshot.page!==page||
    items.length!==Math.max(0,Math.min(15,counts[filter]-(page-1)*15)))throw new Error('Incomplete priorities.');
  const pages=Math.max(1,Math.ceil(counts[filter]/15));
  const hint=role==='administrator' && filter==='waiting'?c.upcoming:c.hint;
  const rows=priorityRows(items,today,c,date,role);
  return {rows,pages,counts,partial,hint,brief:role==='technician' && brief,updated:c.refreshed+' · '+date(asOf,'both')};
}

function priorityRows(items,today,c,date,role,deadlines=false){
  const farmer=role==='farmer';
  const reason=role==='administrator'?officeReason:farmer?farmerReason:priorityReason;
  return items.map(item=>{
    if(!item.id||!item.ref||!item.reasons?.length)throw new Error('Incomplete priority.');
    const ref=farmer && item.crop?item.crop+' · '+item.ref:item.ref;
    const time=visitTimeLabel(item.visitTime,c.timeLanguage);
    return {id:item.id,ref,reasons:item.reasons.map(r=>{
      if(deadlines && r.code==='visitDeadline'){
        const when=r.date<today?c.past:r.date===today?c.today:c.soon;
        const title=role==='technician'?c.visitDeadline:c.monitorDeadline;
        return {title:[title,when,date(r.date,'date')].join(' · '),source:'case-visit',urgent:r.date<today};
      }
      const link=reason(r,today,c,date);
      if (['visit','confirmed'].includes(r.code)) {
        const status=r.date===today?checkinLabel(item.visitCheckin,c.timeLanguage):'';
        link.title=[link.title,time,status].filter(Boolean).join(' · ');
      }
      return link;
    })};
  });
}

export const weekPath='/fieldlens/week';
export const deadlinePath='/fieldlens/visit-deadlines';

// Null selects the original planner. Never substitute unfiltered tasks for
// a failed follow-up-only read, even during a feature rollback.
export async function readWeek(read,day,page,only,signal){
  const query='?day='+day+'&page='+page;
  if(only==null)return read(weekPath+query);
  try{
    return await read(deadlinePath+query+'&filter='+(only?'deadlines':'all'));
  }catch(error){
    if(signal.aborted || error.status===401)throw error;
    if(only)throw new Error('Visit deadlines unavailable.');
    if(![403,404].includes(error.status) && !(error.status>=500))throw error;
    return {...await read(weekPath+query),deadlineFallback:true};
  }
}
const scheduled={
  farmer:['confirmed','proposal','missed','count','spread','compare','photo'],
  technician:['confirm','visit','updateDue','check'],
  administrator:['proposal','visit','updateDue','check'],
};

// The first cell is the overdue group. Build labels from calendar days, never
// the device clock, and reject old, misrouted or truncated snapshots.
/** @param {boolean|null} [only] Null keeps the original Phase 30 response contract. */
export function weekModel(data,day,page,c,date,role,only=null){
  const fallback=data.deadlineFallback===true;
  const enhanced=only!==null && !fallback;
  if((fallback && only!==false) || (enhanced && (data.role!==role || data.onlyDeadlines!==only)))
    throw new Error('Wrong planner scope.');
  const {today,asOf,days,items,partial}=data;
  const start=Date.parse(today+'T00:00:00Z');
  if(!Object.hasOwn(scheduled,role) || !Number.isInteger(day) || day< -1 || day>6 ||
      data.offset!==day || data.page!==page || !Array.isArray(days) || days.length!==8 ||
      !Number.isFinite(start) || !Number.isFinite(Date.parse(asOf)) ||
      new Date(Date.parse(asOf)+8*3600000).toISOString().slice(0,10)!==today)
    throw new Error('Invalid weekly planner.');
  const cells=days.map(({date:iso,count},i)=>{
    const offset=i-1;
    const d=new Date(start+offset*86400000);
    if(iso!==(i===0?null:d.toISOString().slice(0,10)) || !Number.isSafeInteger(count) || count<0)
      throw new Error('Incomplete week.');
    const label=offset<0?c.past:offset===0?c.today:c.weekdays.split(' ')[d.getUTCDay()]+' '+d.getUTCDate();
    return {offset,label:label+' ('+count+')',count};
  });
  const selected=days[day+1], total=selected.count;
  if(!Array.isArray(items) || items.length!==Math.max(0,Math.min(15,total-(page-1)*15)) ||
      new Set(items.map(item=>item.id)).size!==items.length)throw new Error('Incomplete planner page.');
  for(const item of items)for(const r of item.reasons){
    const deadline=r.code==='visitDeadline';
    if((deadline ? !enhanced || r.count!==1 : only || !scheduled[role].includes(r.code)) ||
        !Number.isSafeInteger(r.count) || r.count<1 ||
        !/^\d{4}-\d\d-\d\d$/.test(r.date) || (day<0?r.date>=today:r.date!==selected.date))
      throw new Error('Unexpected planner item.');
  }
  return {cells,deadlineFallback:fallback,heading:day<0?c.past:date(selected.date,'date'),
    rows:priorityRows(items,today,c,date,role,enhanced),
    pages:Math.max(1,Math.ceil(total/15)),partial,brief:false,updated:c.refreshed+' · '+date(asOf,'both')};
}

export function priorityDelay(asOf){
  const now=Date.parse(asOf);
  // Use the server clock and Manila's UTC+8 calendar, independent of device time.
  return 86400000-(now+8*3600000)%86400000+1000;
}
