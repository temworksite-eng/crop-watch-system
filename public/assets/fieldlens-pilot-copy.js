import { studyCopy } from './fieldlens-study.js';
import { pilotEvidence, pilotKeys, projectPlan } from './fieldlens-pilot.js';

const words={
  open:['Pilot readiness','Kahandaan sa pag-aaral','Kaandam sa pagtuon'],
  back:['Back to rice results','Bumalik sa resulta sa palay','Balik sa resulta sa humay'],
  plan:['Office plan','Plano ng tanggapan','Plano sa opisina'],
  draft:['Private preview','Pribadong paunang tingin','Pribadong pasiuna'],
  sample:['Sample plan','Halimbawang plano','Pananglitan nga plano'],
  editPlan:['Edit plan','Baguhin ang plano','Usba ang plano'],
  create:['Plan the study','Planuhin ang pag-aaral','Planoha ang pagtuon'],
  previewPlan:['Preview plan','Tingnan ang plano','Tan-awa ang plano'],
  savePlan:['Save office plan','I-save ang plano ng tanggapan','Tipigi ang plano sa opisina'],
  discardPlan:['Discard changes','Bawiin ang mga pagbabago','Isalikway ang mga kausaban'],
  target:['Reviewed farmers per group','Nasuring magsasaka bawat pangkat','Nasusi nga mag-uuma matag grupo'],
  retention:['Expected to reach review (%)','Inaasahang masusuri (%)','Gipaabot nga masusi (%)'],
  baseline:['Expected standard contact rate (%)','Inaasahang muling pag-ugnayan sa karaniwang tanong (%)','Gipaabot nga pagkontak pag-usab sa kasagarang pangutana (%)'],
  enroll:['Estimated volunteers per group','Tinatayang boluntaryo bawat pangkat','Gibanabanang boluntaryo matag grupo'],
  rate:['Planned model contact ceiling','Hangganan ng muling pag-ugnayan sa modelo','Kinatas-ang giplanong rate sa pagkontak sa modelo'],
  help:['Use the agreed number of distinct farmers in each group. Estimate how many of every 100 volunteers will have a first review and how many of every 100 reviewed standard reports will need more evidence.',
    'Gamitin ang napagkasunduang bilang ng magkakaibang magsasaka bawat pangkat. Tantiyahin kung ilan sa 100 boluntaryo ang masusuri at ilan sa 100 nasuring karaniwang ulat ang mangangailangan ng dagdag na ebidensya.',
    'Gamita ang gisabotang gidaghanon sa lainlaing mag-uuma matag grupo. Banabanaa pila sa 100 ka boluntaryo ang masusi ug pila sa 100 ka nasusing kasagarang taho ang nagkinahanglan pa og ebidensiya.'],
  limits:['Use whole numbers. Minimum 20 farmers for interval estimates. Ask the study lead to check sample size and power before recruitment.',
    'Gumamit ng buong bilang. Kailangan ang 20 magsasaka para sa pagtataya ng saklaw. Ipasuri ang laki at lakas ng pag-aaral bago mag-anyaya.',
    'Gamita ang tibuok numero. Kinahanglan ang 20 ka mag-uuma sa pagbanabana sa sakop. Ipasusi ang gidak-on ug gahom sa pagtuon sa dili pa mangimbitar.'],
  share:['Saving updates the plan for all administrators across all study dates. Record why any target changed after enrollment. Study results stay unchanged.',
    'Babaguhin nito ang plano para sa lahat ng tagapangasiwa sa lahat ng petsa. Itala ang dahilan ng pagbabago matapos magpatala. Hindi magbabago ang resulta.',
    'Mausab ang plano sa tanang tigdumala sa tanang petsa. Irekord ang hinungdan sa kausaban human sa pagpalista. Magpabilin ang resulta.'],
  invalid:['Enter 20–1,000,000 farmers and two whole percentages from 1 to 100.','Ilagay ang 20–1,000,000 magsasaka at dalawang buong porsiyento mula 1 hanggang 100.','Isulod ang 20–1,000,000 ka mag-uuma ug duha ka tibuok porsiyento gikan 1 hangtod 100.'],
  conflict:['The office plan changed. Refresh and compare before editing again.','Nagbago ang plano. I-refresh at ihambing bago baguhin muli.','Nausab ang plano. I-refresh ug itandi una usbon pag-usab.'],
  retryPlan:['Save unconfirmed. Retry with the same values or refresh to check.','Hindi tiyak kung na-save. Ulitin sa parehong halaga o i-refresh.','Wala makumpirma ang pagtipig. Sulayi ang parehas nga numero o i-refresh.'],
  saved:['Office plan saved. Refresh for the latest study results.','Na-save ang plano. I-refresh para sa pinakabagong resulta.','Natipigan ang plano. I-refresh para sa bag-ong resulta.'],
  planDown:['Office plan unavailable. Refresh to retry.','Hindi makuha ang plano. I-refresh.','Dili makuha ang plano. I-refresh.'],
  noPlan:['Agree on a plan before interpreting results.','Magkasundo sa plano bago suriin ang resulta.','Pagsabot sa plano una hubaron ang resulta.'],
  waiting:['First reviews needed','Kailangan ng unang pagsusuri','Kinahanglan ang unang pagsusi'],
  floor:['Results appear after at least five distinct farmers in each group have a reviewed submission. Participation is voluntary.',
    'Lalabas ang resulta kapag nasuri na ang ulat ng limang magkakaibang magsasaka sa bawat pangkat. Kusang-loob ang paglahok.',
    'Mogawas ang resulta kon nasusi na ang taho sa lima ka lainlaing mag-uuma matag grupo. Boluntaryo ang pag-apil.'],
  limited:['Review evidence gaps','Suriin ang kulang na ebidensya','Susiha ang kulang nga ebidensiya'],
  discuss:['All three observed targets met · review with staff','Naabot ang tatlong layunin · suriin kasama ng kawani','Naabot ang tulo ka tumong · susiha uban sa kawani'],
  revisit:['Review missed targets with staff','Suriin ang hindi naabot kasama ng kawani','Susiha ang wala maabot uban sa kawani'],
  shortfall:['At least one group needs more distinct farmers to meet the plan.','Kulang pa ang bilang ng magkakaibang magsasaka sa isa o parehong pangkat.','Kulang pa ang lainlaing mag-uuma sa usa o sa duha ka grupo.'],
  outstanding:['Complete pending first reviews before drawing conclusions.','Tapusin ang mga unang pagsusuri bago magpasya.','Humana ang unang mga pagsusi una maghukom.'],
  zero:['No standard reports needed extra evidence. Relative reduction cannot be estimated.','Walang karaniwang ulat na nangailangan ng dagdag na ebidensya. Walang matatayang pagbaba.','Walay kasagarang taho nga nanginahanglan og dugang ebidensiya. Dili mabanabana ang pagkunhod.'],
  uncertainty:['Check missing intervals. Each group needs 20 reviewed farmers and variation in contact outcomes.','Suriin ang nawawalang saklaw. Kailangan ng 20 nasuring magsasaka at iba-ibang resulta bawat pangkat.','Susiha ang kulang nga sakop. Kinahanglan og 20 ka nasusing mag-uuma ug lainlaing resulta matag grupo.'],
  couldChange:['Pending reviews could change whether the 20% goal is met.','Maaaring baguhin ng natitirang pagsusuri ang pasya sa 20%.','Mahimong mausab sa nahibiling pagsusi ang hukom sa 20%.'],
  holds:['The 20% goal holds even if only pending model reports need more evidence.','Abot ang 20% kahit lahat at tanging nakabinbing ulat ng modelo ang mangailangan pa ng ebidensya.','Maabot ang 20% bisan ang tanang nahibiling taho sa modelo ra ang magkinahanglan pa og ebidensiya.'],
  stillMiss:['Even if only pending standard reports need more evidence, the 20% goal is missed.','Kulang pa rin sa 20% kahit tanging lahat ng nakabinbing karaniwang ulat ang mangailangan pa ng ebidensya.','Dili gihapon maabot ang 20% bisan ang tanang nahibiling kasagarang taho ra ang magkinahanglan pa og ebidensiya.'],
  pendingReviews:['Pending reviews','Naghihintay ng pagsusuri','Naghulat sa pagsusi'],
  more:['More farmers needed','Kulang pang magsasaka','Kulang pang mag-uuma'],
  met:['Met','Naabot','Naabot'],miss:['Missed','Hindi naabot','Wala maabot'],
  unknown:['Cannot assess','Hindi mataya','Dili masuta'],
  observed:['Observed outcomes','Naobserbahang resulta','Naobserbahang resulta'],
  change:['The comparison uses observed counts before rounding. Completion is measured in percentage points (pp). Required inspections stay separate.',
    'Batay sa aktuwal na bilang bago bilugin. Ang pagkumpleto ay sinusukat sa puntos ng porsiyento (pp). Hiwalay ang kailangang inspeksiyon.',
    'Gibase sa aktuwal nga ihap sa dili pa linginon. Gisukod ang pagkahuman sa puntos sa porsiyento (pp). Lahi ang gikinahanglang inspeksiyon.'],
  reduction:['Fewer evidence requests','Pagbaba ng hiling sa ebidensya','Pagkunhod sa pangayo og ebidensiya'],
  delta:['Completion change','Pagbabago sa pagkumpleto','Kausaban sa pagkahuman'],
  time:['Median time change','Pagbabago sa medyan na oras','Kausaban sa medyan nga oras'],
  languages:['Check the released language groups','Suriin ang mga wikang may datos','Susiha ang mga pinulongang adunay datos'],
  noLanguages:['No language breakdown released. Check who may be underrepresented.','Walang hiwalay na resulta bawat wika. Suriin kung sino ang kulang sa datos.','Walay gilain nga resulta matag pinulongan. Susiha kinsa ang kulang sa datos.'],
  caution:['Check uncertainty, consent and withdrawals with the study lead. These observations cannot establish effectiveness or enable a model.',
    'Suriin ang kawalan ng katiyakan, pahintulot at pag-urong kasama ng pinuno. Hindi patunay ng bisa o awtomatikong pahintulot sa modelo ang datos.',
    'Susiha ang kawalay kasegurohan, pagtugot ug pag-atras uban sa pangulo. Dili kini pamatuod sa bisa o awtomatikong pagtugot sa modelo.'],
};

