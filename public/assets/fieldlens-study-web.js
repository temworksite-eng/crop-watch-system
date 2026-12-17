import { getLanguage } from './i18n.js';
import { api, escapeHtml as safe } from './ui.js';
import { questionForSign } from './fieldlens.js';
import { choices, joinStudy, observation, outcomes, rice, studyCards, studyCopy, studyRoot } from './fieldlens-study.js';

const btn=(action,text,style='outline')=>'<button class="button '+style+'" type="button" data-do="'+action+'">'+safe(text)+'</button>';
const error=c=>'<p role="alert">'+safe(c.error)+'</p>'+btn('retry',c.retry);
const panel=html=>'<section class="panel padded trial-panel" translate="no">'+html+'</section>';

function onLanguage(root,render){
  function change(){
    if(!root.isConnected) window.removeEventListener('cropwatch:language',change);
    else render();
  }
  window.addEventListener('cropwatch:language',change);
}

function requests(root,path,render){
  let busy=false, data=null, failed=false;
  const draw=()=>{if(root.isConnected) render(data,failed);};
  async function send(body){
    if(busy) return;
    busy=true;
    root.setAttribute('aria-busy','true');
    root.querySelectorAll('button,select').forEach(el=>el.disabled=true);
    try{
      data=await api('/api'+path,{method:body?'PUT':'GET',body,redirectOnAuth:false});
      failed=false;
    }catch{failed=true;}
    finally{
      busy=false;
      root.removeAttribute('aria-busy');
      draw();
    }
  }
  return {send,draw};
}

export function mountDraftStudy(form,id,refresh){
  const root=form.querySelector('[data-study]');
  const note=form.elements.description, crop=form.elements.crop;
  let entry, ready=false;
  const state=requests(root,studyRoot+'/drafts/'+id,(data,failed)=>{
    entry=data;
    const lang=getLanguage(),c=studyCopy(lang);
    const active=rice(crop.value);
    root.hidden=!active || (!data?.trial && !failed && !!note.value.trim());
    if(!active) { refresh(); return; }
    const body=failed?error(c):!data?.trial?
      '<details><summary>'+safe(c.about)+'</summary><p>'+safe(c.invite)+'</p>'+btn('join',c.join)+'</details>':
      '<p>'+safe(data.question?c.asked:c.joined)+'</p><div class="button-row">'+
        (data.question?'':btn('show',c.show,'primary'))+btn('leave',c.leave,'quiet')+'</div>';
    const opened=root.querySelector('details')?.open;
    root.innerHTML='<strong>'+safe(c.title)+'</strong>'+body;
    if(opened && root.querySelector('details')) root.querySelector('details').open=true;
    update();
    refresh();
  });
  function update(){
    if(!rice(crop.value)){root.hidden=true;return;}
    if(!ready){ready=true;void state.send();return;}
    if(!root.firstChild || root.hasAttribute('aria-busy')) return;
    root.hidden=!entry?.trial && !root.querySelector('[role=alert]') && !!note.value.trim();
    const show=root.querySelector('[data-do=show]');
    if(show) show.disabled=!observation(entry.trial,note.value,getLanguage());
  }
  root.onclick=event=>{
    const action=event.target.closest('button')?.dataset.do;
    if(action==='retry') void state.send();
    if(action==='join' && !note.value.trim()) void state.send(joinStudy(getLanguage()));
    if(action==='leave') void state.send({action,trial:entry.trial});
    if(action==='show'){
      const input=observation(entry.trial,note.value,getLanguage());
      if(input) void state.send(input);
    }
  };
  function changed(){
    if(rice(crop.value) && ready && !root.firstChild && !root.hasAttribute('aria-busy')) state.draw();
    update();
    refresh();
  }
  const language=()=>{if(ready && !root.hasAttribute('aria-busy')) state.draw();};
  window.addEventListener('cropwatch:language',language);
  note.addEventListener('input',update);
  crop.addEventListener('input',changed);
  update();
  return {get:()=>rice(crop.value)?entry:null,dispose(){
    window.removeEventListener('cropwatch:language',language);
    note.removeEventListener('input',update);
    crop.removeEventListener('input',changed);
  }};
}

