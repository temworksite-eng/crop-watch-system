import { api, dateText, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { trendsCopy, trendsSession, trendsView } from './fieldlens-trends.js';

export function mountTrends(root,days){
  const session=trendsSession(days,(path,options)=>api('/api'+path,options),draw);
  root.innerHTML='<summary></summary><div class="ed-content"></div>';
  const summary=root.querySelector('summary'),content=root.querySelector('.ed-content');
  function draw(){
    if(!root.isConnected){destroy();return;}
    const c=trendsCopy(getLanguage());
    const {open,data,busy,example,failed}=session.state;
    summary.textContent=c.title;
    if(!open){content.replaceChildren();return;}
    const button=(key,label)=>`<button type="button" class="button outline" data-trend="${key}">${safe(label)}</button>`;
    let body='';
    if(data){
      const {ranges,rows,limited}=trendsView(data,c,dateText);
      body=`<div class="trend-ranges">${ranges.map((range,i)=>
        `<div><strong>${safe(i?c.recent:c.previous)}</strong>${safe(range)}</div>`).join('')}</div>`;
      body+=limited?`<p role="status">${safe(c.limited)}</p>`:
        `<div class="trend-grid">${rows.map(row=>`<section>
          <h3>${safe(row.label)}</h3>
          ${row.values.map(v=>`<div class="trend-value"><span>${safe(v.label)}</span>
            <strong>${safe(v.value)}</strong><small>${safe(v.count)}</small></div>`).join('')}
          <b>${safe(row.change)}</b></section>`).join('')}</div>
          <p>${safe(c.basis)}</p><p class="muted">${safe(c.context)}</p>`;
    }else body=`<p role="${failed?'alert':'status'}">${safe(busy?c.loading:c.failure)}</p>`;
    content.innerHTML=`${example?`<strong class="ed-period ed-example">${safe(c.practice)}</strong>`:''}
      <p>${safe(c.scope.replace('{n}',String(days)))}</p>${body}
      <p class="ed-floor">${safe(c.privacy)}</p>
      <div class="button-row">${busy?'':button('refresh',example?c.back:c.refresh)}
        ${example?'':button('example',c.example)}${button('close',c.close)}</div>`;
  }
  const toggle=()=>session.run(root.open?'refresh':'close');
  function close(){
    session.clear();
    root.open=false;
    content.replaceChildren();
  }
  function click(event){
    const action=event.target.closest('[data-trend]')?.dataset.trend;
    if(!action)return;
    if(action==='close')close();
    else void session.run(action);
    summary.focus({preventScroll:true});
    summary.scrollIntoView({block:'nearest',behavior:'instant'});
  }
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
