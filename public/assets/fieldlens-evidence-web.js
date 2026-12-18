import { api, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { evidenceCopy, evidenceSession, evidenceView } from './fieldlens-evidence.js';

export function mountEvidence(root,days){
  const session=evidenceSession(days,(path,options)=>api('/api'+path,options),draw);
  root.innerHTML='<summary></summary><div class="ed-content"></div>';
  const summary=root.querySelector('summary'),content=root.querySelector('.ed-content');
  function draw(){
    if(!root.isConnected){destroy();return;}
    const lang=getLanguage(),c=evidenceCopy(lang);
    const {open,data,busy,example,failed}=session.state;
    const period=c.days.replace('{n}',String(days));
    summary.textContent=c.title;
    if(!open){content.replaceChildren();return;}
    const button=(action,title)=>'<button type="button" data-evidence-action="'+action+'" class="button outline">'+safe(title)+'</button>';
    let results='';
    if(data?.state==='ready'){
      const view=evidenceView(data,lang);
      const count=row=>row.count?'<small>'+safe(row.count)+'</small>':'';
      results='<div class="ed-grid">'+view.metrics.map(row=>
        '<div><span>'+safe(row.label)+'</span><strong>'+safe(row.value)+'</strong>'+count(row)+'</div>').join('')+
        '</div><p class="muted">'+safe(c.basis)+'</p><h3>'+safe(c.gaps)+'</h3><p>'+safe(c.method)+'</p>'+
        '<ul>'+view.gaps.map(row=>'<li><span>'+safe(row.label)+'</span>'+
          (row.percent===null?'<span></span>':'<meter min="0" max="100" value="'+row.percent+'" aria-hidden="true"></meter>')+
          '<strong>'+safe(row.value)+'</strong>'+count(row)+'</li>').join('')+'</ul>';
    }else{
      results='<p role="'+(failed?'alert':'status')+'">'+safe(busy?c.loading:failed?c.failure:c.limited)+'</p>';
    }
    content.innerHTML='<strong class="ed-period'+(example?' ed-example':'')+'">'+safe(example?c.practice:period)+'</strong>'+
      '<p>'+safe(c.scope)+'</p>'+results+'<p class="ed-floor">'+safe(c.privacy)+'</p><div class="button-row">'+
      (!busy?button('refresh',example?c.back:c.refresh):'')+(!example?button('example',c.example):'')+'</div>';
  }
  const toggle=()=>session.run(root.open?'refresh':'close');
  function close(){
    session.clear();
    root.open=false;
    content.replaceChildren();
  }
  const click=event=>{
    const action=event.target.closest('[data-evidence-action]')?.dataset.evidenceAction;
    if(!action)return;
    void session.run(action);
    summary.focus({preventScroll:true});
    summary.scrollIntoView({block:'nearest',behavior:'instant'});
  };
  function destroy(){
    root.removeEventListener('toggle',toggle);
    close();
    content.removeEventListener('click',click);
    window.removeEventListener('pagehide',close);
    window.removeEventListener('offline',close);
    window.removeEventListener('cropwatch:language',draw);
  }
  root.addEventListener('toggle',toggle);
  content.addEventListener('click',click);
  window.addEventListener('pagehide',close);
  window.addEventListener('offline',close);
  window.addEventListener('cropwatch:language',draw);
  draw();
  return {destroy};
}
