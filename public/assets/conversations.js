import { newKey } from './ids.js';
import { api, busy, confirmAction, escapeHtml, icon, loading, notice, retryView, roleLabels, statusBadge } from './ui.js';

const base = '/api/conversations';
const inboxPath = '/conversations';
const reportPath = id => '/incidents/' + encodeURIComponent(id);
const threadPath = id => inboxPath + '?id=' + encodeURIComponent(id);
const messageLabels = { question: 'Request for more information', update: 'Farmer update' };

function composer(start, farmer) {
  if (!start) return `<form class="conversation-composer chat-compose">
    <p class="notice" data-send-feedback role="status" hidden></p>
    <div class="chat-file" data-file hidden></div>
    <div class="chat-entry">
      ${farmer ? `<label class="chat-tool chat-upload" title="Attach a photo">${icon('photo')}<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="Attach a photo"></label>` :
      '<select name="kind" aria-label="Reply type"><option value="message">Reply</option><option value="question">Request information</option><option value="update">Farmer update</option></select>'}
      <textarea name="text" rows="1" aria-label="Message" maxlength="2000" placeholder="Write a message…" ${farmer?'':'required'}></textarea>
      <button type="submit" class="chat-tool chat-send" aria-label="Send message">${icon('arrow')}</button>
    </div>
  </form>`;
  return `<form class="conversation-composer">
    ${start ? '<label class="field"><span>Subject</span><input name="subject" minlength="3" maxlength="120" required></label>' : ''}
    ${farmer ? '' : `<label class="field"><span>Reply type</span><select name="kind">
      <option value="message">Reply</option><option value="question">Ask for more information</option>
      <option value="update">Send a farmer update</option></select></label>`}
    <label class="field"><span>Question or details</span>
    <textarea name="text" maxlength="2000" rows="3" ${farmer ? '' : 'required'}></textarea></label>
    ${farmer ? '<label class="field"><span>Add a photo (optional)</span><input name="photo" type="file" accept="image/jpeg,image/png,image/webp"><small>JPG, PNG, or WebP up to 5 MB.</small></label>' : ''}
    ${farmer ? '' : '<p class="hint">The farmer can read every message in this conversation.</p>'}
    <p class="notice" data-send-feedback role="status" hidden></p>
    <button class="button primary" type="submit">${start ? 'Start conversation' : 'Send message'}</button>
  </form>`;
}

function bindComposer(form, id, sent) {
  let messageId = newKey();
  let stagedId;
  const button = form.querySelector('[type=submit]');
  const feedback = form.querySelector('[data-send-feedback]');
  const preview=form.querySelector('[data-file]');
  let photoUrl;
  function previewFile() {
    if (!preview) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    const photo=form.elements.photo?.files[0];
    preview.hidden=!photo;
    preview.replaceChildren();
    if (!photo) return;
    const image=document.createElement('img');
    photoUrl=URL.createObjectURL(photo);
    image.src=photoUrl;
    image.alt='Selected photo';
    const remove=document.createElement('button');
    remove.type='button';
    remove.textContent='Remove';
    remove.onclick=()=>{ form.elements.photo.value=''; form.elements.photo.dispatchEvent(new Event('change')); };
    preview.append(image,document.createTextNode(photo.name),remove);
  }
  form.elements.photo?.addEventListener('change', () => { stagedId = undefined; messageId = newKey(); previewFile(); });
  if (preview) form.elements.text.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing && matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const text = form.elements.text.value.trim();
    const photo = form.elements.photo?.files[0];
    if (!text && !photo) {
      notice(feedback, 'Write a message or attach a photo.', 'error');
      form.elements.text.focus();
      return;
    }
    if (photo && (!['image/jpeg', 'image/png', 'image/webp'].includes(photo.type) || !photo.size || photo.size > 5 * 1024 ** 2)) {
      notice(feedback, 'Choose a JPG, PNG, or WebP photo up to 5 MB.', 'error');
      return;
    }
    const subject = form.elements.subject?.value.trim();
    const kind = form.elements.kind?.value || 'message';
    const controls = [...form.elements].filter(control => control !== button);
    controls.forEach(control => { control.disabled = true; });
    busy(button, true, preview ? '…' : photo && !stagedId ? 'Uploading photo…' : 'Sending…');
    notice(feedback);
    try {
      if (photo && !stagedId) {
        const upload = new FormData();
        upload.set('scope_key', messageId);
        upload.set('file', photo);
        const { media } = await api('/api/media/stage', { method: 'POST', body: upload });
        stagedId = media.id;
        button.textContent = preview ? '…' : 'Sending…';
      }
      await api(`${base}/${encodeURIComponent(id)}/messages`, { method: 'POST',
        body: { id: messageId, kind, text, subject, photo: stagedId ?? null } });
      form.reset();
      previewFile();
      stagedId = undefined;
      messageId = newKey();
      notice(feedback);
      await sent();
    } catch (error) {
      notice(feedback, error.message, 'error');
    } finally {
      controls.forEach(control => { control.disabled = false; });
      busy(button, false);
    }
  });
}

