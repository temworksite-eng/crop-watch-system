import { canExport, historicalSummary, researchExample, researchPath, studies } from './fieldlens-research.js';
import { replayPath, replayRequest } from './fieldlens-replay.js';

// One panel, one in-flight action. No persistence, background replay or automatic file writes.
export function researchSession(request,loadAreas,pickFile,draw){
  const initial=()=>({data:null,selected:'rice',history:null,areas:[],area:'',confirm:'',notice:'',busy:false});
  let state=initial(),current;
  function clear(){
    current?.abort();
    current=undefined;
    state=initial();
  }
  function set(update){
    Object.assign(state,update);
    draw();
  }
  async function task(action,work){
    const job=new AbortController();
    current=job;
    set({busy:true,notice:'',confirm:''});
    try{
      const changes=await work(job.signal);
      if(!job.signal.aborted)set({...changes,busy:false});
    }catch(e){
      if(job.signal.aborted)return;
      if([401,403,404].includes(e.status))set({...initial(),notice:'denied'});
      else if(e.status===409)set({...initial(),notice:action==='run'?'stale':'loadError'});
      else set({busy:false,notice:action==='saveCsv'?'exportError':'loadError'});
    }finally{if(current===job)current=undefined;}
  }
  function run(action,value=''){
    if(current)return;
    const {data,area,areas,confirm,selected}=state;
    if(action==='refresh'){
      state=initial();
      state.selected=selected;
      return task(action,async signal=>{
        const result=await request(researchPath,{signal});
        if(!result?.asOf || studies.some(k=>!result[k]?.state))throw Error('Missing study');
        return {data:result};
      });
    }
    if(action==='demo'){
      const sample=researchExample();
      return set({...initial(),selected,data:sample,history:sample.history});
    }
    if(!data)return;
    if(action==='select' && studies.includes(value)){
      // Historical permission and results apply only while viewing this study.
      return set({selected:value,confirm:'',notice:'',area:'',history:data.sample?data.history:null});
    }
    if(action==='cancel')return set({confirm:'',notice:''});
    if(data.sample)return;
    if(action==='export' && canExport(data))return set({confirm:'export',notice:''});
    if(action==='saveCsv' && confirm==='export' && canExport(data))return task(action,async signal=>{
      // The Android directory picker can remain open during logout. Recheck before requesting and writing.
      let write;
      try{write=await pickFile();}
      catch(e){if(e.code==='ERR_PICKER_CANCELLED')return {};throw e;}
      if(signal.aborted || !write)return {};
      const {csv}=await request(researchPath+'/export',{signal});
      if(signal.aborted)return {};
      if(typeof csv!=='string'||!csv.length)throw Error('Empty file');
      await write('cropwatch-research-'+new Date().toISOString().replace(/[:.]/g,'-')+'.csv',csv);
      return {notice:'exported'};
    });
    if(selected!=='replay'||data.replay.state!=='ok')return;
    if(action==='areas')return task(action,async()=>({areas:await loadAreas()}));
    if(action==='area' && (!value||areas.some(o=>o.value===value)))return set({area:value,confirm:'',notice:'',history:null});
    if(action==='clear')return set({area:'',history:null,confirm:'',notice:''});
    if(action==='confirm' && area)return set({confirm:'replay',notice:''});
    if(action==='run' && confirm==='replay' && area)return task(action,async signal=>{
      const result=await request(replayPath,{method:'POST',body:replayRequest(area,data.replay.data.through),signal});
      return {history:historicalSummary(result)};
    });
  }
  return {run,clear,get state(){return state;}};
}
