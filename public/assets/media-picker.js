import { api, escapeHtml, icon, notice } from './ui.js';
import { newKey } from './ids.js';

const maxCount = 6, maxTotal = 40 * 1024 * 1024;
export function mediaPickerMarkup(id) {
  return `<div class="media-picker" data-picker="${id}"><div class="field">
    <label class="button outline media-choose" for="${id}-files">${icon('photo')} Add photos or videos</label>
    <input id="${id}-files" name="media" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple aria-describedby="${id}-help">
    <p class="hint" id="${id}-help">Optional: up to 6 files, 40 MB total. Images up to 5 MB; MP4/WebM videos up to 20 MB and 3 minutes.</p>
    <p class="hint">Your device may request camera access if you choose to take a new photo. You can also select files from your library.</p>
    <p class="field-error" data-error="media" id="${id}-error" hidden></p><p class="notice" role="status" data-media-feedback hidden></p><div class="media-selection" data-media-list></div>
    <div class="upload-status" data-upload-status hidden><label>Upload progress <progress max="100" value="0"></progress></label><p role="status" aria-live="polite"></p></div>
  </div></div>`;
}
export function mediaProblem(files) {
  if (files.length > maxCount) return 'Attach up to 6 files.';
  if (files.reduce((sum,f) => sum+(f.size ?? f.size_bytes ?? 0),0)>maxTotal) return 'Keep the combined attachment size below 40 MB.';
  for (const file of files) {
    const type = file.type || file.content_type, size = file.size ?? file.size_bytes;
    if (!['image/jpeg','image/png','image/webp','video/mp4','video/webm'].includes(type)) return 'Choose JPG, PNG, WebP, MP4, or WebM files.';
    if (!size || size > (type.startsWith('image/') ? 5 : 20)*1024*1024) return type.startsWith('image/') ? 'Each image must be 5 MB or smaller.' : 'Each video must be 20 MB or smaller.';
  }
  return '';
}
function uploadFile(file, scope, incident, progress, onRequest) {
  return new Promise((resolve,reject) => {
    const xhr = new XMLHttpRequest(); onRequest(xhr);
    xhr.open('POST','/api/media/stage'); xhr.timeout = 120000;
    const body = new FormData(); body.set('scope_key', scope); if (incident) body.set('incident_id',incident); body.set('file',file);
    xhr.upload.onprogress = event => { if (event.lengthComputable) progress(Math.round(event.loaded/event.total*100)); };
    const failed = () => reject(new Error('The connection was interrupted. Keep this file selected and retry. Uploaded files will not be uploaded again.'));
    xhr.onerror = failed; xhr.ontimeout = failed; xhr.onabort = failed;
    xhr.onload = () => {
      let data; try { data=JSON.parse(xhr.responseText); } catch { data={}; }
      if (xhr.status >= 200 && xhr.status < 300 && data.media) return resolve(data.media);
      if (xhr.status === 401) location.assign('/sign-in?reason=session');
      const error = new Error(data.error || 'The upload did not finish. Keep this file selected and retry.'); error.status=xhr.status; reject(error);
    };
    xhr.send(body);
  });
}
async function uploadParts(item, scope, progress, signal) {
  const base = '/api/media/resume/' + item.localId;
  const options = { signal };
  const { file } = item;
  let response = await api(base, { ...options, method:'POST', body:{ scope, size:file.size, type:file.type, name:file.name.slice(0,120) } });
  if (response.media_id) return { id: response.media_id };
  if (response.chunk_bytes !== 1024 ** 2 || !Number.isSafeInteger(response.next_part) || response.next_part < 0
    || response.next_part > Math.ceil(file.size / response.chunk_bytes)) throw new Error('The server could not confirm upload progress.');
  const chunk = response.chunk_bytes;
  for (let part = response.next_part; part * chunk < file.size; part++) {
    response = await api(base + '/parts/' + part, { ...options, method:'PUT', body:file.slice(part * chunk, (part + 1) * chunk) });
    if (response.next_part !== part + 1) throw new Error('The server could not confirm upload progress.');
    progress(Math.min(100, Math.round((part + 1) * chunk * 100 / file.size)));
  }
  response = await api(base + '/finish', { ...options, method:'POST' });
  if (!response.media_id) throw new Error('The server could not confirm the attachment.');
  return { id: response.media_id };
}