function participant(item, farmer) {
  return farmer ? item.technician_name || 'Agriculture office' : item.farmer_name;
}

function avatar(item, farmer) {
  const id = farmer ? item.technician_id : item.farmer_id;
  const initials = participant(item, farmer).split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return `<span class="chat-avatar" aria-hidden="true">${escapeHtml(initials)}
    ${id && item.avatar_updated_at ? `<img alt="" src="/api/profiles/${encodeURIComponent(id)}/avatar" loading="lazy">` : ''}
  </span>`;
}

function listItem(item, farmer, selected) {
  const count = item.unread || 0;
  const stamp = new Date(item.updated_at);
  const sameDay = stamp.toDateString() === new Date().toDateString();
  const time = stamp.toLocaleString('en-PH', sameDay ? { hour:'numeric', minute:'2-digit' } : { month:'short', day:'numeric' });
  return `<li><a class="chat-row" href="${threadPath(item.id)}" ${selected===item.id?'aria-current="page"':''}>
    ${avatar(item,farmer)}
    <span class="chat-snippet" data-user-content>
      <strong>${escapeHtml(participant(item,farmer))}</strong>
      <span>${escapeHtml(item.subject)}</span>
      <small>${escapeHtml(item.preview || item.reference_number || 'New conversation')}</small>
    </span>
    <span class="chat-stamp"><time datetime="${escapeHtml(item.updated_at)}">${time}</time>
      ${count ? `<b aria-label="${count} unread">${count}</b>` : ''}
    </span></a></li>`;
}

