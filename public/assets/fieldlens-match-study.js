import { questionForSign } from './fieldlens.js';
import { signs } from './fieldlens-review.js';
import { evidenceLabels } from './fieldlens-comparison.js';

const copy={
  title:['FieldLens · Photo-match study','FieldLens · Pag-aaral ng pagtutugma ng larawan','FieldLens · Pagtuon sa pagpares sa hulagway'],
  farmer:['You can separately allow this report to help test two ways of finding useful photo reviews. Only your assigned technician can rate suggestions. Other farmers must also agree. Joining is optional.',
    'Maaari mong payagan ang hiwalay na pagsubok ng dalawang paraan ng paghahanap ng kapaki-pakinabang na pagsusuri ng larawan. Ang nakatalagang teknisyan mo lang ang magmamarka. Kailangan din ang pahintulot ng ibang magsasaka. Kusang-loob ito.',
    'Mahimo kang motugot sa lahi nga pagsulay sa duha ka paagi sa pagpangita og mapuslanong pagsusi sa hulagway. Ang gitahasan nimo nga teknisyan lang ang mohatag og marka. Kinahanglan usab ang pagtugot sa ubang mag-uuma. Boluntaryo kini.'],
  privacy:['The server compares reviewed photos. Suggestions show the sign, photo types and a question. Photos and names stay private. We keep your choice and linked ratings. Admins see totals only. Withdrawing either permission erases linked study ratings. Your report stays available.',
    'Inihahambing ng server ang mga nasuring larawan. Palatandaan, uri ng larawan at tanong lang ang makikita. Pribado ang mga larawan at pangalan. Itinatago ang pasya at kaugnay na marka. Kabuuan lang ang nakikita ng admin. Kapag binawi ang alinmang pahintulot, mabubura ang kaugnay na marka sa pag-aaral. Mananatili ang ulat.',
    'Itandi sa server ang nasusi nga mga hulagway. Timailhan, matang sa hulagway ug pangutana lang ang makita. Pribado ang ngalan ug litrato. Tipigan ang desisyon ug mga marka. Kinatibuk-an lang ang makita sa admin. Kon bawion ang bisan unsang pagtugot, mapapas ang mga marka sa pagtuon. Magpabilin ang taho.'],
  technician:['After recording a visible sign, rate how useful each suggestion would be for your next field check. Try this before ordinary comparison. The method and score are hidden. Ratings are final and leave the case unchanged.',
    'Pagkatapos maitala ang tiyak na palatandaan, markahan ang pakinabang ng bawat mungkahi sa susunod na inspeksiyon. Subukan bago ang karaniwang paghahambing. Nakatago ang paraan at iskor. Pinal ang marka at hindi mababago ang kaso.',
    'Pagkahuman masusi ang hulagway nga may klarong timailhan, markahi ang kapuslanan sa matag sugyot sa sunod nga pagsusi. Sulayi una sa kasagarang pagtandi. Gitago ang pamaagi ug puntos. Pinal ang marka ug dili mausab ang kaso.'],
  administrator:['All study dates · Compare the top Phase 8 suggestion with the most recent earlier review for the same crop and sign. Only reports with suggestions from both methods are rated. These ratings measure usefulness for field checks. They cannot establish diagnostic accuracy.',
    'Lahat ng petsa · Ihambing ang unang mungkahi ng Phase 8 at ang pinakahuling naunang pagsusuri ng parehong pananim at palatandaan. Kailangan ang mungkahi ng dalawang paraan. Sinusukat ang pakinabang sa inspeksiyon, hindi ang katumpakan ng diyagnosis.',
    'Tanang petsa · Itandi ang unang sugyot sa Phase 8 ug ang labing bag-ong naunang pagsusi sa samang tanom ug timailhan. Kinahanglan ang sugyot sa duha ka pamaagi. Kapuslanan sa pagsusi ang sukdon, dili katukma sa diyagnosis.'],
  off:['Study off','Hindi kasali','Wala miapil'],
  on:['This report is in the study','Kasali ang ulat na ito','Apil kini nga taho'],
  enable:['Allow ordinary comparison above first, then refresh. You can also skip this study.','Payagan muna ang paghahambing sa itaas at i-refresh. Maaari ring laktawan ito.','Itugot una ang pagtandi sa ibabaw ug i-refresh. Mahimo usab kining laktawan.'],
  join:['I agree · Join for this report','Sumasang-ayon ako · Isali ang ulat','Mouyon ko · Iapil ang taho'],
  leave:['Leave study and erase linked ratings','Umalis at burahin ang mga kaugnay na marka','Mobiya ug papason ang mga marka'],
  start:['Find blinded suggestions','Hanapin ang mga mungkahi','Pangitaa ang mga sugyot'],
  totals:['View study results','Tingnan ang resulta','Tan-awa ang resulta'],
  example:['Try a fictional example','Subukan ang halimbawa','Sulayi ang pananglitan'],
  sample:['Practice only · Fictional data stays on this device','Pagsasanay lang · Halimbawa sa device na ito','Pagbansay lang · Pananglitan sa device lang'],
  practice:['Finish practice','Tapusin ang pagsasanay','Humanon ang pagbansay'],
  practiced:['Practice complete. No rating was sent.','Tapos na. Walang ipinadalang marka.','Nahuman na. Walay gipadalang marka.'],
  permission:['This report needs both permissions. Continue normal case work.','Kailangan ang dalawang pahintulot. Ituloy ang karaniwang gawain.','Kinahanglan ang duha ka pagtugot. Ipadayon ang naandang buluhaton.'],
  review:['A recorded photo review with a specific visible sign is required.','Kailangan ng naitalang pagsusuri na may tiyak na palatandaan.','Kinahanglan ang natala nga pagsusi nga may klarong timailhan.'],
  empty:['Too few earlier eligible reviews. Two distinct examples and a matching sign are needed.','Kulang ang naunang pagsusuri. Kailangan ng dalawang magkaibang halimbawa at tugmang palatandaan.','Kulang ang naunang pagsusi. Kinahanglan ang duha ka lainlaing pananglitan ug tugmang timailhan.'],
  weak:['No close visual match. No pair to rate.','Walang katugmang larawan na mamarkahan.','Walay susamang hulagway nga markahan.'],
  quality:['The reviewed photos lack clear detail for this comparison.','Kulang ang linaw ng mga nasuring larawan.','Kulang sa kaklaro ang mga hulagway.'],
  incomplete:['Some photos are unclear or unavailable. Try again later.','Malabo o hindi makuha ang ilang larawan. Subukan muli mamaya.','Dili klaro o dili makuha ang ubang hulagway. Sulayi unya.'],
  rated:['Ratings saved for this report.','Naitala na ang marka para sa ulat.','Natala na ang marka sa taho.'],
  small:['Results appear once technicians give clear ratings on reports from at least five farmers.','Kailangan ang malinaw na marka sa ulat ng limang magkakaibang magsasaka.','Kinahanglan ang klarong marka sa mga taho sa lima ka lainlaing mag-uuma.'],
  loading:['Working…','Sandali…','Kadiyot…'],
  error:['Could not confirm the result. Refresh to check before trying again.','Hindi makumpirma ang resulta. I-refresh muna.','Wala makumpirma ang resulta. I-refresh una.'],
  changed:['Access, permission or evidence changed. Refresh to check.','Nagbago ang access, pahintulot o ebidensiya. I-refresh muna.','Nausab ang access, pagtugot o ebidensiya. I-refresh una.'],
  refresh:['Refresh study','I-refresh ang pag-aaral','I-refresh ang pagtuon'],
  single:['Both methods gave the same visible suggestion. One rating counts for both.','Pareho ang nakikitang mungkahi. Isang marka para sa dalawa.','Pareho ang makita nga sugyot. Usa ka marka alang sa duha.'],
  suggestion:['Suggestion','Mungkahi','Sugyot'],
  yes:['Useful','Kapaki-pakinabang','Mapuslanon'],
  no:['Not useful','Hindi kapaki-pakinabang','Dili mapuslanon'],
  unsure:['Unsure','Hindi tiyak','Dili sigurado'],
  submit:['Save final ratings','Itala ang pinal na marka','Itipig ang kataposang mga marka'],
  ai:['Phase 8 · Photo similarity','Phase 8 · Pagkakatulad ng larawan','Phase 8 · Pagkapareho sa hulagway'],
  recent:['Latest review with the same sign','Pinakahuling tugmang pagsusuri','Labing bag-ong tugmang pagsusi'],
  useful:['Rated useful','May pakinabang','Mapuslanon'],
  paired:['Reports with clear ratings','Mga ulat na may tiyak na marka','Mga taho nga may klarong marka'],
  unclear:['Excluded as unsure','Hindi isinama dahil di-tiyak','Wala giapil kay dili sigurado'],
  shared:['Same visible suggestion','Parehong mungkahi','Parehong sugyot'],
  aiOnly:['Only Phase 8 useful','Phase 8 lang ang nakatulong','Phase 8 lang ang mapuslanon'],
  recentOnly:['Only the recent review useful','Huling pagsusuri lang ang nakatulong','Bag-ong pagsusi lang ang mapuslanon'],
  both:['Both useful','Parehong nakatulong','Parehong mapuslanon'],
  neither:['Neither useful','Walang nakatulong','Walay mapuslanon'],
};

