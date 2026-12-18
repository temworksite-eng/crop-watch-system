// A fresh shadow model for each evaluation. No persisted weights or automatic promotion.
const labels = ['other','spots','holes','yellow','wilt','none'];
const valid = row => labels.slice(0,5).includes(row.topic) && labels.includes(row.best) &&
  ['short','medium','long'].includes(row.detail) && ['en','fil','ceb'].includes(row.lang);
const vector = row => [1, ...labels.slice(1,5).map(topic=>Number(topic===row.topic)),
  Number(row.detail==='medium'),Number(row.detail==='long'),Number(row.lang==='fil'),Number(row.lang==='ceb')];

function probabilities(weights,x) {
  const logits=weights.map(w=>w.reduce((sum,v,j)=>sum+v*x[j],0));
  const peak=Math.max(...logits);
  const exp=logits.map(n=>Math.exp(n-peak)), total=exp.reduce((a,b)=>a+b);
  return exp.map(n=>n/total);
}

// Multinomial logistic regression with an unpenalized intercept and L2 penalty.
// Train on earlier first observations only. No outcomes, answers or arm in predictors.
export function evaluateQuestions(rows) {
  const seen=new Set(), samples=[];
  for (const row of rows) {
    if (!valid(row) || row.subject==null || seen.has(row.subject)) continue;
    seen.add(row.subject);
    samples.push(row);
  }
  if (samples.length<30) return null;
  const cutoff=Math.floor(samples.length*0.8);
  const test=samples.slice(cutoff);
  // Exclude early reports labeled only after the holdout began. Collapse identical
  // examples to keep fitting cost bounded as the number of farmers increases.
  const bins=new Map();
  let trained=0;
  for(const row of samples.slice(0,cutoff)) {
    if(test[0].enrolled!=null && (row.rated==null || row.rated>=test[0].enrolled)) continue;
    const key=[row.topic,row.lang,row.detail,row.best].join('/');
    if(!bins.has(key)) bins.set(key,{x:vector(row),y:labels.indexOf(row.best),n:0});
    bins.get(key).n++;
    trained++;
  }
  const train=[...bins.values()];
  if (trained<24 || new Set(train.map(r=>r.y)).size<2) return null;
  const weights=labels.map(()=>train[0].x.map(()=>0));
  for(let step=0;step<100;step++){
    const gradient=weights.map(w=>w.map((v,k)=>k ? 0.03*v : 0));
    for(const {x,y,n} of train){
      const prob=probabilities(weights,x);
      for(let i=0;i<labels.length;i++){
        const err=n*(prob[i]-Number(y===i))/trained;
        for(let j=0;j<x.length;j++) gradient[i][j]+=err*x[j];
      }
    }
    weights.forEach((w,i)=>w.forEach((_,j)=>{w[j]-=0.6*gradient[i][j];}));
  }
  const score=predict=>test.filter(row=>predict(row)===row.best).length;
  return {train:trained,test:test.length,fixed:score(()=>'other'),current:score(r=>r.topic),
    candidate:score(row=>{
      const p=probabilities(weights,vector(row));
      return labels[p.indexOf(Math.max(...p))];
    })};
}

const distinct=rows=>new Set(rows.map(r=>r.subject)).size;
const round=n=>Math.round(n*10)/10;
function median(seconds){
  if (!seconds.length) return null;
  seconds.sort((a,b)=>a-b);
  return Math.round((seconds[Math.floor((seconds.length-1)/2)]+seconds[Math.floor(seconds.length/2)])/2);
}

function armStats(rows,showCompleted,showReviewed,pilot) {
  const complete=rows.filter(r=>r.seconds!=null);
  const reviewed=complete.filter(r=>r.outcome);
  const result={starts:rows.length, farmers:distinct(rows)};
  if(!showCompleted) return result;
  result.submitted=complete.length;
  result.seconds=median(complete.map(r=>r.seconds));
  if(!showReviewed) return result;
  result.reviewed=reviewed.length;
  result.mandatory=reviewed.filter(r=>r.outcome==='mandatory').length;
  result.missing=reviewed.filter(r=>r.outcome==='missing').length;
  result.prompted=reviewed.filter(r=>r.topic).length;
  result.fallback=reviewed.filter(r=>r.topic==='other').length;
  result.agreed=reviewed.filter(r=>r.topic && r.best===(r.arm==='fixed'?'other':r.topic)).length;
  // Approximate 95% interval using farmer clusters so repeated reports stay together.
  const clusters=new Map();
  const rate=result.missing/reviewed.length;
  for(const row of reviewed) clusters.set(row.subject,
    (clusters.get(row.subject)||0)+Number(row.outcome==='missing')-rate);
  const n=clusters.size;
  if(pilot) result.reviewedFarmers=n;
  const se=Math.sqrt(n/(n-1)*[...clusters.values()].reduce((s,e)=>s+e*e,0))/reviewed.length;
  result.interval=n>=20 && se>0 ? [round(100*Math.max(0,rate-1.96*se)),round(100*Math.min(1,rate+1.96*se))] : null;
  return result;
}

function compare(rows,lang,pilot=false){
  const arms=['fixed','model'].map(arm=>rows.filter(r=>r.arm===arm));
  if(arms.some(group=>distinct(group)<5)) return null;
  const completed=arms.every(group=>distinct(group.filter(r=>r.seconds!=null))>=5);
  const reviewed=completed && arms.every(group=>distinct(group.filter(r=>r.outcome && r.seconds!=null))>=5);
  const [fixed,model]=arms.map(group=>armStats(group,completed,reviewed,pilot));
  const change={};
  if(completed){
    change.completion=round(100*(model.submitted/model.starts-fixed.submitted/fixed.starts));
    change.seconds=model.seconds-fixed.seconds;
  }
  if(reviewed && fixed.missing>0) change.reduction=round(100*(1-
    (model.missing/model.reviewed)/(fixed.missing/fixed.reviewed)));
  return {lang,fixed,model,change};
}

// Fixed slices only. Do not disclose a suppressed language through subtraction.
export function studyResults(rows,pilot=false){
  const all=compare(rows,'all',pilot);
  if(!all) return {groups:[],evaluation:null};
  const groups=['en','fil','ceb'].filter(lang=>rows.some(r=>r.lang===lang))
    .map(lang=>compare(rows.filter(r=>r.lang===lang),lang));
  const detailed=groups.length>1 && groups.every(g=>g?.fixed.reviewed);
  return {groups:detailed?[all,...groups]:[all],
    evaluation:all.fixed.reviewed ? evaluateQuestions(rows.filter(r=>r.outcome && r.seconds!=null)) : null};
}
