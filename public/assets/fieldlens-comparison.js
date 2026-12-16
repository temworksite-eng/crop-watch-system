// The same guidance and evidence vocabulary are used by web and Android.
export const comparison = {
  title:'FieldLens · Intelligent case comparison',
  permission:'FieldLens · Comparison permission',
  consent:'You can let your assigned technician compare this report’s crop, photos, replies with photos, question and reviewed sign with other reports they handle. Both farmers must agree. This is optional and you can withdraw at any time.',
  privacy:'CropWatch processes images on its server without training a model. Results omit names, photos, locations and report text. CropWatch keeps a record of permission changes. Withdrawing stops new comparisons and removes linked ratings. Your original report stays available.',
  on:'Comparison allowed for this report',
  off:'Comparison off for this report',
  allow:'Allow comparison',
  withdraw:'Withdraw permission',
  refresh:'Refresh permission',
  help:'Compare the selected photos with up to ten recent, verified reports for the same crop in your assignments. Only reports with permission and a recorded photo review qualify.',
  caution:'A higher score means the photos look more alike. Lighting and backgrounds can affect it. Similarity cannot establish a cause or diagnosis.',
  search:'Compare selected photos',
  again:'Compare again',
  clear:'Clear results',
  loading:'Comparing photos…',
  error:'Case comparison is temporarily unavailable.',
  changed:'Access or evidence may have changed. Refresh the case and try again.',
  partial:'Some photos were unclear or unavailable. Results may be incomplete.',
  similarity:'Visual similarity',
  two:'Two photos reviewed',
  one:'One photo reviewed',
  reply:'Includes a reply photo',
  review:'Same reviewed sign',
  choose:'Choose a reviewed case',
  current:'Selected photo',
  earlier:'Earlier photo review',
  work:'Check the open field work request and area conditions when preparing for a visit.',
  linked:'Compare the farmer’s advisory response above with the evidence in this report.',
  angle:'The earlier review used two photos. Consider checking a second angle here.',
  question:'Matches this report’s question',
  check:'What to check',
  rate:'Was this match useful?',
  yes:'Useful match',
  no:'Not useful',
  rated:'Rating saved',
};
export const comparisonStates = {
  permission:'Comparison is off for this report. Continue with the standard photo review.',
  empty:'No eligible reviewed cases yet. Continue with the standard photo review.',
  quality:'The selected photos have too little detail or uneven lighting. Try a clearer view.',
  weak:'No distinct, visually similar case was found. Check the original evidence.',
  results:'Similar reviewed cases',
};

export function comparisonError(error) {
  return [401,403,404,409].includes(error?.status) ? comparison.changed : comparison.error;
}

export function evidenceLabels(match) {
  return [match.pair ? comparison.two : comparison.one,
    ...(match.reply ? [comparison.reply] : []),
    ...(match.reason === 'review' ? [comparison.review] : match.reason === 'question' ? [comparison.question] : [])];
}

// Use only the current report for these prompts. No advisory or visit data enters the ranking.
export function caseGuidance(data, owner) {
  const actions = data.actions || [];
  const pending = actions.some(item => item.action_type==='work_request' && item.target_id===owner &&
    !actions.some(done=>done.action_type==='work_complete' && done.related_action_id===item.id));
  return [
    ...(data.fieldlens?.advisories?.length ? [comparison.linked] : []),
    ...(pending && data.fieldlens?.visits && data.incident.location?.municipalityCode ? [comparison.work] : []),
  ];
}
