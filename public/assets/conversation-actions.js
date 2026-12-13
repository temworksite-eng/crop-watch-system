import { workspaceTools } from './cropwatch-tools.js';

export const reportReference = text => text?.match(/\bCW-\d{1,12}\b/i)?.[0].toUpperCase() || null;

const intents = [
  ['assign', /\b(?:assign|reassign|transfer|italaga|itugyan|i-assign)\b/i],
  ['case', /\b(?:CW-\d+|case|status|progress|track|reports|assignment[s]?|investigat\w*|verify|assessment|resolve|update|assign|review|kahimtang|kalagayan|kumusta na|mga taho|mga ulat)\b/i],
  ['report', /\b(?:report|iulat|mag-ulat|pag-ulat|magtaho|pagtaho|mo-report|sumbong)\b/i],
  ['knowledge', /\b(?:crop|rice|corn|leaves|pest|leaf|pananim|palay|humay|mais|dahon|tanom|sakit|peste|guide[s]?|knowledge|photos?|litrato|larawan)\b/i],
  ['support', /\b(?:help|support|feedback|tulong|tabang|contact)\b/i],
  ['monitoring', /\b(?:monitoring|map[a]?|lokasyon)\b/i],
  ['profile', /\b(?:profile|password|account|register|login|sign in|magrehistro)\b/i],
  ['users', /\b(?:users|manage accounts)\b/i],
  ['analytics', /\b(?:analytics|statistics|estadistika)\b/i],
  ['notifications', /\b(?:notifications?|alerts?|pahibalo|abiso)\b/i],
  ['audit', /\b(?:audit|activity log)\b/i],
  ['dashboard', /\b(?:dashboard|workspace)\b/i],
  ['conversations', /\b(?:conversation[s]?|office inbox)\b/i],
];

export function messageActions(role, text = '', cases = []) {
  const intent = intents.find(([, match]) => match.test(text))?.[0];
  const ref = reportReference(text);
  const report = ref ? cases.find(item => item.reference_number === ref) : cases.length === 1 ? cases[0] : undefined;
  if (role === 'technician') {
    if (!cases.length || !intent) return [];
    const tool = workspaceTools(role).find(([key]) => ['knowledge','support','notifications','profile'].includes(intent) && key === intent);
    if (tool) return [{ label:tool[1], href:tool[2] }];
    return report ? [{ label: 'Open assigned case', href: '/incidents/' + report.id + '#case-actions' }]
      : [{ label: 'My assignments', href: '/technician/reports' }];
  }
  if (['case', 'assign', 'report'].includes(intent)) {
    const actions = [];
    if (role === 'administrator' && cases.some(item => item.assignable)) {
      actions.push({ label: 'Assign technician', action: 'assign' });
    }
    if (report && (role !== 'farmer' || intent !== 'report' || ref)) {
      actions.push({ label: 'View report', href: '/incidents/' + report.id });
    }
    if (role === 'farmer' && intent === 'report') {
      actions.push({ label: 'Report a problem', href: '/farmer/report' });
    }
    if (!report || role === 'farmer') {
      actions.push(role === 'farmer' ? { label: 'My reports', href: '/farmer/reports' }
        : { label: 'Review reports', href: '/administrator/reports' });
    }
    return actions;
  }
  const tool = workspaceTools(role).find(([key]) => key === intent);
  return tool ? [{ label: intent === 'knowledge' ? 'Crop guides' : tool[1], href: tool[2] }] : [];
}
