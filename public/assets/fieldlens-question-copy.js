import { studyCopy } from './fieldlens-study.js';
import { languages, questionOptions, reviewScores } from './fieldlens-question-review.js';

const words={
  title:['FieldLens · Independent question review','FieldLens · Hiwalay na pagsusuri ng tanong','FieldLens · Bulag nga pagsusi sa pangutana'],
  admin:['Assign two technicians to each approved rice example. Settle differences after both have answered. These results never change live questions.',
    'Magtalaga ng dalawang teknisyan sa bawat aprubadong halimbawa sa palay. Pasiyahan ang pagkakaiba matapos sumagot ang dalawa. Hindi mababago ang mga tanong sa ulat.',
    'Pagtudlo og duha ka teknisyan sa matag gitugotang pananglitan sa humay. Hukmi ang kalainan human motubag ang duha. Dili mausab ang mga pangutana sa taho.'],
  tech:['Choose one question independently for each rice example. Choose no further question if the original observation is enough. Nothing is sent to a farmer.',
    'Pumili nang mag-isa ng isang tanong para sa bawat halimbawa sa palay. Kung sapat na ang obserbasyon, piliing wala nang tanong. Walang ipapadala sa magsasaka.',
    'Pagpili nga ikaw ra sa usa ka pangutana sa matag pananglitan sa humay. Kon igo na ang obserbasyon, pilia ang wala nay pangutana. Walay ipadala sa mag-uuma.'],
  all:['Approved examples','Aprubadong halimbawa','Gitugotang mga pananglitan'],
  subjects:['Distinct farmer codes','Magkakaibang code ng magsasaka','Nagkalainlaing code sa mag-uuma'],
  pendingCount:['Awaiting two reviews','Kulang pa ang pagsusuri','Kulang pa ang pagsusi'],
  disputes:['Differences to resolve','Kailangang pasiyahan','Kinahanglang hukman'],
  agreement:['Independent agreement','Magkaparehong sagot','Managsamang tubag'],
  finish:['Complete both reviews and settle all differences before comparing models.','Kumpletuhin ang dalawang pagsusuri at ayusin ang pagkakaiba bago ihambing ang mga modelo.','Kompletoha ang duha ka pagsusi ug sulbara ang kalainan una itandi ang mga modelo.'],
  minimum:['Needs 30 distinct farmer codes and at least two different labels among 24 or more training examples.','Kailangan ng 30 code at dalawang magkaibang sagot sa hindi bababa sa 24 na halimbawa sa pagsasanay.','Kinahanglan ang 30 ka code ug duha ka lainlaing tubag sa labing menos 24 ka pananglitan sa pagbansay.'],
  learn:['Matches with final choices on later, unseen farmers. Only the first example per farmer counts.','Tugma sa huling pasya sa mga bagong magsasaka. Unang halimbawa lang bawat magsasaka.','Tugma sa kataposang hukom sa bag-ong mga mag-uuma. Unang pananglitan lang matag mag-uuma.'],
  current:['Phase 1 question selector','Tagapili ng tanong sa Phase 1','Tigpili sa pangutana sa Phase 1'],
  waiting:['In review','Sinusuri','Gisusi'],
  agreed:['Agreed','Magkatugma','Nagkasinabot'],
  disputed:['Needs a decision','Kailangan ng pasya','Kinahanglan og hukom'],
  resolved:['Resolved','Napagpasiyahan','Nahukman'],
  new:['Add example','Magdagdag ng halimbawa','Pagdugang og pananglitan'],
  select:['Select an example','Pumili ng halimbawa','Pilia ang pananglitan'],
  empty:['No examples waiting for you.','Walang halimbawang naghihintay.','Walay pananglitan nga naghulat.'],
  open:['Open example','Buksan ang halimbawa','Ablihi ang pananglitan'],
  order:['Chronological order','Pagkakasunod sa panahon','Han-ay sa panahon'],
  subject:['Anonymous farmer code','Code ng magsasaka','Code sa mag-uuma'],
  lang:['Observation language','Wika ng obserbasyon','Pinulongan sa obserbasyon'],
  note:['Rice observation before any answer','Obserbasyon sa palay bago sumagot','Obserbasyon sa humay sa wala pa motubag'],
  one:['First technician','Unang teknisyan','Unang teknisyan'],
  two:['Second technician','Ikalawang teknisyan','Ikaduhang teknisyan'],
  instructions:['Use only approved, de-identified text. Remove names, places, contact details and report numbers. Never paste a live report. Enter 10–400 characters.',
    'Gumamit lamang ng aprubadong tekstong walang pagkakakilanlan. Alisin ang pangalan, lugar, kontak at numero ng ulat. Huwag kopyahin ang ulat. Gumamit ng 10–400 karakter.',
    'Gamita lang ang gitugotang teksto nga walay timailhan sa tawo. Tangtanga ang ngalan, lugar, kontak ug numero sa taho. Ayaw kopyaha ang taho. Paggamit og 10–400 ka karakter.'],
  codes:['Use numbers 1–999999. Give older observations lower order numbers. Reuse the same random code for each farmer. Keep the identity key outside CropWatch.',
    'Gamitin ang 1–999999. Mas maliit na bilang para sa mas nauna. Gamitin ang parehong random na code sa bawat magsasaka. Itago sa labas ng CropWatch ang pagkakakilanlan.',
    'Gamita ang 1–999999. Mas ubos nga numero sa mas karaan. Gamita ang samang random nga code matag mag-uuma. Itago sa gawas sa CropWatch ang pagkaila.'],
  needTwo:['Two different active technicians are required.','Kailangan ng dalawang magkaibang aktibong teknisyan.','Kinahanglan ang duha ka lainlaing aktibong teknisyan.'],
  invalid:['Check both numbers, the two technicians and the observation. Remove identifiers and any question or answer.','Suriin ang dalawang numero, mga teknisyan at obserbasyon. Alisin ang pagkakakilanlan, tanong at sagot.','Susiha ang duha ka numero, mga teknisyan ug obserbasyon. Kuhaa ang timailhan sa tawo, pangutana ug tubag.'],
  preview:['Review before assigning','Suriin bago italaga','Susiha una itudlo'],
  confirm:['I confirm office approval and the removal of identifying details. The two selected technicians will see this observation. This example stays until removed.',
    'Pinatutunayan kong may pahintulot ng opisina at inalis ang mga detalye ng pagkakakilanlan. Makikita ito ng dalawang teknisyan. Mananatili ito hanggang burahin.',
    'Gipamatud-an nako nga gitugotan sa opisina ug gitangtang ang mga timailhan sa tawo. Makita kini sa duha ka teknisyan. Magpabilin kini hangtod papason.'],
  approve:['Confirm and assign','Kumpirmahin at italaga','Kumpirmaha ug itudlo'],
  edit:['Edit example','Baguhin ang halimbawa','Usba ang pananglitan'],
  approved:['Example assigned to both technicians.','Naitalaga na sa dalawang teknisyan.','Gitudlo na sa duha ka teknisyan.'],
  back:['Back to examples','Bumalik sa mga halimbawa','Balik sa mga pananglitan'],
  received:['Reviews received','Natanggap na pagsusuri','Nadawat nga pagsusi'],
  first:['Choice A','Pinili A','Gipili A'],
  second:['Choice B','Pinili B','Gipili B'],
  final:['Final choice','Pinal na pasya','Kataposang gipili'],
  decide:['Decide which question fits best. The original choices are preserved.','Piliin ang pinakaangkop na tanong. Mananatili ang orihinal na sagot.','Pilia ang labing angay nga pangutana. Magpabilin ang orihinal nga tubag.'],
  submit:['Save final choice','Itala ang pinal na sagot','Itipig ang kataposang tubag'],
  resolve:['Save decision','Itala ang pasya','Itipig ang hukom'],
  saved:['Choice saved.','Naitala ang pinili.','Natipigan ang gipili.'],
  erase:['Remove example','Alisin ang halimbawa','Kuhaa ang pananglitan'],
  sure:['Permanently remove this example, both reviews and the decision?','Burahin ang halimbawa, mga pagsusuri at pasya?','Papason ang pananglitan, mga pagsusi ug hukom?'],
  confirmErase:['Delete example and reviews','Burahin ang halimbawa at pagsusuri','Papasa ang pananglitan ug pagsusi'],
  deleted:['Example and reviews removed.','Nabura ang halimbawa at pagsusuri.','Napapas ang pananglitan ug mga pagsusi.'],
  practice:['Try a fictional example','Subukan ang halimbawa','Sulayi ang pananglitan'],
  sample:['Practice only · No answers will be saved','Pagsasanay lang · Walang itatalang sagot','Pagbansay lang · Walay tipigang tubag'],
  finishPractice:['Finish practice','Tapusin ang pagsasanay','Humanon ang pagbansay'],
  practiced:['Practice complete. Nothing was saved.','Tapos na. Walang naitala.','Nahuman na. Walay natipigan.'],
  busy:['Loading…','Sandali…','Kadiyot…'],
  failure:['Could not confirm the result. Refresh before trying again.','Hindi makumpirma ang resulta. I-refresh muna.','Dili makumpirma ang resulta. I-refresh una.'],
  conflict:['This item changed, or the order or text is already in use. Refresh and check the list.','Nagbago ito o gamit na ang bilang o teksto. I-refresh ang listahan.','Nausab kini o gigamit na ang numero o teksto. I-refresh ang listahan.'],
  denied:['Review access changed. Refresh to check.','Nagbago ang pahintulot. I-refresh muna.','Nausab ang pagtugot. I-refresh una.'],
};
export function questionCopy(lang){
  const index=languages.indexOf(lang);
  return {...studyCopy(lang),...Object.fromEntries(Object.entries(words).map(([key,row])=>[key,row[index]||row[0]]))};
}

