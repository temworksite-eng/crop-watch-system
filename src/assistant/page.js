import { randomBytes } from 'node:crypto';
import { isUuid } from '../validation.js';
import { mutationData } from '../errors.js';
import { inboxMessage, readPageMessage } from '../messenger-inbox.js';
import { answerQuestion } from '../routes/bantay.js';
import { toolKeys, toolsPath, workspaceTools } from '../../public/assets/cropwatch-tools.js';
import { language, humanRequest, reportHelp, caseFilter } from './knowledge.js';
import { assignmentRequest, messengerAssignment } from './messenger-assignment.js';
import { reportReference } from '../../public/assets/conversation-actions.js';
import { officeCommand, workflowCopy, workflowTask } from './workflows.js';

const choice = (title, payload) => ({ content_type: 'text', title, payload });
const menuCommand = /^(?:bantay|menu|help|start|tulong|tabang|bisaya|cebuano|filipino|tagalog|english|kumusta|maayong adlaw|magandang araw)[ .!?]*$/i;
const assistantPrefix = /^(?:ask )?bantay\s*(?:[:,]\s*|\s+)/i;
const exactTask = /^(?:report|reports|my reports|my assignments|review reports|status|queue|dashboard|open cropwatch|conversations|maps?|mapa|monitoring|analytics|users|audit|notifications|profile|register|settings|support|knowledge|crop guides|CW-\d{1,12})[ .!?]*$/i;

export async function pageEvent(service, meta, { psid, id, time, message, control, referral }) {
  const args = { p_page: meta.pageId, p_psid: psid, p_event: id };
  const context = mutationData(await service.rpc('cw_messenger_context', args));
  if (!context) {
    console.info('CropWatch chat source=messenger result=duplicate-or-ineligible');
    return;
  }
  // Only fixed categories reach logs. Never log payloads, sender IDs or link challenges.
  const role = ['farmer','technician','administrator'].includes(context.role) ? context.role : 'guest';
  const record = (route, accepted) => {
    console.info(`CropWatch chat source=messenger role=${role} route=${route} result=${accepted ? 'accepted' : 'skipped'}`);
    return accepted;
  };
  return conversationTurn(service, meta, context, { args, psid, id, time, message, control, referral, record });
}

// The office composer shares the Page's language, commands and human handoff.
// Account-link challenges, pending case replies and assignment confirmations
// remain bound to the channel where the user chose them.
export async function officeReply(service, meta, actor, thread, { id, text, photo, subject }) {
  const context = mutationData(await service.rpc('cw_conversation_office_context', {
    p_actor: actor.id, p_page: meta.pageId, p_id: thread, p_message: id, p_start: subject !== null,
  }));
  if (!context) return null;
  const message = { text, attachments: photo ? [{}] : [] };
  const turn = await conversationTurn(service, meta, context, { message, inApp: true });
  if (!turn?.message) return null;
  return { ...turn, revision: context.revision, role: context.role };
}

