import { questionForSign, suggestQuestion } from './fieldlens.js';

export const studyRoot='/fieldlens/study';
export const rice=crop=>/^(rice|palay|humay)$/i.test(crop.trim());
export const topics=['other','spots','holes','yellow','wilt'];
export const outcomes=['complete','missing','mandatory'];
export const choices=[...topics,'none'];
export const joinStudy=lang=>({action:'join',protocol:'rice-v1',lang});

// The API receives only bounded categories computed before the answer, never draft text.
export function observation(trial,text,lang) {
  const note=text.trim();
  const question=suggestQuestion(note,lang);
  if(!question) return null;
  const topic=topics.find(key=>questionForSign(key,lang)===question);
  const detail=note.length<40?'short':note.length<100?'medium':'long';
  return {action:'show',trial,lang,topic,detail};
}

export function studyPrompt(entry,text,lang){
  const original=suggestQuestion(text,lang);
  if(!entry?.trial || !original) return original;
  return entry.question ? questionForSign(entry.question,lang) : null;
}

const words={
  about:['Optional · How the study works','Opsyonal · Paano ang pag-aaral','Boluntaryo · Unsaon ang pagtuon'],
  measures:['How to read these results','Paano basahin ang mga resulta','Unsaon pagbasa sa resulta'],
  comparison:['Model versus standard','Modelo kumpara sa karaniwan','Modelo itandi sa kasagaran'],
  title:['FieldLens · Rice question study','FieldLens · Pag-aaral ng tanong sa palay','FieldLens · Pagtuon sa pangutana sa humay'],
  invite:['Optional. Help us learn which question saves a follow-up. We randomly assign a standard or tailored question and keep the same group for repeat reports. We link your account and draft IDs, language, topic, length range, timing and technician choices to evaluate and train a test model. No photo or text is copied into the study. You can skip it, leave below or erase all study data in My reports. Your report and service stay the same.',
    'Opsyonal. Alamin natin kung aling tanong ang nakababawas ng follow-up. Sapalarang pipili ng karaniwan o iniangkop na tanong. Mananatili ang pangkat mo sa mga susunod na ulat. Gagamitin ang ID ng account at draft, wika, paksa, saklaw ng haba, oras at sagot ng tekniko para suriin at sanayin ang pansubok na modelo. Walang kokopyahing larawan o teksto. Puwedeng lumaktaw, umalis dito o burahin ang lahat ng datos ng pag-aaral sa Mga ulat ko. Hindi maaapektuhan ang ulat at serbisyo.',
    'Boluntaryo. Atong tan-awon unsang pangutana ang makapamenos sa sunod nga pagkontak. Random ang pagpili sa kasagaran o gipahaom nga pangutana. Pareho ang grupo sa sunod nga mga taho. Gamiton ang ID sa account ug draft, pinulongan, hilisgutan, gitas-on, oras ug tubag sa teknisyan sa pagsusi ug pagbansay sa modelo. Walay kopya sa hulagway o teksto. Puwede molaktaw, mobiya dinhi o papason ang tanang datos sa pagtuon sa Akong mga taho. Dili maapektuhan ang taho ug serbisyo.'],
  join:['I agree · Join for this report','Sumasang-ayon ako · Isali ang ulat','Mouyon ko · Iapil kining taho'],
  joined:['Study joined. Write your observation, then request one optional question. You may submit without it.','Kasali ka na. Isulat ang obserbasyon at humingi ng isang opsyonal na tanong. Puwede pa ring magsumite kahit wala ito.','Apil ka na. Isulat ang nakita ug pangayo og usa ka pangutana. Mahimo gihapon kang mosumite bisan wala kini.'],
  show:['Show my question','Ipakita ang tanong','Ipakita ang pangutana'],
  asked:['Study question ready. Answering is optional.','Handa na ang tanong. Opsyonal ang pagsagot.','Andam na ang pangutana. Dili obligado motubag.'],
  leave:['Remove this report from the study','Alisin ang ulat sa pag-aaral','Kuhaa ang taho sa pagtuon'],
  studyCount:['Your study entries, including drafts','Mga kasaling ulat at draft mo','Imong mga apil nga taho ug draft'],
  erase:['Erase all my study data','Burahin ang lahat ng datos ko sa pag-aaral','Papasa ang tanan nakong datos sa pagtuon'],
  sure:['Erase study entries and linked ratings? This cannot be undone. Your drafts and reports will stay.','Burahin ang mga tala at pagsusuri sa pag-aaral? Hindi ito maibabalik. Mananatili ang mga draft at ulat.','Papason ang mga tala ug pagtimbang sa pagtuon? Dili kini mabawi. Magpabilin ang mga draft ug taho.'],
  confirm:['Confirm withdrawal','Kumpirmahin ang pag-alis','Kumpirmaha ang pagbiya'],
  cancel:['Cancel','Kanselahin','Kanselaha'],
  retry:['Refresh','I-refresh','I-refresh'],
  error:['Could not confirm the study update. Refresh to check. Regular reporting is available.','Hindi nakumpirma ang pag-aaral. I-refresh para suriin. Puwede pa ring mag-ulat.','Wala makumpirma ang pagtuon. I-refresh aron masusi. Mahimo gihapon kang motaho.'],
  review:['Record the first review once. Use the original evidence before any replies. This does not send a request or change the case.','Itala nang isang beses ang unang pagsusuri. Gamitin ang unang ebidensya bago ang mga tugon. Walang ipapadalang hiling o pagbabago sa kaso.','Irekord kausa ang unang pagsusi. Gamita ang orihinal nga ebidensiya sa wala pay mga tubag. Walay ipadala o usbon sa kaso.'],
  result:['Did the first review require another contact?','Kailangan bang makipag-ugnayan muli sa unang pagsusuri?','Kinahanglan bang mokontak pag-usab sa unang pagsusi?'],
  complete:['No · Evidence sufficient','Hindi · Sapat ang ebidensya','Dili · Igo ang ebidensiya'],
  missing:['Yes · Missing evidence','Oo · Kulang ang ebidensya','Oo · Kulang ang ebidensiya'],
  mandatory:['Required inspection only','Kinakailangang inspeksyon lang','Gikinahanglang inspeksiyon lang'],
  best:['Which question would have helped before the farmer added an answer?','Aling tanong ang makatutulong bago idinagdag ang sagot ng magsasaka?','Unsang pangutana ang makatabang sa wala pa idugang ang tubag sa mag-uuma?'],
  none:['No further question','Wala nang tanong','Wala nay pangutana'],
  save:['Save first review','Itala ang unang pagsusuri','Irekord ang unang pagsusi'],
  saved:['First review recorded.','Naitala ang unang pagsusuri.','Narekord ang unang pagsusi.'],
  pending:['Results need five different farmers per group. Submission and review measures have separate minimums.','Kailangan ng limang magkakaibang magsasaka bawat pangkat. Hiwalay ang minimum sa pagsusumite at pagsusuri.','Kinahanglan og lima ka lainlaing mag-uuma kada grupo. Lahi ang minimum sa pagsumite ug pagsusi.'],
  protocol:['Rice v1 · Includes unfinished starts. Time runs from joining to receipt, including offline waits. Results are exploratory.','Palay v1 · Kasama ang hindi natapos. Oras mula pagsali hanggang pagtanggap, kasama ang paghihintay offline. Paunang resulta lamang.','Humay v1 · Apil ang wala mahuman. Oras gikan sa pag-apil hangtod madawat, apil ang paghulat offline. Unang resulta lang.'],
  all:['All languages','Lahat ng wika','Tanang pinulongan'],
  en:['English','Ingles','Iningles'], fil:['Filipino','Filipino','Filipino'], ceb:['Cebuano','Cebuano','Cebuano'],
  fixed:['Standard question','Karaniwang tanong','Kasagarang pangutana'],
  model:['Model-selected question','Tanong ng modelo','Pangutana sa modelo'],
  farmers:['Farmers','Mga magsasaka','Mga mag-uuma'],
  starts:['Starts','Sinimulan','Gisugdan'],
  submitted:['Submitted','Naisumite','Gisumite'],
  seconds:['Median seconds','Medyan na segundo','Medyan nga segundo'],
  contacts:['Missing evidence / reviewed','Kulang na ebidensya / nasuri','Kulang nga ebidensiya / nasusi'],
  fallback:['General model suggestions / questions issued','Pangkalahatang mungkahi / tanong na ibinigay','Kinatibuk-ang sugyot / gihatag nga pangutana'],
  interval:['Approximate 95% interval','Tinatayang 95% na saklaw','Gibana-banang 95% nga sakop'],
  reduction:['Relative reduction in repeat contacts · target 20%','Pagbaba ng muling pag-ugnayan · layunin 20%','Pagkunhod sa pag-usab og kontak · tumong 20%'],
  delta:['Completion change in percentage points · minimum −2','Pagbabago sa pagkumpleto sa puntos ng porsiyento · minimum −2','Kausaban sa pagkahuman sa puntos sa porsiyento · minimum −2'],
  time:['Median time change in seconds · maximum +30','Pagbabago sa medyan na segundo · hanggang +30','Kausaban sa medyan nga segundo · hangtod +30'],
  agreed:['Technician agreed / questions issued','Sinang-ayunan ng tekniko / mga tanong','Giuyonan sa teknisyan / mga pangutana'],
  learning:['Question agreement · evaluation only','Pagkakatugma ng tanong · pagsusuri lamang','Pagkapareho sa pangutana · pagsusi lamang'],
  wait:['Needs 30 different farmers with rated prompts and at least two training labels.','Kailangan ang 30 magkakaibang magsasakang may nasuring tanong at dalawang uri ng sagot sa pagsasanay.','Kinahanglan og 30 ka lainlaing mag-uuma nga adunay gisusi nga pangutana ug duha ka klase sa tubag sa pagbansay.'],
  train:['Earlier farmers used for training','Mga naunang magsasaka para sa pagsasanay','Naunang mga mag-uuma sa pagbansay'],
  test:['Matches with the technician on later, unseen farmers','Tugma sa tekniko sa mga sumunod na bagong magsasaka','Kapareho sa teknisyan sa sunod nga bag-ong mga mag-uuma'],
  candidate:['Trial logistic regression','Pansubok na logistic regression','Gisulayang logistic regression'],
};
export function studyCopy(lang){
  const i=['en','fil','ceb'].indexOf(lang);
  return Object.fromEntries(Object.entries(words).map(([k,row])=>[k,row[i]??row[0]]));
}

