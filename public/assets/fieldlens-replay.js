// A replay never supplies a decision, case ID or key to the operational plans API.
export const replayPath='/analytics/fieldlens/replay';
export const protocol='seasonal-v1';
export const replayRequest=(area,through)=>({area,through,protocol,confirmed:true});
const signs=['spots','holes','yellow','wilt'];
const verdicts=['support','different','split','unknown'];
const eligible=n=>Number.isSafeInteger(n) && n>=5;
const monthKey=/^\d{4}-(0[1-9]|1[0-2])$/;

export function offsetMonth(month,offset){
  const [year,m]=month.split('-').map(Number);
  return new Date(Date.UTC(year,m-1+offset,1)).toISOString().slice(0,7);
}

export function replayWindow(now=Date.now()){
  // The database verifies the same window against Asia/Manila at execution time.
  const month=new Date(now+8*3600000).toISOString().slice(0,7);
  return {baseline:offsetMonth(month,-25),from:offsetMonth(month,-13),
    through:offsetMonth(month,-2),followup:offsetMonth(month,-1)};
}

function calculate(row){
  const {month,crop,sign,current,reporters,covered,verdict}=row;
  const previous=eligible(row.previous)?row.previous:null;
  const year=eligible(row.annual) && eligible(row.annualReporters) && row.annual<=row.annualReporters;
  const annual=year?row.annual:null;
  const annualReporters=year?row.annualReporters:null;
  return {month,crop,sign,current,reporters,previous,annual,annualReporters,
    verdict:verdicts.includes(verdict)?verdict:'unknown',
    monthly:previous===null?null:current>=2*previous,
    // Compare exact shares before any display rounding. Missing weeks never imply zero.
    seasonal:!year || covered!==true?null:current*annualReporters>=2*annual*reporters};
}

function score(rows,rule){
  const flagged=rows.filter(row=>row[rule]);
  const checked=flagged.filter(row=>row.verdict==='support'||row.verdict==='different');
  return {flags:flagged.length,checked:checked.length,
    supported:checked.filter(row=>row.verdict==='support').length,
    missed:rows.filter(row=>!row[rule] && row.verdict==='support').length};
}

export function evaluateReplay(aggregates,through){
  const start=offsetMonth(through,-11);
  const rows=aggregates.filter(r=>monthKey.test(r.month) && r.month>=start && r.month<=through &&
    typeof r.crop==='string' && r.crop.trim() && signs.includes(r.sign) && eligible(r.current) &&
    eligible(r.reporters) && r.reporters>=r.current).map(calculate);
  return summarize(rows);
}

function summarize(rows){
  // Compare flag workload and field support on exactly the same eligible groups.
  const common=rows.filter(r=>r.monthly!==null && r.seasonal!==null);
  return {rows,paired:common.length,monthly:score(common,'monthly'),seasonal:score(common,'seasonal')};
}

// Filtering happens only within the released aggregate set. Narrow the target
// window without moving its previous-month, year-ago or follow-up comparisons.
export function replayFilters(data,through,all){
  const crops=[...new Set(data.rows.map(row=>String(row.crop)))].sort();
  const months=Array.from({length:12},(_,i)=>offsetMonth(through,i-11));
  return {
    crops:[{label:all,value:''},...crops.map(crop=>({label:crop,value:crop}))],
    months:months.map(month=>({label:month,value:month})),
  };
}

export function focusReplay(data,filter){
  return summarize(data.rows.filter(row=>(!filter.crop || row.crop===filter.crop) &&
    row.month>=filter.from && row.month<=filter.through));
}

export function changeFocus(filter,key,value){
  const next={...filter,[key]:value};
  if(next.from>next.through){
    if(key==='from')next.through=value;
    else next.from=value;
  }
  return next;
}

// Fictional, local inputs for offices without enough history. No network or receipt.
export function practiceReplay(through){
  const group={crop:'Rice',sign:'spots',current:10,previous:5,annual:5,reporters:20,annualReporters:20,
    covered:true,verdict:'support'};
  return evaluateReplay([
    {...group,month:through},
    {...group,sign:'holes',month:offsetMonth(through,-1),reporters:40,verdict:'different'},
    {...group,sign:'yellow',month:offsetMonth(through,-2),current:8,previous:8,annualReporters:30,verdict:'support'},
    {...group,sign:'wilt',month:offsetMonth(through,-3),current:8,previous:6,covered:false,verdict:'unknown'},
  ],through);
}
