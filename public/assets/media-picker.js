import { api, escapeHtml, icon, notice } from './ui.js';
import { newKey } from './ids.js';
import { checkPhoto } from './fieldlens-report.js';
import { tr } from './i18n.js';

const maxCount = 6, maxTotal = 40 * 1024 * 1024;
export function mediaPickerMarkup(id, capture = false) {
  return `<div class="media-picker" data-picker="${id}"><div class="field">
    ${capture ? `<button type="button" class="button outline media-choose" aria-expanded="false" aria-controls="${id}-sources">${icon('photo')} Add photos or videos</button>
      <div id="${id}-sources" class="media-sources" hidden>
        <button type="button" class="button outline" data-library>${icon('photo')} Choose from gallery</button>
        <button type="button" class="button outline" id="show-camera-guide">Take a photo</button>
        <button type="button" class="button outline" data-record-video>Record a video</button>
      </div>` : `<label class="button outline media-choose" for="${id}-files">${icon('photo')} Add photos or videos</label>`}
    <input id="${id}-files" name="media" class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" multiple aria-describedby="${id}-help">
    <p class="hint" id="${id}-help">Optional: up to 6 files, 40 MB total. Images up to 5 MB; MP4/WebM videos up to 20 MB and 3 minutes.</p>
    <p class="hint">Your device may request camera access if you choose to take a new photo. You can also select files from your library.</p>
    <p class="field-error" data-error="media" id="${id}-error" hidden></p><p class="notice" role="status" data-media-feedback hidden></p><div class="media-selection" data-media-list></div>
    <div class="upload-status" data-upload-status hidden><label>Upload progress <progress max="100" value="0"></progress></label><p role="status" aria-live="polite"></p></div>
  </div></div>`;
}
// Phones use the system camera. On desktop capture video only and preview it before attaching.
function recordVideo(add, choose) {
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog camera-capture';
  dialog.setAttribute('aria-label', tr('Record a video'));
  dialog.innerHTML = `<h2>${tr('Record a video')}</h2>
    <video class="report-video" autoplay muted playsinline></video>
    <p role="status">${tr('Opening camera…')}</p>
    <div class="button-row">
      <button class="button primary" type="button" data-record disabled>${tr('Start recording')}</button>
      <button class="button primary" type="button" data-keep hidden>${tr('Keep video')}</button>
      <button class="button outline" type="button" data-library>${tr('Choose from gallery')}</button>
      <button class="button quiet" type="button" data-close>${tr('Close')}</button>
    </div>`;
  document.body.append(dialog);
  const video = dialog.querySelector('video'), status = dialog.querySelector('[role=status]');
  const record = dialog.querySelector('[data-record]'), keep = dialog.querySelector('[data-keep]');
  let stream, recorder, file, url, limit;
  function stop() {
    clearTimeout(limit);
    if (recorder?.state === 'recording') recorder.stop();
    stream?.getTracks().forEach(track => track.stop());
  }
  function close() {
    stop();
    if (url) URL.revokeObjectURL(url);
    window.removeEventListener('pagehide',close);
    dialog.close();
    dialog.remove();
  }
  function unavailable() {
    stop();
    record.hidden = video.hidden = true;
    status.textContent = tr('Allow camera access or choose a video from your device.');
  }
  dialog.querySelector('[data-close]').onclick = close;
  dialog.querySelector('[data-library]').onclick = () => { close(); choose(); };
  dialog.oncancel = event => { event.preventDefault(); close(); };
  window.addEventListener('pagehide',close);
  keep.onclick = () => {
    const issue = add([file]);
    if (issue) status.textContent = tr(issue);
    else close();
  };
  dialog.showModal();
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia || !MediaRecorder.isTypeSupported('video/mp4')) {
    unavailable();
    return;
  }
  navigator.mediaDevices.getUserMedia({video:{width:{ideal:960}, height:{ideal:540}},audio:false}).then(async source => {
    stream = source;
    if (!dialog.open) { stop(); return; }
    video.srcObject = source;
    await video.play();
    recorder = new MediaRecorder(source, {mimeType:'video/mp4',videoBitsPerSecond:720000});
    recorder.ondataavailable = event => {
      if (!dialog.open || !event.data.size) return;
      file = new File([event.data], 'Crop video ' + Date.now() + '.mp4', {type:'video/mp4'});
    };
    recorder.onerror = unavailable;
    recorder.onstop = () => {
      if (!dialog.open) return;
      stop();
      if (!file) { unavailable(); return; }
      video.srcObject = null;
      video.autoplay = false;
      video.controls = true;
      video.src = url = URL.createObjectURL(file);
      record.hidden = true;
      status.textContent = tr(mediaProblem([file]) || 'Review your video before attaching it.');
      keep.hidden = Boolean(mediaProblem([file]));
    };
    record.disabled = false;
    status.textContent = tr('Video only. Up to 3 minutes and 20 MB.');
    record.onclick = () => {
      if (recorder.state === 'recording') { record.disabled = true; stop(); return; }
      try {
        recorder.start();
        record.textContent = tr('Stop recording');
        status.textContent = tr('Recording…');
        limit = setTimeout(stop, 179000);
      } catch { unavailable(); }
    };
  }).catch(unavailable);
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
  const size = file?.size ?? item.size_bytes;
  let response = await api(base, { ...options, method:'POST', body:{ scope, size, type:file?.type || item.content_type, name:(file?.name || item.original_name).slice(0,120) } });
  if (response.media_id) {
    const staged = await api('/api/media/stage?scope=' + encodeURIComponent(scope), options);
    return staged.items.some(row => row.id === response.media_id && row.ready) ? { id: response.media_id } : undefined;
  }
  if (response.chunk_bytes !== 1024 ** 2 || !Number.isSafeInteger(response.next_part) || response.next_part < 0
    || response.next_part > Math.ceil(size / response.chunk_bytes)) throw new Error('The server could not confirm upload progress.');
  const chunk = response.chunk_bytes;
  for (let part = response.next_part; part * chunk < size; part++) {
    if (!file) return undefined;
    response = await api(base + '/parts/' + part, { ...options, method:'PUT', body:file.slice(part * chunk, (part + 1) * chunk) });
    if (response.next_part !== part + 1) throw new Error('The server could not confirm upload progress.');
    progress(Math.min(100, Math.round((part + 1) * chunk * 100 / size)));
  }
  response = await api(base + '/finish', { ...options, method:'POST' });
  if (!response.media_id) throw new Error('The server could not confirm the attachment.');
  return { id: response.media_id };
}