export const votes=['yes','no','unsure'];
export function studyText(language){
  const index=['en','fil','ceb'].indexOf(language);
  return Object.fromEntries(Object.entries(copy).map(([key,words])=>[key,words[index]||words[0]]));
}

export function suggestions(cards,language,tr){
  return cards.map((card,i)=>({
    title:studyText(language).suggestion+' '+(i?'B':'A')+' · '+tr(signs[card.sign]),
    evidence:evidenceLabels(card).map(label=>tr(label)).join(' · '),
    question:questionForSign(card.sign,language),
  }));
}

export function scores(data,c){
  const {paired,both,aiOnly,recentOnly,shared,total,neither}=data;
  const metric=(title,n)=>({title,percent:Math.round(100*n/paired),value:n+' / '+paired+' ('+(100*n/paired).toFixed(1)+'%)'});
  return {metrics:[metric(c.ai,both+aiOnly),metric(c.recent,both+recentOnly)],
    rows:[[c.paired,paired],[c.unclear,total-paired],[c.shared,shared],[c.both,both],
      [c.aiOnly,aiOnly],[c.recentOnly,recentOnly],[c.neither,neither]]};
}

export function practice(role){
  return role==='technician'?{state:'ready',sample:true,cards:[
    {sign:'spots',pair:true,reply:false},{sign:'yellow',pair:false,reply:true},
  ]}:{state:'results',sample:true,paired:12,total:15,shared:4,both:5,aiOnly:3,recentOnly:2,neither:2};
}

