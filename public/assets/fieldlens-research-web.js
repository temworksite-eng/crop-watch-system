import { api, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { areaChoices } from './fieldlens-environment.js';
import { loadCaraga } from './location-data.js';
import { researchView } from './fieldlens-research-copy.js';
import { researchSession } from './fieldlens-research-session.js';

function save(name,csv){
  const a=document.createElement('a');
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.href=url;
  a.download=name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function cards(groups){
  return groups.map(g=>'<section><h3>'+safe(g.title)+'</h3>'+g.rows.map(r=>
    '<div class="rv-row"><span>'+safe(r.label)+'</span><b>'+safe(r.value)+'</b>'+
    (r.percent===null?'':'<meter max="100" min="0" value="'+r.percent+'" aria-label="'+safe(r.label)+'"></meter>')+
    (r.interval?'<small>'+safe(r.interval)+'</small>':'')+'</div>').join('')+'</section>').join('');
}

export function mountResearch(root){
  const session=researchSession((path,opts)=>api('/api'+path,opts),
    async()=>areaChoices(await loadCaraga()),()=>save,draw);
  root.className='panel padded lens-research';
  root.setAttribute('translate','no');
  root.innerHTML='<summary></summary><div class="rv-body"></div>';
  const body=root.querySelector('div');
  const line=t=>'<p>'+safe(t)+'</p>';
  function draw(){
    const v=researchView(session.state,getLanguage());
    const {c,busy}=v;
    root.querySelector('summary').textContent=c.title;
    if(!root.open){body.replaceChildren();return;}
    const button=(action,label,primary=false,disabled=false)=>
      '<button type="button" class="button '+(primary?'primary':'outline')+'" data-rv="'+action+'"'+
      (busy||disabled?' disabled':'')+'>'+safe(label)+'</button>';
    let html=line(c.info)+'<div class="rv-actions">'+
      (v.badge?'<strong class="'+(v.sample?'rv-demo':'')+'">'+safe(v.badge)+'</strong>':'')+
      button('refresh',v.sample?c.live:c.retry)+(!v.sample?button('demo',c.demo):'')+
      (v.canExport?button('export',c.export):'')+'</div>';
    if(v.message)html+='<p role="'+(v.error?'alert':'status')+'">'+safe(v.message)+'</p>';
    if(v.confirm==='export')html+=line(c.scopeCsv)+'<div class="rv-actions">'+button('saveCsv',c.saveCsv,true)+button('cancel',c.cancel)+'</div>';
    if(v.tabs.length){
      html+='<div class="rv-tabs">'+v.tabs.map(x=>
        '<button type="button" data-study="'+x.key+'" aria-pressed="'+(x.key===v.selected)+'"'+(busy?' disabled':'')+'>'+
        safe(x.title)+(x.coverage?'<small>'+safe(x.coverage)+'</small>':'')+
        '<span class="rv-'+x.tone+'">'+safe(x.status)+'</span></button>').join('')+'</div>';
      if(v.dates.length){
        html+='<div class="rv-history">'+v.dates.map(line).join('');
        if(v.areaName&&(v.history||v.confirm==='replay'))html+='<strong>'+safe(v.areaName)+'</strong>';
        if(!v.sample){
          if(v.history)html+=button('clear',c.r.close);
          else if(v.confirm==='replay')html+=line(c.r.permission)+button('run',c.r.run,true)+button('cancel',c.cancel);
          else if(!v.areas.length)html+=button('areas',c.r.area);
          else html+='<label class="field">'+safe(c.r.area)+'<select data-rv-area'+(busy?' disabled':'')+'><option value="">—</option>'+
            v.areas.map(o=>'<option value="'+safe(o.value)+'"'+(o.value===v.area?' selected':'')+'>'+safe(o.label)+'</option>').join('')+
            '</select></label>'+button('confirm',c.r.confirm,false,!v.area);
        }
        html+='</div>';
      }
      html+='<div class="rv-groups">'+cards(v.groups)+'</div>'+v.notes.map(line).join('');
    }
    body.innerHTML=html;
  }
  body.onclick=e=>{
    const b=e.target.closest('button');
    if(!b||b.disabled)return;
    if(b.dataset.study){
      session.run('select',b.dataset.study);
      body.querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
    }else void session.run(b.dataset.rv);
  };
  body.onchange=e=>{if(e.target.matches('[data-rv-area]'))session.run('area',e.target.value);};
  function close(){
    session.clear();
    root.open=false;
    body.replaceChildren();
  }
  root.ontoggle=()=>root.open?session.run('refresh'):close();
  window.addEventListener('pagehide',close);
  window.addEventListener('cropwatch:language',draw);
  draw();
  return {destroy(){
    close();
    window.removeEventListener('pagehide',close);
    window.removeEventListener('cropwatch:language',draw);
  }};
}
