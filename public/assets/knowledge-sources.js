export const sourceLanguages={en:'English',fil:'Filipino',ceb:'Cebuano'};
export const rightsOptions={office:'Office original',permission:'Written permission',open:'Open license'};
export const sourceFields={
  title:['Title',100],publisher:['Publisher or office',100],scope:['Where this applies',100],
  summary:['Observation guidance',480],url:['Official HTTPS link',500],
  published:['Publication date',10],expires:['Review by',10],proof:['Permission or license record',200],
};
export const sourceStatus={pending:'Pending review',approved:'Approved',returned:'Returned',retired:'Retired'};
export const decisionNames={submit:'Submitted',approve:'Approved',return:'Returned',retire:'Retired',draft:'Staff draft'};
export const sourceHelp='Use original observation guidance only. Exclude personal details, diagnoses and treatment instructions.';
export const checkHelp='I checked the source, permission, dates, language and local applicability.';
export const draftHelp='For staff review only. Authorized technicians can use this in Create advisory.';
export const countHelp='Bantay questions by topic in the current and previous two months. Gaps had no matching guide.';
export const sourceError='Check the source fields, official link, permissions and review date within one year.';
export const sourcePath='/fieldlens/knowledge';
export function attribution(row) {
  return [row.title,row.publisher,row.published,row.scope].join(' · ');
}
export function advisorySeed(row) {
  return row.advisory || row.summary;
}
export function advisoryText(row) {
  const source=attribution(row);
  return [advisorySeed(row).slice(0,1198-source.length),source].join('\n\n');
}