async function conversationTurn(service, meta, context, { args, psid, id, time, message, control, referral, record, inApp }) {
  const typed = typeof message?.text === 'string' ? message.text.trim() : '';
  const hasFiles = Boolean(message?.attachments?.length);
  const { state, role } = context;
  const text = typed.replace(assistantPrefix, '').trim();
  const shortcuts = { report: 'report', reports: 'reports', threads: 'conversations', knowledge: 'knowledge', settings: 'profile' };
  const command = text.toLowerCase().replace(/[ .!?]+$/, '');
  const aliases = { queue: 'reports', status: 'reports', 'open cropwatch': 'dashboard', settings: 'profile' };
  const task = Object.hasOwn(shortcuts, control) ? shortcuts[control]
    : toolKeys.includes(command) ? command
      : Object.hasOwn(aliases, command) ? aliases[command] : workflowTask(text);
  const landing = control === 'assistant' || control === 'menu' || referral || menuCommand.test(typed);
  const office = control === 'human' || officeCommand.test(typed) || humanRequest.test(typed);
  const linking = control === 'link' || /^link[ .!?]*$/i.test(typed);
  const legacy = /^(?:unlink|confirm:[a-f\d-]{36})$/.test(control || '');
  const selectedThread = typeof control === 'string' && control.startsWith('thread:') && isUuid(control.slice(7));
  const assigning = assignmentRequest(text, control);
  if (inApp && (linking || legacy || assigning)) return null;
  const explicit = assigning || landing || linking || office || legacy || assistantPrefix.test(typed) || exactTask.test(typed)
    || selectedThread || /^view:\d{1,12}$/.test(control || '') || ['report','reports','threads','knowledge','settings'].includes(control);
  const inAssistant = state?.pageMode === 'bantay';
  const keepInOffice = state?.pageMode === 'office';
  const cropQuestion = /\b(why|what|how|ngano|unsa|paano|bakit|ano|kanus\w*)\b.*\b(crop|rice|corn|leaves|pest|pananim|palay|humay|mais|dahon|tanom|sakit|peste)\b/i.test(typed);
  const isQuestion = !hasFiles && (reportHelp.test(typed) || cropQuestion
    || (task && /^(?:how|where|paano|asa|unsaon|saan)\b/i.test(text)));
  const reply = !inApp && state?.replyTo && !control && !office && !landing && !linking && !assigning && !assistantPrefix.test(typed);
  if (!reply && !explicit && (keepInOffice || (!inAssistant && !isQuestion))) {
    // receive() has already derived a stable key for signed events missing a Meta mid.
    if (!inApp && (typed || hasFiles)) {
      return record('office', await inboxMessage(service, meta, psid, id, time, message, context));
    }
    return;
  }

  const preferred = /^english\b/i.test(typed) ? 'en' : /^(filipino|tagalog)\b/i.test(typed) ? 'fil' : state?.lang;
  const lang = /^english\b/i.test(typed) ? 'en' : language(typed, preferred);
  const copy = workflowCopy(lang);
  const session = { pageMode: 'bantay', lang };
  const connect = !context.actor || !role || context.guest ? [choice('Connect account', 'link')] : [];
  const officeButton = choice('Talk to staff', 'human');
  const reportButton = choice('Report a problem', 'report');
  const recordsButton = choice(role === 'technician' ? 'My assignments' : role === 'administrator' ? 'Review reports' : 'My reports', 'reports');
  const guidesButton = choice('Crop guides', 'knowledge');
  const canFile = role === 'farmer' || !role;
  const reference = reportReference(text) || (/^view:\d{1,12}$/.test(control || '') ? 'CW-'+control.slice(5) : null);
  const casesFor = async (ref, filter = ref ? 'all' : caseFilter(text)) => mutationData(await service.rpc('cw_bantay_cases', {
    p_actor: context.actor, p_reference: ref || null, p_filter: filter,
  }));
  const media = hasFiles && !inApp && !context.limited ? await readPageMessage(service,message) : null;
  const apply = async turn => {
    if (inApp) return turn;
    const params = { ...args, p_at: time, p_revision: context.revision, p_role: role, p_turn: turn };
    if (legacy || linking || context.limited) {
      return record(context.limited ? 'limited' : 'account', mutationData(await service.rpc('cw_messenger_turn',params)));
    }
    const result = mutationData(await service.rpc('cw_messenger_chat_turn',{
      ...params, p_text:media?.text ?? typed, p_photo:media?.photo ?? null,
    }));
    return record(selectedThread || reply ? 'case' : 'chat', result);
  };
  if (legacy) return apply({ action: 'legacy', legacy: control });
  if (context.limited) {
    return apply({ state:state || {}, ...(selectedThread || reply
      ? {message:'Please wait a minute, then select Reply to case again. Your message was not sent.'} : {}) });
  }
  if (selectedThread) return apply({selectThread:control.slice(7)});
  if (reply && (typed || media?.text || media?.photo)) return apply({action:'reply',state:{pageMode:'office',lang}});
  if (assigning) return messengerAssignment({ service, context, args, time, typed: text, control, session, apply });
  const techCases = role === 'technician' && context.actor ? await casesFor(reference, 'all') : null;
  const hasTechCase = role !== 'technician' || Boolean(techCases?.total);
  const techScope = hasTechCase && techCases?.cases?.length ? { cases: [techCases.cases[0].id] } : {};
  const menuActions = [
    ...(canFile ? [reportButton] : []), ...(hasTechCase && context.actor ? [recordsButton] : []),
    ...(role === 'administrator' ? [choice('Assign technician', 'assign')] : []),
    ...(role === 'technician' && !hasTechCase ? [] : [guidesButton]), officeButton, ...connect,
  ];
  if (linking) {
    return context.actor && role && !context.guest
      ? apply({ state: state || {}, message: copy.connected, path: hasTechCase ? toolsPath('conversations') : undefined, choices: menuActions, ...techScope })
      : apply({ action: 'link', state: state || {}, offer: randomBytes(32).toString('hex'), message: copy.link });
  }
  if (office) return apply({ state: { pageMode: 'office', lang }, message: copy.office, choices: [choice('Back to Bantay', 'assistant')] });
  if (landing) return apply({ state: session, message: hasTechCase ? copy.menu : copy.unassigned,
    path: hasTechCase ? toolsPath('conversations') : undefined, choices: menuActions, ...techScope });
  if (hasFiles) return apply({ state: session, message: hasTechCase ? copy.photo : copy.unassigned,
    path: hasTechCase ? toolsPath(role === 'farmer' ? 'report' : 'conversations') : undefined, choices: [officeButton, ...connect], ...techScope });

  if (role === 'technician' && !hasTechCase && (task || reference)) {
    return apply({ state: session, message: copy.unassigned || 'Case tools appear after an administrator assigns that report to you.',
      choices: [officeButton] });
  }
  const selectedTask = task === 'report' && role ? (canFile ? 'report' : 'reports') : task;
  if ((selectedTask && selectedTask !== 'knowledge') || reference) {
    const available = workspaceTools(role).some(([key]) => key === selectedTask);
    const guidance = selectedTask === 'report' ? copy.report : selectedTask === 'reports' ? copy.reports : copy.open;
    if ((selectedTask === 'reports' || reference) && context.actor && role && !context.guest) {
      const facts = techCases && (reference || caseFilter(text) === 'all') ? techCases : await casesFor(reference);
      const report = reference && facts.cases?.[0];
      const details = report ? report.reference_number + ' · ' + report.status
        : reference ? 'This report is unavailable to your account.' : copy.scope + ' · ' + facts.total;
      const path = report ? '/incidents/' + report.id + '#case-actions' : toolsPath('reports');
      const choices = [...(report && role === 'administrator' && report.unassigned
        ? [choice('Assign technician', 'assign:' + report.reference_number.slice(3))] : []),
      ...(!reference ? (facts.cases || []).slice(0,3).map(item => choice('View ' + item.reference_number, 'view:' + item.reference_number.slice(3))) : []),
      officeButton];
      return apply({ state: session, message: details + '\n' + copy.reports, path, choices,
        cases: report ? [report.id] : (facts.cases || []).slice(0,3).map(item => item.id) });
    }
    const message = role && !available ? copy.hidden : guidance;
    return apply({ state: session, message, path: !role || available ? toolsPath(selectedTask) : undefined,
      choices: [...(canFile && selectedTask === 'report' && context.actor ? [recordsButton] : []), officeButton, ...connect], ...techScope });
  }
  if (task === 'knowledge' || !text || text.length > 500) {
    return apply({ state: session, message: task === 'knowledge' ? copy.open : copy.menu,
      path: hasTechCase ? toolsPath(task || 'conversations') : undefined, choices: [officeButton, ...connect], ...techScope });
  }
  // General questions have no access to report records. Personal status is
  // handled above and scoped to the account linked by the two-sided flow.
  const answer = await answerQuestion({ config: meta.ai, service, question: text, preferredLanguage: lang });
  return apply({ state: session, message: 'Bantay · CropWatch\n' + answer.message,
    path: role === 'technician' && !hasTechCase ? undefined
      : answer.links?.find(link => link.href.startsWith('/knowledge/'))?.href || toolsPath('knowledge'),
    choices: [...(canFile ? [reportButton] : []), ...(hasTechCase && role === 'technician' ? [recordsButton] : []), officeButton], ...techScope });
}

