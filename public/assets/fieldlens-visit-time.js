// Shared Philippine start hours. The database rechecks time, ownership and overlaps.
export const visitHours=[8,10,13,15];
const hours={8:'8–10 AM',10:'10 AM–12 PM',13:'1–3 PM',15:'3–5 PM'};
const copy={
  title:['Visit time','Oras ng pagbisita','Oras sa pagbisita'],
  help:['Philippine time. Both people must agree. The date stays confirmed.',
    'Oras ng Pilipinas. Dapat magkasundo ang dalawa. Kumpirmado pa rin ang petsa.',
    'Oras sa Pilipinas. Kinahanglang magkasinabot ang duha. Kumpirmado gihapon ang petsa.'],
  idle:['No time agreed yet','Wala pang napagkasunduang oras','Wala pay gikasabotang oras'],
  cleared:['Time cleared','Tinanggal ang oras','Gitangtang ang oras'],
  agreed:['Time agreed','Napagkasunduang oras','Gikasabotang oras'],
  farmer:['Proposed by farmer','Mungkahi ng magsasaka','Gisugyot sa mag-uuma'],
  technician:['Proposed by technician','Mungkahi ng tekniko','Gisugyot sa teknisyan'],
  waiting:['Waiting for a reply','Naghihintay ng tugon','Naghulat og tubag'],
  expired:['This proposal has expired.','Lumipas na ang iminungkahing oras.','Milabay na ang gisugyot nga oras.'],
  none:['No later windows today.','Wala nang ibang oras ngayon.','Wala nay laing oras karon.'],
  choose:['Choose a time','Pumili ng oras','Pagpili og oras'],
  other:['Suggest another time','Magmungkahi ng ibang oras','Pagsugyot og laing oras'],
  offer:['Propose time','Imungkahi ang oras','Isugyot ang oras'],
  agree:['Accept time','Tanggapin ang oras','Dawata ang oras'],
  clear:['Clear time','Alisin ang oras','Tangtanga ang oras'],
  clearHelp:['Remove this time and notify the other person? The visit date stays confirmed.',
    'Alisin ang oras at abisuhan ang kausap? Kumpirmado pa rin ang petsa.',
    'Tangtangon ang oras ug pahibaw-on ang kauban? Kumpirmado gihapon ang petsa.'],
  refresh:['Refresh time','I-refresh ang oras','I-refresh ang oras'],
  loading:['Checking visit time…','Sinusuri ang oras…','Gisusi ang oras…'],
  saving:['Saving time…','Sine-save ang oras…','Gitipigan ang oras…'],
  error:['Could not check the visit time. Try again.','Hindi masuri ang oras. Subukan muli.','Dili masusi ang oras. Sulayi pag-usab.'],
  uncertain:['Save not confirmed. Refresh the time before trying again.',
    'Hindi tiyak kung na-save. I-refresh ang oras bago subukan muli.',
    'Dili sigurado kung natipigan. I-refresh ang oras sa dili pa mosulay pag-usab.'],
  conflict:['The schedule changed or this window is unavailable. Refresh and check another time.',
    'Nagbago ang iskedyul o hindi puwede ang oras. I-refresh at tingnan ang ibang oras.',
    'Nausab ang iskedyul o dili mahimo ang oras. I-refresh ug susiha ang laing oras.'],
  stale:['Refresh the visit to see the current date.','I-refresh ang pagbisita para makita ang petsa.','I-refresh ang pagbisita aron makita ang petsa.'],
};
export function timeCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(copy).map(([key,labels])=>[key,labels[i]]));
}

export function visitTimeLabel(time,lang) {
  if (!time || !visitHours.includes(time.slot)) return '';
  const c=timeCopy(lang);
  const label=time.state==='agreed'?c.agreed:time.state==='offered' &&
    ['technician','farmer'].includes(time.offeredBy)?c[time.offeredBy]:'';
  return label?label+' · '+hours[time.slot]:'';
}

export function canTime(visit) {
  return !!visit?.active && visit.state==='confirmed' && visit.day>=visit.today;
}

export function timeModel(data,visit,role,c) {
  const {revision,visitRevision,day,slot,state,offeredBy,asOf}=data;
  const active=state==='offered' || state==='agreed';
  const now=Date.parse(asOf), start=Date.parse(day+'T00:00:00+08:00');
  if (!canTime(visit) || !['farmer','technician','administrator'].includes(role) ||
      !Number.isSafeInteger(revision) || revision<0 || !Number.isSafeInteger(visitRevision) ||
      !Number.isFinite(start) || !Number.isFinite(now) || (!active && !['unset','cleared'].includes(state)) ||
      (revision===0)!==(state==='unset') || (active?!visitHours.includes(slot):slot!==null) ||
      (state==='offered'?!['farmer','technician'].includes(offeredBy):offeredBy!==null))
    throw new Error('Invalid visit time.');
  if (day!==visit.day || visitRevision!==visit.revision || now>=start+86400000) return null;
  const editable=role!=='administrator';
  const future=visitHours.filter(hour=>start+hour*3600000>now);
  const expired=state==='offered' && !future.includes(slot);
  const choices=editable && state!=='agreed'?future.filter(h=>h!==slot).map(hour=>({hour,label:hours[hour]})):[];
  const summary=active?(state==='agreed'?c.agreed:c[offeredBy])+' · '+hours[slot]
    :state==='cleared'?c.cleared:c.idle;
  const hint=expired?c.expired:state==='offered' && role===offeredBy?c.waiting:
    !active && !future.length?c.none:'';
  return {summary,hint,choices,revision,visitRevision,slot,offered:state==='offered',
    accept:editable && state==='offered' && role!==offeredBy && !expired,
    clear:editable && active && (state==='offered' || future.includes(slot)),
    refreshIn:Math.min(86400000,start+(future[0]??24)*3600000-now+1000)};
}

// The UI sends the exact pair of revisions the user saw. Never rebase a
// pending decision onto a newer counterproposal.
export function timeRequest(model,action,picked) {
  if (!model || !(action==='offer' && model.choices.some(d=>d.hour===picked) ||
      action==='agree' && model.accept || action==='clear' && model.clear)) return null;
  return {visitRevision:model.visitRevision,revision:model.revision,action,
    slot:action==='clear'?null:action==='offer'?picked:model.slot};
}
