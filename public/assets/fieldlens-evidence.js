import { replyCopy } from './fieldlens-replies.js';

export const evidencePath='/analytics/fieldlens/evidence';
export const gapTopics=['part','change','extent','time','photo'];

/** @typedef {{n:number,total:number}|null} Ratio */
/** @typedef {{days:number,state:'limited'} | {days:number,state:'ready',response:Ratio,medianHours:number|null,withinDay:Ratio,repeat:Ratio,gaps:Record<string,Ratio>}} Evidence */

const labels={
  title:['FieldLens · Evidence dashboard','FieldLens · Buod ng ebidensya','FieldLens · Sumada sa ebidensiya'],
  days:['Last {n} days','Nakaraang {n} araw','Miaging {n} ka adlaw'],
  scope:['Technician requests sent during this period. Rice cases are excluded.',
    'Mga hiling ng tekniko sa panahong ito. Hindi kasama ang mga ulat sa palay.',
    'Mga hangyo sa teknisyan niining panahona. Wala apil ang mga taho sa humay.'],
  response:['Requests answered','Mga hiling na nasagot','Mga hangyo nga natubag'],
  median:['Median reply time','Gitnang tagal ng pagsagot','Tunga-tungang oras sa pagtubag'],
  withinDay:['Replies within 24 hours','Mga sagot sa loob ng 24 oras','Mga tubag sulod sa 24 oras'],
  repeat:['Cases with repeat requests','Mga kasong inulit ang paghiling','Mga kaso nga gisubli ang hangyo'],
  basis:['Time runs from a request to the matching farmer reply. A repeat means two or more requests on one case in the period.',
    'Mula sa paghiling hanggang sa kaukulang sagot ng magsasaka ang oras. Dalawa o higit pang hiling sa isang kaso sa panahong ito ang itinuturing na pag-uulit.',
    'Gikan sa hangyo hangtod sa katugbang nga tubag sa mag-uuma ang oras. Ang duha o labaw pang hangyo sa usa ka kaso niining panahona giisip nga pagbalik.'],
  gaps:['Remaining evidence gaps','Mga kulang pang detalye','Mga kulang pa nga detalye'],
  method:['Each bar shows the share of cases still missing a requested detail. FieldLens checks the latest answered request on cases under investigation. Earlier farmer notes count for text. Only new reply photos count.',
    'Bawat bar ay bahagi ng mga kasong kulang pa sa hiniling na detalye. Sinusuri ang huling nasagot na hiling sa mga kasong iniimbestigahan. Kasama ang naunang sinabi ng magsasaka. Bagong larawan lang sa sagot ang binibilang.',
    'Ang matag bar nagpakita sa bahin sa mga kasong kulang pa sa gihangyong detalye. Gisusi ang kataposang natubag nga hangyo sa mga kaso nga giimbestigahan. Apil ang naunang gisulti sa mag-uuma. Bag-ong litrato lang sa tubag ang giihap.'],
  sample:['{n} replies','{n} sagot','{n} ka tubag'],
  privacy:['A dash means no eligible data or a protected group. Each nonempty group, including its remainder, needs at least five distinct farmers.',
    'Ang gitling ay walang sapat na tala o protektado ang grupo. Kailangan ang limang magkakaibang magsasaka sa bawat grupong may tala, pati sa natitira.',
    'Ang badlis nagpasabot nga walay takos nga datos o protektado ang grupo. Kinahanglan og lima ka lahi nga mag-uuma sa matag grupo nga may datos, apil ang nahibilin.'],
  limited:['No measures can be shown for this period yet.','Wala pang maipakitang sukatan sa panahong ito.','Wala pay ikapakitang sukod niining panahona.'],
  example:['View example','Tingnan ang halimbawa','Tan-awa ang pananglitan'],
  practice:['Example only · Fictional data','Halimbawa lang · Kathang-isip na datos','Pananglitan lang · Hinimo nga datos'],
  refresh:['Refresh evidence','I-refresh ang ebidensya','I-refresh ang ebidensiya'],
  back:['Show office results','Ipakita ang resulta ng opisina','Ipakita ang resulta sa opisina'],
  loading:['Loading evidence…','Kinukuha ang ebidensya…','Gikuha ang ebidensiya…'],
  failure:['Evidence could not be loaded. Check access and retry.','Hindi makuha ang ebidensya. Suriin ang access at subukan muli.','Dili makuha ang ebidensiya. Susiha ang access ug sulayi pag-usab.'],
  close:['Close evidence dashboard','Isara ang buod','Isira ang sumada'],
  hours:['hours','oras','oras'],
};

