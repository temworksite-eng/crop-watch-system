import { signs } from './fieldlens-review.js';
import { observations } from './fieldlens-followups.js';
import { questionForSign, reportedAnswer } from './fieldlens.js';

export const investigation = {
  title:'FieldLens · Field investigation',
  help:'Staff only. Record one check per day in Philippine time. Saving leaves the case and visit unchanged.',
  day:'Field check date', sign:'Sign in the field', extent:'Affected area', evidence:'Check against this report’s photos',
  followup:'Suggested next step', notes:'What did you observe in the field?',
  draft:'Save field draft', discard:'Discard field draft', submit:'Record field check', reload:'Refresh investigation',
  saved:'Field check recorded.', local:'Draft saved on this device for up to 14 days.',
  failed:'Could not save the draft on this device.', unavailable:'Field investigation is temporarily unavailable.',
  stale:'Check the latest assignment and recorded dates before trying again.',
  visit:'Linked to a field visit', empty:'No field checks recorded yet.', history:'Field check history',
  mismatch:'Check the crop and camera angle again before relying on a photo comparison.',
  wider:'More of the field appears affected. Check whether both visits covered the same area.',
  confirm:'Staff can read this entry. A recorded check cannot be edited.',
  choose:'Choose an option', offline:'Reconnect and reopen the report to submit your saved draft.',
};
export const checkOptions = {
  sign:signs,
  extent:{plant:'One plant',patch:'A patch of plants',wide:'Across the field',unsure:'Extent unclear'},
  evidence:{consistent:'Looks like the report photos',different:'Looks different from the photos',unchecked:'Photos unavailable or unchecked'},
  followup:{monitor:'Monitor for changes',photos:'Ask for clearer photos',revisit:'Check the field again',review:'Review with the office'},
};

export function checkDays(log) {
  if (!log.assignment) return [];
  const recorded=new Set(log.items.filter(item=>item.current).map(item=>item.day));
  return Array.from({length:31},(_,i)=>new Date(Date.parse(log.today+'T00:00:00Z')-i*86400000).toISOString().slice(0,10))
    .filter(day=>day>=log.earliest && !recorded.has(day));
}
export function startCheck(log,draft) {
  const days=checkDays(log);
  const fresh={assignment:log.assignment,day:days.includes(log.today) ? log.today : '',sign:'',extent:'',evidence:'',followup:'',notes:'',inspected:'',affected:'',due:''};
  return draft && draft.assignment===log.assignment && (!draft.day || days.includes(draft.day)) ? draft : fresh;
}
export function completeCheck(value) {
  return !!value && sampleValid(value) && typeof value.assignment==='string' && !!value.assignment && value.assignment.length<=64 &&
    typeof value.notes==='string' && !!value.notes.trim() && value.notes.length<=600 &&
    Object.entries(checkOptions).every(([field,options])=>typeof value[field]==='string' && Object.hasOwn(options,value[field]));
}
export function checkGuidance(entry,items,language,reviewedSign) {
  const prior=items.find(item=>item.day<entry.day);
  const scale=['plant','patch','wide'];
  return [
    ...(entry.sign ? [questionForSign(entry.sign,language)] : []),
    ...(entry.evidence==='different' ? [investigation.mismatch] : []),
    ...(entry.sign && reviewedSign && reviewedSign!=='mixed' && entry.sign!=='mixed' && reviewedSign!==entry.sign
      ? [fieldCopy.conflict] : []),
    ...(prior && entry.sign && prior.sign!==entry.sign ? [fieldCopy.changed] : []),
    ...(prior && prior.sign===entry.sign && scale.includes(entry.extent) &&
      scale.indexOf(entry.extent)<scale.indexOf(prior.extent) ? [fieldCopy.smaller] : []),
    ...(prior && sampleLabel(prior) && sampleLabel(entry) ? [fieldCopy.sampleHelp] : []),
    ...(prior && prior.sign===entry.sign && scale.includes(prior.extent) &&
      scale.indexOf(entry.extent)>scale.indexOf(prior.extent) ? [investigation.wider] : []),
  ];
}