// Both clients clear a pending request and all votes when the panel closes.
export function matchSession(role,base,request,redraw){
  const farmer=role==='farmer', admin=role==='administrator';
  const path=admin?'/analytics/fieldlens/match-study':base+'/match-study';
  let task, data, choices=[];
  function set(value){
    data=value;
    choices=[];
    redraw();
  }
  function clear(){
    task?.abort();
    task=undefined;
    data=undefined;
    choices=[];
  }
  async function run(action){
    if(task)return;
    if(action==='example')return set(practice(role));
    if(action==='submit' && data?.sample)return set({state:'practiced',sample:true});
    let method=farmer||admin?'GET':'POST',suffix='',body;
    if(action==='submit'){
      if(!data?.key || !data.cards.every((_,i)=>votes.includes(choices[i])))return;
      method='PUT';suffix='/ratings';body={key:data.key,votes:choices};
    }else if(action==='consent'){
      if(!data?.enabled)return;
      method='PUT';body={allowed:!data.allowed,revision:data.revision,comparisonRevision:data.comparisonRevision};
    }
    const pending=new AbortController();
    task=pending;
    set({state:'loading'});
    try{
      const result=await request(path+suffix,{method,body,signal:pending.signal});
      if(!pending.signal.aborted)set(farmer?{...result,state:result.allowed?'on':'off'}:result);
    }catch(error){
      if(!pending.signal.aborted)set({state:[403,409].includes(error.status)?'changed':'error'});
    }finally{
      if(task===pending)task=undefined;
    }
  }
  return {clear,run,choose(i,value){if(data?.cards?.[i] && votes.includes(value)){choices[i]=value;redraw();}},
    view(lang){
      const c=studyText(lang), state=data?.state;
      const ready=state==='ready';
      const actions=[];
      if(state!=='loading'){
        if(farmer && data?.enabled)actions.push({id:'consent',label:data.allowed?c.leave:c.join});
        if(ready)actions.push({id:'submit',label:data.sample?c.practice:c.submit,
          disabled:!data.cards.every((_,i)=>votes.includes(choices[i]))});
        if(!ready && state!=='rated'){
          actions.push({id:'refresh',label:state && !data.sample || farmer?c.refresh:admin?c.totals:c.start});
          if(!farmer && !data?.sample)actions.push({id:'example',label:c.example});
        }
      }
      return {c,intro:c[role],privacy:farmer?c.privacy:'',sample:data?.sample,
        status:ready?(data.cards.length===1?c.single:''):state==='results'?'':c[state]||'',
        hint:farmer && data?.enabled===false?c.enable:'',
        cards:data?.cards,choices,actions,summary:state==='results'?scores(data,c):undefined};
    }};
}