async function renderInbox(main, profile, params, messengerDemo) {
  const farmer = profile.role === 'farmer';
  const reportId = params.get('case');
  const starting = farmer && !reportId && params.get('new') === '1';
  let selected = params.get('id');
  let page = 1;
  let version = 0;
  let latest = '';
  main.innerHTML = `<div class="chat-space ${selected || starting ? 'has-chat' : ''}">
    <aside class="chat-directory" aria-label="Conversation list">
      <div class="chat-toolbar"><h1>Conversations</h1>
        ${farmer ? `<a class="chat-tool" href="/conversations?new=1" aria-label="New conversation" title="New conversation">${icon('plus')}</a>` : ''}
      </div>
      ${reportId ? `<div class="chat-toolbar"><a href="${reportPath(reportId)}">Back to report</a><a href="/conversations">All conversations</a></div>` : ''}
      <label class="chat-search">${icon('search')}<input type="search" maxlength="80" placeholder="Search conversations" aria-label="Search conversations"></label>
      <div class="chat-filters" role="group" aria-label="Filter conversations">
        <button data-filter="all" aria-pressed="true">All</button><button data-filter="unread" aria-pressed="false">Unread</button>
        <button data-filter="reports" aria-pressed="false">Reports</button>
      </div>
      <button type="button" class="chat-row ask-assistant">
        <img src="/assets/bantay-head.webp" width="44" height="44" alt="">
        <span class="chat-snippet"><strong>Bantay</strong><small>AI assistant · Ask a question</small></span>${icon('arrow')}
      </button>
      <div data-inbox>${loading('Opening inbox…','list')}</div>
    </aside>
    <div class="chat-stage"><div class="chat-empty">${icon('message')}<p>Select a conversation</p></div></div>
  </div>`;
  const directory = main.querySelector('.chat-directory');
  const stage = main.querySelector('.chat-stage');
  const inbox = main.querySelector('[data-inbox]');
  const input = directory.querySelector('input');
  const filters = directory.querySelectorAll('[data-filter]');
  const filter = () => directory.querySelector('[aria-pressed=true]').dataset.filter;
  const open = async id => {
    try { await renderThread(stage,profile,id,messengerDemo); }
    catch (error) {
      stage.innerHTML = '<div class="chat-empty"><a href="/conversations">Back to conversations</a><div data-error></div></div>';
      retryView(stage.querySelector('[data-error]'),error,()=>open(id));
    }
  };
  directory.querySelector('.ask-assistant').onclick = () => document.querySelector('.bantay-launcher')?.click();
  directory.addEventListener('error',e => { if (e.target.closest('.chat-avatar')) e.target.remove(); },true);
  async function load(quiet = false) {
    const current = ++version;
    const query = new URLSearchParams({ page:String(page), q:input.value, filter:filter() });
    if (reportId) query.set('incident',reportId);
    try {
      const {items,more} = await api(base+'?'+query);
      if (current!==version || !inbox.isConnected) return;
      if (!selected && !starting && !reportId && !input.value && filter()==='all' && items.length && matchMedia('(min-width: 861px)').matches) {
        selected=items[0].id;
        history.replaceState(null,'',threadPath(selected));
        main.querySelector('.chat-space').classList.add('has-chat');
        void open(selected);
      }
      const html = (items.length ? `<ul>${items.map(item=>listItem(item,farmer,selected)).join('')}</ul>`
        : '<p class="chat-none">No conversations here yet.</p>') +
        `<div class="chat-pages">${page>1?'<button data-page="-1">Previous</button>':''}${more?'<button data-page="1">Next</button>':''}</div>`;
      if (latest!==html) { inbox.innerHTML=html; latest=html; }
    } catch (error) {
      if (current!==version || quiet) return;
      latest='';
      retryView(inbox,error,()=>load());
    }
  }
  let debounce;
  input.oninput = () => {
    page=1;
    version++;
    clearTimeout(debounce);
    debounce=setTimeout(()=>load(),250);
  };
  filters.forEach(button=>button.onclick=()=>{
    for (const other of filters) other.setAttribute('aria-pressed',String(other===button));
    page=1;
    void load();
  });
  inbox.addEventListener('click',event=>{
    const target=event.target.closest('[data-page]');
    if (!target) return;
    page+=Number(target.dataset.page);
    void load();
  });
  const timer=setInterval(()=>{
    if (!inbox.isConnected) clearInterval(timer);
    else if (document.visibilityState==='visible' && navigator.onLine && directory.offsetWidth && !directory.contains(document.activeElement)) void load(true);
  },12000);
  addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  if (starting) {
    stage.innerHTML=`<div class="chat-start"><a href="/conversations">← Back to conversations</a><h2>New conversation</h2>${composer(true,farmer)}</div>`;
    const id=newKey();
    bindComposer(stage.querySelector('form'),id,()=>location.assign(threadPath(id)));
  } else if (selected) void open(selected);
  await load();
}

function messageItem(message, profile, id) {
  const attachment = `${base}/${encodeURIComponent(id)}/photos/${encodeURIComponent(message.id)}`;
  const label = messageLabels[message.kind];
  const receipts = {sent:'Accepted by Meta',delivered:'Delivered on Messenger',read:'Read on Messenger',restricted:'Messenger restricted',failed:'Messenger send failed',uncertain:'Delivery unknown',pending:'Queued',sending:'Sending'};
  const receipt = receipts[message.messenger_state];
  return `<li data-message="${escapeHtml(message.id)}" class="conversation-message ${message.sender_id === profile.id ? 'conversation-message-own' : ''}">
    <div class="conversation-message-meta">
      <strong ${message.sender_name ? 'data-user-content' : ''}>${escapeHtml(message.sender_name || roleLabels[message.sender_role] || 'CropWatch participant')}</strong>
      <span>${escapeHtml(roleLabels[message.sender_role] || '')}</span>
      <time datetime="${escapeHtml(message.sent_at)}">${new Date(message.sent_at).toLocaleTimeString('en-PH',{hour:'numeric',minute:'2-digit'})}</time>
    </div>
    ${label ? `<strong class="conversation-message-type">${label}</strong>` : ''}
    ${message.body ? `<p data-user-content>${escapeHtml(message.body)}</p>` : ''}
    ${message.photo_name ? `<a class="conversation-photo" href="${attachment}" target="_blank" rel="noopener">
      <img src="${attachment}" alt="Photo shared in the conversation" loading="lazy"><span data-user-content>${escapeHtml(message.photo_name)}</span></a>` : ''}
    ${receipt ? `<small class="chat-receipt">${receipt}</small>` : ''}
  </li>`;
}

