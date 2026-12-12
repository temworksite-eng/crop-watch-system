import { resources } from '../../public/assets/resource-catalog.js';
import { municipalities } from '../geography.js';
import { mutationData } from '../errors.js';
import { statuses } from '../validation.js';

export const humanRequest = /\b(speak|talk|connect|chat|contact|message|reach|kausap|makausap|makigstorya|istorya)\b.*\b(technician|officer|tao|mao|agriculturist|agriculture office|human|staff|teknisyan)\b|someone help me personally|human help|talk to a person/i;
export const reportRequest = /\b(start|submit|create|file|make|send|mag|mo|gusto ko mag|help me)\s*(?:a |an |my |new |crop |incident |pest |disease |ko |ug |og |ng )*report\b|^report(?: a)? (?:problem|pest|disease|crop|incident)|^report$|mag[- ]?ulat/i;
export const reportHelp = /\b(asa|paano|saan|unsaon|how|where)\b.*\b(?:mag[- ]?|mo[- ]?|i[- ]?)?(?:report|ulat|file|submit)\b/i;
export const asksStatus = /\b(?:cw-\d{1,12}|status|progress|pending|unassigned|overdue|bottlenecks?|kahimtang|kalagayan|my cases|my reports|assignments?|unresolved|recommendations?|needs? (?:more )?information|require additional information)\b|\b(check|view|see|track|summari[sz]e|how many|which|what is|distribution|review|missing)\b.*\b(report[s]?|activities|barangays?|cases?|incidents?|assessment|recommendation|reporting|more information)\b/i;

export function language(text) {
  if (/\b(asa|unsa|unsaon|humay|akong|mga dahon sa|kahimtang|tabang|palihog|karon|gahapon|bisaya|cebuano|nagdalag)\b/i.test(text)) return 'ceb';
  if (/\b(saan|paano|palay|mag[- ]?ulat|po|ang|aking|kalagayan|tagalog|filipino|ngayon|kahapon|naninilaw)\b/i.test(text)) return 'fil';
  return 'en';
}

export function reportInstructions(text, role, messenger) {
  const who = language(text);
  const messages = {
    ceb: 'Sa CropWatch, ang mag-uuma moabli sa “Report a crop problem”. Isulat ang tanom, mga sintomas, petsa ug barangay. Idugang ang litrato kon naa, unya susiha una ipadala.',
    fil: 'Sa CropWatch, piliin ng magsasaka ang “Report a crop problem”. Ilagay ang pananim, sintomas, petsa at barangay. Idagdag ang larawan kung mayroon at suriin bago ipadala.',
    en: 'Farmers can choose “Report a crop problem”, describe the crop and symptoms, add the observation date and barangay, then review any photos before submitting.',
  };
  const here = { ceb: 'I-type ang “report” dinhi aron magsugod.', fil: 'I-type ang “report” dito para magsimula.', en: 'Type “report” here to start.' };
  const staff = { ceb: 'Ang imong account para sa pagrepaso sa mga taho.', fil: 'Para sa pagsusuri ng ulat ang iyong account.', en: 'Your staff account can review reports. Submission is a farmer action.' };
  return messages[who] + ' ' + (role === 'farmer' || !role ? here[who] : staff[who]) +
    (messenger && !role ? ' Guest reporting is available.' : '');
}

const guides = [
  [/\b(profile|account|password|phone|login|sign in|register|contact number)\b/i, 'Account help',
    'Use Profile to update your name, language, contact number or notification preferences. A valid phone is required for reporting. Use the password recovery option on the sign-in screen for an email account.', '/profile'],
  [/\b(advisory|advisories|outbreak|programs?|weather|forecast|subsidy)\b/i, 'Agricultural advisories',
    'Check the publication date and location in Agricultural advisories. I cannot verify a current outbreak, forecast or aid program from this chat. Check local extension programs with ATI Caraga.', '/advisories'],
  [/\b(alerts?|notifications?|reminders?)\b/i, 'Notifications',
    'Open Notifications for requests, assignments and case updates. Open the linked case to respond. Your profile controls case updates.', '/notifications'],
  [/\b(maps?|monitoring)\b/i, 'Monitoring',
    'Check location details in the report. Map markers represent reporting areas and can be approximate. They do not establish the boundaries of an outbreak.', '/knowledge'],
  [/\b(what is cropwatch|how does cropwatch|workflow|statuses|what does.*(?:mean|pending)|reporting process|how.*assign)\b/i, 'How CropWatch works',
    'Farmers report suspected crop problems. Administrators review and assign cases. Technicians investigate and may request evidence, release advice or record findings. Staff verify and close cases. Status labels include ' + statuses.join(', ') + '. A submission is an observation, not a diagnosis.', '/knowledge'],
  [/\b(soil|irrigation|fertili[sz]er|water|drainage|drought|flood|rotation|ipm|integrated pest management|recovery|prevention)\b/i, 'Field observations',
    'Compare affected and healthy areas. Note drainage, recent rain, irrigation, soil changes, input history and pest activity. Protect beneficial insects. Ask a local technician about soil testing and crop-specific water needs before changing inputs.', '/knowledge'],
  [/\b(messenger|link my|disconnect)\b/i, 'Messenger help',
    'The demonstration Page offers optional account connection when enabled. Request a link there, sign in, review consent, then confirm in the original Page chat. Never share the link or your password.', '/conversations'],
];
export function lookup(text) {
  const guide = guides.find(([match]) => match.test(text));
  if (!guide) return null;
  const [, title, message, href] = guide;
  const links = [{ label: title, href }];
  if (title === 'Agricultural advisories') links.push({ label:'ATI Caraga', href:'https://ati2.da.gov.ph/ati-13/' });
  return { title, message, links };
}

