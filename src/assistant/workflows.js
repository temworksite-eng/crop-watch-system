import { toolsPath, workspaceTools } from '../../public/assets/cropwatch-tools.js';

export const workflowIntent = [
  ['users', /\b(manage users|user management|accounts? and roles|mga account|mga gumagamit|mga tiggamit)\b/i],
  ['audit', /\b(audit|activity log|talaan ng aktibidad)\b/i],
  ['analytics', /\b(analytics|statistics|estadistika|report trends)\b/i],
  ['monitoring', /\b(map|maps|monitoring|mapa|pagmonitor)\b/i],
  ['notifications', /\b(notification[s]?|alert[s]?|abiso|pahibalo)\b/i],
  ['profile', /\b(profile|sign in|login|register|password|account settings|magrehistro|magparehistro|gumawa ng account|himo og account|maghimo ug account)\b/i],
  ['reports', /\b(CW-\d+|status|assignments?|queue|review reports|my reports|pending reports|case status|kalagayan|kahimtang|mga ulat ko|akong mga taho|mga gi-assign)\b/i],
  ['report', /\b(report|magulat|mag-ulat|iulat|magtaho|mag-report|mo-report|magsumbong|mosumbong|isumbong)\b/i],
  ['conversations', /\b(conversation[s]?|office inbox|messages?|mensahe|panag-istorya)\b/i],
  ['knowledge', /\b(knowledge center|crop guides?|mga giya|gabay sa pananim)\b/i],
  ['support', /\b(support|technical help|problema sa app)\b/i],
];

export const officeCommand = /^(?:office|staff|human|human help|agriculture office|talk to (?:staff|a person)|kausapin ang opisina|makausap ang opisina|makig-istorya sa opisina|makigstorya sa opisina)[ .!?]*$/i;
export const workflowTask = text => workflowIntent.find(([, pattern]) => pattern.test(text))?.[0];
const instructions = {
  en: {
    unassigned: 'Case tools appear after an administrator assigns that report to you.',
    menu: 'I’m Bantay. Ask about a crop in English, Filipino, or Bisaya. Type “office” to message staff, or open CropWatch for your tools.',
    office: 'Your next messages will go to the agriculture office. Type “Bantay” to return to the assistant.',
    report: 'Open the report form to describe the crop, symptoms, date and location. You can attach photos and review before submitting.',
    reports: 'Open Reports to check your cases, assignments and available actions.',
    open: 'Open CropWatch for this task. Sign in with your account or create a farmer account if you’re new.',
    link: 'Open the link to sign in or register. Then confirm the connection in this Messenger chat within 15 minutes.',
    connected: 'Your CropWatch account is connected. Connection commands stay out of chat history. Type “office” and send a message to see it in Conversations.',
    scope: 'Available reports',
    hidden: 'Use the account authorized for this task.',
    photo: 'Your attachment is in Conversations. Type “office” to talk to staff.',
  },
  fil: {
    unassigned: 'Lalabas ang mga tool ng kaso kapag itinalaga na sa iyo ng administrator ang ulat.',
    menu: 'Ako si Bantay. Magtanong tungkol sa pananim sa Filipino, Bisaya o Ingles. I-type ang “office” para makausap ang kawani, o buksan ang CropWatch para sa mga tool.',
    office: 'Mapupunta sa tanggapan ng agrikultura ang susunod mong mga mensahe. I-type ang “Bantay” para bumalik sa assistant.',
    report: 'Buksan ang form. Ilagay ang pananim, sintomas, petsa at lugar. Maaari kang maglakip ng larawan at suriin ang ulat bago ipadala.',
    reports: 'Buksan ang Mga Ulat para makita ang mga kaso, takdang gawain, at puwedeng gawin.',
    open: 'Buksan ang CropWatch para sa gawaing ito. Mag-sign in o gumawa ng account ng magsasaka kung bago ka.',
    link: 'Buksan ang link para mag-sign in o magrehistro. Kumpirmahin ang pagkonekta sa chat na ito sa loob ng 15 minuto.',
    connected: 'Nakakonekta na ang iyong CropWatch account. Hindi lalabas sa chat ang utos na pangkonekta. I-type ang “office” at magpadala ng mensahe para makita ito sa Conversations.',
    scope: 'Mga ulat na puwedeng makita',
    hidden: 'Gamitin ang account na may pahintulot sa gawaing ito.',
    photo: 'Nasa Conversations ang ipinadala mo. I-type ang “office” para makausap ang kawani.',
  },
  ceb: {
    unassigned: 'Makita nimo ang mga himan sa kaso kon itugyan na sa administrador kanimo ang taho.',
    menu: 'Ako si Bantay. Pangutana bahin sa tanom sa Bisaya, Filipino o Iningles. I-type ang “office” aron makig-istorya sa kawani, o ablihi ang CropWatch para sa mga himan.',
    office: 'Ang sunod nimong mga mensahe ipadala sa opisina sa agrikultura. I-type ang “Bantay” aron mobalik sa assistant.',
    report: 'Ablihi ang porma sa taho. Isulat ang tanom, mga sintomas, petsa ug lugar. Mahimo kang maglakip og litrato ug mosusi sa taho una ipadala.',
    reports: 'Ablihi ang mga taho aron makita ang imong mga kaso, buluhaton ug mga aksyon.',
    open: 'Ablihi ang CropWatch para ani nga buluhaton. Pag-sign in o paghimo og account sa mag-uuma kon bag-o ka.',
    link: 'Ablihi ang link aron mag-sign in o magparehistro. Kumpirmaha ang pagkonektar dinhi sa Messenger sulod sa 15 minutos.',
    connected: 'Konektado na ang imong CropWatch account. Dili makita sa chat ang sugo sa pagkonektar. I-type ang “office” ug pagpadala og mensahe aron makita kini sa Conversations.',
    scope: 'Mga taho nga imong makita',
    hidden: 'Gamita ang account nga adunay permiso ani nga buluhaton.',
    photo: 'Naa sa Conversations ang imong gipadala. I-type ang “office” aron makig-istorya sa kawani.',
  },
};

export const workflowCopy = lang => instructions[lang] || instructions.en;

export function workflowLink(task, role) {
  const tool = workspaceTools(role).find(([key]) => key === task);
  if (tool) return { label: tool[1], href: tool[2] };
  return { label: 'Open CropWatch', href: toolsPath(task) };
}
