import { farmerSteps } from './fieldlens-next.js';
import { getLanguage, tr } from './i18n.js';
import { dateText, escapeHtml as safe, icon } from './ui.js';

export function mountNextSteps(panel,data,profile){
  let visit,plan;
  function render(){
    if(!panel.isConnected)return dispose();
    const model=farmerSteps(data,profile,visit,plan,getLanguage(),tr,dateText);
    panel.hidden=!model;
    if(!model){panel.replaceChildren();return;}
    const focused=panel.contains(document.activeElement)?document.activeElement.getAttribute('href'):null;
    panel.innerHTML=`<h2>${safe(model.title)}</h2>`+model.rows.map(row=>
      `<article data-step="${row.source}" data-kind="${row.kind}">
        <div><h3>${safe(row.title)}</h3>
          <strong>${safe(row.status)}</strong>
          ${row.text?`<p class="long-text" data-user-content>${safe(row.text)}</p>`:''}
        </div>
        ${row.link?`<a class="button ${row.kind==='action'?'primary':'outline'}" href="#${row.source}">${safe(row.link)} ${icon('arrow')}</a>`:''}
      </article>`).join('');
    if(focused)Array.from(panel.querySelectorAll('a')).find(a=>a.getAttribute('href')===focused)?.focus({preventScroll:true});
  }
  panel.onclick=event=>{
    const link=event.target.closest('a');
    if(!link || event.ctrlKey || event.shiftKey || event.metaKey)return;
    const target=document.getElementById(link.hash.slice(1));
    if(!target || target.hidden)return;
    event.preventDefault();
    const editor=target.querySelector('form[data-action=clarify]')?.closest('details');
    if(editor)editor.open=true;
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  };
  function dispose(){window.removeEventListener('cropwatch:language',render);}
  window.addEventListener('cropwatch:language',render);
  render();
  return {dispose,visit(value){visit=value;render();},plan(value){plan=value;render();}};
}
