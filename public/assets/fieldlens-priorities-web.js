import { dateInboxCopy, dateInboxModel, dateInboxPath, inboxFilters, reviewPath, reviewFilters, replacementPath, replacementFilters, suggestionPath, suggestionFilters, declinedFilters, declinedPath, declinedModel, declinedCopy } from './fieldlens-priorities.js';
import { visitTaskCopy, visitTaskModel, visitTasksPath, taskFilters, weekModel, readWeek, priorityPath, priorityCopy, priorityDelay, priorityModel } from './fieldlens-priorities.js';
import { getLanguage } from './i18n.js';
import { api, dateText, escapeHtml as safe, icon } from './ui.js';

export function mountPriorities(panel,role,week=false,visitTasks=false,deadlines=false,dateInbox=false,dateSuggestions=false,declinedDates=false,replacementRequests=false,dateReview=false){
  if(!panel || panel.dataset.mounted)return;
  panel.dataset.mounted='true';
  const prior=history.state?.priorities;
  // A disabled planner must not restore its page number inside a different list.
  let replacements=dateInbox && dateSuggestions && declinedDates && replacementRequests;
  let review=replacements && dateReview;
  const requestFilters=()=>review?reviewFilters:replacements?replacementFilters:inboxFilters;
  const validTask=key=>taskFilters.includes(key) || (dateInbox && requestFilters().includes(key)) ||
    (dateInbox && dateSuggestions && suggestionFilters.includes(key)) ||
    (dateInbox && dateSuggestions && declinedDates && declinedFilters.includes(key));
  const saved=prior?.role===role && (week || prior.day==null) &&
    (!prior.task || (visitTasks && validTask(prior.task) && prior.day==null)) && (deadlines || !prior.only)?prior:null;
  let task=visitTasks && validTask(saved?.task)?saved.task:null;
  const inSuggestions=()=>suggestionFilters.includes(task);
  const inDeclines=()=>declinedFilters.includes(task);
  const inInbox=()=>inDeclines() || inSuggestions() || requestFilters().includes(task);
  const dateFilters=()=>inDeclines()?declinedFilters:inSuggestions()?suggestionFilters:requestFilters();
  let day=week && Number.isInteger(saved?.day) && saved.day>=-1 && saved.day<=6?saved.day:null;
  let only=deadlines && saved?.only===true;
  let filter=saved?.filter==='waiting'?'waiting':'action';
  let page=Number.isSafeInteger(saved?.page) && saved.page>0?saved.page:1;
  let expanded=!!saved?.expanded, controller, timer, snapshot, status;
  const format=(v,style)=>dateText(v,style==='both'?'time':'date');
  const button=(key,text,selected)=>`<button type="button" class="button outline" data-key="${key}"
    ${selected==null?'':`aria-pressed="${selected}"`}>${safe(text)}</button>`;
  const view=(data,c)=>inDeclines()?declinedModel(data,task,page,c,format,role):
    inInbox()?dateInboxModel(data,task,page,c,format,role,inSuggestions(),replacements && !inSuggestions(),review && !inSuggestions()):task?visitTaskModel(data,task,page,c,format,role):
    day===null?priorityModel(data,filter,page,c,format,role):weekModel(data,day,page,c,format,role,deadlines?only:null);
  function draw(focus){
    const c=priorityCopy(getLanguage(),role),t=visitTaskCopy(getLanguage(),role);
    const inbox=inInbox(),suggestions=inSuggestions(),declines=inDeclines();
    const i=declines?declinedCopy(getLanguage()):dateInboxCopy(getLanguage(),suggestions);
    const model=snapshot && view(snapshot,c);
    panel.hidden=!model && !status;
    if(panel.hidden){panel.replaceChildren();return;}
    const enhanced=day!==null && deadlines;
    const modes=enhanced?`<div class="daily-controls">
      ${button('allWork',c.allWork,!only)}${button('deadlines',c.deadlineOnly,only)}
      </div>`:'';
    let body='';
    if(model){
      const {rows,pages,counts,partial,brief,updated}=model;
      body=inbox?`<div class="daily-controls">
        ${dateFilters().map(key=>button(key,i[key]+' ('+counts[key]+')',key===task)).join('')}
        </div><small role="status">${safe(updated)}</small>`:task?`<div class="daily-controls">
        ${taskFilters.map(key=>button(key,t[key]+' ('+counts[key]+')',key===task)).join('')}
        </div><div class="daily-controls">${task==='farmer'?'':`<strong>${safe(t.overdue)} (${counts.overdue})</strong>`}
        <small role="status">${safe(updated)}</small></div>`:model.cells?`<p class="muted">${safe(c.weekHint)}</p>
        ${model.deadlineFallback?`<p role="status">${safe(c.deadlineMissing)}</p>`:enhanced && only?`<p class="muted">${safe(c.deadlineHint)}</p>`:''}
        <div class="week-days">${model.cells.map(cell=>button('day'+cell.offset,cell.label,day===cell.offset)).join('')}</div>
        <div class="daily-controls"><strong role="status">${safe(model.heading)}</strong><small>${safe(updated)}</small></div>`:
        `<div class="daily-controls">
        ${['action','waiting'].map(key=>button(key,c[key]+' ('+counts[key]+')',key===filter)).join('')}
        <small role="status">${safe(updated)}</small></div>`;
      body+=`${model.hint?`<p class="muted">${safe(model.hint)}</p>`:''}
        ${partial?`<p class="muted">${safe(c.partial)}</p>`:''}
        ${rows.length?`<ol${inbox?' class="date-inbox"':''}>${rows.slice(0,expanded?15:3).map(row=>{
          const base='/incidents/'+encodeURIComponent(row.id);
          return `<li class="${row.reasons[0].urgent?'priority-high':''}">
            <div class="priority-info"><strong>${safe(row.ref)}</strong>
            ${row.suggestion?`<span class="suggestion-day">${safe(row.suggestion)}</span>`:''}
            ${row.visitDate?`<span class="muted">${safe(row.visitDate)}</span>`:''}
            ${row.preference?`<span class="request-day">${safe(row.preference)}</span>`:''}
            ${row.timing?`<span><strong>${safe(row.timing)}</strong></span>`:''}
            ${row.changed?`<small class="muted">${safe(row.changed)}</small>`:''}
            <a href="${base}${brief?'#case-brief':''}" class="text-link">${safe(brief?c.brief:c.open)}</a></div>
            <div>${row.reasons.map(r=>`<a href="${base}#${r.source}" class="daily-reason">${safe(r.title)} ${icon('arrow')}</a>`).join('')}</div></li>`;
        }).join('')}</ol>`:`<p role="status">${safe(task==='urgent'?i.urgentEmpty:inbox?i.empty:task?t.empty:enhanced && only?c.deadlineEmpty:model.cells?c.weekEmpty:c.empty)}</p>`}
        <div class="daily-controls">
          ${rows.length>3?button('expand',expanded?c.less:c.more,expanded):''}
          ${page>1?button('previous',c.previous):''}
          ${pages>1?`<span>${page} / ${pages}</span>`:''}
          ${page<pages?button('next',c.next):''}
        </div>`;
    }else body=`<p role="status">${safe(status==='error' && enhanced && only?c.deadlineError:status==='error' && inbox?i.error:status==='error' && task?t.error:day!==null && status==='error'?c.weekError:c[status])}</p>`;
    panel.innerHTML=`<div class="daily-controls"><h2 tabindex="-1">${safe(inbox?i.title:task?t.title:day===null?c.title:c.week)}</h2>
      ${visitTasks && day===null?button('tasks',inbox?t.title:task?c.back:t.title):''}
      ${task && dateInbox && (!inbox || suggestions || declines)?button('inbox',dateInboxCopy(getLanguage()).title):''}
      ${task && dateInbox && dateSuggestions && !suggestions?button('suggestions',dateInboxCopy(getLanguage(),true).title):''}
      ${task && dateInbox && dateSuggestions && declinedDates && !declines?button('declines',declinedCopy(getLanguage()).title):''}
      ${week && !task?button('week',day===null?c.week:c.back):''}
      ${status==='loading'?'':button('refresh',c.refresh)}</div>${modes}${body}
      ${enhanced && visitTasks?`<div class="daily-controls">${button('tasks',t.title)}</div>`:''}`;
    if(focus)(panel.querySelector('[data-key="'+focus+'"]')||panel.querySelector('h2')).focus();
  }
  function clear(){
    controller?.abort();
    clearTimeout(timer);
    snapshot=null;
    panel.replaceChildren();
    panel.hidden=true;
  }
  async function refresh(focus){
    clear();
    if(!panel.isConnected)return;
    if(!navigator.onLine){status='offline';draw();return;}
    controller=new AbortController();
    const {signal}=controller;
    status='loading';draw();
    try{
      const read=path=>api('/api'+path,{signal});
      const data=day!==null?await readWeek(read,day,page,deadlines?only:null,signal):
        await read((inDeclines()?declinedPath:inSuggestions()?suggestionPath:inInbox()?(review?reviewPath:replacements?replacementPath:dateInboxPath):task?visitTasksPath:priorityPath(role))+'?filter='+(task || filter)+'&page='+page);
      if(signal.aborted || !panel.isConnected)return;
      snapshot=data;
      status=null;
      if(!data?.disabled){
        const pages=view(data,priorityCopy(getLanguage(),role)).pages;
        if(page>pages){page=pages;return refresh(focus);}
        timer=setTimeout(()=>refresh(),priorityDelay(data.asOf));
      }
      draw(focus);
    }catch(error){
      if(signal.aborted)return;
      if(task && [403,404].includes(error.status)){
        if(inDeclines()){declinedDates=false;task='all';}
        else if(inSuggestions()){dateSuggestions=false;task='all';}
        else if(inInbox() && review){review=false;task=task==='urgent'?'pending':task;}
        else if(inInbox() && replacements){replacements=false;task='pending';}
        else if(inInbox()){dateInbox=false;task='all';}
        else {visitTasks=false;task=null;}
        page=1;expanded=false;return refresh();
      }
      if(day!==null && [403,404].includes(error.status)){
        week=false;day=null;page=1;expanded=false;return refresh();
      }
      snapshot=null;status=[401,403,404].includes(error.status)?null:navigator.onLine?'error':'offline';
      draw(focus);
    }
  }
  panel.addEventListener('click',event=>{
    if(event.target.closest('a')){
      history.replaceState({...history.state,priorities:{role,page,filter,expanded,day,task,only}},'');
      return;
    }
    const key=event.target.closest('button')?.dataset.key;
    if(!key)return;
    if(key==='expand'){expanded=!expanded;draw(key);return;}
    if(visitTasks && key==='tasks'){task=task && !inInbox()?null:'all';day=null;only=false;page=1;}
    if(task && dateInbox && key==='inbox'){task='pending';page=1;}
    if(task && dateInbox && dateSuggestions && key==='suggestions'){task='available';page=1;}
    if(task && dateInbox && dateSuggestions && declinedDates && key==='declines'){task='declined';page=1;}
    if(inInbox() && dateFilters().includes(key)){task=key;page=1;}
    if(deadlines && day!==null && (key==='deadlines'||key==='allWork')){only=key==='deadlines';page=1;}
    if(task && taskFilters.includes(key)){task=key;page=1;}
    if(week && key==='week'){day=day===null?0:null;only=false;page=1;}
    if(week && /^day(-1|[0-6])$/.test(key)){day=Number(key.slice(3));page=1;}
    if(key==='action'||key==='waiting'){filter=key;page=1;}
    if(key==='previous')page--;
    if(key==='next')page++;
    if(key!=='refresh')expanded=false;
    refresh(key);
  });
  window.addEventListener('pagehide',clear);
  window.addEventListener('pageshow',event=>{if(event.persisted)refresh();});
  window.addEventListener('online',()=>refresh());
  window.addEventListener('offline',()=>refresh());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('cropwatch:language',()=>draw());
  refresh();
}
