import { questionForSign } from './fieldlens.js';
import { choices, topics } from './fieldlens-study.js';

export const reviewRoot='/fieldlens/question-review';
export const languages=['en','fil','ceb'];
const code=n=>/^[1-9][0-9]{0,5}$/.test(String(n));
const prompts=languages.flatMap(lang=>topics.map(topic=>questionForSign(topic,lang).toLowerCase()));
// A backstop for common identifiers. Office approval and human redaction are still required.
export function safeNote(value){
  if(typeof value!=='string')return false;
  const text=value.trim().replace(/\s+/gu,' ');
  return text.length>=10 && text.length<=400 && /\p{L}/u.test(text) &&
    !/[@<>#]|https?:|www\.|(?:\d[\s().+-]*){6}|(?:\d+\.\d{3,})|\b(?:CW[-\s]?\d|barangay|brgy|sitio|purok|street|address|contact|my name|ako si|email|mobile|tel\b)|[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E]/iu.test(text) &&
    !prompts.some(p=>text.toLowerCase().includes(p));
}

export function validExample(draft){
  return code(draft.order) && code(draft.subject) && languages.includes(draft.lang) && safeNote(draft.note) &&
    Boolean(draft.one && draft.two && draft.one!==draft.two);
}
export function questionOptions(lang,c){
  return choices.map(value=>({value,label:value==='none'?c.none:questionForSign(value,lang)}));
}
export function reviewScores(stats,c){
  const {paired,agreements,total,subjects,pending,unresolved,evaluation:e}=stats;
  const fraction=(n,d)=>d?n+' / '+d+' ('+(100*n/d).toFixed(1)+'%)':'—';
  return {rows:[[c.all,total],[c.subjects,subjects],[c.pendingCount,pending],[c.disputes,unresolved],
    [c.agreement,fraction(agreements,paired)]],
    hint:pending||unresolved?c.finish:e?c.learn:c.minimum,
    train:e?e.train:null,metrics:e?['fixed','current','candidate'].map(k=>({
      title:c[k],value:fraction(e[k],e.test),percent:Math.round(100*e[k]/e.test),
    })):[]};
}

const blank=()=>({order:'',subject:'',lang:'en',note:'',one:'',two:''});
const demo={en:'Small brown marks appeared on the rice leaves this week.',
  fil:'May maliliit na batik sa mga dahon ng palay ngayong linggo.',
  ceb:'Naay gagmay nga mantsa sa dahon sa humay karong semanaha.'};

// One in-memory session per open panel. Never use the ordinary draft or offline queues.
export function questionSession(admin,request,redraw){
  let current;
  const initial=()=>({screen:'list',queue:null,selected:'',draft:blank(),people:[],item:null,
    choice:'',example:false,busy:false,error:'',message:''});
  let state=initial();
  function clear(){
    current?.abort();
    current=undefined;
    state=initial();
  }
  function change(values){
    Object.assign(state,values);
    redraw();
  }
  function edit(key,value){
    if(state.busy)return;
    state.draft[key]=value;
  }
  async function load(work){
    if(current)return;
    const task=new AbortController();
    current=task;
    change({busy:true,error:'',message:''});
    const call=(path,body)=>request(path,{method:body?'PUT':'GET',body,signal:task.signal});
    try{
      const result=await work(call);
      if(!task.signal.aborted)change({...result,busy:false});
    }catch(e){
      if(task.signal.aborted)return;
      // Never show stale observations after a lost permission or conflicting write.
      const error=e.status===409?'conflict':e.status===422?'invalid':e.status===403?'denied':'failure';
      const keep=error!=='denied' && ['form','preview'].includes(state.screen);
      if(keep)change({busy:false,error,screen:'form'});
      else change({...initial(),error});
    }finally{if(current===task)current=undefined;}
  }
  async function list(call,message=''){
    const queue=await call(reviewRoot);
    const first=queue.items.find(item=>item.state==='disputed')||queue.items[0];
    return {...initial(),queue,selected:first?.id||'',message};
  }
  function run(action,value=''){
    if(state.busy)return;
    const {draft,selected,item,choice,example,screen}=state;
    if(action==='refresh')return load(call=>list(call));
    if(action==='select')return change({selected:value,message:''});
    if(action==='new' && admin)return load(async call=>{
      const {technicians}=await call('/technicians');
      return {screen:'form',draft:blank(),people:technicians.map(t=>({value:t.id,label:t.full_name}))};
    });
    if(action==='preview' && screen==='form'){
      if(!validExample(draft))return change({error:'invalid'});
      return change({screen:'preview',error:''});
    }
    if(action==='edit')return change({screen:'form',error:''});
    if(action==='approve' && admin && screen==='preview' && validExample(draft))return load(async call=>{
      await call(reviewRoot,{...draft,order:Number(draft.order),subject:Number(draft.subject),
        note:draft.note.trim().replace(/\s+/gu,' '),action:'approve',approved:true});
      return list(call,'approved');
    });
    if(action==='practice'){
      const lang=languages.includes(value)?value:'en';
      return change({screen:'detail',example:true,message:'',error:'',choice:'',
        item:{lang,note:demo[lang],...(admin?{first:'spots',second:'none',received:2}: {})}});
    }
    if(action==='back')return change({screen:'list',item:null,choice:'',example:false,error:'',message:'',draft:blank(),people:[]});
    if(action==='open' && selected)return load(async call=>({
      screen:'detail',item:await call(reviewRoot+'/'+selected),example:false,choice:'',
    }));
    if(!item)return;
    if(action==='askErase' && admin && !example)return change({screen:'erase'});
    if(action==='cancelErase')return change({screen:'detail'});
    if(action==='erase' && admin && !example && screen==='erase')return load(async call=>{
      await call(reviewRoot+'/'+item.id,{action:'erase',received:item.received,resolution:item.resolution});
      return list(call,'deleted');
    });
    if(action==='choose' && choices.includes(value))return change({choice:value});
    if(action==='submit' && screen==='detail' && choices.includes(choice)){
      if(example)return change({screen:'list',item:null,choice:'',example:false,message:'practiced'});
      return load(async call=>{
        await call(reviewRoot+'/'+item.id,{action:admin?'resolve':'label',choice});
        return list(call,'saved');
      });
    }
  }
  return {clear,edit,run,get state(){return state;}};
}
