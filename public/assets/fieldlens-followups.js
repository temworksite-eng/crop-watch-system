// Both clients keep the quick observation and the optional case link separate.
export const observations = {
  seen:'I saw the sign',
  clear:'I did not see the sign',
  unsure:'I am unsure',
};
export const checkTitle = 'FieldLens · Field check';
export const outcomesTitle = 'FieldLens · Advisory outcomes';
export const responseHelp = 'Your answer contributes to a summary. Linking a report also shares your answer with staff who can open that case.';
export const matchHelp = 'Only your reports for this crop and municipality submitted since publication can be linked. After a new report syncs, return here and select it.';
export const summaryHelp = 'Each farmer counts once. Totals start at five responses. After closure, the breakdown appears only if each nonempty group has at least five farmers.';
export const unavailable = 'Field checks are temporarily unavailable.';
export const noReport = 'No linked report';
export const closedHelp = 'This advisory is closed for responses.';

export function progress(cases) {
  return [
    ['Linked reports',cases.length],
    ['Reports with photo reviews',cases.filter(row=>row.reviewed).length],
    ['Resolved or closed',cases.filter(row=>['Resolved','Closed'].includes(row.status)).length],
  ];
}

export function reportDefaults(city, crop) {
  return city ? {province_code:city.provinceCode ?? city.code,municipality_code:city.code,crop} : {};
}
