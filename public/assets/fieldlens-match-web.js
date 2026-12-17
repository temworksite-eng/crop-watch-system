import { api, escapeHtml as safe } from './ui.js';
import { getLanguage, tr } from './i18n.js';
import { matchSession, suggestions, votes } from './fieldlens-match-study.js';

const paragraph=text=>text?'<p>'+safe(text)+'</p>':'';
function results(summary,c){
  return '<div class="study-columns">'+summary.metrics.map(m=>
    '<section><h3>'+safe(m.title)+'</h3><p>'+safe(c.useful)+'</p><strong>'+safe(m.value)+'</strong>'+
    '<meter min="0" max="100" aria-label="'+safe(m.title)+'" value="'+m.percent+'"></meter></section>'
  ).join('')+'</div><dl>'+summary.rows.map(([title,n])=>'<div><dt>'+safe(title)+'</dt><dd>'+safe(n)+'</dd></div>').join('')+'</dl>';
}

export function mountMatchStudy(root,role,id){
  const base=id?'/incidents/'+encodeURIComponent(id):'';
  root.className='panel padded lens-match-study';
  root.setAttribute('translate','no');
  root.innerHTML='<summary></summary><div class="study-body"></div>';
  const body=root.querySelector('div');
  const session=matchSession(role,base,(path,opts)=>api('/api'+path,opts),draw);
  function draw(){
    if(!root.isConnected)return;
    const lang=getLanguage();
    const {c,intro,privacy,status,hint,cards,choices,summary,actions,sample}=session.view(lang);
    root.querySelector('summary').textContent=c.title;
    if(!root.open){body.replaceChildren();return;}
    body.innerHTML=paragraph(intro)+paragraph(privacy)+
      (sample?'<strong class="study-example">'+safe(c.sample)+'</strong>':'')+
      '<div role="status">'+safe(status)+'</div>'+paragraph(hint)+
      (cards?'<div class="study-columns">'+suggestions(cards,lang,tr).map((card,i)=>
        '<section><h3>'+safe(card.title)+'</h3>'+paragraph(card.evidence)+'<strong>'+safe(card.question)+'</strong>'+
        '<div class="button-row" role="group" aria-label="'+safe(card.title)+'">'+votes.map(v=>
          '<button type="button" class="button outline" data-choice="'+i+'" data-vote="'+v+
          '" aria-pressed="'+(choices[i]===v)+'">'+safe(c[v])+'</button>').join('')+'</div></section>').join('')+'</div>':'')+
      (summary?results(summary,c):'')+
      '<div class="button-row">'+actions.map(({id,label,disabled},i)=>
        '<button type="button" class="button '+(i || id==='consent' && status===c.on?'outline':'primary')+
        '" data-study-action="'+id+'"'+(disabled?' disabled':'')+'>'+safe(label)+'</button>').join('')+'</div>';
  }
  body.onclick=event=>{
    const button=event.target.closest('button');
    if(!button || button.disabled)return;
    const {choice,vote,studyAction}=button.dataset;
    if(vote){
      session.choose(Number(choice),vote);
      body.querySelector('[data-choice="'+choice+'"][data-vote="'+vote+'"]')?.focus({preventScroll:true});
    }else if(studyAction)void session.run(studyAction);
  };
  function close(){
    session.clear();
    root.open=false;
    body.replaceChildren();
  }
  root.ontoggle=()=>{
    if(!root.open)return close();
    if(role==='farmer')void session.run('refresh');
    else draw();
  };
  window.addEventListener('pagehide',close);
  window.addEventListener('cropwatch:language',draw);
  draw();
  return {close,destroy(){
    close();
    window.removeEventListener('pagehide',close);
    window.removeEventListener('cropwatch:language',draw);
  }};
}
