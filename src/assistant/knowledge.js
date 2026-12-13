import { resources } from '../../public/assets/resource-catalog.js';
import { municipalities } from '../geography.js';
import { mutationData } from '../errors.js';
import { isUuid, statuses } from '../validation.js';

export const humanRequest = /\b(speak|talk|connect|chat|contact|message|reach|kausap|makausap|makigstorya|istorya)\b.*\b(technician|officer|tao|mao|agriculturist|agriculture office|human|staff|teknisyan)\b|someone help me personally|human help|talk to a person/i;
export const reportRequest = /\b(start|submit|create|file|make|send|mag|mo|gusto ko mag|help me)\s*(?:a |an |my |new |crop |incident |pest |disease |ko |ug |og |ng )*report\b|^report(?: a)? (?:problem|pest|disease|crop|incident)|^report$|mag[- ]?ulat/i;
export const reportHelp = /\b(asa|paano|saan|unsaon|how|where)\b.*\b(?:mag[- ]?|mo[- ]?|i[- ]?|pag[- ]?)?(?:report|ulat|file|submit|taho)\b/i;
export const asksStatus = /\b(?:cw-\d{1,12}|status|progress|pending|unassigned|not (?:yet )?been assigned|overdue|case resolution|case summary|this (?:report|case)|reporting activities|assigned to me|trends?|workload|bottlenecks?|kahimtang|kalagayan|my cases|my reports|assignments?|unresolved|recommendations?|needs? (?:more )?information|require additional information)\b|\b(check|view|see|track|summari[sz]e|how many|which|what is|distribution|review|missing)\b.*\b(report[s]?|activities|barangays?|cases?|incidents?|assessment|recommendation|reporting|more information)\b/i;

export function language(text, fallback = 'en') {
  const bisaya = /\b(asa|unsa|unsaon|humay|akong|imong|ug|kahimtang|tabang|palihog|karon|gahapon|bisaya|cebuano|nagdalag|nanilaw|paghimo|tanom|kanus\w*|ngano|gusto ko mo|magreport ko|mopasa|magtaho|taho|daot|gilaya|sakit sa|naay|adunay|maayong)\b/gi;
  const filipino = /\b(saan|paano|palay|magandang|tulong|mag[- ]?ulat|po|opo|aking|anong|bakit|kalagayan|tagalog|filipino|kailan|ngayon|kahapon|naninilaw|nalalanta|tanong|pananim|magsasaka|gusto kong|nais kong|mangyari|kailangan|ninyo|inyong|inyon?)\b/gi;
  const explicit = text.match(/(?:reply in|respond in|sagot sa|tubag sa|in) (cebuano|bisaya|filipino|tagalog|english)\b/i)?.[1]?.toLowerCase();
  if (explicit) return explicit === 'english' ? 'en' : ['bisaya','cebuano'].includes(explicit) ? 'ceb' : 'fil';
  const ceb = (text.match(bisaya) || []).length;
  const fil = (text.match(filipino) || []).length;
  if (ceb || fil) return ceb >= fil ? 'ceb' : 'fil';
  if (/\b(?:mo[- ]?report|dahon sa|maayong adlaw)\b/i.test(text)) return 'ceb';
  if (/\b(?:ang|mga|ng|kumusta|salamat)\b/i.test(text)) return fallback === 'ceb' ? 'ceb' : 'fil';
  return fallback;
}