const pair=(n,total)=>({n,total});
export function evidenceExample(days){
  return {state:'ready',days,response:pair(62,80),medianHours:12.5,withinDay:pair(46,62),repeat:pair(14,64),
    gaps:{part:pair(0,16),change:pair(6,20),extent:pair(12,24),time:null,photo:pair(8,16)}};
}

export function evidenceCopy(lang){
  const i=['en','fil','ceb'].indexOf(lang);
  return Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]||v[0]]));
}

export function evidenceView(data,lang){
  const c=evidenceCopy(lang),topics=replyCopy(lang);
  function rate(label,value){
    const percent=value?Math.round(value.n*1000/value.total)/10:null;
    return {label,percent,value:value?percent+'%':'—',count:value?value.n+' / '+value.total:''};
  }
  return {
    metrics:[rate(c.response,data.response),
      {label:c.median,value:data.medianHours==null?'—':(data.medianHours||'<0.1')+' '+c.hours,
        count:data.medianHours==null?'':c.sample.replace('{n}',String(data.response.n)),percent:null},
      rate(c.withinDay,data.withinDay),rate(c.repeat,data.repeat)],
    gaps:gapTopics.map(key=>rate(topics[key],data.gaps[key])),
  };
}

function validResult(data,days){
  if(data?.days!==days)return false;
  if(data.state==='limited')return true;
  if(data.state!=='ready' || !data.gaps)return false;
  const ratios=[data.response,data.repeat,data.withinDay,...gapTopics.map(k=>data.gaps[k])];
  if(!ratios.every(r=>r===null || (Number.isSafeInteger(r?.n) && Number.isSafeInteger(r.total) &&
    r.total>=5 && r.n>=0 && r.n<=r.total && (!r.n || r.n>=5) && (r.n===r.total || r.total-r.n>=5))))return false;
  if(data.withinDay && data.withinDay.total!==data.response?.n)return false;
  return data.response?.n ? Number.isFinite(data.medianHours) && data.medianHours>=0 : data.medianHours===null;
}

// Every period or account has its own session. Closing or switching to a
// fictional example invalidates any slower response from the previous view.
export function evidenceSession(days,read,draw){
  return periodSession(days,read,draw,evidencePath,evidenceExample,validResult);
}

/**
 * @template T
 * @param {(days:number)=>T} example
 */
export function periodSession(days,read,draw,path,example,valid){
  let controller;
  const state={open:false,busy:false,example:false,failed:false,data:/** @type {T|null} */(null)};
  function clear(){
    controller?.abort();
    controller=null;
    Object.assign(state,{open:false,busy:false,example:false,failed:false,data:null});
  }
  async function run(action){
    clear();
    if(action==='close'){draw();return;}
    state.open=true;
    if(action==='example'){
      state.example=true;
      state.data=example(days);
      draw();
      return;
    }
    const current=controller=new AbortController();
    state.busy=true;
    draw();
    try{
      const data=await read(path+'?days='+days,{signal:current.signal});
      if(current.signal.aborted)return;
      if(!valid(data,days))throw Error('Invalid evidence result');
      state.data=data;
    }catch{
      if(current.signal.aborted)return;
      state.failed=true;
    }
    state.busy=false;
    draw();
  }
  return {state,run,clear};
}
