import { questionCopy } from './fieldlens-question-copy.js';
import { studyCopy } from './fieldlens-study.js';
import { pilotView } from './fieldlens-pilot-copy.js';
import { studyText } from './fieldlens-match-study.js';
import { replayCopy } from './fieldlens-replay-copy.js';
import { canExport, researchSections } from './fieldlens-research.js';

const words={
  title:['FieldLens · Research validation','FieldLens · Pagsusuri ng pananaliksik','FieldLens · Pagsusi sa panukiduki'],
  info:['All eligible study dates, separate from the report filter. Each study has its own participants. Results do not change live guidance.',
    'Lahat ng sakop na petsa ng pag-aaral, hiwalay sa salaan ng ulat. Iba ang kalahok sa bawat pag-aaral. Walang awtomatikong pagbabago sa gabay.',
    'Tanang sakop nga petsa sa pagtuon, bulag sa pagsala sa taho. Lahi ang mga miapil matag pagtuon. Dili mausab ang giya.'],
  ready:['Results available','May resulta','Adunay resulta'],
  waiting:['Awaiting evidence','Kulang ang datos','Kulang ang datos'],
  partial:['Partial results','Bahagyang resulta','Pasiunang resulta'],
  permission:['Permission required','Kailangan ng pahintulot','Kinahanglan og pagtugot'],
  unavailable:['Unavailable · refresh to retry','Hindi makuha · i-refresh','Dili makuha · i-refresh'],
  rice:['Rice questions','Tanong sa palay','Pangutana sa humay'],
  framing:['Repeat photos','Pag-ulit ng litrato','Pagsubli sa litrato'],
  replay:['Pattern replay','Pagsusuri ng padron','Pagsusi sa sumbanan'],
  matches:['Photo matches','Pagtutugma ng larawan','Pagtakdo sa hulagway'],
  labels:['Independent review','Hiwalay na pagsusuri','Bulag nga pagsusi'],
  updated:['Updated','Na-update','Gi-update'],
  example:['Fictional data · Not field results','Halimbawa lang · Hindi tunay na resulta','Pananglitan lang · Dili tinuod nga resulta'],
  live:['Return to live results','Bumalik sa aktuwal na resulta','Balik sa tinuod nga resulta'],
  demo:['Try sample dashboard','Subukan ang halimbawa','Sulayi ang pananglitan'],
  loadError:['Could not load research. Refresh to retry.','Hindi makuha ang pag-aaral. I-refresh.','Dili makuha ang pagtuon. I-refresh.'],
  targets:['Pilot targets','Mga layunin ng pag-aaral','Mga tumong sa pagtuon'],
  required:['Required inspections','Kinakailangang inspeksiyon','Kinahanglang inspeksiyon'],
  reviewed:['Reviewed reports','Nasuring ulat','Nasusi nga taho'],
  riceNote:['Fewer contacts for missing evidence is better. Time includes offline waits. Relative reduction requires a nonzero baseline.',
    'Mas mabuti ang mas kaunting paghingi ng ebidensya. Kasama ang paghihintay offline. Walang bahagdan ng pagbaba kung sero ang batayan.',
    'Mas maayo ang mas diyutay nga pagpangayo og ebidensiya. Apil ang paghulat offline. Walay porsiyento sa pagkunhod kon sero ang basehan.'],
  coverage:['Participation and coverage','Paglahok at saklaw','Pag-apil ug sakop'],
  pairs:['Reviewed photo sets','Mga nasuring set','Mga nasusi nga set'],
  timeGap:['Median extra seconds with marker','Medyan na dagdag na segundo sa marker','Medyan sa dugang segundo sa marker'],
  ordinary:['Ordinary framing','Karaniwang kuha','Kasagarang kuha'],
  guided:['Marker-guided framing','Gamit ang marker','Gamit ang marker'],
  aligned:['Aligned with reference','Tugma ang puwesto','Tugma ang posisyon'],
  comparable:['Rated comparable','Maaaring ihambing','Matandi'],
  framingMin:['Needs reviewed photo sets from five distinct farmers.','Kailangan ng nasuring mga litrato mula sa limang magsasaka.','Kinahanglan ang nasusi nga mga hulagway sa lima ka mag-uuma.'],
  framingNote:['Both modes use the same reviewed sets. Unsure ratings remain in the denominator. Alignment measures framing only.',
    'Pareho ang mga set. Kasama sa bilang ang hindi tiyak. Puwesto lang ang sinusukat.',
    'Pareho ang mga set. Apil sa ihap ang dili sigurado. Posisyon lang ang gisukod.'],
  ratings:['Rated reports','Mga nasuring ulat','Mga nasusi nga taho'],
  matchMin:['Needs clear ratings on reports from five distinct farmers.','Kailangan ng malinaw na pasya sa ulat ng limang magsasaka.','Kinahanglan og tin-aw nga hukom sa taho sa lima ka mag-uuma.'],
  matchNote:['Both methods use the same clear pairs. Identical suggestions count for both. Usefulness does not establish a diagnosis.',
    'Pareho ang malinaw na pares sa dalawang paraan. Kapag magkapareho, para sa dalawa ang pasya. Hindi ito patunay ng sakit.',
    'Pareho ang tin-aw nga mga pares sa duha ka paagi. Kon pareho, alang sa duha ang hukom. Dili kini pamatuod sa sakit.'],
  replayNote:['Review office permission before accessing historical records.','Suriin ang pahintulot bago gamitin ang mga dating tala.','Susiha ang pagtugot una gamiton ang daang mga tala.'],
  noHistory:['Not enough shared monthly and seasonal history.','Kulang ang magkaparehong buwanang at pana-panahong tala.','Kulang ang parehas nga binulan ug pana-panahon nga tala.'],
  holdout:['Unseen farmers tested','Mga bagong magsasakang sinuri','Bag-ong mga mag-uuma nga gisusi'],
  modelNote:['Model scores show matches on later farmers with approximate 95% Wilson intervals. Small tests can have wide intervals.',
    'Ang tugma sa mga susunod na magsasaka ay may tinatayang 95% na saklaw ng Wilson. Maaaring malawak ito sa kaunting datos.',
    'Ang pagkatakdo sa sunod nga mga mag-uuma adunay gibanabanang 95% nga sakop sa Wilson. Mahimong lapad kon gamay ang datos.'],
  cluster:['Contact intervals account for repeated reports and need 20 reviewed farmers per arm and nonzero variation.',
    'Isinasaalang-alang ang paulit-ulit na ulat. Kailangan ng 20 nasuring magsasaka bawat pangkat at pagkakaiba sa datos para sa saklaw.',
    'Apil sa pagbanabana ang subling taho. Kinahanglan og 20 ka nasusing mag-uuma matag grupo ug kalainan sa datos para sa sakop.'],
  export:['Export research CSV','I-export ang CSV ng pag-aaral','I-export ang CSV sa pagtuon'],
  scopeCsv:['Save refreshed aggregate results in English to a private folder. Excludes private replay, incomplete independent reviews and personal records.',
    'Itago sa pribadong folder ang bagong buod sa Ingles. Hindi kasama ang pribadong padron, kulang na hiwalay na pagsusuri at personal na tala.',
    'Itipig sa pribadong folder ang bag-ong katingbanan sa Iningles. Dili apil ang pribadong sumbanan, kulang nga bulag nga pagsusi ug personal nga tala.'],
  saveCsv:['Save refreshed CSV','Itala ang bagong CSV','Itipig ang bag-ong CSV'],
  exported:['CSV prepared. Keep it private.','Handa ang CSV. Panatilihing pribado.','Andam ang CSV. Hupti kini nga pribado.'],
  exportError:['Export failed. Check your folder and refresh results.','Hindi nai-export. Suriin ang folder at i-refresh.','Wala ma-export. Susiha ang folder ug i-refresh.'],
};

