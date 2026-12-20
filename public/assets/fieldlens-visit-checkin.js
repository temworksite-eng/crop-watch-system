// A visit-day signal is separate from attendance, scheduling and completion.
const copy={
  title:['Visit check-in','Balita sa pagbisita','Balita sa pagbisita'],
  help:['Optional update for today. No GPS. This won’t change or complete the visit.',
    'Opsyonal na balita para ngayon. Walang GPS. Hindi nito babaguhin o tatapusin ang pagbisita.',
    'Opsyonal nga balita karon. Walay GPS. Dili niini usbon o tapuson ang pagbisita.'],
  farmer:['Farmer','Magsasaka','Mag-uuma'],
  technician:['Technician','Tekniko','Teknisyan'],
  ready:['Ready','Handa na','Andam na'],
  on_way:['On the way','Papunta na','Padulong na'],
  arrived:['Arrived','Dumating na','Niabot na'],
  delayed:['Running late','Mahuhuli','Malangan'],
  unavailable:['Can’t meet today','Hindi puwede ngayon','Dili mahimo karon'],
  empty:['No update','Wala pang balita','Wala pay balita'],
  choose:['Your update','Iyong balita','Imong balita'],
  share:['Share update','Ibahagi ang balita','Ipaambit ang balita'],
  clear:['Clear my update','Alisin ang balita ko','Tangtanga ang akong balita'],
  clearHelp:['Clear your update and notify the other person? The date stays confirmed.',
    'Alisin ang balita mo at abisuhan ang kausap? Kumpirmado pa rin ang petsa.',
    'Tangtangon ang imong balita ug pahibaw-on ang kauban? Kumpirmado gihapon ang petsa.'],
  reschedule:['If plans change, use the visit controls below to arrange another date.',
    'Kung magbabago ang plano, gamitin ang mga opsyon sa ibaba para magtakda ng ibang petsa.',
    'Kon mausab ang plano, gamita ang mga kapilian sa ubos aron makasabot og laing petsa.'],
  refresh:['Refresh check-in','I-refresh ang balita','I-refresh ang balita'],
  loading:['Checking for updates…','Sinusuri ang balita…','Gisusi ang balita…'],
  saving:['Sending update…','Ipinapadala ang balita…','Gipadala ang balita…'],
  error:['Could not load updates. Try again.','Hindi makuha ang balita. Subukan muli.','Dili makuha ang balita. Sulayi pag-usab.'],
  uncertain:['Update not confirmed. Refresh before trying again.',
    'Hindi tiyak kung naipadala. I-refresh bago subukan muli.','Dili sigurado kung napadala. I-refresh sa dili pa mosulay pag-usab.'],
  conflict:['Something changed. Refresh before sharing another update.',
    'May nagbago. I-refresh muna bago magbahagi ulit.','Adunay nausab. I-refresh una sa dili pa mopaambit pag-usab.'],
  stale:['Refresh the visit for the latest date.','I-refresh ang pagbisita para sa bagong petsa.','I-refresh ang pagbisita para sa bag-ong petsa.'],
};

export function checkinCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(copy).map(([key,labels])=>[key,labels[i]]));
}

const roles=['farmer','technician'];
export function checkinChoices(role) {
  return role==='farmer'?['ready','delayed','unavailable']:
    role==='technician'?['on_way','arrived','delayed','unavailable']:[];
}

export function canCheckin(visit) {
  return !!visit?.active && visit.state==='confirmed' && !!visit.day && visit.day===visit.today;
}

export function checkinLabel(summary,lang) {
  if (!summary) return '';
  const c=checkinCopy(lang);
  return roles.filter(role=>checkinChoices(role).includes(summary[role]))
    .map(role=>c[role]+' · '+c[summary[role]]).join(' / ');
}

export function checkinModel(data,visit,role,c) {
  const {visitRevision,day,asOf}=data;
  const now=Date.parse(asOf),start=Date.parse(day+'T00:00:00+08:00');
  if (!canCheckin(visit) || ![...roles,'administrator'].includes(role) ||
      !Number.isSafeInteger(visitRevision) || !Number.isFinite(start) || !Number.isFinite(now))
    throw new Error('Invalid check-in.');
  if (day!==visit.day || visitRevision!==visit.revision || now<start || now>=start+86400000) return null;
  const lines=roles.map(person=>{
    const row=data[person];
    if (row===null) return c[person]+' · '+c.empty;
    const updated=Date.parse(row.updated);
    if (!Number.isSafeInteger(row.revision) || row.revision<1 || !Number.isFinite(updated) ||
      updated<start || updated>=start+86400000 || ![...checkinChoices(person),'clear'].includes(row.status))
      throw new Error('Invalid check-in.');
    if (row.status==='clear') return c[person]+' · '+c.empty;
    const clock=new Date(updated+8*3600000).toISOString().slice(11,16);
    return c[person]+' · '+c[row.status]+' · '+clock+' PHT';
  });
  const own=roles.includes(role)?data[role]:null;
  const choices=checkinChoices(role).filter(key=>key!==own?.status);
  return {lines,choices,visitRevision,revision:own?.revision??0,clear:!!own && own.status!=='clear',
    reschedule:choices.length>0 && roles.some(key=>data[key]?.status==='unavailable'),
    refreshIn:start+86400000-now+500};
}

export function checkinRequest(model,status) {
  if (!model || !(status==='clear'?model.clear:model.choices.includes(status))) return null;
  return {visitRevision:model.visitRevision,revision:model.revision,status};
}
