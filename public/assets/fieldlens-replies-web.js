import { getLanguage } from './i18n.js';
import { escapeHtml as safe } from './ui.js';
import { photoCheck } from './fieldlens-coach.js';
import { fillEvidenceRequest } from './fieldlens-coach-web.js';
import { followUpDraft, replyChecklist, replyCopy, replyTopics } from './fieldlens-replies.js';

// One existing message field and attachment picker remain the source of truth.
// No checklist fields are submitted, even when the form is saved for a retry.
export function mountReplyGuide(target,round,picker=null){
  const {request,reply}=round;
  const field=picker && target.elements.message;
  const panel=document.createElement('section');
  panel.className='evidence-coach reply-guide';
  panel.setAttribute('translate','no');
  panel.dataset.replyGuide=reply?'review':'farmer';
  const section=target.closest('#case-actions');
  if(!section)return null;
  const editor=round.earlier && section.querySelector('form[data-action=request_info]');
  const selected=()=>Array.from(panel.querySelectorAll('input:checked'),item=>item.value);
  section.querySelector('h2').after(panel);
  if(field && replyTopics(request.message).includes('photo'))target.querySelector('.case-attachments').open=true;
  function refresh(){
    if(!panel.isConnected)return;
    const lang=getLanguage(),c=replyCopy(lang);
    const photos=picker?.photoChecks({readyOnly:true})||[];
    const rows=replyChecklist(request.message,reply?.message||field?.value||'',reply?round.photos:photos.length,lang,
      editor?round.earlier:null);
    const choices=rows.some(row=>row.question);
    const prior=selected();
    const next=rows.find(row=>!row.present && row.key!=='photo');
    if(field)field.placeholder=next?.hint||'';
    const quote=(title,text)=>'<strong>'+safe(title)+'</strong><p class="long-text rg-quote" data-user-content>'+safe(text)+'</p>';
    function prompt(row){
      if(row.question)return '<label><input type="checkbox" value="'+row.key+'">'+safe(row.question)+'</label>';
      if(!reply || (editor && row.key==='manual'))return '<p>'+safe(row.hint)+'</p>';
      return '';
    }
    panel.innerHTML='<h3>'+safe(reply?c.review:c.guide)+'</h3>'+
      quote(c.question,request.message)+
      (reply?quote(c.response,reply.message||''):'')+
      (editor?'<h4>'+safe(c.assistant)+'</h4><p>'+safe(choices?c.selectGaps:c.noGaps)+'</p>':
        '<p>'+safe(reply?c.compare:c.help)+'</p>')+'<ul class="ec-list">'+rows.map(row=>
        '<li data-topic="'+row.key+'"><div><strong>'+safe(row.title)+'</strong><span class="'+
        (row.present?'ec-found':'ec-look')+'">'+safe(row.status)+'</span></div>'+
        prompt(row)+'</li>').join('')+'</ul>'+
      (choices?'<button type="button" class="button primary" data-draft-follow-up disabled>'+safe(c.followUp)+'</button><p role="status"></p>':'')+
      (reply?'<p>'+safe(c.images)+' · '+round.photos+'</p><a class="button outline" href="#action-'+safe(reply.id)+'">'+safe(c.timeline)+'</a>':
        photos.map(item=>'<p class="rg-photo"><b data-user-content>'+safe(item.name)+'</b> · '+
          safe(photoCheck(item.hint,c))+'</p>').join('')+
        (picker.files.some(file=>(file.type||file.content_type||'').startsWith('video/'))?'<p>'+safe(c.video)+'</p>':''));
    if(choices){
      const button=panel.querySelector('[data-draft-follow-up]');
      const status=panel.querySelector('[role=status]');
      for(const el of panel.querySelectorAll('input'))el.checked=prior.includes(el.value);
      button.disabled=!selected().length;
      panel.onchange=()=>{button.disabled=!selected().length;status.textContent='';};
      button.onclick=()=>{
        const message=followUpDraft(rows,selected(),lang);
        status.textContent=fillEvidenceRequest(editor,message)?c.ready:c.keep;
      };
    }
  }
  refresh();
  field?.addEventListener('input',refresh);
  window.addEventListener('cropwatch:language',refresh);
  return {refresh,dispose(){
    field?.removeEventListener('input',refresh);
    window.removeEventListener('cropwatch:language',refresh);
  }};
}
