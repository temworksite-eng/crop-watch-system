import { mountDisplay } from './display.js';
import { api, dateMarkup, escapeHtml, loading, notice } from './ui.js';
import { guides } from './workspace-guide.js';
import { newKey } from './ids.js';

export function mountGuide(host, profile) {
  const steps=guides[profile.role], key='cropwatch.guide.'+profile.id+'.'+profile.role;
  let index=0, open=true;
  try { open=localStorage.getItem(key)!=='done'; } catch {}
  function draw() {
    host.innerHTML=open ? `<h2>Workspace guide</h2><p>Step ${index+1} of ${steps.length}</p><h3>${escapeHtml(steps[index][0])}</h3>
      <p>${escapeHtml(steps[index][1])}</p><button class="button primary" type="button" data-next>${index===steps.length-1?'Finish guide':'Next'}</button>
      <button class="button quiet" type="button" data-hide>Skip guide</button>` : '<button class="button outline" type="button" data-open>Replay workspace guide</button>';
    if(!open) { host.querySelector('button').onclick=()=>{index=0;open=true;draw();}; return; }
    const hide=()=>{open=false;try{localStorage.setItem(key,'done');}catch{} draw();};
    host.querySelector('[data-hide]').onclick=hide;
    host.querySelector('[data-next]').onclick=()=>{if(index===steps.length-1)hide();else{index++;draw();}};
  }
  draw();
}
export function renderSupport(main,profile) {
  main.innerHTML=`<h1>Help and feedback</h1><section class="panel padded field-panel" data-guide></section>
    <section class="panel padded field-panel"><h2>Common questions</h2>
    <details><summary>Where is my saved photo?</summary><p>Reopen the draft with the same account on the device that saved the file. Keep the app and its data while uploads are pending. Other devices can show the draft text without the local file.</p></details>
    <details><summary>Who can review a crop photo?</summary><p>Submit the report with clear photos. Your assigned technician reviews the evidence and records the finding.</p></details>
    <p><a href="/knowledge">Crop guides</a> · <a href="/advisories">Official advisories</a></p></section>
    <section class="panel padded field-panel"><h2>Contact the CropWatch administrator</h2><p>Use the case history for incident updates. Keep passwords and private photos out of support messages.</p>
    <form class="field-form"><label>Message type<select name="category"><option value="problem">Report a problem</option><option value="feedback">Give feedback</option></select></label>
    <label>Message<textarea name="message" minlength="10" maxlength="1200" required></textarea></label><button class="button primary">Send message</button></form>
    <p data-status role="status"></p></section><section class="panel padded field-panel"><h2>Support messages</h2><div data-list></div></section>`;
  const display=document.createElement('section'); display.className='panel padded';main.append(display);mountDisplay(display);
  mountGuide(main.querySelector('[data-guide]'),profile);
  const list=main.querySelector('[data-list]'), form=main.querySelector('form'), feedback=main.querySelector('[data-status]');
  async function refresh() {
    list.innerHTML=loading('Loading support messages…');
    try {
      const {items}=await api('/api/field-tools/support');
      list.innerHTML=items.map(x=>`<article><h3>${x.category === 'problem' ? 'Report a problem' : x.category === 'feedback' ? 'Feedback' : escapeHtml(x.category)} · ${x.resolved_at?'Resolved':'Open'}</h3>
        <p>${dateMarkup(x.created_at.slice(0,10))}</p><p data-user-content>${escapeHtml(x.message)}</p>
        ${profile.role==='administrator'&&!x.resolved_at ? '<button class="button outline" type="button" data-resolve="'+escapeHtml(x.id)+'">Mark resolved</button>':''}</article>`).join('') || '<p>No support messages yet.</p>';
      for (const button of list.querySelectorAll('button')) button.onclick=async()=>{
        button.disabled=true;
        try {await api('/api/field-tools/support/'+button.dataset.resolve+'/resolve',{method:'POST',body:{}}); await refresh();}
        catch(e){notice(feedback,e.message,'error');button.disabled=false;}
      };
    } catch(e){ list.innerHTML='<p role="alert"></p><button type="button">Retry</button>';list.querySelector('p').textContent=e.message;list.querySelector('button').onclick=refresh; }
  }
  let id;
  form.addEventListener('input',()=>{id=undefined;});
  form.onsubmit=async e=>{
    e.preventDefault();const button=form.querySelector('button');button.disabled=true;id ||= newKey();
    try { await api('/api/field-tools/support',{method:'POST',body:{...Object.fromEntries(new FormData(form)),id}});form.reset();id=undefined;notice(feedback,'Message received.');await refresh(); }
    catch(e){notice(feedback,e.message,'error');}finally{button.disabled=false;}
  };
  refresh();
}