// Keep the source labels separate from user-authored text. Context is online only.
export const fieldCopy = {
  brief:'Evidence for this visit', response:'Farmer’s answer', review:'Reviewed sign',
  work:'Open field work request', match:'Question from the selected comparison',
  conflict:'The field sign differs from the photo review. Check whether you examined the same plants.',
  changed:'The sign differs from the previous check. Note what changed and where.',
  smaller:'The affected area looks smaller. Check whether both visits covered the same area.',
  sample:'Sample only. These counts describe the plants inspected.',
  inspected:'Plants inspected', affected:'Plants affected', ratio:'Affected in this sample',
  invalid:'Enter 1–10,000 inspected plants and a whole number affected up to that total, or leave both blank.',
  prior:'Previous field check', priorTeam:'Earlier assignment', due:'Follow-up date (optional)', noDue:'No reminder',
  timing:'Adding a date creates a staff reminder. Arrange any visit separately with the farmer.',
  queue:'FieldLens · Investigation follow-ups', filter:'Show investigation tasks',
  scope:'Active assignments only. Includes confirmed or completed visits awaiting a field check and dated follow-ups.',
  empty:'No investigation tasks in this view.', finish:'Record outcome', outcome:'What was done?',
  finishHelp:'This completes the staff reminder. It leaves the report, work request and visit unchanged.',
  finished:'Follow-up completed.', visit:'Record the visit findings', refresh:'Refresh follow-ups',
  retry:'Connection interrupted. Your draft is saved on this device. Reconnect and retry.',
  unsaved:'Could not submit or save on this device. Keep this screen open and retry.',
  discard:'This removes the draft from this device.',
  suggestion:'Suggested field action', use:'Use suggestion',
  uncertain:'The sign is mixed or differs from the review. Ask a colleague to check the evidence.',
  evidenceGap:'A comparable photo from the same plants could help resolve the difference.',
  recheck:'The sign appears widespread or covers more ground. Check the same area again.',
  uncertainArea:'Revisit the same rows to establish how much of the field is affected.',
  baseline:'Use this observation as a baseline for the next check.',
  dueLabel:'Follow-up due', doneLabel:'Outcome recorded',
  sampleHelp:'Compare samples only when you checked similar areas in the same way.',
};
export const taskFilters={
  open:'Open tasks',overdue:'Past due',today:'Due today',upcoming:'Upcoming',finished:'Completed follow-ups',
};
export function fieldBrief(data,owner,match,language) {
  const rows=[];
  const lens=data?.fieldlens || {};
  const answer=reportedAnswer(data?.incident?.description || '');
  if (answer) rows.push({label:fieldCopy.response,text:answer.question+' '+answer.answer});
  if (lens.review?.sign) rows.push({label:fieldCopy.review,value:signs[lens.review.sign]});
  if (lens.unavailable) rows.push({label:'Photo review is temporarily unavailable.'});
  const actions=data?.actions || [];
  const assigned=data?.assignment?.technician_id || owner;
  for (const action of actions) {
    if (action.action_type==='work_request' && action.target_id===assigned &&
      !actions.some(done=>done.action_type==='work_complete' && done.related_action_id===action.id))
      rows.push({label:fieldCopy.work,text:action.message});
  }
  for (const item of lens.advisories || []) rows.push({
    label:'Farmer’s advisory response',value:observations[item.observation],text:item.title,
  });
  // No match ID, score, image, or other case information enters the draft.
  if (match && Object.hasOwn(signs,match)) rows.push({label:fieldCopy.match,text:questionForSign(match,language)});
  return rows;
}
export function dueDays(log,day) {
  return Array.from({length:61},(_,i)=>new Date(Date.parse(log.today+'T00:00:00Z')+(i-30)*86400000)
    .toISOString().slice(0,10)).filter(value=>value>=(day || log.today));
}
export function sampleValid(value) {
  const total=value.inspected ?? '', count=value.affected ?? '';
  return (total==='' && count==='') || ([total,count].every(n=>['number','string'].includes(typeof n) &&
    /^(0|[1-9]\d{0,4})$/.test(String(n))) && Number(total)>0 && Number(total)<=10000 && Number(count)<=Number(total));
}
export function sampleLabel(value) {
  if (!sampleValid(value) || !Number(value.inspected)) return '';
  return value.affected+' / '+value.inspected+' ('+Number((100*Number(value.affected)/Number(value.inspected)).toFixed(1))+'%)';
}
export function checkPayload(value) {
  const {assignment,day,sign,extent,evidence,followup,notes}=value;
  return {assignment,day,sign,extent,evidence,followup,notes:notes.trim(),
    ...(value.due ? {due:value.due} : {}),
    ...(Number(value.inspected) ? {inspected:Number(value.inspected),affected:Number(value.affected)} : {})};
}
export function reminderState(item,today) {
  if (!item.due) return null;
  if (item.finished) return 'finished';
  return item.due===today ? 'today' : item.due<today ? 'overdue' : 'upcoming';
}
export function validCheck(value,log) {
  return completeCheck(value) && value.assignment===log.assignment && checkDays(log).includes(value.day) &&
    (!value.due || dueDays(log,value.day).includes(value.due));
}

// Rules describe evidence that warrants a closer look. They never select a
// finding, save an action, or use another report's sign as the field sign.
export function suggestedStep(entry,items,review) {
  if (!entry.day || !entry.sign || !entry.extent || !entry.evidence) return null;
  if (entry.sign==='mixed' || (review && review!=='mixed' && review!==entry.sign))
    return {step:'review',reason:fieldCopy.uncertain};
  if (entry.evidence!=='consistent') return {step:'photos',reason:fieldCopy.evidenceGap};
  const previous=items.find(item=>item.day<entry.day);
  const scale=['plant','patch','wide'];
  if (entry.extent==='wide' || (previous?.sign===entry.sign && scale.includes(previous.extent) &&
    scale.indexOf(entry.extent)>scale.indexOf(previous.extent))) return {step:'revisit',reason:fieldCopy.recheck};
  if (entry.extent==='unsure') return {step:'revisit',reason:fieldCopy.uncertainArea};
  return {step:'monitor',reason:fieldCopy.baseline};
}

// Draft from selected observations only. Never copy farmer notes or overwrite
// technician text. The existing field log retains its own save and review flow.
export function investigationSummary(entry,items,review,guide,t) {
  const hint=suggestedStep(entry,items,review);
  if (!hint || entry.notes.trim() || !sampleValid(entry)) return '';
  const observation=[entry.day,...['sign','extent','evidence'].map(name=>t(checkOptions[name][entry[name]])),
    sampleLabel(entry)].filter(Boolean).join(' · ');
  const step=t(checkOptions.followup[entry.followup || hint.step]);
  const reason=entry.followup && entry.followup!==hint.step ? '' : t(hint.reason);
  const source=guide ? t('From the field guide')+' · '+t(guide.title) : '';
  const text=[observation,t(fieldCopy.suggestion)+' · '+step,reason,source].filter(Boolean).join('\n');
  return text.length<=600 ? text : '';
}