function contextMarkup(item, profile) {
  const farmer = profile.role === 'farmer';
  if (!item.incident_id && !item.draft_key && farmer) return '';
  return `<section class="panel padded conversation-context">
    <h2>Report details</h2>
    ${item.incident_id ? `<p><strong data-user-content>${escapeHtml(item.reference_number)}</strong> <span data-user-content>${escapeHtml(item.crop)}</span></p>
      <p>${statusBadge(item.status)}</p><div class="button-row">
      <a class="button outline" href="${reportPath(item.incident_id)}">View report</a>
      ${farmer ? '' : '<button class="button quiet" data-copy-report type="button">Copy report link</button>'}
      </div><p class="notice" data-copy-feedback role="status" hidden></p>`
      : item.draft_key ? (farmer
        ? `<p>The agriculture office prepared a report draft for you to review.</p>
        <a class="button primary" href="/farmer/report?draft=${encodeURIComponent(item.draft_key)}">Review report draft</a>`
        : '<p>Draft awaiting farmer review</p>')
        : '<p>No linked report</p>'}
    ${farmer ? '' : `<p><strong>Assigned technician</strong><br>
      <span ${item.technician_name ? 'data-user-content' : ''}>${escapeHtml(item.technician_name || 'Unassigned')}</span></p>`}
    ${profile.role === 'administrator' && item.incident_id ? `<a class="text-link" href="${reportPath(item.incident_id)}#case-actions">Manage case assignment</a>` : ''}
  </section>`;
}

function organizationMarkup(item, technicians) {
  if (item.incident_id) return '';
  return `<section class="panel padded conversation-context">
    <h2>Organize conversation</h2>
    <form data-action="assign">
      <label class="field"><span>Technician</span><select name="technician_id"><option value="">Unassigned</option>
        ${technicians.map(person => `<option value="${escapeHtml(person.id)}" data-user-content ${person.id === item.technician_id ? 'selected' : ''}>${escapeHtml(person.full_name)}</option>`).join('')}
      </select></label>
      <button class="button outline" type="submit">Save assignment</button>
    </form>
    ${item.draft_key ? '' : `<details><summary>Link an existing report</summary>
      <form data-action="link"><label class="field"><span>Farmer’s report reference</span>
        <input name="reference_number" placeholder="CW-1023" required pattern="[Cc][Ww]-[0-9]{1,12}"></label>
        <p class="hint">The linked report’s assignment controls technician access.</p>
        <button class="button outline" type="submit">Link report</button>
      </form></details>
      <details><summary>Prepare a report draft</summary>
      <form data-action="draft"><label class="field"><span>Crop</span><input name="crop" required minlength="2" maxlength="80"></label>
        <label class="field"><span>What did the farmer observe?</span><textarea name="description" required minlength="10" maxlength="2000" rows="3"></textarea></label>
        <p class="hint">The farmer can edit the draft and decide when to submit it.</p>
        <button class="button outline" type="submit">Share draft with farmer</button>
      </form></details>`}
    <p class="notice" data-organize-feedback role="status" hidden></p>
  </section>`;
}