// Build the same fields, status messages and available actions for both clients.
export function questionView(state,admin,language){
  const c=questionCopy(language);
  const {screen,busy,queue,item,draft,example,people,choice}=state;
  const scores=!busy && screen==='list' && admin && queue?.summary?reviewScores(queue.summary,c):null;
  const view={c,fields:[],actions:[],lines:[],rows:[],note:'',choice,options:[],scores,
    status:busy?c.busy:c[state.error||state.message]||'',error:!!state.error,sample:example,prompt:''};
  const action=(id,label,disabled=false)=>view.actions.push({id,label,disabled});
  const field=(id,options=null)=>view.fields.push({id,label:c[id],value:draft[id],options});
  if(busy)return view;
  if(screen==='list'){
    view.lines.push(admin?c.admin:c.tech);

    if(queue?.items.length){
      view.fields.push({id:'select',label:c.select,value:state.selected,options:queue.items.map((x,i)=>({
        value:x.id,label:admin?[x.order,c[x.lang],c[x.state]].join(' · '):[i+1,c[x.lang]].join(' · '),
      }))});
      action('open',c.open);
    }else if(queue)view.lines.push(c.empty);
    if(admin)action('new',c.new);
    action('refresh',c.retry);
    action('practice',c.practice);
    return view;
  }
  if(screen==='form'){
    if(people.length<2)view.lines.push(c.needTwo);
    else{
      view.lines.push(c.instructions,c.codes);
      field('order');field('subject');field('lang',languages.map(value=>({label:c[value],value})));
      field('note');field('one',people);field('two',people);
      action('preview',c.preview);
    }
    action('back',c.back);
    return view;
  }
  if(screen==='preview'){
    const name=id=>people.find(p=>p.value===id)?.label;
    view.rows=[[c.order,draft.order],[c.subject,draft.subject],[c.lang,c[draft.lang]],
      [c.one,name(draft.one)],[c.two,name(draft.two)]];
    view.note=draft.note.trim();
    view.prompt=c.confirm;
    action('approve',c.approve);action('edit',c.edit);action('back',c.back);
    return view;
  }
  view.note=item.note;
  view.rows.push([c.lang,c[item.lang]]);
  if(admin && !example)view.rows.push([c.order,item.order],[c.subject,item.subject],[c.one,item.one],
    [c.two,item.two],[c.received,item.received+' / 2']);
  if(screen==='erase'){
    view.prompt=c.sure;
    action('erase',c.confirmErase);action('cancelErase',c.cancel);
    return view;
  }
  const options=questionOptions(item.lang,c);
  const label=key=>options.find(x=>x.value===key)?.label;
  if(admin && item.first && item.second){
    view.rows.push([c.first,label(item.first)],[c.second,label(item.second)]);
    if(item.resolution || item.first===item.second)view.rows.push([c.final,label(item.resolution||item.first)]);
  }
  if(!admin || (item.first && item.second && item.first!==item.second && !item.resolution)){
    view.prompt=admin?c.decide:c.best;
    view.options=options;
    action('submit',example?c.finishPractice:admin?c.resolve:c.submit,!choice);
  }
  action('back',c.back);
  if(admin && !example)action('askErase',c.erase);
  return view;
}
