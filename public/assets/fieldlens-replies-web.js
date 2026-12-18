import { getLanguage } from './i18n.js';
import { escapeHtml as safe } from './ui.js';
import { photoCheck } from './fieldlens-coach.js';
import { replyChecklist, replyCopy, replyTopics } from './fieldlens-replies.js';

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
  section.querySelector('h2').after(panel);
  if(field && replyTopics(request.message).includes('photo'))target.querySelector('.case-attachments').open=true;
  function refresh(){
    if(!panel.isConnected)return;
    const lang=getLanguage(),c=replyCopy(lang);
    const photos=picker?.photoChecks({readyOnly:true})||[];
    const rows=replyChecklist(request.message,reply?.message||field?.value||'',reply?round.photos:photos.length,lang);
    const next=rows.find(row=>!row.present && row.key!=='photo');
    if(field)field.placeholder=next?.hint||'';
    const quote=(title,text)=>'<strong>'+safe(title)+'</strong><p class="long-text rg-quote" data-user-content>'+safe(text)+'</p>';
    panel.innerHTML='<h3>'+safe(reply?c.review:c.guide)+'</h3>'+
      quote(c.question,request.message)+
      (reply?quote(c.response,reply.message||''):'')+
      '<p>'+safe(reply?c.compare:c.help)+'</p><ul class="ec-list">'+rows.map(row=>
        '<li data-topic="'+row.key+'"><div><strong>'+safe(row.title)+'</strong><span class="'+
        (row.present?'ec-found':'ec-look')+'">'+safe(row.status)+'</span></div>'+
        (!reply?'<p>'+safe(row.hint)+'</p>':'')+'</li>').join('')+'</ul>'+
      (reply?'<p>'+safe(c.images)+' · '+round.photos+'</p><a class="button outline" href="#action-'+safe(reply.id)+'">'+safe(c.timeline)+'</a>':
        photos.map(item=>'<p class="rg-photo"><b data-user-content>'+safe(item.name)+'</b> · '+
          safe(photoCheck(item.hint,c))+'</p>').join('')+
        (picker.files.some(file=>(file.type||file.content_type||'').startsWith('video/'))?'<p>'+safe(c.video)+'</p>':''));
  }
  refresh();
  field?.addEventListener('input',refresh);
  window.addEventListener('cropwatch:language',refresh);
  return {refresh,dispose(){
    field?.removeEventListener('input',refresh);
    window.removeEventListener('cropwatch:language',refresh);
  }};
}
