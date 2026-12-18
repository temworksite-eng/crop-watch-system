import { api, escapeHtml as safe } from './ui.js';
import { getLanguage } from './i18n.js';
import { questionSession } from './fieldlens-question-review.js';
import { questionView } from './fieldlens-question-copy.js';

function rows(list){
  if(!list.length)return '';
  return '<dl>'+list.map(([k,v])=>'<div><dt>'+safe(k)+'</dt><dd>'+safe(v)+'</dd></div>').join('')+'</dl>';
}
function scores({rows:counts,hint,metrics,train},c){
  return rows(counts)+'<p>'+safe(hint)+'</p>'+(train?'<strong>'+safe(c.train)+' · '+train+'</strong>':'')+
    (metrics.length?'<div class="qr-grid">'+metrics.map(m=>
      '<section><h3>'+safe(m.title)+'</h3><strong>'+safe(m.value)+'</strong><meter min="0" max="100" aria-label="'+
      safe(m.title)+'" value="'+m.percent+'"></meter></section>').join('')+'</div>':'');
}
function field({id,label,value,options}){
  const attr=' data-qr-field="'+id+'" autocomplete="off"';
  let input;
  if(options){
    const empty=id==='one'||id==='two'?'<option value="">—</option>':'';
    input='<select'+attr+'>'+empty+options.map(o=>'<option value="'+safe(o.value)+'"'+(value===o.value?' selected':'')+
      '>'+safe(o.label)+'</option>').join('')+'</select>';
  }else if(id==='note')input='<textarea'+attr+' spellcheck="false" rows="4" maxlength="400">'+safe(value)+'</textarea>';
  else input='<input'+attr+' inputmode="numeric" maxlength="6" value="'+safe(value)+'">';
  return '<label class="field qr-'+id+'">'+safe(label)+input+'</label>';
}

export function mountQuestionReview(root,admin){
  const session=questionSession(admin,(path,options)=>api('/api'+path,options),draw);
  root.className='panel padded question-review';
  root.setAttribute('translate','no');
  root.innerHTML='<summary></summary><div class="qr-content"></div>';
  const body=root.querySelector('div');
  function draw(){
    const v=questionView(session.state,admin,getLanguage());
    root.querySelector('summary').textContent=v.c.title;
    if(!root.open){body.replaceChildren();return;}
    body.innerHTML=(v.sample?'<strong class="qr-sample">'+safe(v.c.sample)+'</strong>':'')+
      (v.status?'<p role="'+(v.error?'alert':'status')+'">'+safe(v.status)+'</p>':'')+
      v.lines.map(p=>'<p>'+safe(p)+'</p>').join('')+
      (v.scores?scores(v.scores,v.c):'')+
      (v.fields.length?'<div class="qr-fields">'+v.fields.map(field).join('')+'</div>':'')+
      rows(v.rows)+(v.note?'<p data-user-content class="qr-note">'+safe(v.note)+'</p>':'')+
      (v.prompt?'<strong>'+safe(v.prompt)+'</strong>':'')+
      (v.options.length?'<div class="qr-grid" role="group" aria-label="'+safe(v.prompt)+'">'+
        v.options.map(o=>'<button type="button" class="button outline" data-qr-choice="'+o.value+
          '" aria-pressed="'+(o.value===v.choice)+'">'+safe(o.label)+'</button>').join('')+'</div>':'')+
      '<div class="button-row">'+v.actions.map(({id,label,disabled},i)=>
        '<button type="button" data-qr-action="'+id+'" class="button '+(id==='erase'?'danger':i?'outline':'primary')+
        '"'+(disabled?' disabled':'')+'>'+safe(label)+'</button>').join('')+'</div>';
  }
  body.oninput=event=>{
    const key=event.target.dataset.qrField;
    if(key && key!=='select')session.edit(key,event.target.value);
  };
  body.onchange=event=>{
    const key=event.target.dataset.qrField;
    if(key==='select')session.run('select',event.target.value);
    else if(key)session.edit(key,event.target.value);
  };
  body.onclick=event=>{
    const b=event.target.closest('button');
    if(!b || b.disabled)return;
    if(b.dataset.qrChoice){
      session.run('choose',b.dataset.qrChoice);
      body.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
    }else if(b.dataset.qrAction)void session.run(b.dataset.qrAction,getLanguage());
  };
  function close(){
    session.clear();root.open=false;body.replaceChildren();
  }
  root.ontoggle=()=>root.open?session.run('refresh'):close();
  window.addEventListener('cropwatch:language',draw);
  window.addEventListener('pagehide',close);
  draw();
  return ()=>{
    close();
    window.removeEventListener('cropwatch:language',draw);
    window.removeEventListener('pagehide',close);
  };
}