export function reportInstructions(text, role, messenger, who = language(text)) {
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
  [/\b(offline|drafts?|sync|android|mobile app)\b/i, 'Mobile and draft help',
    'On Android, start a report while signed in and save it to the device. Reconnect to sync, review conflicts and confirm submission. Look for the reference before assuming an upload succeeded.', '/knowledge/prepare-a-field-report'],
  [/\b(assessment process|how.*(?:assessment|investigate|resolve|verif[y]|close a case)|review process)\b/i, 'Case workflow',
    'An administrator reviews and assigns a report. The assigned technician begins investigation, checks evidence and requests missing details. Staff-only notes and assessments are separate from updates released to the farmer. Review the status and available actions in the case before proceeding.', '/knowledge'],
  [/\b(support|feedback|broken|not working|technical issue)\b/i, 'Technical help',
    'Check your connection first. Use Support to report what happened and which screen you were on. Leave out passwords, access codes and private links.', '/support'],
  [/\b(services|what can you do|what do you do|how can you help)\b/i, 'Bantay',
    'Ask about crop symptoms or a CropWatch feature. Farmers can type “report” to prepare an incident, or request a technician. Staff can review their authorized queue and draft follow-up questions. A person reviews assessments.', '/knowledge'],
  [/\b(profile|account|password|phone|login|sign in|register|contact number)\b/i, 'Account help',
    'Use Profile to update your name, language, contact number or notification preferences. A valid phone is required for reporting. Use the password recovery option on the sign-in screen for an email account.', '/profile'],
  [/\b(advisory|advisories|outbreak|programs?|weather|forecast|subsidy)\b/i, 'Local agriculture information',
    'Check with your agriculture office or ATI Caraga for current outbreaks, forecasts, and local programs.', '/knowledge'],
  [/\b(alerts?|notifications?|reminders?)\b/i, 'Notifications',
    'Open Notifications for requests, assignments and case updates. Open the linked case to respond. Your profile controls case updates.', '/notifications'],
  [/\b(maps?|monitoring)\b/i, 'Monitoring',
    'Check location details in the report. Map markers represent reporting areas and can be approximate. They do not establish the boundaries of an outbreak.', '/knowledge'],
  [/\b(what is cropwatch|how does cropwatch|workflow|statuses|what does.*(?:mean|pending)|reporting process|how.*assign)\b/i, 'How CropWatch works',
    'Farmers report suspected crop problems. Administrators review and assign cases. Technicians investigate and may request evidence, release advice or record findings. Staff verify and close cases. Status labels include ' + statuses.join(', ') + '. A submission is an observation, not a diagnosis.', '/knowledge'],
  [/\b(soil|irrigation|fertili[sz]er|water|drainage|drought|flood|rotation|ipm|integrated pest management|recovery|prevention)\b/i, 'Field observations',
    'Compare affected and healthy areas. Note drainage, recent rain, irrigation, soil changes, input history and pest activity. Protect beneficial insects. Ask a local technician about soil testing and crop-specific water needs before changing inputs.', '/knowledge'],
  [/\b(messenger|link my|disconnect)\b/i, 'Messenger help',
    'Open Profile to connect or disconnect Messenger. Send “link” to the CropWatch Page, sign in and confirm in the original chat. Never share the link or your password.', '/profile'],
];
export function lookup(text,role) {
  const guide = guides.find(([match]) => match.test(text));
  if (!guide) return null;
  const [, title, message, href] = guide;
  const links = [{ label: title, href }];
  if (title === 'Monitoring' && ['administrator','technician'].includes(role)) links[0].href='/monitoring';
  if (title === 'Local agriculture information') links.push({ label:'ATI Caraga', href:'https://ati2.da.gov.ph/ati-13/' });
  return { title, message, links };
}

export function relevantGuide(question, history) {
  const words = text => new Set(text.toLowerCase().replace(/\bleaves\b/g,'leaf').replace(/\b(palay|humay)\b/g,'rice')
    .replace(/\b(dahon)\b/g,'leaf').replace(/\bmais\b/g,'corn').replace(/\bsaging\b/g,'banana')
    .replace(/\bkamatis\b/g,'tomato').match(/[\p{L}\d]+/gu) ?? []);
  const current = words(question);
  const terms = words(history.map(turn => turn.question).join(' '));
  // An explicitly named crop wins over a symptom keyword or a previous turn.
  const named = resources.filter(item => item.crop !== 'All crops' && current.has(item.crop.toLowerCase()));
  let best;
  let highest = 0;
  for (const resource of named.length ? named : resources) {
    if (resource.crop === 'All crops') continue;
    const score = [...words(resource.keywords + ' ' + resource.crop + ' ' + resource.title)]
      .filter(word => word.length > 2 && !['the','and','for','from','with','how','field','plant','plants','look','your'].includes(word))
      .reduce((total,word)=>total+(current.has(word) ? 4 : terms.has(word) ? 1 : 0),0);
    if (score > highest) { highest = score; best = resource; }
  }
  return best;
}

