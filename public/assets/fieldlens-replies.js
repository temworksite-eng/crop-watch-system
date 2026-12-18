import { coachCopy, evidenceCues } from './fieldlens-coach.js';

// The case API orders actions newest first. A farmer reply returns a case to
// the stage that requested it. Never search past a newer request or a reply.
export function replyRound({incident,assignment,actions=[],fieldlens},profile){
  if(!profile?.id || !incident?.farmer_id || fieldlens?.study)return null;
  const farmer=profile.role==='farmer' && profile.id===incident.farmer_id &&
    incident.status==='Needs More Information';
  const technician=profile.role==='technician' && profile.id===assignment?.technician_id &&
    ['Under Investigation','Verified'].includes(incident.status);
  if(!farmer && !technician)return null;

  const relevant=actions.filter(a=>a.action_type==='request_info'||a.action_type==='clarify');
  const request=relevant[farmer?0:1];
  if(!request?.id || !request.actor_id || request.action_type!=='request_info' || request.visibility!=='farmer' ||
     request.actor_role!=='technician' || request.status_before!=='Under Investigation' ||
     request.status_after!=='Needs More Information' || !request.message?.trim())return null;
  if(farmer)return {request,reply:null,photos:0};
  const reply=relevant[0];
  if(!reply?.id || reply.action_type!=='clarify' || reply.visibility!=='farmer' ||
     reply.actor_role!=='farmer' || reply.actor_id!==incident.farmer_id ||
     reply.status_before!=='Needs More Information' || reply.status_after!=='Under Investigation' ||
     !(Date.parse(reply.created_at)>Date.parse(request.created_at)))return null;
  const photos=(fieldlens?.views||[]).filter(view=>view.reply && view.actionId===reply.id).length;
  return {request,reply,photos};
}

export function guidedRound(data,profile){
  return data.fieldlens?.enabled && data.fieldlens.replies ? replyRound(data,profile) : null;
}