async function renderThread(main, profile, id, messengerDemo) {
  const endpoint = `${base}/${encodeURIComponent(id)}`;
  const markRead = () => api('/api/notifications/read', { method: 'POST', body: { conversationId: id }, redirectOnAuth: false })
    .then(() => dispatchEvent(new Event('cropwatch:notifications-read'))).catch(() => undefined);
  main.innerHTML = loading('Opening conversation…');
  const { conversation, messages, more } = await api(endpoint);
  let current = conversation;
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  const technicians = admin && !conversation.incident_id ? (await api('/api/technicians')).technicians : [];
  main.innerHTML = `<div class="chat-thread">
    <div class="chat-head">
      <a class="chat-tool chat-back" aria-label="Back to conversations" href="/conversations">${icon('arrow')}</a>
      ${avatar(conversation,farmer)}
      <div data-user-content><h2>${escapeHtml(participant(conversation,farmer))}</h2><small>${escapeHtml(conversation.subject)}</small></div>
      <button class="chat-tool" type="button" aria-label="Ask Bantay" data-bantay><img src="/assets/bantay-head.webp" alt="" width="32" height="32"></button>
      <button class="chat-tool" type="button" aria-label="Conversation details" title="Conversation details" aria-controls="case-info" aria-expanded="false" data-info>${icon('reports')}</button>
    </div>
    <p class="notice" data-thread-feedback role="status" hidden></p>
    <div class="chat-scroll">
      <button class="button quiet" data-older type="button" ${more ? '' : 'hidden'}>Load earlier messages</button>
      <ol class="conversation-thread" aria-label="Conversation messages" aria-live="polite" data-messages></ol>
    </div>
    ${composer(false,farmer)}
  </div>
  <aside class="chat-info" id="case-info" aria-label="Conversation details" hidden>
    <div class="chat-toolbar"><strong>Details</strong><button type="button" class="chat-tool" aria-label="Close details" data-hide>${icon('close')}</button></div>
    <div class="chat-person">${avatar(conversation,farmer)}<strong data-user-content>${escapeHtml(participant(conversation,farmer))}</strong>
      <small>${farmer ? 'Agriculture office' : 'Farmer'}</small></div>
    <div data-context></div><div data-organize></div>
    <div data-photos></div>
    ${messengerDemo ? `<a class="button outline" href="/messenger/link?conversation=${encodeURIComponent(id)}">Connect demo Messenger</a>` : ''}
    <button class="button quiet" type="button" data-refresh>Refresh</button>
  </aside>`;
  const info = main.querySelector('[data-info]');
  const sidebar = main.querySelector('.chat-info');
  const scroller = main.querySelector('.chat-scroll');
  function showDetails(open) {
    sidebar.hidden=!open;
    info.setAttribute('aria-expanded',String(open));
  }
  main.querySelector('[data-bantay]').onclick=()=>document.querySelector('.bantay-launcher')?.click();
  info.onclick=()=>showDetails(sidebar.hidden);
  main.querySelector('[data-hide]').onclick=()=>{ showDetails(false); info.focus(); };
  main.addEventListener('keydown',event=>{ if (event.key==='Escape' && !sidebar.hidden) { showDetails(false); info.focus(); } });
  showDetails(matchMedia('(min-width: 1250px)').matches);

  const list = main.querySelector('[data-messages]');
  const earlier = main.querySelector('[data-older]');
  const refresh = main.querySelector('[data-refresh]');
  const feedback = main.querySelector('[data-thread-feedback]');
  const context = main.querySelector('[data-context]');
  const organize = main.querySelector('[data-organize]');
  let oldest = messages[0]?.id;
  let newest = Number(messages.at(-1)?.ordinal ?? 0);
  let loadingMessages = false;
  let loaded = messages;
  function draw(items) {
    let date='';
    const markup = items.map(message => {
      const day = new Date(message.sent_at).toLocaleDateString('en-PH',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
      const marker=day===date ? '' : `<li class="chat-day">${day}</li>`;
      date=day;
      return marker + messageItem(message,profile,id);
    }).join('');
    const photos=items.filter(item=>item.photo_name);
    main.querySelector('[data-photos]').innerHTML=photos.length ?
      '<h3>Shared photos</h3><div class="chat-gallery">'+photos.map(item=>{
        const src=endpoint+'/photos/'+encodeURIComponent(item.id);
        return `<a href="${src}" target="_blank" rel="noopener"><img loading="lazy" src="${src}" alt="${escapeHtml(item.photo_name)}"></a>`;
      }).join('')+'</div>' : '';
    return markup;
  }

  function drawContext() {
    context.innerHTML = contextMarkup(current, profile);
    organize.innerHTML = admin ? organizationMarkup(current, technicians) : '';
  }
  list.innerHTML = draw(messages);
  scroller.scrollTop=scroller.scrollHeight;
  drawContext();
  void markRead();

  async function readMessages(older = false, quiet = false) {
    if (loadingMessages) return;
    loadingMessages = earlier.disabled = refresh.disabled = true;
    if (!quiet) notice(feedback);
    try {
      const data = await api(endpoint + (older ? '?before=' + encodeURIComponent(oldest) : ''));
      const changed = ['incident_id', 'status', 'draft_key', 'technician_id', 'technician_name']
        .some(key => current[key] !== data.conversation[key]);
      current = data.conversation;
      if (changed) drawContext();
      const wasNearEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
      const previousHeight = scroller.scrollHeight;
      const fresh = data.messages.filter(message=>Number(message.ordinal)>newest);
      const gap = !older && data.more && fresh.length===data.messages.length;
      const byId = new Map((gap ? [] : loaded).map(message=>[message.id,message]));
      for (const message of data.messages) byId.set(message.id,message);
      const merged = Array.from(byId.values()).sort((a,b)=>a.ordinal-b.ordinal);
      if (JSON.stringify(loaded)!==JSON.stringify(merged)) {
        loaded=merged;
        list.innerHTML=draw(loaded);
        if (older) scroller.scrollTop+=scroller.scrollHeight-previousHeight;
        else if (wasNearEnd || !quiet) scroller.scrollTop=scroller.scrollHeight;
      }
      if (older || gap || !data.more) earlier.hidden=!data.more;
      oldest=loaded[0]?.id;
      newest=Number(loaded.at(-1)?.ordinal??0);
      if (!older && (fresh.length || !quiet) && (wasNearEnd || !quiet)) void markRead();
    } catch (error) {
      if ([403,404].includes(error.status)) { location.replace(inboxPath); return; }
      if (!quiet) notice(feedback, error.message, 'error');
    } finally {
      loadingMessages = earlier.disabled = refresh.disabled = false;
    }
  }

  {
    const timer = setInterval(() => {
      if (!list.isConnected) clearInterval(timer);
      else if (document.visibilityState === 'visible' && navigator.onLine) void readMessages(false, true);
    }, 12_000);
    addEventListener('pagehide', () => clearInterval(timer), { once: true });
  }
  refresh.addEventListener('click', () => readMessages());
  earlier.addEventListener('click', () => readMessages(true));
  bindComposer(main.querySelector('.conversation-composer'), id, () => readMessages());
  context.addEventListener('click', async event => {
    if (!event.target.closest('[data-copy-report]')) return;
    const url = new URL(reportPath(current.incident_id), location.origin).href;
    const feedback = context.querySelector('[data-copy-feedback]');
    try {
      await navigator.clipboard.writeText(url);
      notice(feedback, 'Report link copied.');
    } catch {
      notice(feedback, 'Select and copy the report link below.');
      const field = document.createElement('input');
      field.setAttribute('aria-label', 'Report link');
      field.readOnly = true;
      field.value = url;
      feedback.append(field);
      field.select();
    }
  });

  organize.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('[type=submit]');
    if (button.disabled) return;
    const action = form.dataset.action;
    if (action === 'link' && !await confirmAction('Link this report?',
      'The conversation will follow this report’s technician assignment.', 'Link report')) return;
    const body = { action, ...Object.fromEntries(new FormData(form)) };
    if (action === 'assign' && !body.technician_id) body.technician_id = null;
    const buttons = organize.querySelectorAll('[type=submit]');
    buttons.forEach(control => { control.disabled = true; });
    const status = organize.querySelector('[data-organize-feedback]');
    notice(status);
    try {
      await api(endpoint + '/organize', { method: 'POST', body });
      await readMessages();
      notice(feedback, { assign: 'Assignment saved.', link: 'Report linked.', draft: 'Draft shared with farmer.' }[action]);
    } catch (error) {
      notice(status, error.message, 'error');
    } finally {
      buttons.forEach(control => { control.disabled = false; });
    }
  });
}

export async function renderConversations(main, profile, messengerDemo = false) {
  document.title = 'Conversations | CropWatch';
  const params = new URLSearchParams(location.search);
  document.body.classList.add('chat-page');
  return renderInbox(main,profile,params,messengerDemo);
}
