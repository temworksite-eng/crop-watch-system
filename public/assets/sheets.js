import { newKey } from './ids.js';
import { escapeHtml } from './ui.js';
let current;
export function openSheet(title, content, trigger) {
  current?.close();
  const dialog=document.createElement('dialog'), placeholder=document.createComment('sheet content');
  const id='sheet-'+newKey();
  dialog.className='app-dialog mobile-sheet';dialog.setAttribute('aria-labelledby',id);
  dialog.innerHTML=`<div class="sheet-top"><h2 id="${id}">${escapeHtml(title)}</h2><button type="button" class="button outline" autofocus>Close</button></div><div class="sheet-body"></div>`;
  content.before(placeholder);dialog.querySelector('.sheet-body').append(content);
  dialog.querySelector('button').addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',event=>{
    const box=dialog.getBoundingClientRect();
    if(event.target===dialog&&(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom))dialog.close();
  });
  dialog.addEventListener('close',()=>{
    placeholder.replaceWith(content);dialog.remove();if(trigger?.isConnected)trigger.focus();if(current===dialog)current=null;
  },{once:true});
  document.body.append(dialog);current=dialog;dialog.showModal();return dialog;
}