export function caseFilter(text) {
  if (/this month|monthly/i.test(text)) return 'month';
  if (/immediate|prioriti[sz]|need.*attention/i.test(text)) return 'attention';
  if (/unassigned|not (?:yet )?been assigned|without a technician|walang.*assign/i.test(text)) return 'unassigned';
  if (/overdue|follow.up|bottleneck/i.test(text)) return 'overdue';
  if (/more info|additional info|waiting/i.test(text)) return 'waiting';
  if (/unresolved|open cases/i.test(text)) return 'open';
  if (/pending|submitted|new reports/i.test(text)) return 'pending';
  return 'all';
}

export async function caseFacts(service, actor, text, caseId) {
  const reference = text.match(/\bCW-\d{1,12}\b/i)?.[0].toUpperCase() ?? (isUuid(caseId) ? caseId : null);
  const filter = reference ? 'all' : caseFilter(text);
  const facts = mutationData(await service.rpc('cw_bantay_cases', { p_actor:actor.id, p_reference:reference, p_filter:filter }));
  const links = [{ href:'/' + actor.role + '/reports', label:actor.role === 'farmer' ? 'My Reports' : 'Open reports' }];
  const title = 'CropWatch records';
  if (!facts.total) return { title, message: reference ? 'That reference is unavailable to this account.' : 'No matching reports are available to this account.', links };
  const scopes = { attention:'Submitted, awaiting details or inactive for 7 days', all:'Accessible reports', pending:'Submitted for review', unassigned:'Awaiting assignment', waiting:'Needs more information',
    month:'Submitted this month', open:'Unresolved reports', overdue:'No update for 7 days' };
  const lines = [scopes[filter] + ' · ' + facts.total];
  if (/barangay|distribution|where/i.test(text)) {
    if (!facts.areas?.length) lines.push(actor.role==='administrator' ?
      'No area meets the five-farmer privacy threshold.' : 'Area comparisons are available to administrators only.');
    for (const area of facts.areas ?? []) lines.push([area.area,municipalities.get(area.municipality_code)?.name,area.total].filter(Boolean).join(' · '));
  } else if (!reference && actor.role==='administrator' && /workload|technician assignments|by technician/i.test(text)) {
    for (const row of facts.assignments ?? []) lines.push(row.technician + ' · ' + row.total);
  } else {
    if (/month|trends?|activities|by crop/i.test(text) && facts.crops?.length) {
      lines.push('Reports by crop · ' + facts.crops.map(row=>row.crop+' '+row.total).join(', '));
    }
    if (facts.total > 1) lines.push(Object.entries(facts.statuses).map(([status,n]) => status + ' ' + n).join(', '));
    for (const row of facts.cases) {
      lines.push([row.reference_number, row.crop, row.status].join(' · '));
      if (actor.role !== 'farmer' && (reference || /missing|assessment|draft|prioriti|resolution|summari[sz]e|references/i.test(text))) {
        const missing = [row.check_symptoms && 'symptom field',!row.evidence_count && 'photos or video'].filter(Boolean);
        lines.push('Observed '+row.observed_on+' · '+row.evidence_count+' attachments'+(missing.length ? ' · Check '+missing.join(' and ') : ''));
        if (reference) {
          lines.push('Farmer observation · '+row.observation);
          if (/assess|recommend|draft|resolution|follow.up/i.test(text)) {
            lines.push('Draft for review · '+row.crop+' in '+(row.area || 'the reported area')+
              '. Verify the extent and pattern of damage in the field. '+
              (row.evidence_count?'Compare the uploaded evidence with a healthy plant.':'Request clear field and close-up photos.')+
              ' Record the finding, uncertainty and follow-up before release.');
          }
          const guide=relevantGuide(row.crop+' '+row.observation,[]);
          if (guide) links.push({label:guide.title,href:'/knowledge/'+guide.slug});
        }
      }
      links.push({ href:'/incidents/'+row.id, label:row.reference_number });
    }
    const row = facts.cases[0];
    if ((reference || actor.role === 'farmer') && row.office) lines.push('Office update · ' + (row.office.recommendations || row.office.message));
    if (row.status === 'Needs More Information') lines.push('The office requested details. Open the case to reply with evidence.');
    if (row.status === 'Submitted' && actor.role === 'farmer') lines.push('The office has yet to review this report. No completion date is recorded.');
  }
  if (!reference && facts.total>5) lines.push('Showing up to five entries. Open reports for the full list.');
  return { title, message:lines.join('\n').slice(0,995), links };
}
