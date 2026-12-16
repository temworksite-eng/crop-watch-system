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
