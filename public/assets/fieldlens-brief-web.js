import { briefVisit, caseBrief, photoCount } from './fieldlens-brief.js';
import { getLanguage, tr } from './i18n.js';
import { dateText, escapeHtml as safe, icon } from './ui.js';

export function mountCaseBrief(main,data,profile){
  let model=caseBrief(data,profile,getLanguage());
  if(!model)return null;
  const panel=document.createElement('details');
  panel.className='panel case-brief';
  panel.open=true;
  panel.setAttribute('translate','no');
  main.querySelector('.detail-layout').before(panel);
  let current;
  const link=(source,text)=>`<a class="text-link" href="#${safe(source)}">${safe(text)} ${icon('arrow')}</a>`;
  function visit(snapshot){
    if(!panel.isConnected)return;
    current=snapshot;
    const row=panel.querySelector('[data-brief-visit]');
    const {c}=model;
    const label=data.fieldlens.visits && briefVisit(current,c,tr,dateText);
    row.hidden=!label;
    row.innerHTML=label?`<strong>${safe(c.visit)}</strong><span>${safe(label)}</span>`+
      (snapshot===undefined?'':link('case-visit',c.seeVisit)):'';
  }
  function render(){
    const {c,records,older,focus,topics,review}=model;
    const expanded=panel.querySelector('details')?.open;
    const card=item=>{
      const report=item.source==='case-report';
      const meta=[(report?c.observed+' ':'')+dateText(item.date,!report),
        photoCount(item.photos,c)].filter(Boolean);
      return `<article><h3>${safe(item.title)}</h3><small>${safe(meta.join(' · '))}</small>
        <p data-user-content>${safe(item.text)}</p>${link(item.source,item.link)}</article>`;
    };
    panel.innerHTML=`<summary><span>${safe(c.title)}</span>
      <span class="brief-focus"><strong>${safe(focus)}</strong>
      ${topics.map(topic=>'<b>'+safe(topic)+'</b>').join('')}</span></summary>
      <div class="brief-content">
        <div class="brief-records">${records.map(card).join('')}</div>
        ${older.length?`<details ${expanded?'open':''}><summary>${safe(c.older)} (${older.length})</summary>
          <div class="brief-records">${older.map(card).join('')}</div></details>`:''}
        <div data-brief-visit aria-live="polite" hidden></div>
        <div class="brief-check"><p class="hint">${safe(c.instructions)}</p>
          ${review?link('case-actions',c.actions):''}</div>
      </div>`;
    visit(current);
  }
  // Stay on the loaded case. Do not navigate away from an unsent draft.
  panel.onclick=event=>{
    const anchor=event.target.closest('a');
    if(!anchor || event.ctrlKey || event.metaKey || event.shiftKey)return;
    const target=document.getElementById(anchor.hash.slice(1));
    if(!target || !main.contains(target))return;
    event.preventDefault();
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  };
  function refresh(){
    if(!panel.isConnected)return dispose();
    model=caseBrief(data,profile,getLanguage());
    render();
  }
  function dispose(){window.removeEventListener('cropwatch:language',refresh);}
  render();
  window.addEventListener('cropwatch:language',refresh);
  return {visit,dispose};
}
