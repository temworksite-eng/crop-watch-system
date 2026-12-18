import { photoTips, questionForSign, suggestQuestion } from './fieldlens.js';
import { rice, topics } from './fieldlens-study.js';

// Suppress at the crop level, without querying participation or exposing a study arm.
export function canCoach(crop,scope,protectRice=false){
  if(typeof crop!=='string'||!crop.trim()||!['all','non-rice'].includes(scope))return false;
  return !rice(crop) || (scope==='all' && !protectRice);
}

const languages=['en','fil','ceb'];
const prompts=languages.flatMap(lang=>topics.map(topic=>questionForSign(topic,lang).toLowerCase()));
// These cues detect mentions. They never estimate severity or confirm a symptom.
const parts=[
  /\b(leaf|leaves|stalks?|stems?|branch(es)?|bark|roots?|flowers?|fruits?|grains?|ears?|cobs?|trunks?|pods?|shoots?|tips?|buds?|underside|kernels?|whole plant|tubers?)\b/iu,
  /\b(dahon|tangkay|sanga|ugat|gamot sa tanom|gamut|puno|bunga|butil|bulaklak|bulak|usbong|punoan|tukog|liso|saha|balat|panit)\b/iu,
];
const changes=[
  /\b(spots?|dots?|patch(es)?|holes?|wilt\w*|yellow\w*|droop\w*|brown\w*|black|white|red|pale|curled|curling|torn|mold|mould|dry|drying|dried|rott\w*|rot|chewed|insects?|worms?|larvae|eggs?|sticky|streaks?|marks?)\b/iu,
  /\b(batik|tuldok|mantsa|pantal|butas|buslot|lungag|punit|dilaw|naninilaw|nanilaw|dalag|nagkadalag|lanta|nalalanta|nalanta|nalaya|naglaylay|laylay|itom|itim|maputi|puti|kayumanggi|pula|tuyo|natuyo|bulok|nabulok|dunot|nadunot|kinain|gikaon|uod|ulod|insekto|kulisap)\b/iu,
];
const extent=[
  /\b(one|two|three|four|five|six|seven|eight|nine|ten|several|many|some|few|most|all|single|nearby|other|neighboring|neighbouring|\d+)\s+(affected\s+)?(plants?|trees?|seedlings?|rows?|plots?|hills?|leaves|leaf|stems?|fruits?|hectares?|patches)\b/iu,
  /\b(isa|dalawa|tatlo|apat|lima|ilan|marami|kakaunti|lahat|ilang|iilan|usa|duha|tulo|upat|daghan|pila|tanan|\d+)(ng|g|ka)?\s+(?:(sa|ka|nga|na|mga)\s+){0,3}(halaman|puno|punoan|tanim|tanom|hilera|hanay|laray|dahon|punla|bunga)\b/iu,
  /\b(kumakalat|lumalawak|kumalat|mikaylap|nagkatag|nagkadaghan|nikaylap|spreading|widespread|throughout|isolated|entire field|buong bukid|tibuok uma)\b/iu,
  /\b\d+\s*(%|percent\b|(?:out\s+)?of\s+\d+\b|sa\s+\d+\b)/iu,
];

// The question itself must never count as the farmer's answer. Strip known
// prompt text even if the answer was edited or erased after insertion.
export function evidenceCues(description=''){
  let text=description.normalize('NFC').toLowerCase().replace(/\s+/gu,' ');
  for(const prompt of prompts)text=text.replaceAll(prompt,' ');
  const mentioned=patterns=>patterns.some(pattern=>pattern.test(text));
  const visible=mentioned(changes);
  const question=visible?null:suggestQuestion(text,'en');
  return {
    part:mentioned(parts),
    change:visible||!!(question && question!==questionForSign('other')),
    extent:mentioned(extent),
  };
}

// The coach sees only text the farmer actually submitted and the existing set
// of farmer photos. Staff messages and review notes never supply missing details.
export function technicianCues(data,profile){
  const {incident,assignment,fieldlens}=data;
  if(!fieldlens?.enabled || !fieldlens.coach || fieldlens.study || profile.role!=='technician' ||
     !profile.id || profile.id!==assignment?.technician_id ||
     !['Assigned','Under Investigation'].includes(incident.status))return null;
  const replies=(data.actions||[]).filter(a=>a.action_type==='clarify' && a.visibility==='farmer' &&
    a.actor_role==='farmer' && a.actor_id===incident.farmer_id).map(a=>a.message);
  const earlier=(data.history||[]).filter(h=>!h.case_action_id && h.actor_role==='farmer' &&
    h.changed_by===incident.farmer_id && h.from_status==='Needs More Information').map(h=>h.remarks);
  return {...evidenceCues([incident.description,incident.symptoms,...replies,...earlier].filter(Boolean).join('\n')),
    photo:!!fieldlens.views?.length};
}

export function evidenceRequest(cues,selected,language){
  const c=coachCopy(language);
  const questions=['part','change','extent','photo'].filter(k=>cues?.[k]===false && selected.includes(k));
  return questions.length ? [c.request,...questions.map(k=>c[k+'Ask'])].join(' ') : '';
}