/** @returns {Record<string,string> & {r: ReturnType<typeof replayCopy>}} */
export function researchCopy(lang){
  const q=questionCopy(lang),s=studyCopy(lang),m=studyText(lang),r=replayCopy(lang);
  const i=['en','fil','ceb'].indexOf(lang);
  return {...q,all:s.all,agreed:s.agreed,examples:q.all,riceMin:s.pending,off:m.off,uncertain:m.unsure,
    aiMatch:m.ai,recentMatch:m.recent,useful:m.useful,clearPairs:m.paired,excluded:m.unclear,
    shared:m.shared,both:m.both,neither:m.neither,aiOnly:m.aiOnly,recentOnly:m.recentOnly,
    labelNote:q.learn,historyNote:r.meaning,supported:r.useful,comparableGroups:r.paired,flags:r.flags,
    unscored:r.unscored,missed:r.missed,monthly:r.monthly,seasonal:r.seasonal,
    ...Object.fromEntries(Object.entries(words).map(([k,values])=>[k,values[i]||values[0]])),r};
}

function measure(row,c){
  const p=row.d?100*row.n/row.d:null;
  const value=row.d!==undefined?p===null?'—':row.n+' / '+row.d+' ('+p.toFixed(1)+'%)':
    row.n==null?'—':String(row.n)+(row.unit==='%'?'%':'');
  return {label:c[row.key],value,percent:p===null?null:Math.round(p),
    interval:row.interval?c.interval+' · '+row.interval.join('–')+'%':''};
}