const rules={
  part:/\b(which part|what part|plant parts?|part of the plant|where on|where do you see|which leaves|which leaf|bahagi ng|aling bahagi|saang bahagi|unsang bahin|asa dapit)\b/iu,
  change:/\b(colou?r|marks?|damage|symptoms?|what (?:has )?changed|what (?:does it|do they) look like|what do you see|what (?:can|did) you (?:see|notice|observe)|kulay|marka|pinsala|sintomas|ilarawan ang nagbago|kolor|kadaot|ihulagway ang nausab|pagbabago|kausaban)\b/iu,
  extent:/\b(how many|how much|how far|how widespread|how large|how big|number of|spread(?:ing)?|extent|affected area size|percentage|ilan|ilang|gaano kalawak|dami ng|kumakalat|pila|kadaghan|kalapad|mikaylap|nagkatag)\b/iu,
  time:/\b(when|how long|what date|which day|what day|date observed|first noticed|kailan|gaano katagal|anong araw|petsa|kanus-a|kanusa|unsa nga adlaw|unsa kadugay)\b/iu,
  photo:/\b(photos?|pictures?|pic|image[s]?|photographs?|larawan|retrato|litrato|hulagway|kuhaa og litrato)\b/iu,
};
const photoDeclined=/\b(no (?:new )?(?:photo|picture)|without (?:a )?photo|do not (?:send|attach)|don't (?:send|attach)|hindi (?:na )?kailangan|huwag|ayaw|dili (?:na )?kinahanglan)\b/iu;
// A duration asks about time, even when it starts with "how many".
const duration=/\b(?:how many|ilang|pila(?: ka)?)\s+(?:hours?|days?|weeks?|months?|oras|araw|linggo|buwan|adlaw|semana|bulan)\b/giu;
const languages=['en','fil','ceb'];
const templates=languages.map(lang=>coachCopy(lang));
const clean=value=>value.toLowerCase().replace(/\s+/gu,' ').trim();
const sentences=value=>value.replace(/([.?!])\s+/gu,'$1\n').split(/[\n;]+/u).map(clean).filter(Boolean);
const templateKeys=new Map();
for(const c of templates){
  for(const key of ['part','change','extent','photo'])templateKeys.set(clean(c[key+'Ask']),key);
}

// Match the authored Phase 20 questions exactly, then suggest topics for
// technician-written requests. Preserve the original wording for human review.
export function replyTopics(message){
  const topics=new Set();
  for(const line of sentences(message)){
    if(templates.some(c=>clean(c.request)===line))continue;
    const key=templateKeys.get(line);
    if(key){topics.add(key);continue;}
    let recognized=false;
    const words=line.replace(duration,'when');
    for(const [topic,pattern] of Object.entries(rules)){
      if(!pattern.test(words) || (topic==='photo' && photoDeclined.test(words)))continue;
      topics.add(topic);
      recognized=true;
    }
    if(!recognized)topics.add('manual');
  }
  return topics.size?[...topics]:['manual'];
}

const timeMention=[
  /\b(today|yesterday|tonight|this morning|last (?:night|week|month)|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/iu,
  /\b(ngayon|kahapon|kanina|noong|kagabi|nakaraang|karon|gahapon|kagahapon|ganina|kagabii|miaging|lunes|martes|miyerkules|huwebes|biyernes|sabado|linggo|domingo)\b/iu,
  /\b(\d+|one|two|three|four|five|isa|dalawa|tatlo|apat|lima|usa|duha|tulo|upat)(ng|g)?\s+(ka\s+)?(days?|hours?|weeks?|months?|oras|araw|linggo|buwan|adlaw|semana|bulan)\b/iu,
  /\b(\d{1,4}[/-]\d{1,2}[/-]\d{1,4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})\b/iu,
];

export function replyChecklist(request,text,photos,lang){
  const c=replyCopy(lang);
  // Quoting the technician's own question is not evidence in the reply.
  const asked=new Set(sentences(request));
  const answer=sentences(text).filter(line=>!asked.has(line)).join(' ');
  const topics=replyTopics(request);
  const cues={...evidenceCues(answer),time:timeMention.some(pattern=>pattern.test(answer)),photo:photos>0};
  // Interpret an unqualified count only if there is just one possible text topic.
  if(topics.includes('extent') && topics.every(k=>k==='extent'||k==='photo') && /^\d{1,6}[.!]?$/u.test(answer)){
    cues.extent=true;
  }
  return topics.map(key=>{
    const present=cues[key]===true;
    return {key,present,title:c[key],hint:c[key+'Hint'],
      status:key==='manual'?c.manualReview:present?(key==='photo'?c.attached:c.found):c.check};
  });
}

const labels={
  guide:['FieldLens · Reply guide','FieldLens · Gabay sa pagsagot','FieldLens · Giya sa pagtubag'],
  review:['FieldLens · Latest reply','FieldLens · Pinakabagong sagot','FieldLens · Pinakabag-ong tubag'],
  question:['Technician’s request','Hiling ng tekniko','Hangyo sa teknisyan'],
  response:['Farmer’s reply','Sagot ng magsasaka','Tubag sa mag-uuma'],
  help:['Optional hints update as you type. Use your own words. If you’re unsure, say so.',
    'Nagbabago ang mga gabay habang sumusulat ka. Sarili mong salita ang gamitin. Sabihin kung di ka tiyak.',
    'Mausab ang giya samtang magsulat ka. Gamita ang imong kaugalingong mga pulong. Isulti kon dili ka sigurado.'],
  compare:['Only this reply and its new photos are checked. Read both messages and inspect the photos before deciding.',
    'Ang sagot na ito at mga bagong larawan lang ang sinuri. Basahin ang dalawang mensahe at suriin ang mga larawan bago magpasya.',
    'Kini nga tubag ug bag-ong mga litrato ra ang gisusi. Basaha ang duha ka mensahe ug susiha ang mga litrato sa dili pa mohukom.'],
  timeline:['View reply in timeline','Tingnan ang sagot sa talaan','Tan-awa ang tubag sa talaan'],
  partHint:['Name the part you checked, such as the leaf, stem or fruit.',
    'Sabihin kung dahon, tangkay, bunga o iba pang bahagi ang sinuri mo.',
    'Isulti kon dahon, tukog, bunga o laing bahin ang imong gisusi.'],
  changeHint:['Describe the color, marks or damage you saw.',
    'Ilarawan ang kulay, marka o pinsalang nakita mo.','Ihulagway ang kolor, marka o kadaot nga imong nakita.'],
  extentHint:['Give a rough count with a unit, such as plants or rows.',
    'Tantiyahin kung ilang halaman o hanay ang apektado.','Banabanaa kon pila ka tanom o laray ang apektado.'],
  time:['When it started','Kailan nagsimula','Kanus-a nagsugod'],
  timeHint:['Say when you first noticed it. An approximate day is fine.',
    'Kailan mo unang napansin? Maaari ang tinatayang araw.','Kanus-a nimo unang namatikdan? Mahimo ra ang banabanang adlaw.'],
  photo:['New reply photo','Bagong larawan sa sagot','Bag-ong litrato sa tubag'],
  photoHint:['Use the camera or gallery below if you can. Check the requested view before sending.',
    'Kung maaari, gumamit ng kamera o gallery sa ibaba. Suriin ang hinihinging anggulo bago ipadala.',
    'Kon mahimo, gamita ang kamera o gallery sa ubos. Susiha ang gipangayong anggulo una ipadala.'],
  manual:['Other details','Ibang detalye','Ubang mga detalye'],
  manualHint:['Check the original message for any other questions.',
    'Basahin muli ang mensahe para sa iba pang tanong.','Basaha pag-usab ang mensahe alang sa ubang pangutana.'],
  manualReview:['Review manually','Suriin mismo','Susiha mismo'],
  images:['New photos','Mga bagong larawan','Bag-ong mga litrato'],
};

export function replyCopy(lang){
  const index=languages.indexOf(lang);
  return {...coachCopy(lang),...Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[index]||v[0]]))};
}