export function studyCards(data,lang){
  const c=studyCopy(lang);
  const cards=[{title:c.measures,lines:[c.protocol,c.pending]}];
  for(const g of data.groups){
    for(const key of ['fixed','model']){
      const row=g[key];
      const lines=[c.farmers+' · '+row.farmers+'   /   '+c.starts+' · '+row.starts];
      if(row.submitted!=null) lines.push(c.submitted+' · '+row.submitted+' ('+Math.round(100*row.submitted/row.starts)+'%)',c.seconds+' · '+row.seconds);
      if(row.reviewed!=null){
        lines.push(c.contacts+' · '+row.missing+' / '+row.reviewed+' ('+(100*row.missing/row.reviewed).toFixed(1)+'%)',
          c.mandatory+' · '+row.mandatory);
        if(row.interval) lines.push(c.interval+' · '+row.interval.join('–')+'%');
        if(row.prompted) lines.push(c.agreed+' · '+row.agreed+' / '+row.prompted);
        if(row.prompted && key==='model') lines.push(c.fallback+' · '+row.fallback+' / '+row.prompted);
      }
      cards.push({title:c[g.lang]+' · '+c[key],lines});
    }
    const d=g.change;
    if(d.completion!=null) cards.push({title:c[g.lang]+' · '+c.comparison,lines:[
      c.reduction+' · '+(d.reduction==null?'—':d.reduction+'%'),
      c.delta+' · '+d.completion,c.time+' · '+d.seconds,
    ]});
  }
  const e=data.evaluation;
  cards.push({title:c.learning,lines:e?[c.train+' · '+e.train,c.test,
    ...['fixed','current','candidate'].map(k=>c[k==='current'?'model':k]+' · '+e[k]+' / '+e.test)]:[c.wait]});
  return cards;
}