/** @returns {Record<string,string>} */
export function pilotCopy(lang){
  const i=['en','fil','ceb'].indexOf(lang);
  return {...studyCopy(lang),...Object.fromEntries(Object.entries(words).map(([k,v])=>[k,v[i]||v[0]]))};
}

// Keep a near miss distinguishable even when the two-decimal display lands on the goal.
function resultText(t){
  if(t.value==null)return '—';
  const n=Number(t.value.toFixed(2));
  const prefix=!t.met && (t.key==='delta'&&n===-2 || t.key==='reduction'&&n===20)?'< ':'';
  return prefix+n+(t.unit==='%'?'':' ')+t.unit;
}

function comparison(rice,key){
  const {fixed,model}=rice.data.groups[0];
  return [fixed,model].map(a=>{
    if(key==='time')return a.seconds+' s';
    const rate=key==='reduction'?a.missing/a.reviewed:a.submitted/a.starts;
    return (100*rate).toFixed(1)+'%';
  }).join(' → ');
}

export function pilotView(state,lang,common){
  const {data,pilot}=state;
  if(state.selected!=='rice' || !data?.pilot)return null;
  const c=pilotCopy(lang);
  const saved=data.pilot.state==='ok'?data.pilot.data:null;
  const preview=pilot?.preview;
  const plan=preview || (saved?.revision?saved:null);
  const evidence=pilotEvidence(data.rice,plan);
  const heading=preview?c.draft:data.sample?c.sample:c.plan;
  const version=!preview && saved?.updated?' · v'+saved.revision+' · '+saved.updated.slice(0,16).replace('T',' ')+' UTC':'';
  const changed=!!preview && pilotKeys.some(k=>preview[k]!==saved?.[k]);
  const actions=[];
  if(pilot && saved && pilot.message!=='conflict'){
    if(pilot.editing)actions.push({key:'previewPlan',label:c.previewPlan,primary:true});
    else{
      if(changed && !data.sample)actions.push({key:'savePlan',label:c.savePlan,primary:true});
      actions.push({key:'editPlan',label:plan?c.editPlan:c.create,primary:!plan});
    }
    if(pilot.fields)actions.push({key:'discardPlan',label:c.discardPlan,primary:false});
  }
  const notes=[];
  if(evidence.status==='waiting')notes.push(c.floor);
  for(const issue of evidence.issues||[])if(issue!=='noPlan'||saved)notes.push(c[issue]);
  if(evidence.sensitivity)notes.push(c[evidence.sensitivity]);
  if(evidence.languages)notes.push(evidence.languages.length?
    c.languages+' · '+evidence.languages.map(k=>c[k]).join(', '):c.noLanguages);
  const forecast=plan?projectPlan(plan):null;
  const limits={reduction:'≥ 20%',delta:'≥ −2 pp',time:'≤ +30 s'};
  const metrics=(evidence.targets||[]).map(t=>({
    label:c[t.key],limit:limits[t.key],value:resultText(t),comparison:comparison(data.rice,t.key),
    outcome:t.met==null?c.unknown:t.met?c.met:c.miss,met:t.met,
  }));
  const arms=(evidence.arms||[]).map((a,i)=>({
    title:i?c.model:c.fixed,
    progress:plan?a.farmers+' / '+plan.target:String(a.farmers),
    percent:plan?Math.min(100,100*a.farmers/plan.target):null,
    lines:[
      ...(a.remaining==null?[]:[c.more+' · '+a.remaining]),
      common.reviewed+' · '+a.reports+'   /   '+c.pendingReviews+' · '+a.pending,
      common.contacts+' · '+a.contacts+' / '+a.reports,
      common.required+' · '+a.mandatory,
      c.interval+' · '+(a.interval?a.interval.join('–')+'%':'—'),
    ],
  }));
  return {c,open:!!pilot,toggle:pilot?c.back:c.open,heading:heading+version,actions,
    message:!saved?c.planDown:c[pilot?.message]||'',error:!saved||!!pilot?.message&&pilot.message!=='saved',
    fields:pilot?.editing?pilotKeys.map(key=>({key,label:c[key],value:pilot.fields[key]})):[],
    summary:plan?pilotKeys.map(k=>c[k].replace(' (%)','')+' · '+plan[k]+(k==='target'?'':'%')).join('   /   '):'',
    forecast:forecast?[{label:c.enroll,value:String(forecast.enroll)},{label:c.rate,value:forecast.rate+'%'}]:[],
    sharing:changed&&!data.sample&&pilot?.message!=='conflict',
    status:c[evidence.status]||common.unavailable,notes,metrics,arms};
}