export function mountMediaPicker(root, { scopeKey, incidentId = null, restored = [], recover = false,
  versioned = false, onChange = () => {} }) {
  const input=root.querySelector('input[type=file]'), list=root.querySelector('[data-media-list]'), feedback=root.querySelector('[data-media-feedback]');
  const status=root.querySelector('[data-upload-status]');
  let items=restored.map(item=>({...item,localId:item.localId || newKey(),
    preview:item.file ? URL.createObjectURL(item.file) : undefined})), busy=false, request;
  const snapshot = () => items.map(item=>({id:item.id,localId:item.localId,original_name:item.file?.name||item.original_name,
    content_type:item.file?.type||item.content_type,size_bytes:item.file?.size??item.size_bytes,ready:Boolean(item.ready),
    ...(item.file ? { file:item.file, modified:item.file.lastModified } : {})}));
  function changed() { onChange(snapshot()); draw(); }
  function draw() {
    list.innerHTML = items.map((item,index)=>{
      const name=item.file?.name||item.original_name, type=item.file?.type||item.content_type;
      const source=item.preview || (item.ready && item.id ? `/api/media/stage/${encodeURIComponent(scopeKey)}/${encodeURIComponent(item.id)}`:'');
      return `<figure class="media-selected">${source ? type.startsWith('video/') ? `<video src="${source}" controls playsinline preload="metadata" aria-label="Selected video"></video>` : `<img src="${source}" alt="Selected image" loading="lazy">` : '<span class="media-placeholder">Reattach this file or remove it.</span>'}
        <figcaption><span data-user-content>${escapeHtml(name)}</span><small>${item.ready?'Uploaded, ready to submit':'Not uploaded yet'}</small>
        <button class="button quiet" type="button" data-remove="${index}" ${busy?'disabled':''} aria-label="Remove attachment">Remove</button></figcaption></figure>`;
    }).join('');
    input.disabled=busy;
  }
  function add(files) {
    if (busy) return 'An upload is already in progress.';
    if (mediaProblem(files)) { notice(feedback,mediaProblem(files),'error'); return mediaProblem(files); }
    const fresh=files.filter(file=>!items.some(item=>item.file&&item.file.name===file.name&&item.file.size===file.size&&item.file.lastModified===file.lastModified));
    const remaining=items.filter(item=>item.ready || item.file || !fresh.some(file=>file.name===item.original_name));
    const problem=mediaProblem([...remaining.map(item=>item.file||item),...fresh]);
    if(problem) { notice(feedback,problem,'error'); return problem; }
    notice(feedback);
    for(const file of fresh) {
      const previous = items.findIndex(item => !item.ready && !item.file && item.original_name===file.name);
      const candidate = { localId:newKey(), file, preview:URL.createObjectURL(file), ready:false };
      if (previous < 0) items.push(candidate);
      else items.splice(previous,1,candidate);
    }
    changed();
    return '';
  }
  input.addEventListener('change',()=>{ const files=[...input.files]; input.value=''; add(files); });
  list.addEventListener('click',async event=>{
    const button=event.target.closest('[data-remove]'); if(!button||busy)return;
    const index=Number(button.dataset.remove), item=items[index]; if(!item)return;
    button.disabled=true;
    try {
      if(item.id && !versioned) await api('/api/media/stage/'+item.id,{method:'DELETE'});
      if(item.preview)URL.revokeObjectURL(item.preview);items.splice(index,1);notice(feedback);changed();
    }catch(error){notice(feedback,error.message,'error');button.disabled=false;}
  });
  async function restore() {
    if((!restored.length&&!recover) || !navigator.onLine)return;
    try {
      const {items:serverItems}=await api('/api/media/stage?scope='+scopeKey);
      items=items.map(item=>{
        const found=serverItems.find(row=>row.id===item.id||(!versioned && !item.id&&row.original_name===item.original_name));
        return found ? {...item,...found} : {...item,ready:false};
      });
      if (!versioned) for (const row of serverItems) if (!items.some(item=>item.id===row.id)) items.push({...row,localId:newKey()});
      changed();
    }catch(error){notice(feedback,'Uploaded attachments could not be checked. Keep this draft and retry.','warning');}
  }
  draw(); const restoredReady=restore();
  return {
    add, choose: () => input.click(),
    get count(){return items.length;}, get files(){return items.map(item=>item.file||item);},
    get names(){return items.map(item=>item.file?.name||item.original_name);},
    get staged(){return snapshot();},
    async upload(){
      await restoredReady;
      if(busy)throw new Error('An upload is already in progress.');
      const problem=mediaProblem(items.map(item=>item.file||item)); if(problem)throw new Error(problem);
      busy=true;draw();status.hidden=!items.length;
      try {
        for(let index=0;index<items.length;index++){
          const item=items[index];if(item.ready)continue;
          if(!item.file)throw new Error('Reattach the unuploaded file or remove it before submitting.');
          if (item.id && !item.ready) { await api('/api/media/stage/'+item.id,{method:'DELETE'}); item.id=null; onChange(snapshot()); }
          const progress=percent=>{
            status.querySelector('progress').value=percent;
            status.querySelector('p').textContent=percent<100?`Uploading file ${index+1} of ${items.length}… ${percent}%`:'Confirming upload…';
          };
          const controller = new AbortController();
          const result = versioned && item.file.size > 1024 ** 2
            ? await uploadParts(item,scopeKey,progress,(request=controller).signal)
            : await uploadFile(item.file,scopeKey,incidentId,progress,xhr=>{request=xhr;});
          Object.assign(item,result);item.ready=true;
          const duplicate=items.findIndex((other,otherIndex)=>otherIndex<index&&other.id===item.id);
          if(duplicate>=0&&!versioned){if(item.preview)URL.revokeObjectURL(item.preview);items.splice(index,1);index--;}
          await onChange(snapshot());draw();
        }
        // The server recognizes identical file bytes and returns the same media id.
        const unique=[...new Set(items.map(item=>item.id))];
        status.querySelector('p').textContent='Attachments uploaded. Saving the record…';return unique;
      }catch(error){status.querySelector('p').textContent='Upload did not finish. Keep this form and retry.';throw error;
      }finally{busy=false;request=null;draw();}
    },
    async discard(){for(const item of [...items])if(item.id)await api('/api/media/stage/'+item.id,{method:'DELETE'});this.dispose();items=[];changed();},
    dispose(){request?.abort();for(const item of items)if(item.preview)URL.revokeObjectURL(item.preview);},
  };
}
export function mediaCards(items, base) {
  if(!items?.length)return '';
  return `<div class="case-media-grid">${items.map(item=>{
    const url=`${base}/media/${encodeURIComponent(item.id)}`;
    return `<figure class="case-media">${item.content_type.startsWith('video/')?`<video controls playsinline preload="metadata" aria-label="Attached case video"><source src="${url}" type="${item.content_type}"><a href="${url}">Open attachment</a></video>`:
      `<button type="button" class="media-open" data-image-source="${url}" aria-label="View attached image"><img src="${url}" loading="lazy" alt="Image attached to this case action"></button>`}
      <figcaption><span data-user-content>${escapeHtml(item.original_name)}</span><a class="text-link" href="${url}" target="_blank" rel="noopener">Open attachment</a><p class="hint media-load-error" hidden>This attachment could not play. Open the attachment to view it or try again.</p></figcaption></figure>`;
  }).join('')}</div>`;
}
export function bindMediaViewers(root) {
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-image-source]');if(!button)return;
    const dialog=document.createElement('dialog');dialog.className='app-dialog media-dialog';dialog.setAttribute('aria-label','Attached image');
    dialog.innerHTML='<button type="button" class="button outline" autofocus>Close image</button><img alt="Image attached to the case">';
    dialog.querySelector('img').src=button.dataset.imageSource;
    dialog.querySelector('button').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>{dialog.remove();button.focus();},{once:true});
    document.body.append(dialog);dialog.showModal();
  },{once:false});
  for(const video of root.querySelectorAll('.case-media video')) {
    const failed=()=>{video.closest('figure').querySelector('.media-load-error').hidden=false;};
    video.addEventListener('error',failed);video.querySelector('source')?.addEventListener('error',failed);
  }
}
