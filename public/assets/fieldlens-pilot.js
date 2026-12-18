// The office plan is a recruitment estimate. Only released, observed counts set the results.
export const pilotKeys=['target','retention','baseline'];
export const pilotLimits={target:[20,1000000],retention:[1,100],baseline:[1,100]};

export function validatePlan(a){
  if(!a || !Number.isSafeInteger(a.revision) || a.revision<0 || a.revision>999999999 ||
    Object.keys(a).length!==4)return false;
  return pilotKeys.every(k=>Number.isSafeInteger(a[k]) && a[k]>=pilotLimits[k][0] && a[k]<=pilotLimits[k][1]);
}

export function planInput(fields,revision){
  if(!fields || pilotKeys.some(k=>!/^\d{1,7}$/.test(fields[k])))return null;
  const a={revision,...Object.fromEntries(pilotKeys.map(k=>[k,Number(fields[k])]))};
  return validatePlan(a)?a:null;
}

export function projectPlan(plan){
  return {enroll:Math.ceil(plan.target*100/plan.retention),rate:plan.baseline*8/10};
}

function validArm(a){
  // Bound the products below by Number.MAX_SAFE_INTEGER. The database enforces
  // integral seconds and the service returns a whole-second median.
  const keys=['starts','farmers','submitted','reviewed','reviewedFarmers','missing','mandatory','seconds'];
  return a && keys.every(k=>Number.isSafeInteger(a[k])&&a[k]>=0) &&
    a.starts<=10000000 && a.starts>=a.submitted && a.starts>=a.farmers &&
    a.submitted>=a.reviewed && a.reviewed>=a.missing+a.mandatory &&
    a.reviewedFarmers>=5 && a.reviewedFarmers<=Math.min(a.reviewed,a.farmers);
}

// Check inequalities on the underlying counts, before rounding the dashboard display.
// At least 20% relative reduction and no more than 2 percentage points lost.
const meetsReduction=(f,fd,m,md)=>5*m*fd<=4*f*md;
export function pilotEvidence(rice,plan){
  if(rice?.state!=='ok')return {status:'unavailable'};
  const groups=rice.data.groups,all=groups[0];
  if(!all || all.fixed.reviewed==null || all.model.reviewed==null)return {status:'waiting'};
  const {fixed:f,model:m}=all;
  if(all.lang!=='all' || !validArm(f) || !validArm(m))return {status:'unavailable'};
  const arms=[f,m].map(a=>({
    farmers:a.reviewedFarmers,reports:a.reviewed,pending:a.submitted-a.reviewed,
    remaining:plan?Math.max(0,plan.target-a.reviewedFarmers):null,
    interval:a.interval,contacts:a.missing,mandatory:a.mandatory,
  }));
  const completion=m.submitted*f.starts-f.submitted*m.starts;
  const denom=m.starts*f.starts;
  const seconds=m.seconds-f.seconds;
  const reduction=f.missing?100*(1-m.missing*f.reviewed/(f.missing*m.reviewed)):null;
  const targets=[
    {key:'reduction',value:reduction,met:reduction==null?null:meetsReduction(f.missing,f.reviewed,m.missing,m.reviewed),unit:'%'},
    {key:'delta',value:100*completion/denom,met:50*completion>=-denom,unit:'pp'},
    {key:'time',value:seconds,met:seconds<=30,unit:'s'},
  ];
  // All outstanding submissions reviewed, with opposite outcomes in each arm.
  // These are sensitivity scenarios, not confidence bounds or predictions.
  const pending=arms.some(a=>a.pending>0);
  let sensitivity=null;
  if(pending && f.missing){
    const best=meetsReduction(f.missing+arms[0].pending,f.submitted,m.missing,m.submitted);
    const worst=meetsReduction(f.missing,f.submitted,m.missing+arms[1].pending,m.submitted);
    sensitivity=worst?'holds':best?'couldChange':'stillMiss';
  }
  const issues=[];
  if(!plan)issues.push('noPlan');
  else if(arms.some(a=>a.remaining))issues.push('shortfall');
  if(pending)issues.push('outstanding');
  if(!f.missing)issues.push('zero');
  if(arms.some(a=>!a.interval))issues.push('uncertainty');
  const status=issues.length?'limited':targets.every(t=>t.met)?'discuss':'revisit';
  return {status,arms,targets,sensitivity,issues,languages:groups.slice(1).map(g=>g.lang)};
}
