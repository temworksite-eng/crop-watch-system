// Shared copy and controls. The database checks every transition again.
export const visitTitle = 'FieldLens · Field visit';
export const scheduleTitle = 'FieldLens · Visit schedule';
export const visitStates = {
  proposed:'Awaiting farmer confirmation', confirmed:'Visit confirmed', requested:'New date requested',
  completed:'Visit completed', cancelled:'Visit cancelled', inactive:'Visit no longer active',
};
export const visitFilters = { all:'All visits', overdue:'Past due', ...visitStates };
export const visitActions = {
  propose:'Propose date', confirm:'Confirm visit', reschedule:'Request another date',
  complete:'Mark visit completed', cancel:'Cancel visit',
};
export const visitHelp = 'Dates use Philippine time. A new proposal needs the farmer’s confirmation.';
export const completionHelp = 'Recording a visit leaves the report and any field work request open for separate review.';
export const scheduleHelp = 'Open a report to manage its visit. Only visits on reports you can access appear here.';
export const visitError = 'Field visits are temporarily unavailable.';
export const visitEmpty = 'No visits match this view.';
export const visitConflict = 'The visit changed. Refresh the visit before trying again.';

export function visitControls(visit, role) {
  const { state, day, today, active } = visit;
  const pending = ['proposed','confirmed','requested'].includes(state);
  const technician = active && role==='technician';
  const farmer = active && role==='farmer';
  const overdue = pending && day<today;
  return {
    propose:technician && state!=='completed',
    confirm:farmer && state==='proposed' && !overdue,
    reschedule:farmer && (state==='confirmed' || state==='proposed'),
    complete:technician && state==='confirmed' && day<=today,
    cancel:technician && pending,
    overdue,
  };
}

export function visitDates({ today, day, state }) {
  const base = Date.parse(today+'T00:00:00Z');
  return Array.from({length:31},(_,index)=>new Date(base+index*86400000).toISOString().slice(0,10))
    .filter(value=>value!==day || state==='inactive' || state==='cancelled');
}

// The guide only fills the existing date field. All changes still go through Phase 7.
export function canCompareDates(visit,role) {
  const can=visitControls(visit,role);
  return can.propose || can.reschedule || (role==='administrator' && visit.active &&
    ['proposed','confirmed','requested'].includes(visit.state));
}

const guideLabels={
  open:['Compare visit dates','Ihambing ang mga petsa ng pagbisita','Itandi ang mga petsa sa pagbisita'],
  close:['Hide date comparison','Itago ang paghahambing','Tagoa ang pagtandi'],
  mine:['Your other visits','Iba mo pang mga pagbisita','Imong ubang mga pagbisita'],
  team:['Assigned technician’s other visits','Iba pang pagbisita ng nakatalagang tekniko','Ubang pagbisita sa naasayn nga teknisyan'],
  scope:['Only active non-rice reports are counted. Check the time separately.',
    'Mga aktibong ulat sa pananim maliban sa palay lang ang kasama. Tiyakin din ang oras.',
    'Aktibong mga taho sa tanom gawas sa humay ra ang giihap. Susiha usab ang oras.'],
  hint:['Choose a date to fill the form. Review it before sending.',
    'Pumili ng petsa para sa form. Suriin ito bago ipadala.',
    'Pilia ang petsa sa pormularyo. Susiha kini sa dili pa ipadala.'],
  current:['Current date','Kasalukuyang petsa ng pagbisita','Kasamtangang petsa sa pagbisita'],
  chosen:['Selected date','Napiling petsa','Gipiling petsa'],
  preferred:['Farmer’s preference','Gusto ng magsasaka','Gusto sa mag-uuma'],
  confirmed:['Confirmed','Kumpirmado','Gikumpirma'],
  proposed:['Proposed','Iminungkahi','Gisugyot'],
  ideas:['Fewest other visits in the next 7 days','Pinakakaunting ibang pagbisita sa susunod na 7 araw','Pinakagamay nga ubang pagbisita sa sunod nga 7 ka adlaw'],
  more:['Show all alternative dates','Ipakita ang lahat ng ibang petsa','Ipakita ang tanang laing petsa'],
  less:['Show suggestions','Ipakita ang mga mungkahi','Ipakita ang mga sugyot'],
  all:['All alternative dates','Lahat ng ibang petsa','Tanang laing petsa'],
  retry:['Refresh comparison','I-refresh ang paghahambing','I-refresh ang pagtandi'],
  error:['Could not compare dates. You can still use the visit form.',
    'Hindi maihambing ang mga petsa. Maaari mo pa ring gamitin ang form.',
    'Dili matandi ang mga petsa. Magamit gihapon ang pormularyo.'],
  stale:['The schedule changed. Refresh the visit before comparing again.',
    'Nagbago ang iskedyul. I-refresh ang pagbisita bago ihambing muli.',
    'Nausab ang iskedyul. I-refresh ang pagbisita sa dili pa itandi pag-usab.'],
};
export function visitGuideCopy(lang) {
  const index=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(guideLabels).map(([key,labels])=>[key,labels[index]]));
}

export function compareVisitDates(data,visit,role) {
  const {today,revision,days,asOf}=data;
  const start=Date.parse(today+'T00:00:00Z'), stamp=Date.parse(asOf);
  if (!canCompareDates(visit,role) || data.role!==role || !Number.isSafeInteger(revision) || revision<0 ||
      !Number.isFinite(start) || !Number.isFinite(stamp) || stamp+28800000<start || stamp+28800000>=start+86400000 ||
      !Array.isArray(days) || days.length!==31) throw new Error('Invalid schedule.');
  days.forEach(({date,confirmed,proposed},i)=>{
    if (date!==new Date(start+i*86400000).toISOString().slice(0,10) ||
        ![confirmed,proposed].every(n=>Number.isSafeInteger(n) && n>=0))
      throw new Error('Incomplete schedule.');
  });
  if (revision!==visit.revision || today!==visit.today) return null;
  const valid=new Set(visitDates(visit));
  const alternatives=days.filter(d=>valid.has(d.date));
  const preferred=alternatives.find(d=>d.date===visit.preferred);
  const current=days.find(d=>d.date===visit.day && ['proposed','confirmed'].includes(visit.state));
  const suggestions=days.slice(0,7).filter(d=>valid.has(d.date) && d!==preferred)
    .sort((a,b)=>(a.confirmed+a.proposed)-(b.confirmed+b.proposed) || a.confirmed-b.confirmed)
    .slice(0,3);
  return {current,preferred,alternatives,suggestions,asOf,expiresIn:start+86400000-stamp-28800000};
}

export function visitLoadLabel(row,c,date) {
  return [date(row.date),c.confirmed+' '+row.confirmed,c.proposed+' '+row.proposed].join(' · ');
}
