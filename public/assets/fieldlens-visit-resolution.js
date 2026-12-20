// Philippine calendar days come from the server, even on a phone abroad.
import { dateRequestModel } from './fieldlens-date-request.js';

export const resolutionSteps=['contact','review','office'];
const stages=['open','planned','reported','resolved','reopened'];
const copy={
  title:['Visit follow-up','Follow-up sa pagbisita','Follow-up sa pagbisita'],
  help:['This plan concerns the feedback only. The completed visit and report stay unchanged.',
    'Para lang ito sa tugon. Hindi mababago ang natapos na pagbisita o ulat.',
    'Para lang kini sa tubag. Dili mausab ang nahuman nga pagbisita o taho.'],
  queue:['Open follow-ups','Mga bukas na follow-up','Mga bukas nga follow-up'],
  late:['Overdue','Lampas na sa takda','Lapás na sa takda'],
  open:['Waiting for a plan','Naghihintay ng plano','Naghulat sa plano'],
  planned:['Step planned','May plano na','Adunay plano'],
  reported:['Awaiting farmer confirmation','Hinihintay ang kumpirmasyon ng magsasaka','Naghulat sa kumpirmasyon sa mag-uuma'],
  resolved:['Farmer confirmed resolution','Kinumpirma ng magsasaka na nalutas na','Gikumpirma sa mag-uuma nga nasulbad na'],
  reopened:['Farmer needs more help','Kailangan pa ng tulong ng magsasaka','Nanginahanglan pa og tabang ang mag-uuma'],
  contact:['Contact the farmer','Kausapin ang magsasaka','Kontaka ang mag-uuma'],
  review:['Review visit records','Suriin ang mga tala ng pagbisita','Susiha ang mga rekord sa pagbisita'],
  office:['Consult the office','Kumonsulta sa tanggapan','Konsultaha ang opisina'],
  previous:['Previous step','Nakaraang hakbang','Miaging lakang'],
  choose:['Next step','Susunod na hakbang','Sunod nga lakang'],
  due:['Due date','Takdang petsa','Takdang petsa'],
  date:['Choose a date','Pumili ng petsa','Pagpili og petsa'],
  plan:['Share plan','Ibahagi ang plano','Ipaambit ang plano'],
  report:['Report step completed','Iulat na natapos ang hakbang','Itaho nga nahuman ang lakang'],
  resolve:['My concern is resolved','Nalutas na ang problema ko','Nasulbad na ang akong problema'],
  reopen:['I still need help','Kailangan ko pa ng tulong','Kinahanglan pa nako og tabang'],
  confirm:['Send this update to the other participant?','Ipadala ang balita sa kausap?','Ipadala kini nga balita sa kauban?'],
  done:['Only continue if you carried out this step. The farmer decides whether the concern is resolved.',
    'Magpatuloy lang kung ginawa mo na ang hakbang. Ang magsasaka ang magpapasya kung nalutas na ang problema.',
    'Padayon lang kon nahimo na nimo ang lakang. Ang mag-uuma ang mohukom kon nasulbad na ang problema.'],
  reply:['The technician reported this step completed. Did it address your concern?',
    'Iniulat ng tekniko na tapos na ang hakbang. Nalutas ba ang problema mo?',
    'Giingon sa teknisyan nga nahuman na ang lakang. Nasulbad ba ang imong problema?'],
  loading:['Loading follow-up…','Kinukuha ang follow-up…','Gikuha ang follow-up…'],
  error:['Follow-up unavailable. Refresh feedback to try again.','Hindi makuha ang follow-up. I-refresh ang tugon.','Dili makuha ang follow-up. I-refresh ang tubag.'],
  stale:['The request changed. Refresh feedback before continuing.','Nagbago ang kahilingan. I-refresh muna ang tugon.','Nausab ang hangyo. I-refresh una ang tubag.'],
};

export function resolutionCopy(lang) {
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return Object.fromEntries(Object.entries(copy).map(([key,text])=>[key,text[i]]));
}
function dayNumber(day) {
  if (typeof day!=='string' || !/^\d{4}-\d\d-\d\d$/.test(day)) return NaN;
  const n=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(n) && new Date(n).toISOString().slice(0,10)===day?n:NaN;
}
export function resolutionLabel(row,lang,date) {
  if (!stages.includes(row?.stage)) return '';
  const c=resolutionCopy(lang);
  const due=row.stage==='planned' && Number.isFinite(dayNumber(row.due));
  return [c[row.stage],due?c[row.due<row.today?'late':'due']+' · '+date(row.due):''].filter(Boolean).join(' · ');
}
export function resolutionQueue(count,late,lang) {
  const c=resolutionCopy(lang);
  return c.queue+' ('+count+')'+(late?' · '+c.late+' ('+late+')':'');
}
export function resolutionModel(data,feedback,visit,role) {
  const {visitRevision,feedbackRevision,revision,stage,step,due,updated,today}=data;
  const start=dayNumber(today);
  if (!feedback?.acknowledged || !feedback.requested || !['farmer','technician','administrator'].includes(role) ||
      !Number.isFinite(start) || !Number.isFinite(Date.parse(updated)) || !stages.includes(stage) ||
      !Number.isSafeInteger(revision) || revision<0 || (revision===0)!==(stage==='open') ||
      (stage==='open'?step!==null || due!==null:!resolutionSteps.includes(step) || !Number.isFinite(dayNumber(due))))
    throw new Error('Invalid visit follow-up.');
  if (data.day!==visit.day || visitRevision!==visit.revision || feedbackRevision!==feedback.revision) return null;
  const tech=role==='technician',farmer=role==='farmer';
  const plan=tech && ['open','planned','reopened'].includes(stage);
  const dates=plan?Array.from({length:31},(_,i)=>new Date(start+i*86400000).toISOString().slice(0,10)):[];
  return {visitRevision,feedbackRevision,revision,stage,step,due,updated,today,dates,plan,
    dateRequest:data.deadlineGuide===true?dateRequestModel(data,role):null,
    preferredDates:farmer && data.preferredDates===true && data.deadlineGuide===true && stage==='planned',
    dateRequestUnavailable:data.dateRequestUnavailable===true,
    deadlineGuide:data.deadlineGuide===true && (plan || stage==='planned'),
    report:tech && stage==='planned',resolve:farmer && stage==='reported',
    reopen:farmer && ['reported','resolved'].includes(stage)};
}

export function resolutionRequest(model,action,step,due) {
  if (!model || !['plan','report','resolve','reopen'].includes(action) || !model[action]) return null;
  if (action==='plan' && (!resolutionSteps.includes(step) || !model.dates.includes(due) ||
      (model.stage==='planned' && model.step===step && model.due===due))) return null;
  const {visitRevision,feedbackRevision,revision}=model;
  return {action,visitRevision,feedbackRevision,revision,...(action==='plan'?{step,due}:{})};
}

export function resolutionPrompt(c,action,model,step,due,date) {
  if (action==='plan') return [c[step],date(due),c.confirm].join(' · ');
  if (action==='report') return c[model.step]+' · '+c.done;
  return c.confirm;
}
