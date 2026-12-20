import { evidenceCopy, periodSession } from './fieldlens-evidence.js';

export const trendsPath='/analytics/fieldlens/trends';
const periods=['previous','recent'];
const day=86400000;

const labels={
  title:['FieldLens · Evidence trends','FieldLens · Mga pagbabago sa ebidensya','FieldLens · Mga kausaban sa ebidensiya'],
  scope:['Compare two {n}-day periods of technician requests. Nine full days are set aside for replies and follow-up. Dates use Philippine time. Rice reports are excluded.',
    'Paghambingin ang dalawang yugto ng tig-{n} araw ng mga hiling ng tekniko. May siyam na buong araw para sa sagot at kasunod na aksyon. Oras sa Pilipinas ang gamit. Hindi kasama ang mga ulat sa palay.',
    'Itandi ang duha ka yugto sa mga hangyo sa teknisyan nga tag-{n} ka adlaw. Adunay siyam ka tibuok adlaw alang sa tubag ug sunod nga aksiyon. Oras sa Pilipinas ang gigamit. Wala apil ang mga taho sa humay.'],
  previous:['Earlier','Nauna','Una'],
  recent:['Later','Sumunod','Sunod'],
  reply:['Farmer replied within 7 days','Sumagot ang magsasaka sa loob ng 7 araw','Mitubag ang mag-uuma sulod sa 7 ka adlaw'],
  repeat:['Another request within 7 days','May panibagong hiling sa loob ng 7 araw','Laing hangyo sulod sa 7 ka adlaw'],
  follow:['Technician action within 48 hours of reply','Aksyon ng tekniko sa loob ng 48 oras mula sa sagot','Aksiyon sa teknisyan sulod sa 48 ka oras human sa tubag'],
  points:['percentage points','puntos ng porsiyento','puntos sa porsiyento'],
  replies:['replies','sagot','tubag'],
  limited:['No comparable measures yet. Both periods need enough eligible records.',
    'Wala pang maihahambing. Kailangang sapat ang mga tala sa dalawang yugto.',
    'Wala pay ikatandi. Kinahanglang igo ang mga rekord sa duha ka yugto.'],
  hidden:['Comparison withheld','Hindi ipinakita ang paghahambing','Gitago ang pagtandi'],
  basis:['Reply and repeat rates use requests. Reply time and technician action use matched replies within seven days. An action means an assessment, update, new request or decision on the same case.',
    'Batay sa mga hiling ang antas ng pagsagot at pag-ulit. Batay sa mga sagot sa loob ng pitong araw ang oras at aksyon ng tekniko. Kabilang sa aksyon ang pagsusuri, update, bagong hiling o desisyon sa parehong kaso.',
    'Ang mga hangyo maoy basehan sa tubag ug pagsubli. Ang oras ug aksiyon sa teknisyan gibase sa mga tubag sulod sa pito ka adlaw. Apil sa aksiyon ang pagsusi, update, bag-ong hangyo o desisyon sa samang kaso.'],
  context:['Check remaining gaps in the evidence dashboard before changing questions. A new request may cover a different topic. Changes here do not establish a cause or rate staff performance.',
    'Suriin ang mga kulang sa buod ng ebidensya bago baguhin ang mga tanong. Maaaring iba ang paksa ng bagong hiling. Hindi ito patunay ng sanhi o sukatan ng pagganap ng kawani.',
    'Susiha ang mga kulang sa sumada sa ebidensiya sa dili pa usbon ang mga pangutana. Mahimong lahi ang hilisgutan sa bag-ong hangyo. Dili kini pamatuod sa hinungdan o sukod sa trabaho sa kawani.'],
  privacy:['Both values are hidden if either period has no data or any nonempty outcome group has fewer than five distinct farmers.',
    'Parehong halaga ang itinatago kung walang datos sa isang yugto o kung wala pang limang magkakaibang magsasaka sa isang pangkat na may tala.',
    'Gitago ang duha ka bili kon walay datos sa usa ka yugto o ubos sa lima ka lahing mag-uuma ang usa ka grupo nga may rekord.'],
  refresh:['Refresh trends','I-refresh ang mga pagbabago','I-refresh ang mga kausaban'],
  close:['Close trends','Isara ang mga pagbabago','Isira ang mga kausaban'],
};

export function trendsCopy(lang){
  const i=Math.max(0,['en','fil','ceb'].indexOf(lang));
  return {...evidenceCopy(lang),...Object.fromEntries(Object.entries(labels).map(([k,v])=>[k,v[i]]))};
}

// Reject extra database fields before returning data over either API.
function exact(obj,keys){
  return obj && typeof obj==='object' && !Array.isArray(obj) &&
    Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
}
export function validTrends(data,days){
  if(!exact(data,['days','through','reply','repeat','follow']) || data.days!==days ||
    ![30,90,365].includes(days) || typeof data.through!=='string' ||
    !/^\d{4}-\d\d-\d\d$/.test(data.through) || !Number.isFinite(Date.parse(data.through)) ||
    new Date(data.through).toISOString().slice(0,10)!==data.through)return false;
  for(const key of ['reply','repeat','follow']){
    const pair=data[key];
    if(pair===null)continue;
    if(!exact(pair,periods))return false;
    for(const period of periods){
      const row=pair[period];
      if(!exact(row,key==='reply'?['n','total','median']:['n','total']))return false;
      const {n,total,median}=row;
      if(!Number.isSafeInteger(n)||!Number.isSafeInteger(total)||total<5||n<0||n>total||
          (n>0 && n<5)||(n<total && total-n<5))return false;
      if(key==='reply' && (n===0 ? median!==null : !Number.isFinite(median)||median<0||median>168))return false;
      if(key==='follow' && total!==data.reply?.[period].n)return false;
      if(key==='repeat' && data.reply && total!==data.reply[period].total)return false;
    }
  }
  return true;
}

export function trendsExample(days){
  return {days,through:'2026-11-30',
    reply:{previous:{n:30,total:50,median:18.5},recent:{n:36,total:45,median:12}},
    follow:{previous:{n:24,total:30},recent:{n:27,total:36}},
    repeat:{previous:{n:15,total:50},recent:{n:9,total:45}}};
}

export function trendsSession(days,read,draw){
  return periodSession(days,read,draw,trendsPath,trendsExample,validTrends);
}

export function trendsView(data,c,date){
  const end=Date.parse(data.through);
  const on=offset=>date(new Date(end+day*offset).toISOString().slice(0,10),'date');
  const ranges=[on(1-2*data.days)+' – '+on(-data.days),on(1-data.days)+' – '+on(0)];
  function metric(key){
    const median=key==='median',pair=median?data.reply:data[key];
    const label=c[key];
    if(!pair || (median && periods.some(p=>pair[p].median==null)))return {label,values:[],change:c.hidden};
    const values=periods.map(period=>{
      const {n,total,median:hours}=pair[period];
      const raw=median?hours:n*100/total;
      const value=median?(hours||'<0.1')+' '+c.hours:Math.round(raw*10)/10+'%';
      return {label:c[period],value,raw,count:median?n+' '+c.replies:n+' / '+total};
    });
    const change=Math.round((values[1].raw-values[0].raw)*10)/10;
    return {label,values,change:(change>0?'+':'')+change+' '+(median?c.hours:c.points)};
  }
  const rows=['reply','median','follow','repeat'].map(metric);
  return {ranges,rows,limited:rows.every(r=>!r.values.length)};
}
