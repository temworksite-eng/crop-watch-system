import { randomBytes } from 'node:crypto';
import { mutationData } from '../errors.js';
import { inboxMessage } from '../messenger-inbox.js';
import { answerQuestion } from '../routes/bantay.js';
import { toolKeys, toolsPath, workspaceTools } from '../../public/assets/cropwatch-tools.js';
import { language, humanRequest, reportHelp, caseFilter } from './knowledge.js';
import { officeCommand, workflowCopy, workflowTask } from './workflows.js';

const choice = (title, payload) => ({ content_type: 'text', title, payload });
const menuCommand = /^(?:bantay|menu|help|start|tulong|tabang|bisaya|cebuano|filipino|tagalog|english|kumusta|maayong adlaw|magandang araw)[ .!?]*$/i;
const assistantPrefix = /^(?:ask )?bantay\s*(?:[:,]\s*|\s+)/i;
const exactTask = /^(?:report|reports|my reports|status|queue|dashboard|open cropwatch|conversations|maps?|mapa|monitoring|analytics|users|audit|notifications|profile|register|settings|support|knowledge|CW-\d{1,12})[ .!?]*$/i;

export async function pageEvent(service, meta, { psid, id, time, message, control, referral }) {
  const args = { p_page: meta.pageId, p_psid: psid, p_event: id };
  const context = mutationData(await service.rpc('cw_messenger_context', args));
  if (!context) return;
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
  const selectedThread = /^thread:[a-f\d-]{36}$/.test(control || '');
  const explicit = landing || linking || office || legacy || assistantPrefix.test(typed) || exactTask.test(typed)
    || selectedThread || ['report','reports','threads','knowledge','settings'].includes(control);
  const inAssistant = state?.pageMode === 'bantay';
  const keepInOffice = state?.pageMode === 'office';
  const cropQuestion = /\b(why|what|how|ngano|unsa|paano|bakit|ano|kanus\w*)\b.*\b(crop|rice|corn|leaves|pest|pananim|palay|humay|mais|dahon|tanom|sakit|peste)\b/i.test(typed);
  const isQuestion = !hasFiles && (reportHelp.test(typed) || cropQuestion);
  if (!explicit && (keepInOffice || (!inAssistant && !isQuestion))) {
    if (message?.mid) return inboxMessage(service, meta, psid, id, time, message, context);
    return;
  }

  const preferred = /^english\b/i.test(typed) ? 'en' : /^(filipino|tagalog)\b/i.test(typed) ? 'fil' : state?.lang;
  const lang = /^english\b/i.test(typed) ? 'en' : language(typed, preferred);
  const copy = workflowCopy(lang);
  const session = { pageMode: 'bantay', lang };
  const actions = [
    ...(role === 'farmer' || !role ? [choice('Report a problem', 'report')] : []),
    choice(role === 'technician' ? 'My assignments' : role === 'administrator' ? 'Review reports' : 'My reports', 'reports'),
    choice('Crop guides', 'knowledge'), choice('Talk to staff', 'human'),
    ...(!context.actor || context.guest ? [choice('Connect account', 'link')] : []),
  ];
  const apply = async turn => mutationData(await service.rpc('cw_messenger_turn', {
    ...args, p_at: time, p_revision: context.revision, p_role: role, p_turn: turn,
  }));
  if (legacy) return apply({ action: 'legacy', legacy: control });
  if (context.limited) return apply({ state: state || {} });
  if (linking) {
    return context.actor && role && !context.guest
      ? apply({ state: state || {}, message: copy.connected, path: toolsPath(), choices: actions })
      : apply({ action: 'link', state: state || {}, offer: randomBytes(32).toString('hex'), message: copy.link });
  }
  if (office) return apply({ state: { pageMode: 'office', lang }, message: copy.office, choices: [choice('Back to Bantay', 'assistant')] });
  if (landing) return apply({ state: session, message: copy.menu, path: toolsPath(), choices: actions });
  if (selectedThread) return apply({ state: session, message: copy.open, path: toolsPath('conversations'), choices: actions });
  if (hasFiles) return apply({ state: session, message: copy.photo, path: toolsPath(role === 'farmer' ? 'report' : 'conversations'), choices: actions });

  if (task && task !== 'knowledge') {
    const available = workspaceTools(role).some(([key]) => key === task);
    const guidance = task === 'report' && (!role || available) ? copy.report : task === 'reports' ? copy.reports : copy.open;
    if (task === 'reports' && context.actor && role && !context.guest) {
      const reference = text.match(/\bCW-\d{1,12}\b/i)?.[0]?.toUpperCase();
      const facts = mutationData(await service.rpc('cw_bantay_cases', {
        p_actor: context.actor, p_reference: reference || null, p_filter: reference ? 'all' : caseFilter(text),
      }));
      const report = reference && facts.cases?.[0];
      const details = report ? report.reference_number + ' · ' + report.status : copy.scope + ' · ' + facts.total;
      return apply({ state: session, message: details + '\n' + guidance, path: toolsPath(task), choices: actions,
        ...(report && { cases: [report.id] }) });
    }
    const message = role && !available ? copy.hidden + '\n' + guidance : guidance;
    return apply({ state: session, message, path: toolsPath(task), choices: actions });
  }
  if (task === 'knowledge' || !text || text.length > 500) {
    return apply({ state: session, message: task === 'knowledge' ? copy.open : copy.menu,
      path: toolsPath(task), choices: actions });
  }
  // General questions have no access to report records. Personal status is
  // handled above and scoped to the account linked by the two-sided flow.
  const answer = await answerQuestion({ config: meta.ai, service, question: text, preferredLanguage: lang });
  return apply({ state: session, message: 'Bantay · CropWatch\n' + answer.message,
    path: answer.links?.find(link => link.href.startsWith('/knowledge/'))?.href || toolsPath('knowledge'), choices: actions });
}