export function mountStudyReview(root,id){
  let trial;
  const state=requests(root,'/incidents/'+id+'/study',(data,failed)=>{
    const lang=getLanguage(), c=studyCopy(lang);
    trial=data;
    const select=(name,caption,items)=>'<label class="field">'+safe(caption)+'<select data-choice="'+name+
      '"><option value="">—</option>'+items.map(k=>'<option value="'+k+'">'+
      safe(c[k]||questionForSign(k,lang))+'</option>').join('')+'</select></label>';
    if(!failed && !data?.trial && !data?.done){root.replaceChildren();return;}
    root.innerHTML=panel('<h2>'+safe(c.title)+'</h2>'+(failed?error(c):data.done?
      '<p role="status">'+safe(c.saved)+'</p>':'<p>'+safe(c.review)+'</p>'+
      select('outcome',c.result,outcomes)+select('best',c.best,choices)+
      '<p data-prompt class="hint" aria-live="polite"></p>'+btn('review',c.save,'primary')));
    const save=root.querySelector('[data-do=review]');
    if(save) save.disabled=true;
  });
  const value=key=>root.querySelector('[data-choice="'+key+'"]')?.value;
  onLanguage(root,()=>{
    if(!root.firstChild || root.hasAttribute('aria-busy')) return;
    const selections=[value('outcome'),value('best')];
    state.draw();
    root.querySelectorAll('select').forEach((el,i)=>{el.value=selections[i]||'';});
    if(selections[1]) root.onchange();
  });
  root.onchange=()=>{
    const best=root.querySelector('[data-choice=best]');
    root.querySelector('[data-do=review]').disabled=!(value('outcome')&&best.value);
    root.querySelector('[data-prompt]').textContent=best.value?best.selectedOptions[0].textContent:'';
  };
  root.onclick=event=>{
    const action=event.target.closest('button')?.dataset.do;
    if(action==='retry') void state.send();
    if(action==='review') void state.send({action,trial:trial.trial,assignment:trial.assignment,
      outcome:value('outcome'),best:value('best')});
  };
  void state.send();
}

export function mountStudyCenter(root,farmer){
  if(root.firstChild) return;
  const heading=studyCopy(getLanguage()).title;
  root.innerHTML=panel('<details><summary>'+safe(heading)+'</summary><div aria-live="polite"></div></details>');
  const details=root.querySelector('details'), content=details.querySelector('div');
  let confirm=false;
  const state=requests(content,studyRoot,(data,failed)=>{
    const c=studyCopy(getLanguage());
    if(failed){content.innerHTML=error(c);return;}
    const controls=confirm?'<p>'+safe(c.sure)+'</p>'+btn('cancel',c.cancel)+btn('withdraw',c.confirm):
      btn('erase',c.erase,'quiet');
    const body=farmer?'<p>'+safe(c.studyCount)+' · '+data.count+'</p>'+(data.count?controls:''):
      studyCards(data,getLanguage()).map(card=>'<section class="fieldlens-note"><h3>'+safe(card.title)+'</h3>'+
        card.lines.map(line=>'<p>'+safe(line)+'</p>').join('')+'</section>').join('');
    content.innerHTML=body+btn('retry',c.retry);
  });
  onLanguage(root,()=>{
    details.querySelector('summary').textContent=studyCopy(getLanguage()).title;
    if(content.firstChild && !content.hasAttribute('aria-busy')) state.draw();
  });
  details.ontoggle=()=>{if(details.open){confirm=false;void state.send();}};
  content.onclick=event=>{
    const action=event.target.closest('button')?.dataset.do;
    if(!action) return;
    confirm=action==='erase';
    if(action==='erase'||action==='cancel') state.draw();
    else void state.send(action==='withdraw'?{action}:undefined);
  };
}