function coverage(section,data,history,c){
  if(!['partial','ready'].includes(section.status))return '';
  const d=data[section.key].data;
  switch(section.key){
    case 'rice':{
      const {fixed,model}=d.groups[0];
      return fixed.reviewed!=null?(fixed.reviewed+model.reviewed)+' · '+c.reviewed:
        (fixed.starts+model.starts)+' · '+c.starts;
    }
    case 'framing':return d.pairs+' · '+c.pairs;
    case 'replay':return history.paired+' · '+c.comparableGroups;
    case 'matches':return d.paired+' · '+c.clearPairs;
    case 'labels':return d.subjects+' · '+c.subjects;
  }
  return '';
}

export function researchView(state,lang){
  const c=researchCopy(lang),{data,selected,history,area,areas,notice,busy,confirm}=state;
  const sections=data?researchSections(data,history):[];
  const active=sections.find(s=>s.key===selected);
  const groups=(active?.groups||[]).map(g=>({
    title:(g.lang?c[g.lang]+' · ':'')+c[g.title],rows:g.rows.map(r=>measure(r,c)),
  }));
  const notes=active?.hint?[c[active.hint]]:[];
  if(selected==='rice' && active?.status==='ready'){
    notes.push(c.cluster);
    if(!data.rice.data.evaluation)notes.push(c.wait);
  }
  if(active?.groups.some(g=>g.title==='learning'))notes.push(c.modelNote);
  const period=selected==='replay' && data?.replay.state==='ok'?data.replay.data:null;
  const areaName=areas.find(o=>o.value===area)?.label||'';
  const dates=period?[c.r.window+' · '+period.from+' – '+period.through,c.r.scope+' · '+period.baseline+' – '+period.followup]:[];
  const badge=data?.sample?c.example:data?c.updated+' · '+data.asOf.slice(0,16).replace('T',' ')+' UTC':'';
  return {c,groups,notes,badge,dates,areaName,areas,area,confirm,busy,selected,history:!!history,
    pilot:pilotView(state,lang,c),
    tabs:sections.map(s=>({key:s.key,title:s.phase+' · '+c[s.key],status:c[s.status],tone:s.status,
      coverage:coverage(s,data,history,c)})),
    message:busy?c.busy:notice==='stale'?c.r.stale:c[notice]||'',
    error:!!notice && notice!=='exported',sample:!!data?.sample,canExport:canExport(data)};
}
