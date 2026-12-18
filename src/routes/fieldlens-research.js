import { HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';
import { studyResults } from '../fieldlens/study.js';
import { validatePlan } from '../../public/assets/fieldlens-pilot.js';
import { reviewQueue } from './fieldlens-question-review.js';
import { csvRows } from './report-filters.js';
import { replayWindow } from '../../public/assets/fieldlens-replay.js';
import { canExport, researchPath, researchSections } from '../../public/assets/fieldlens-research.js';

const off={state:'off'};
const ok=data=>({state:'ok',data});
const failure=()=>new HttpError(503,'Research results are temporarily unavailable.');
function numbers(data,keys){
  return Object.fromEntries(keys.map(k=>{
    if(!Number.isFinite(data[k]))throw failure();
    return [k,data[k]];
  }));
}

function framing(data){
  if(data.pending===true || data.farmers<5)return {pending:true};
  const arm=k=>numbers(data[k],['yes','aligned','unsure','ms']);
  return {...numbers(data,['farmers','pairs','deltaMs']),guided:arm('guided'),ordinary:arm('ordinary')};
}

function matches(data){
  if(data.state==='small')return {state:'small'};
  if(data.state!=='results'||data.paired<5)throw failure();
  return {state:'results',...numbers(data,['paired','total','shared','both','aiOnly','recentOnly','neither'])};
}

function pilotPlan(data){
  if(data?.revision===0)return {revision:0};
  const plan=numbers(data,['revision','target','retention','baseline']);
  if(!validatePlan(plan)||typeof data.updated!=='string'||!Number.isFinite(Date.parse(data.updated)))throw failure();
  return {...plan,updated:new Date(data.updated).toISOString()};
}

// Each existing study authenticates the admin and enforces its own release rules.
// A temporary source outage leaves the other studies usable. A denied session ends the request.
export async function researchSnapshot(config,service,actor,includePilot=true){
  if(!service)throw failure();
  async function read(enabled,fn,args,project){
    if(!enabled)return off;
    try{
      const result=await service.rpc('cw_fieldlens_'+fn,{...actor,...args});
      if(result.error?.code==='42501')throw new HttpError(403,'Check your research access.');
      const data=mutationData(result);
      if(data==null)throw failure();
      return ok(project(data));
    }catch(err){
      if([401,403].includes(err.status))throw err;
      return {state:'unavailable'};
    }
  }
  const a={action:'summary'};
  const enabled=includePilot && config.fieldLensPilot && config.fieldLensStudy && config.fieldLensResearch && config.fieldLensReview;
  const [rice,photos,ratings,labels,pilot]=await Promise.all([
    read(config.fieldLensStudy,'study',{p_ref:null,a},rows=>studyResults(rows,!!enabled)),
    read(config.fieldLensFraming,'framing',{p_case:null,a},framing),
    read(config.fieldLensMatchStudy && config.fieldLensComparison,'match_study',{p_case:null,op:'summary',a:{}},matches),
    read(config.fieldLensQuestionReview && config.fieldLensStudy,'question_review',
      {p_ref:null,a:{action:'list'}},rows=>reviewQueue(rows,true).summary),
    read(enabled,'pilot',{a:null},pilotPlan),
  ]);
  const replay=config.fieldLensReplay && config.fieldLensPatterns && config.fieldLensInvestigations;
  return {asOf:new Date().toISOString(),rice,framing:photos,matches:ratings,labels,replay:replay?ok(replayWindow()):off,
    ...(enabled?{pilot}:{})};
}

// Fixed English columns and numeric measures only. No private replay, unresolved
// examples, per-report rows or identifying codes in the research export.
export function researchCsv(data){
  if(!canExport(data))throw new HttpError(409,'Refresh research results before exporting.');
  const rows=[['generated_utc','phase','study','status','language','comparison','metric','numerator','denominator',
    'value','unit','lower_95_pct','upper_95_pct','interval_method']];
  for(const s of researchSections(data)){
    if(s.key==='replay')continue;
    const prefix=[data.asOf,s.phase,s.key,s.status];
    if(!s.groups.length || s.key==='labels' && s.status!=='ready'){
      rows.push([...prefix,...Array(10).fill('')]);
      continue;
    }
    for(const g of s.groups)for(const r of g.rows){
      const fraction=r.d!==undefined;
      const value=fraction?(r.d?Number((100*r.n/r.d).toFixed(2)):null):r.n;
      rows.push([...prefix,g.lang||'all',g.title,r.key,fraction?r.n:null,r.d,value,r.unit,
        r.interval?.[0],r.interval?.[1],r.interval?(g.title==='learning'?'wilson':'farmer_cluster'):'']);
    }
  }
  return csvRows(rows);
}

export function registerResearch(router,config,requireSession,service,limit){
  const admin=roleRequired('administrator');
  if(config.fieldLensPilot && config.fieldLensStudy){
    router.put(researchPath+'/pilot',requireSession,admin,limit,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(Object.keys(req.query).length || !validatePlan(req.body))throw new HttpError(422,'Check the pilot plan.');
      if(!service)throw failure();
      const result=await service.rpc('cw_fieldlens_pilot',{
        p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),a:req.body,
      });
      if(result.error?.code==='CW409')throw new HttpError(409,'Refresh the office plan before saving.');
      if(result.error?.code==='42501')throw new HttpError(403,'Check your research access.');
      res.json(pilotPlan(mutationData(result)));
    });
  }
  for(const exporting of [false,true]){
    router.get(researchPath+(exporting?'/export':''),requireSession,admin,limit,async(req,res)=>{
      res.set('Cache-Control','private, no-store');
      if(Object.keys(req.query).length)throw new HttpError(422,'Research uses the complete study periods.');
      const data=await researchSnapshot(config,service,{
        p_actor:req.actor.id,p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      },!exporting);
      res.json(exporting?{csv:researchCsv(data)}:data);
    });
  }
}
