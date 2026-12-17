import { api, escapeHtml as safe } from './ui.js';
import { getLanguage, tr } from './i18n.js';
import { areaChoices } from './fieldlens-environment.js';
import { loadCaraga } from './location-data.js';
import { signs } from './fieldlens-review.js';
import { changeFocus, focusReplay, practiceReplay, replayFilters, replayPath, replayRequest } from './fieldlens-replay.js';
import { comparisonCards, detailCards, replayCopy } from './fieldlens-replay-copy.js';

const button=(key,label,primary=false,disabled=false)=>'<button type="button" class="button '+
  (primary?'primary':'outline')+'" data-replay-action="'+key+'"'+(disabled?' disabled':'')+'>'+safe(label)+'</button>';
const line=value=>'<p>'+safe(value)+'</p>';
const cityLabel=(areas,area)=>areas.find(x=>x.value===area)?.label;
const groupName=row=>[row.month,row.crop,tr(signs[row.sign])].join(' · ');
const select=(key,label,options,value)=>'<label class="field">'+safe(label)+'<select data-replay-select="'+key+'">'+
  options.map(o=>'<option value="'+safe(o.value)+'"'+(o.value===value?' selected':'')+'>'+safe(o.label)+'</option>').join('')+
  '</select></label>';

function filters(data,filter,period,c,open){
  const {crops,months}=replayFilters(data,period.through,c.all);
  const changed=filter.crop || filter.from!==period.from || filter.through!==period.through;
  return '<details data-focus'+(open?' open':'')+'><summary>'+safe(c.focus)+'</summary>'+line(c.focusHint)+
    '<div class="replay-grid">'+select('crop',c.crop,crops,filter.crop)+select('from',c.from,months,filter.from)+
    select('through',c.through,months,filter.through)+'</div>'+button('reset',c.reset)+'</details>'+
    (changed?line([filter.crop || c.all,filter.from+' – '+filter.through].join(' · ')):'');
}

function renderResults(result,index,c){
  const {rows,paired}=result;
  if(!rows.length)return line(c.filtered);
  const scores=comparisonCards(result,c).map(card=>'<section class="replay-score"><h3>'+safe(card.title)+'</h3>'+
    line(card.label)+'<strong>'+safe(card.value)+'</strong>'+
    (card.percent===null?'':'<meter min="0" max="100" aria-label="'+safe(card.label)+'" value="'+card.percent+'"></meter>')+
    card.lines.map(line).join('')+'</section>').join('');
  const groups=rows.map((row,i)=>({value:String(i),label:groupName(row)}));
  return line(c.paired+' · '+paired+' / '+rows.length)+(paired?'<div class="replay-grid">'+scores+'</div>':line(c.noPair))+
    select('group',c.inspect,groups,String(index))+'<div class="replay-grid">'+
    detailCards(rows[index],c).map(card=>'<section class="replay-detail"><h3>'+safe(card.title)+'</h3>'+
      card.lines.map(line).join('')+'</section>').join('')+'</div>';
}

export function mountReplay(root,period,refresh){
  root.innerHTML='<summary></summary><div class="replay-content" translate="no"></div>';
  const body=root.querySelector('div');
  const original={crop:'',from:period.from,through:period.through};
  let areas=[],area='',confirm=false,result,example=false,index=0,error='',pending,filter=original;
  function reset(){
    pending?.abort();
    pending=undefined;
    confirm=false;example=false;result=undefined;index=0;error='';filter=original;
  }
  function draw(){
    if(!root.isConnected)return;
    const c=replayCopy(getLanguage());
    root.querySelector('summary').textContent=c.title;
    if(!root.open){body.replaceChildren();return;}
    const methodOpen=body.querySelector('details')?.open;
    const dates=line(c.window+' · '+period.from+' – '+period.through)+line(c.scope+' · '+period.baseline+' – '+period.followup);
    let html=line(c.intro)+'<details'+(methodOpen?' open':'')+'><summary>'+safe(c.method)+'</summary>'+
      [c.definition,c.rules,c.meaning].map(line).join('')+'</details>';
    if(result){
      html+='<h3 class="replay-scope">'+safe(example?c.example:cityLabel(areas,area))+'</h3>'+dates+
        (result.rows.length?filters(result,filter,period,c,body.querySelector('[data-focus]')?.open)+
          renderResults(focusReplay(result,filter),index,c):line(c.empty))+button('clear',c.close);
    }else if(pending){
      html+='<p role="status">'+safe(c.busy)+'</p>';
    }else if(error){
      html+='<p role="alert">'+safe(c[error])+'</p>'+button(error==='stale'?'refresh':'retry',c.retry);
    }else if(confirm){
      html+='<h3>'+safe(cityLabel(areas,area))+'</h3>'+dates+line(c.permission)+
        '<div class="button-row">'+button('run',c.run,true)+button('cancel',c.cancel)+'</div>';
    }else{
      html+=dates+select('area',c.area,[{value:'',label:'—'},...areas],area)+
        '<div class="button-row">'+button('confirm',c.confirm,true,!area)+button('example',c.practice)+'</div>';
    }
    body.innerHTML=html;
  }
  async function load(run=false){
    if(pending)return;
    const task=new AbortController();
    pending=task;
    error='';confirm=false;
    draw();
    try{
      if(run){
        const data=await api('/api'+replayPath,{method:'POST',body:replayRequest(area,period.through),
          signal:task.signal,redirectOnAuth:false});
        if(!task.signal.aborted)result=data;
      }else{
        const options=areaChoices(await loadCaraga());
        if(!task.signal.aborted)areas=options;
      }
    }catch(e){
      if(!task.signal.aborted)error=e.status===409?'stale':'error';
    }finally{
      if(task===pending){pending=undefined;draw();}
    }
  }
  body.onchange=event=>{
    const el=event.target, key=el.dataset.replaySelect;
    if(key==='area'){
      area=el.value;
      body.querySelector('[data-replay-action=confirm]').disabled=!area;
    }
    if(['crop','from','through'].includes(key)){
      filter=changeFocus(filter,key,el.value);
      index=0;
      draw();
      body.querySelector('[data-replay-select="'+key+'"]').focus({preventScroll:true});
    }
    if(key==='group'){
      index=Number(el.value);
      draw();
      body.querySelector('[data-replay-select=group]').focus({preventScroll:true});
    }
  };
  body.onclick=event=>{
    const action=event.target.closest('button')?.dataset.replayAction;
    if(!action || pending)return;
    if(action==='reset'){filter=original;index=0;draw();return;}
    if(action==='refresh')return void refresh();
    if(action==='run' && confirm && area)return void load(true);
    if(action==='retry' && !areas.length)return void load();
    reset();
    if(action==='example'){example=true;result=practiceReplay(period.through);}
    if(action==='confirm' || action==='retry')confirm=Boolean(area);
    draw();
  };
  function close(){
    reset();area='';root.open=false;body.replaceChildren();
  }
  root.ontoggle=()=>{
    if(!root.open)return close();
    if(!areas.length)void load();
    else draw();
  };
  window.addEventListener('pagehide',close);
  draw();
  return {draw,destroy(){window.removeEventListener('pagehide',close);reset();}};
}