const words={
  title:['FieldLens · Evidence coach','FieldLens · Gabay sa ebidensya','FieldLens · Giya sa ebidensiya'],
  note:['Optional checks on this device. Add only what you observed. You can send the report as it is.',
    'Opsyonal ang pagsusuri sa device na ito. Idagdag lang ang nakita mo. Maaari nang ipadala ang ulat.',
    'Opsyonal ang pagsusi sa imong device. Idugang lang ang nakita nimo. Mahimo nang ipadala ang taho.'],
  part:['Plant part','Bahagi ng halaman','Bahin sa tanom'],
  change:['Visible change','Nakikitang pagbabago','Nakitan nga kausaban'],
  extent:['How widespread','Lawak ng apektado','Gidak-on sa apektado'],
  photo:['Farmer photo','Larawan ng magsasaka','Litrato sa mag-uuma'],
  partAsk:['Which part looks different, such as the leaf, stem or fruit?','Aling bahagi ang nagbago, gaya ng dahon, tangkay o bunga?','Unsang bahin ang nausab, sama sa dahon, tukog o bunga?'],
  changeAsk:['What color, marks or damage can you see?','Anong kulay, marka o pinsala ang nakikita mo?','Unsang kolor, marka o kadaot ang imong nakita?'],
  extentAsk:['About how many plants or rows show this change?','Mga ilang halaman o hanay ang may ganitong pagbabago?','Mga pila ka tanom o laray ang adunay ingon niini nga kausaban?'],
  photoAsk:['If possible, add a clear photo of the affected part.','Kung maaari, magdagdag ng malinaw na larawan ng apektadong bahagi.','Kon mahimo, pagdugang og klarong litrato sa apektadong bahin.'],
  found:['Mention found','May banggit','Adunay gihisgotan'],
  attached:['Attached','Nakalakip','Gilakip'],
  check:['Check','Suriin','Susiha'],
  edit:['Edit observation','Baguhin ang obserbasyon','Usba ang obserbasyon'],
  photos:['Photo check','Suri sa larawan','Pagsusi sa litrato'],
  manage:['Review attachments','Suriin ang kalakip','Susiha ang gilakip'],
  add:['Add a photo','Magdagdag ng larawan','Pagdugang og litrato'],
  manual:['No local check available. Inspect this photo yourself.','Hindi masuri sa device. Suriin mismo ang larawan.','Dili masusi sa device. Susiha ang litrato sa imong kaugalingon.'],
  checking:['Checking on this device…','Sinusuri sa device…','Gisusi sa device…'],
  focus:['Check that the affected part is in focus.','Tiyaking malinaw ang apektadong bahagi.','Siguroha nga klaro ang apektadong bahin.'],
  dark:['Very dark. Try more light.','Napakadilim. Subukan sa mas maliwanag na lugar.','Ngitngit kaayo. Sulayi sa mas hayag nga lugar.'],
  glare:['Very bright. Try reducing glare.','Napakaliwanag. Bawasan ang silaw.','Hayag kaayo. Sulayi pagpakunhod sa silaw.'],
  detail:['Little detail visible. Check focus or move closer.','Kaunti ang malinaw na detalye. Ayusin ang pokus o lumapit.','Gamay ra ang klarong detalye. Susiha ang pokus o duol gamay.'],
  video:['Videos need a manual check.','Suriin mismo ang mga video.','Susiha mismo ang mga video.'],
  staff:['FieldLens · Evidence review','FieldLens · Pagsusuri ng ebidensya','FieldLens · Pagsusi sa ebidensiya'],
  verify:['Check the report, replies and photos yourself. A mention can be incomplete. These hints do not verify a case.',
    'Suriin ang ulat, sagot at mga larawan. Maaaring kulang ang nabanggit. Hindi nagpapatunay ng kaso ang mga pahiwatig.',
    'Susiha ang taho, tubag ug mga litrato. Mahimong kulang ang gihisgotan. Dili kini pamatuod sa kaso.'],
  choose:['Select only the details you still need. Review the editable request before sending.',
    'Piliin lamang ang kailangang detalye. Suriin at baguhin ang hiling bago ipadala.',
    'Pilia lang ang gikinahanglang detalye. Susiha ug usba ang hangyo una ipadala.'],
  request:['Please clarify what you observed.','Pakilinaw ang iyong naobserbahan.','Palihog ipatin-aw ang imong nakita.'],
  draft:['Draft evidence request','Gumawa ng burador ng hiling','Paghimo og burador sa hangyo'],
  keep:['Finish your current draft first. Your message was kept.','Tapusin muna ang burador. Nananatili ang mensahe mo.','Humana una ang burador. Nagpabilin ang imong mensahe.'],
  ready:['Review the draft under Case actions. Nothing has been sent.','Suriin ang burador sa mga aksyon sa kaso. Wala pang naipadala.','Susiha ang burador sa mga lakang sa kaso. Wala pay napadala.'],
};
export function coachCopy(language){
  const i=languages.indexOf(language);
  return Object.fromEntries(Object.entries(words).map(([key,row])=>[key,row[i]||row[0]]));
}

export function cueRows(cues,c){
  return Object.entries(cues).map(([key,present])=>({
    key,present,title:c[key],status:present?(key==='photo'?c.attached:c.found):c.check,
    question:present?'':c[key+'Ask'],
  }));
}

export function photoCheck(hint,c){
  if(hint===null)return c.checking;
  for(const [key,tip] of Object.entries(photoTips))if(hint===tip)return c[key];
  return c.manual;
}
