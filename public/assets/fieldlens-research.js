import { practiceReplay, replayWindow } from './fieldlens-replay.js';

export const researchPath='/analytics/fieldlens/research';
export const studies=['rice','framing','replay','matches','labels'];
const round=n=>Math.round(n*10)/10;
const count=(key,n,unit='count')=>({key,n,unit});
const ratio=(key,n,d,interval=null)=>({key,n,d,interval,unit:'percent'});
const group=(title,rows,lang='')=>({title,rows,lang});

// Only applied to model scores on first observations of distinct held-out farmers.
// Multiple reports or photo pairs from one farmer are not independent samples.
export function scoreInterval(n,d){
  if(!Number.isSafeInteger(d)||d<1||!Number.isSafeInteger(n)||n<0||n>d)return null;
  const p=n/d,z=1.96,q=z*z/d;
  const mid=p+q/2, half=z*Math.sqrt((p*(1-p)+q/4)/d);
  return [round(100*Math.max(0,(mid-half)/(1+q))),round(100*Math.min(1,(mid+half)/(1+q)))];
}

function modelScores(e){
  return group('learning',[count('train',e.train),count('holdout',e.test),
    ...['fixed','current','candidate'].map(k=>ratio(k,e[k],e.test,scoreInterval(e[k],e.test)))]);
}

function riceGroups(data){
  const result=[];
  for(const g of data.groups){
    for(const arm of ['fixed','model']){
      const a=g[arm];
      const rows=[count('farmers',a.farmers),count('starts',a.starts)];
      if(a.submitted!=null)rows.push(ratio('submitted',a.submitted,a.starts),count('seconds',a.seconds,'s'));
      if(a.reviewed!=null)rows.push(ratio('contacts',a.missing,a.reviewed,a.interval),
        count('required',a.mandatory),ratio('agreed',a.agreed,a.prompted));
      result.push(group(arm,rows,g.lang));
    }
    const {completion,seconds,reduction}=g.change;
    if(completion!=null)result.push(group('targets',[
      count('reduction',reduction??null,'%'),count('delta',completion,'pp'),count('time',seconds,'s'),
    ],g.lang));
  }
  if(data.evaluation)result.push(modelScores(data.evaluation));
  return result;
}

function framingGroups(d){
  return [group('coverage',[count('farmers',d.farmers),count('pairs',d.pairs),
    count('timeGap',round(d.deltaMs/1000),'s')]),...['ordinary','guided'].map(k=>{
    const a=d[k];
    return group(k,[ratio('comparable',a.yes,d.pairs),ratio('aligned',a.aligned,d.pairs),
      count('uncertain',a.unsure),count('seconds',round(a.ms/1000),'s')]);
  })];
}

function matchGroups(d){
  return [group('useful',[ratio('aiMatch',d.both+d.aiOnly,d.paired),ratio('recentMatch',d.both+d.recentOnly,d.paired)]),
    group('coverage',[count('ratings',d.total),count('clearPairs',d.paired),count('excluded',d.total-d.paired),
      ...['shared','both','aiOnly','recentOnly','neither'].map(k=>count(k,d[k]))])];
}

function labelGroups(d){
  const results=[group('coverage',[count('examples',d.total),count('subjects',d.subjects),
    count('pendingCount',d.pending),count('disputes',d.unresolved),ratio('agreement',d.agreements,d.paired)])];
  if(d.evaluation)results.push(modelScores(d.evaluation));
  return results;
}

function replayGroups(r){
  return [group('coverage',[ratio('comparableGroups',r.paired,r.total)]),...['monthly','seasonal'].map(k=>
    group(k,[ratio('supported',r[k].supported,r[k].checked),count('flags',r[k].flags),
      count('unscored',r[k].flags-r[k].checked),count('missed',r[k].missed)]))];
}

// Reuse only released aggregates. The private area replay never joins the server snapshot.
export function researchSections(data,history=null){
  return studies.map((key,i)=>{
    const item=data[key];
    let status=item.state,groups=[],hint='';
    if(status==='ok'){
      const d=item.data;
      if(key==='rice'){
        groups=riceGroups(d);
        const all=d.groups[0];
        status=!all?'waiting':all.fixed.reviewed?'ready':'partial';
        hint=status==='ready'?'riceNote':'riceMin';
      }else if(key==='framing'){
        status=d.pending?'waiting':'ready';
        if(!d.pending)groups=framingGroups(d);
        hint=d.pending?'framingMin':'framingNote';
      }else if(key==='matches'){
        status=d.state==='results'?'ready':'waiting';
        if(status==='ready')groups=matchGroups(d);
        hint=status==='ready'?'matchNote':'matchMin';
      }else if(key==='labels'){
        status=d.evaluation?'ready':d.total?'partial':'waiting';
        groups=labelGroups(d);
        hint=d.evaluation?'labelNote':d.pending||d.unresolved?'finish':'minimum';
      }else{
        status=!history?'permission':!history.paired?'waiting':
          history.monthly.checked && history.seasonal.checked?'ready':'partial';
        if(history)groups=replayGroups(history);
        hint=!history?'replayNote':!history.paired?'noHistory':'historyNote';
      }
    }
    return {key,phase:13+i,status,groups,hint};
  });
}

export function historicalSummary({rows,paired,monthly,seasonal}){
  return {total:rows.length,paired,monthly,seasonal};
}

export function canExport(data){
  if(!data || data.sample)return false;
  return researchSections(data).some(s=>s.key!=='replay' && (s.status==='ready' ||
    (s.status==='partial' && s.key==='rice')));
}

export function researchExample(pilot=false){
  const arm={farmers:40,starts:50,submitted:45,reviewed:40,mandatory:3,prompted:38,agreed:25,
    ...(pilot?{reviewedFarmers:32}:{})};
  const evaluation={train:48,test:12,fixed:3,current:7,candidate:8};
  const ok=data=>({state:'ok',data});
  const period=replayWindow();
  return {sample:true,asOf:null,replay:ok(period),history:historicalSummary(practiceReplay(period.through)),
    ...(pilot?{pilot:ok({revision:1,target:40,retention:80,baseline:25})}:{}),
    rice:ok({groups:[{lang:'all',fixed:{...arm,seconds:104,missing:10,interval:[11.4,38.6]},
      model:{...arm,seconds:117,missing:8,interval:[7.5,32.5],agreed:29},
      change:{completion:0,seconds:13,reduction:20}}],evaluation}),
    framing:ok({farmers:18,pairs:20,deltaMs:2600,
      ordinary:{yes:11,aligned:13,unsure:2,ms:11500},guided:{yes:16,aligned:17,unsure:1,ms:14300}}),
    matches:ok({state:'results',paired:24,total:28,shared:5,both:10,aiOnly:6,recentOnly:4,neither:4}),
    labels:ok({total:32,subjects:30,paired:32,agreements:26,pending:0,unresolved:0,
      evaluation:{train:24,test:6,fixed:1,current:3,candidate:4}})};
}