export function relevantGuide(question, history) {
  const words = text => new Set(text.toLowerCase().replace(/\bleaves\b/g,'leaf').replace(/\b(palay|humay)\b/g,'rice')
    .replace(/\b(dahon)\b/g,'leaf').replace(/\bmais\b/g,'corn').replace(/\bsaging\b/g,'banana')
    .replace(/\bkamatis\b/g,'tomato').match(/[\p{L}\d]+/gu) ?? []);
  const terms = words([question, ...history.map(turn => turn.question)].join(' '));
  let best;
  let highest = 0;
  for (const resource of resources) {
    if (resource.crop === 'All crops') continue;
    const score = [...words(resource.keywords + ' ' + resource.crop + ' ' + resource.title)]
      .filter(word => word.length > 2 && terms.has(word)).length;
    if (score > highest) { highest = score; best = resource; }
  }
  return best;
}

export function caseFilter(text) {
  if (/this month|monthly/i.test(text)) return 'month';
  if (/unassigned|walang.*assign/i.test(text)) return 'unassigned';
  if (/overdue|follow.up|bottleneck/i.test(text)) return 'overdue';
  if (/more info|additional info|waiting/i.test(text)) return 'waiting';
  if (/unresolved|open cases/i.test(text)) return 'open';
  if (/pending|submitted|new reports/i.test(text)) return 'pending';
  return 'all';
}

export async function caseFacts(service, actor, text) {
  const reference = text.match(/\bCW-\d{1,12}\b/i)?.[0].toUpperCase() ?? null;
  const filter = reference ? 'all' : caseFilter(text);
  const facts = mutationData(await service.rpc('cw_bantay_cases', { p_actor:actor.id, p_reference:reference, p_filter:filter }));
  const links = [{ href:'/' + actor.role + '/reports', label:actor.role === 'farmer' ? 'My Reports' : 'Open reports' }];
  const title = 'CropWatch records';
  if (!facts.total) return { title, message: reference ? 'That reference is unavailable to this account.' : 'No matching reports are available to this account.', links };
  const scopes = { all:'Accessible reports', pending:'Submitted for review', unassigned:'Awaiting assignment', waiting:'Needs more information',
    month:'Submitted this month', open:'Unresolved reports', overdue:'No update for 7 days' };
  const lines = [scopes[filter] + ' · ' + facts.total];
  if (/barangay|distribution|trend|where/i.test(text)) {
    for (const area of facts.areas ?? []) lines.push([area.area,municipalities.get(area.municipality_code)?.name,area.total].filter(Boolean).join(' · '));
  } else {
    if (facts.total > 1) lines.push(Object.entries(facts.statuses).map(([status,n]) => status + ' ' + n).join(', '));
    for (const row of facts.cases) {
      lines.push([row.reference_number, row.crop, row.status].join(' · '));
      if (actor.role === 'technician' && /missing|assessment|draft|prioriti/i.test(text)) {
        lines.push((row.check_symptoms ? 'Check symptom detail. ' : '') + 'Draft for review — Ask when changes began and how much of the ' + row.crop + ' plot is affected. Verify field evidence before recommending treatment.');
      }
      links.push({ href:'/incidents/'+row.id, label:row.reference_number });
    }
    const row = facts.cases[0];
    if ((reference || actor.role === 'farmer') && row.office) lines.push('Office update · ' + (row.office.recommendations || row.office.message));
    if (row.status === 'Needs More Information') lines.push('The office requested details. Open the case to reply with evidence.');
    if (row.status === 'Submitted' && actor.role === 'farmer') lines.push('The office has yet to review this report. No completion date is recorded.');
  }
  return { title, message:lines.join('\n').slice(0,995), links };
}