export function mountMediaPicker(root, { scopeKey, incidentId = null, restored = [], recover = false,
  versioned = false, photoHints = versioned, onChange = () => {}, onPhotoCheck }) {
  const checks=new WeakMap();
  const input=root.querySelector('input[type=file]'), list=root.querySelector('[data-media-list]'), feedback=root.querySelector('[data-media-feedback]');
  const status=root.querySelector('[data-upload-status]');
  let items=restored.map(item=>({...item,checked:false,localId:item.localId || newKey(),
    preview:item.file ? URL.createObjectURL(item.file) : undefined})), busy=false, request, replacing, checking, checkFailed=false, disposed=false;
  const snapshot = () => items.map(item=>({id:item.id,localId:item.localId,original_name:item.file?.name||item.original_name,
    content_type:item.file?.type||item.content_type,size_bytes:item.file?.size??item.size_bytes,ready:Boolean(item.ready),
    ...(item.file ? { file:item.file, modified:item.file.lastModified } : {})}));
  function changed() { onChange(snapshot()); draw(); }
  function draw() {
    list.innerHTML = items.map((item,index)=>{
      const name=item.file?.name||item.original_name, type=item.file?.type||item.content_type;
      const source=item.preview || (item.checked && item.ready && item.id ? `/api/media/stage/${encodeURIComponent(scopeKey)}/${encodeURIComponent(item.id)}`:'');
      const label = item.file ? (item.checked && item.ready ? 'Uploaded, ready to submit' : 'Saved on this device')
        : !navigator.onLine ? 'Reconnect to check the account copy.' : checkFailed ? 'Check the connection and retry. Your draft is still saved.'
        : item.checked ? (item.ready ? 'Uploaded, ready to submit' : 'No local copy') : 'Checking for a saved copy';
      return `<figure class="media-selected">${source ? type.startsWith('video/') ? `<video src="${source}" controls playsinline preload="metadata" aria-label="Selected video"></video>` : `<img src="${source}" alt="Selected image" loading="lazy">` : ''}
        <figcaption><span data-user-content>${escapeHtml(name)}</span><small>${label}</small>
        ${photoHints && item.file && type.startsWith('image/') ? '<small data-photo-hint="'+index+'"></small>' : ''}
        ${!item.file && navigator.onLine && !checkFailed && item.checked && !item.ready ? `<button class="button quiet" type="button" data-replace="${index}" ${busy?'disabled':''}>Replace file</button>` : ''}
        <button class="button quiet" type="button" data-remove="${index}" ${busy?'disabled':''} aria-label="Remove attachment">Remove</button></figcaption></figure>`;
    }).join('');
    for (const hint of list.querySelectorAll('[data-photo-hint]')) {
      const image = hint.closest('figure').querySelector('img');
      const file=items[Number(hint.dataset.photoHint)].file;
      const check = () => {
        if(disposed || !hint.isConnected)return;
        const message=checks.get(file) ?? (image.naturalWidth?checkPhoto(image,true):'');
        checks.set(file,message);
        hint.textContent=message && tr(message);
        onPhotoCheck?.();
      };
      if (image.complete) check();
      else {
        image.addEventListener('load',check,{once:true});
        image.addEventListener('error',check,{once:true});
      }
    }
    input.disabled=busy;
    for (const button of root.querySelectorAll('button.media-choose, .media-sources button')) button.disabled=busy;
  }
  function add(files) {
    if (busy) return 'An upload is already in progress.';
    const incomingProblem = mediaProblem(files);
    if (incomingProblem) {
      notice(feedback, incomingProblem, 'error');
      return incomingProblem;
    }
    const remaining=items.filter(item => item !== replacing);
    const fresh=(replacing ? files.slice(0,1) : files).filter(file=>!remaining.some(item=>item.file===file));
    const problem=mediaProblem([...remaining.map(item=>item.file||item),...fresh]);
    if(problem) { notice(feedback,problem,'error'); return problem; }
    notice(feedback);
    for(const file of fresh) {
      const previous = replacing ? items.indexOf(replacing) : -1;
      const candidate = { localId:newKey(), file, preview:URL.createObjectURL(file), ready:false };
      if (previous < 0) items.push(candidate);
      else items.splice(previous,1,candidate);
    }
    changed();
    return '';
  }
  const chooser = root.querySelector('button.media-choose');
  if (chooser) {
    const sources = root.querySelector('.media-sources');
    input.hidden = true;
    function toggle(open) {
      chooser.setAttribute('aria-expanded', String(open));
      sources.hidden = !open;
      if (open) sources.scrollIntoView({block: 'nearest'});
    }
    chooser.addEventListener('click', () => toggle(sources.hidden));
    sources.addEventListener('keydown', event => {
      if (event.key === 'Escape') { toggle(false); chooser.focus(); }
    });
    sources.querySelector('[data-library]').addEventListener('click', () => input.click());
    sources.querySelector('[data-record-video]').addEventListener('click', () => {
      const capture = document.createElement('input');
      capture.type = 'file';
      capture.accept = 'video/*';
      if ('capture' in capture) {
        capture.capture = 'environment';
        capture.onchange = () => { if (capture.files.length) add([...capture.files]); };
        capture.click();
      } else {
        recordVideo(add, () => input.click());
      }
    });
    sources.addEventListener('click', event => {
      if (event.target.closest('button')) { toggle(false); if (!document.querySelector('dialog[open]')) chooser.focus(); }
    });
  }
  input.addEventListener('change',()=>{ const files=[...input.files]; input.value=''; add(files); replacing=undefined; });
  input.addEventListener('cancel',()=>{ replacing=undefined; });
  list.addEventListener('click',async event=>{
    const replace=event.target.closest('[data-replace]');
    if(replace && !busy){replacing=items[Number(replace.dataset.replace)];input.click();return;}
    const button=event.target.closest('[data-remove]'); if(!button||busy)return;
    const index=Number(button.dataset.remove), item=items[index]; if(!item)return;
    button.disabled=true;
    try {
      if(item.id && !versioned) await api('/api/media/stage/'+item.id,{method:'DELETE'});
      if(item.preview)URL.revokeObjectURL(item.preview);items.splice(index,1);notice(feedback);changed();
    }catch(error){notice(feedback,error.message,'error');button.disabled=false;}
  });
  async function readStage() {
    if(!navigator.onLine || (!items.some(item=>item.id || !item.file) && !recover)) return;
    let serverItems;
    try { ({items:serverItems}=await api('/api/media/stage?scope='+encodeURIComponent(scopeKey))); }
    catch (error) { if (!disposed) { checkFailed=true; draw(); } throw error; }
    if (disposed) return;
    checkFailed=false;
    items=items.map(item=>{
      const found=serverItems.find(row=>row.id===item.id);
      return {...item,checked:true,ready:Boolean(found?.ready)};
    });
    if (!versioned) for (const row of serverItems) if (!items.some(item=>item.id===row.id)) items.push({...row,checked:true,localId:newKey()});
    await onChange(snapshot()); draw();
  }
  function restore() {
    checking ??= readStage().finally(()=>{ checking=undefined; });
    return checking;
  }
  const refresh=()=>restore().catch(()=>notice(feedback,'Uploaded attachments could not be checked. Keep this draft and retry.','warning'));
  draw();
  const restoredReady=refresh();
  return {
    add, refresh, choose: () => input.click(),
    get count(){return items.length;}, get files(){return items.map(item=>item.file||item);},
    get names(){return items.map(item=>item.file?.name||item.original_name);},
    get staged(){return snapshot();},
    photoChecks({readyOnly=false}={}){
      // Finish loading local previews even after the media step has been hidden.
      for(const el of list.querySelectorAll('[data-photo-hint]'))el.closest('figure').querySelector('img').loading='eager';
      return items.flatMap(item=>(!readyOnly || item.file || item.ready) &&
        (item.file?.type || item.content_type || '').startsWith('image/')
        ? [{name:item.file?.name||item.original_name,hint:item.file?(checks.get(item.file)??null):''}]:[]);
    },
    async upload(){
      await restoredReady;
      if(busy)throw new Error('An upload is already in progress.');
      const problem=mediaProblem(items.map(item=>item.file||item)); if(problem)throw new Error(problem);
      busy=true;draw();status.hidden=!items.length;
      try {
        await restore();
        for(let index=0;index<items.length;index++){
          const item=items[index];if(item.ready)continue;
          const progress=percent=>{
            status.querySelector('progress').value=percent;
            status.querySelector('p').textContent=percent<100?`Uploading file ${index+1} of ${items.length}… ${percent}%`:'Confirming upload…';
          };
          const controller = new AbortController();
          let result = versioned && (item.file?.size ?? item.size_bytes) > 1024 ** 2
            ? await uploadParts(item,scopeKey,progress,(request=controller).signal)
            : undefined;
          if (!result) {
            if (!item.file) throw new Error('No saved copy was found for ' + item.original_name + '. Choose its original file to submit it.');
            result = await uploadFile(item.file,scopeKey,incidentId,progress,xhr=>{request=xhr;});
          }
          Object.assign(item,{id:result.id,ready:true,checked:true});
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
    dispose(){disposed=true;request?.abort();for(const item of items)if(item.preview)URL.revokeObjectURL(item.preview);},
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
