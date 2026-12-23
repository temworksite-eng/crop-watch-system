import { canCoach, coachCopy, cueRows, evidenceCues, evidenceRequest, photoCheck, technicianCues } from './fieldlens-coach.js';
import { getLanguage } from './i18n.js';
import { escapeHtml as safe } from './ui.js';

function rows(cues,c,selectable=false){
  return '<ul class="ec-list">'+cueRows(cues,c).map(row=>
    '<li><div><strong>'+safe(row.title)+'</strong><span class="'+(row.present?'ec-found':'ec-look')+'">'+safe(row.status)+'</span></div>'+
    (row.present?'':selectable?'<label><input type="checkbox" value="'+row.key+'">'+safe(row.question)+'</label>':
      '<p>'+safe(row.question)+'</p>')+'</li>').join('')+'</ul>';
}

export function mountEvidenceCoach(form,scope,study,picker,edit){
  const root=form.querySelector('[data-coach]');
  const guide=form.querySelector('[data-coach-guide]');
  const note=form.elements.description;
  let step=0,locked=false,editing=false;
  function allowed(){
    return !locked && canCoach(form.elements.crop.value,scope,study || !navigator.onLine);
  }
  function photos(){
    if(step!==2 || root.hidden)return;
    const c=coachCopy(getLanguage()),list=picker.photoChecks();
    root.querySelector('[data-photo-results]').innerHTML=
      (list.length?list.map(item=>'<p><b data-user-content>'+safe(item.name)+'</b> · '+safe(photoCheck(item.hint,c))+'</p>').join(''):
        '<p>'+safe(c.photoAsk)+'</p>')+(picker.count>list.length?'<p>'+safe(c.video)+'</p>':'');
  }
  function draw(){
    const c=coachCopy(getLanguage());
    guide.hidden=step!==1 || !editing || !allowed();
    root.hidden=step!==2 || !allowed();
    if(!guide.hidden)guide.innerHTML=rows(evidenceCues(note.value),c);
    else guide.replaceChildren();
    if(root.hidden){root.replaceChildren();return;}
    root.innerHTML='<h3>'+safe(c.title)+'</h3><p>'+safe(c.note)+'</p>'+rows(evidenceCues(note.value),c)+
      '<button type="button" class="button outline" data-fix="text">'+safe(c.edit)+'</button>'+
      '<div class="ec-media"><strong>'+safe(c.photos)+'</strong><div data-photo-results aria-live="polite"></div>'+
      '<button type="button" class="button outline" data-fix="photos">'+safe(picker.count?c.manage:c.add)+'</button></div>';
    photos();
  }
  root.onclick=event=>{
    const fix=event.target.closest('button')?.dataset.fix;
    if(!fix || !allowed())return;
    editing=fix==='text';
    edit();
    const target=editing?note:form.querySelector('button.media-choose');
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'center',behavior:'instant'});
  };
  function update(){if(editing && step===1)draw();}
  function refresh(){if(form.isConnected)draw();else dispose();}
  function dispose(){
    note.removeEventListener('input',update);
    for(const name of ['cropwatch:language','online','offline'])window.removeEventListener(name,refresh);
  }
  note.addEventListener('input',update);
  for(const name of ['cropwatch:language','online','offline'])window.addEventListener(name,refresh);
  return {photos,dispose,show(next,disabled){
    step=next;locked=disabled;
    if(step!==1)editing=false;
    draw();
  }};
}

// Both the whole-case coach and the latest reply use the regular editor.
export function fillEvidenceRequest(request,message){
  const field=request.elements.message;
  if(!message || !field || field.value || field.matches(':disabled') || request.dataset.pending ||
     request.querySelector('[type=submit]:disabled,[data-media-list] figure'))return false;
  request.closest('details').open=true;
  field.value=message;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  field.focus();
  return true;
}

// A refreshed case replaces the previous review and its language listener.
let previousReview;
// No action is sent here. Reuse the existing request editor and its draft handling.
export function mountEvidenceReview(root,data,profile,request){
  if(previousReview)window.removeEventListener('cropwatch:language',previousReview);
  previousReview=null;
  const cues=technicianCues(data,profile);
  if(!cues)return;
  const panel=document.createElement('section');
  panel.className='evidence-coach';
  panel.setAttribute('translate','no');
  panel.dataset.coachReview='';
  root.prepend(panel);
  const selected=()=>Array.from(panel.querySelectorAll('input:checked'),el=>el.value);
  const editable=request && data.incident.status==='Under Investigation' && Object.values(cues).includes(false);
  function draw(){
    if(!panel.isConnected){window.removeEventListener('cropwatch:language',draw);return;}
    const c=coachCopy(getLanguage()),prior=selected();
    panel.innerHTML='<h3>'+safe(c.staff)+'</h3><p>'+safe(c.verify)+'</p>'+
      (editable?'<p>'+safe(c.choose)+'</p>':'')+rows(cues,c,editable)+
      (editable?'<button class="button outline" type="button" disabled>'+safe(c.draft)+'</button><p role="status"></p>':'');
    if(!editable)return;
    const button=panel.querySelector('button');
    for(const el of panel.querySelectorAll('input'))el.checked=prior.includes(el.value);
    panel.onchange=()=>{button.disabled=!selected().length;};
    button.disabled=!prior.length;
    button.onclick=()=>{
      const message=evidenceRequest(cues,selected(),getLanguage());
      panel.querySelector('[role=status]').textContent=fillEvidenceRequest(request,message)?c.ready:c.keep;
    };
  }
  draw();
  previousReview=draw;
  window.addEventListener('cropwatch:language',draw);
}
