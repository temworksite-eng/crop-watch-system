// The server owns order and permissions. Only these known sections are linkable.
const targets={
  help:'recovery',worse:'recovery',review:'recovery',updateDue:'recovery',
  visit:'visit',confirm:'visit',reschedule:'visit',check:'investigation',record:'investigation',
  reply:'actions',answerDue:'actions',
};
const labels={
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
export function priorityCopy(lang){
  const index=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(labels).map(([key,values])=>[key,values[index]]));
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

// Avoid showing an empty list when a proxy, older server or incomplete read
// returned something other than a complete snapshot.
export function priorityModel(snapshot,filter,page,c,date){
  if(snapshot?.disabled===true)return null;
  const {counts,items,today,asOf,brief,partial}=snapshot;
  if(!Array.isArray(items)||!['action','waiting'].every(key=>Number.isSafeInteger(counts?.[key])&&counts[key]>=0)||
    !/^\d{4}-\d\d-\d\d$/.test(today)||!Number.isFinite(Date.parse(asOf))||snapshot.page!==page||
    items.length!==Math.max(0,Math.min(15,counts[filter]-(page-1)*15)))throw new Error('Incomplete priorities.');
  const pages=Math.max(1,Math.ceil(counts[filter]/15));
  const rows=items.map(item=>{
    if(!item.id||!item.ref||!item.reasons?.length)throw new Error('Incomplete priority.');
    return {id:item.id,ref:item.ref,reasons:item.reasons.map(r=>priorityReason(r,today,c,date))};
  });
  return {rows,pages,counts,partial,brief,updated:c.refreshed+' · '+date(asOf,'both')};
}

export function priorityDelay(asOf){
  const now=Date.parse(asOf);
  // Use the server clock and Manila's UTC+8 calendar, independent of device time.
  return 86400000-(now+8*3600000)%86400000+1000;
}
