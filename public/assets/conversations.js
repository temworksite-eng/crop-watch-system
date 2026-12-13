import { mountAssignment } from './conversation-assignment.js';
import { openBantay } from './site.js';
import { mountDictation } from './dictation.js';
import { newKey } from './ids.js';
import { groupMessages } from './message-groups.js';
import { api, busy, escapeHtml, icon, loading, notice, retryView, roleLabels, statusBadge } from './ui.js';

const base = '/api/conversations';
const inboxPath = '/conversations';
const reportPath = id => '/incidents/' + encodeURIComponent(id);
const threadPath = id => inboxPath + '?id=' + encodeURIComponent(id);
const messageLabels = { question: 'Request for more information', update: 'Farmer update' };

function composer(start = false, admin = false) {
  const status = '<div class="chat-dictation" data-dictation role="status"></div>';
  return `<form class="conversation-composer chat-compose">
    ${start ? '<label class="field"><span>Subject</span><input name="subject" minlength="3" maxlength="120" required></label>' : ''}
    <p class="notice" data-send-feedback role="status" hidden></p>
    <div class="chat-file" data-file hidden></div>
    ${admin ? status : ''}
    <div class="chat-entry">
      <span data-dictation-button></span>
      <label class="chat-tool chat-upload" title="Attach a photo">${icon('addPhoto')}
        <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="Attach a photo">
      </label>
      <textarea name="text" rows="1" aria-label="Message" maxlength="2000" placeholder="Write a message…"></textarea>
      <button type="submit" class="chat-tool chat-send" aria-label="${start ? 'Start conversation' : 'Send message'}">${icon('arrow')}</button>
    </div>
    ${admin ? '' : status}
  </form>`;
}

function bindComposer(form, id, farmer, sent, person) {
  let messageId = newKey();
  let stagedId;
  const button = form.querySelector('[type=submit]');
  const feedback = form.querySelector('[data-send-feedback]');
  const preview = form.querySelector('[data-file]');
  mountDictation(form.querySelector('[data-dictation-button]'), form.querySelector('[data-dictation]'), form.elements.text, {
    message: true, compact: Boolean(person),
    onActiveChange(listening) { button.disabled = listening; },
  });
  let photoUrl;
  function previewFile() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    const photo=form.elements.photo.files[0];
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
  form.elements.photo.addEventListener('change', () => { stagedId = undefined; messageId = newKey(); previewFile(); });
  form.elements.text.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing && matchMedia('(pointer:fine)').matches) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (button.disabled) return;
    const text = form.elements.text.value.trim();
    const photo = form.elements.photo.files[0];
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
    const controls = [...form.elements].filter(control => control !== button);
    controls.forEach(control => { control.disabled = true; });
    busy(button, true, '…');
    notice(feedback);
    try {
      if (photo && !stagedId) {
        const upload = new FormData();
        upload.set('scope_key', messageId);
        if (!farmer) upload.set('conversation_id', id);
        upload.set('file', photo);
        const { media } = await api('/api/media/stage', { method: 'POST', body: upload });
        stagedId = media.id;
      }
      await api(`${base}/${encodeURIComponent(id)}/messages`, { method: 'POST',
        body: { id: messageId, person, text, subject, photo: stagedId ?? null } });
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
  const source = id && item.avatar_updated_at ? '/api/profiles/' + encodeURIComponent(id) + '/avatar'
    : item.page_picture ? base + '/' + encodeURIComponent(item.id) + '/avatar' : null;
  return `<span class="chat-avatar" aria-hidden="true">${escapeHtml(initials)}
    ${source ? `<img alt="" src="${source}" loading="lazy">` : ''}
  </span>`;
}

function listItem(item, farmer, selected, admin) {
  const count = item.unread || 0;
  const stamp = new Date(item.updated_at);
  const sameDay = dayFormat.format(stamp) === dayFormat.format(new Date());
  const time = sameDay ? timeFormat.format(stamp) : stamp.toLocaleString('en-PH', { month:'short', day:'numeric', timeZone:'Asia/Manila' });
  return `<li><a class="chat-row" href="${threadPath(item.id)}" ${selected===item.id || item.thread_ids?.includes(selected) ?'aria-current="page"':''}>
    ${avatar(item,farmer)}
    <span class="chat-snippet" data-user-content>
      <strong>${escapeHtml(participant(item,farmer))}</strong>
      ${admin ? '' : `<span>${escapeHtml(item.subject)}</span>`}
      <small>${escapeHtml(item.preview || item.reference_number || 'New conversation')}</small>
    </span>
    <span class="chat-stamp"><time datetime="${escapeHtml(item.updated_at)}">${time}</time>
      ${count ? `<b aria-label="${count} unread">${count}</b>` : ''}
    </span></a></li>`;
}

async function renderInbox(main, profile, params, messengerEnabled) {
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  const reportId = params.get('case');
  const starting = farmer && !reportId && params.get('new') === '1';
  let selected = params.get('id');
  let page = 1;
  let version = 0;
  let latest = '';
  main.innerHTML = `<div class="chat-space ${admin ? 'admin-chat' : ''} ${selected || starting ? 'has-chat' : ''}">
    <aside class="chat-directory" aria-label="Conversation list">
      ${admin ? '' : `<div class="chat-toolbar"><h1>Conversations</h1>
        ${farmer ? `<a class="chat-tool" href="/conversations?new=1" aria-label="New conversation" title="New conversation">${icon('plus')}</a>` : ''}
      </div>`}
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
  let refreshThread;
  const open = async id => {
    try { refreshThread = await renderThread(stage,profile,id,messengerEnabled, () => load(true)); }
    catch (error) {
      stage.innerHTML = '<div class="chat-empty"><a href="/conversations">Back to conversations</a><div data-error></div></div>';
      retryView(stage.querySelector('[data-error]'),error,()=>open(id));
    }
  };
  directory.querySelector('.ask-assistant').onclick = openBantay;
  main.addEventListener('error',e => { if (e.target.closest('.chat-avatar')) e.target.remove(); },true);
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
      const html = (items.length ? `<ul>${items.map(item=>listItem(item,farmer,selected,admin)).join('')}</ul>`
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
  let stream, timer, pending;
  function sync() {
    if (!inbox.isConnected || document.hidden || !navigator.onLine) return;
    if (directory.offsetWidth && (admin || !directory.contains(document.activeElement))) void load(true);
    void refreshThread?.();
  }
  function connect() {
    if (timer) return;
    if (admin && window.EventSource) {
      stream = new EventSource(base + '/events');
      stream.onmessage = () => {
        clearTimeout(pending);
        pending = setTimeout(sync, 70);
      };
    }
    // Catch up after background suspension, a missed wake-up or another server instance.
    timer = setInterval(sync, 12000);
  }
  function disconnect() {
    clearInterval(timer);
    clearTimeout(pending);
    timer = undefined;
    stream?.close();
  }
  addEventListener('pagehide', disconnect);
  addEventListener('pageshow', event => { if (event.persisted) { connect(); sync(); } });
  addEventListener('online', sync);
  document.addEventListener('visibilitychange', sync);
  connect();
  if (starting) {
    stage.innerHTML=`<div class="chat-start"><a href="/conversations">← Back to conversations</a><h2>New conversation</h2>${composer(true)}</div>`;
    const id=newKey();
    bindComposer(stage.querySelector('form'),id,farmer,()=>location.assign(threadPath(id)));
  } else if (selected) void open(selected);
  await load();
}

const receipts = {
  sent: 'Accepted by Meta', delivered: 'Delivered on Messenger', read: 'Read on Messenger',
  restricted: 'Messenger restricted', failed: 'Messenger send failed', uncertain: 'Delivery unknown',
  pending: 'Queued', sending: 'Sending',
};
const dayFormat = new Intl.DateTimeFormat('en-PH', {
  weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
});
const timeFormat = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

function messageContent(message, endpoint) {
  const source = message.conversation_id ? base + '/' + encodeURIComponent(message.conversation_id) : endpoint;
  const attachment = `${source}/photos/${encodeURIComponent(message.id)}`;
  const label = messageLabels[message.kind];
  const receipt = receipts[message.messenger_state];
  return `<div data-message="${escapeHtml(message.id)}" title="${timeFormat.format(new Date(message.sent_at))}">
    ${label ? `<strong class="conversation-message-type">${label}</strong>` : ''}
    ${message.body ? `<p data-user-content>${escapeHtml(message.body)}</p>` : ''}
    ${message.photo_name ? `<a class="conversation-photo" href="${attachment}" target="_blank" rel="noopener">
      <img src="${attachment}" alt="Photo shared in the conversation" loading="lazy"><span data-user-content>${escapeHtml(message.photo_name)}</span></a>` : ''}
    ${receipt ? `<small class="chat-receipt">${receipt}</small>` : ''}
  </div>`;
}

function threadMarkup(items, profile, endpoint) {
  if (profile.role === 'administrator') {
    let lastDay;
    return items.map(message => {
      const date = new Date(message.sent_at);
      const day = dayFormat.format(date);
      const divider = day === lastDay ? '' : `<li class="chat-day">${day}</li>`;
      lastDay = day;
      const outgoing = message.outgoing ?? message.sender_id === profile.id;
      return `${divider}<li class="conversation-message ${outgoing ? 'conversation-message-own' : ''}">
        ${messageContent(message, endpoint)}
        <time datetime="${escapeHtml(message.sent_at)}">${timeFormat.format(date)}</time>
      </li>`;
    }).join('');
  }
  const groups = groupMessages(items, timestamp => dayFormat.format(new Date(timestamp)));
  return groups.map(({ day, entries }, index) => {
    const sender = entries[0];
    const sent = entries.at(-1).sent_at;
    return `${day === groups[index - 1]?.day ? '' : `<li class="chat-day">${day}</li>`}
      <li class="conversation-message ${sender.sender_id === profile.id ? 'conversation-message-own' : ''}">
        <div class="conversation-message-meta">
          <strong ${sender.sender_name ? 'data-user-content' : ''}>${escapeHtml(sender.sender_name || roleLabels[sender.sender_role] || 'CropWatch participant')}</strong>
          <span>${escapeHtml(roleLabels[sender.sender_role] || '')}</span>
          <time datetime="${escapeHtml(sent)}">${timeFormat.format(new Date(sent))}</time>
        </div>
        ${entries.map(message => messageContent(message, endpoint)).join('')}
      </li>`;
  }).join('');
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
  </section>`;
}

async function renderThread(main, profile, id, messengerEnabled, updateInbox) {
  const endpoint = `${base}/${encodeURIComponent(id)}`;
  async function markRead() {
    if (document.hidden) return;
    try {
      await Promise.all((current.thread_ids || [id]).map(conversationId =>
        api('/api/notifications/read', { method: 'POST', body: { conversationId }, redirectOnAuth: false })));
      dispatchEvent(new Event('cropwatch:notifications-read'));
      if (admin) void updateInbox();
    } catch { /* Retry unread counts on the next update. */ }
  }
  main.innerHTML = loading('Opening conversation…');
  const { conversation, messages, more, tools } = await api(endpoint + '?tools=1');
  let current = conversation;
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  const subtitle = admin ? ({ farmer: 'Farmer', technician: 'Technician', administrator: 'MAO administrator' }[conversation.participant_role] || 'Messenger')
    : conversation.subject;
  main.innerHTML = `<div class="chat-thread">
    <div class="chat-head">
      <a class="chat-tool chat-back" aria-label="Back to conversations" href="/conversations">${icon('arrow')}</a>
      ${avatar(conversation,farmer)}
      <div><h2 data-user-content>${escapeHtml(participant(conversation,farmer))}</h2><small ${admin ? '' : 'data-user-content'}>${escapeHtml(subtitle)}</small></div>
      ${admin ? '<button class="chat-tool" type="button" aria-label="Assign technician" title="Assign technician" data-assign hidden>' + icon('reports') + '</button>' : ''}
      <button class="chat-tool" type="button" aria-label="Ask Bantay" data-bantay><img src="/assets/bantay-head.webp" alt="" width="32" height="32"></button>
      ${admin ? '' : `<button class="chat-tool" type="button" aria-label="Conversation details" title="Conversation details" aria-controls="case-info" aria-haspopup="dialog" data-info>${icon('reports')}</button>`}
    </div>
    <p class="notice" data-thread-feedback role="status" hidden></p>
    <div class="chat-scroll">
      <button class="button quiet" data-older type="button" ${more ? '' : 'hidden'}>Load earlier messages</button>
      <ol class="conversation-thread" aria-label="Conversation messages" aria-live="polite" data-messages></ol>
    </div>
    <nav class="chat-actions" data-quick-actions aria-label="Suggested actions" hidden></nav>
    ${composer(false, admin)}
  </div>
  ${admin ? '' : `<dialog class="app-dialog chat-info" id="case-info" aria-label="Conversation details">
    <div class="chat-toolbar"><strong>Details</strong><button type="button" class="chat-tool" aria-label="Close details" data-hide>${icon('close')}</button></div>
    <div class="chat-person">${avatar(conversation,farmer)}<strong data-user-content>${escapeHtml(participant(conversation,farmer))}</strong>
      <small>${farmer ? 'Agriculture office' : 'Farmer'}</small></div>
    <div data-context></div>
    <div data-photos></div>
    ${messengerEnabled ? `<a class="button outline" href="/messenger/link?conversation=${encodeURIComponent(id)}">Connect Messenger</a>` : ''}
    <button class="button quiet" type="button" data-refresh>Refresh</button>
  </dialog>`}`;
  const info = main.querySelector('[data-info]');
  const dialog = main.querySelector('#case-info');
  const scroller = main.querySelector('.chat-scroll');
  main.querySelector('[data-bantay]').onclick = openBantay;
  if (!admin) {
    info.onclick = () => dialog.showModal();
    main.querySelector('[data-hide]').onclick = () => dialog.close();
  }

  const list = main.querySelector('[data-messages]');
  // Images and dictation feedback can resize the thread after its initial scroll.
  let atEnd = true;
  scroller.addEventListener('scroll', () => {
    atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 24;
  });
  const resize = new ResizeObserver(() => {
    if (atEnd) scroller.scrollTop = scroller.scrollHeight;
  });
  resize.observe(scroller);
  resize.observe(list);
  const earlier = main.querySelector('[data-older]');
  const refresh = main.querySelector('[data-refresh]');
  const feedback = main.querySelector('[data-thread-feedback]');
  const context = main.querySelector('[data-context]');
  const actionsBar = main.querySelector('[data-quick-actions]');
  const assignment = admin ? mountAssignment(main,endpoint,message => {
    notice(feedback,message);
    void readMessages(false,true);
  }) : null;
  const assignButton = main.querySelector('[data-assign]');
  if (assignButton) assignButton.onclick = () => assignment();
  let previousTools = '';
  function drawTools(data) {
    const serialized = JSON.stringify(data || {});
    if (serialized === previousTools) return;
    previousTools = serialized;
    if (assignButton) assignButton.hidden = !data?.canAssign;
    actionsBar.replaceChildren(...(data?.actions || []).map(action => {
      const control = document.createElement(action.href ? 'a' : 'button');
      control.textContent = action.label;
      if (action.href) control.href = action.href;
      else {
        control.type = 'button';
        control.onclick = () => assignment?.(data.reference || '');
      }
      return control;
    }));
    actionsBar.hidden = !actionsBar.childElementCount;
  }

  let oldest = messages[0];
  let newest = messages.reduce((max,m)=>Math.max(max,Number(m.ordinal)),0);
  let loadingMessages = false;
  let loaded = messages;
  function draw(items) {
    if (admin) return threadMarkup(items, profile, endpoint);
    const photos=items.filter(item=>item.photo_name);
    main.querySelector('[data-photos]').innerHTML=photos.length ?
      '<h3>Shared photos</h3><div class="chat-gallery">'+photos.map(item=>{
        const src=endpoint+'/photos/'+encodeURIComponent(item.id);
        return `<a href="${src}" target="_blank" rel="noopener"><img loading="lazy" src="${src}" alt="${escapeHtml(item.photo_name)}"></a>`;
      }).join('')+'</div>' : '';
    return threadMarkup(items, profile, endpoint);
  }

  function drawContext() {
    if (context) context.innerHTML = contextMarkup(current, profile);
  }
  list.innerHTML = draw(messages);
  drawTools(tools);
  scroller.scrollTop=scroller.scrollHeight;
  drawContext();
  void markRead();

  let pending = false;
  let unreadBelow = false;
  scroller.addEventListener('scroll', () => {
    if (unreadBelow && atEnd) { unreadBelow = false; void markRead(); }
  });
  async function readMessages(older = false, quiet = false) {
    if (loadingMessages) { pending = true; return; }
    loadingMessages = earlier.disabled = true;
    if (refresh) refresh.disabled = true;
    if (!quiet) notice(feedback);
    try {
      const data = await api(endpoint + (older ? '?before=' + encodeURIComponent(oldest.id) + '&ordinal=' + oldest.ordinal : '?tools=1'));
      if (admin && (data.conversation.person !== current.person || data.conversation.farmer_id !== current.farmer_id)) {
        location.replace(inboxPath);
        return;
      }
      const changed = ['incident_id', 'status', 'draft_key', 'technician_id', 'technician_name']
        .some(key => current[key] !== data.conversation[key]);
      current = data.conversation;
      if (!older) drawTools(data.tools);
      if (changed) drawContext();
      const wasNearEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
      const previousHeight = scroller.scrollHeight;
      const fresh = data.messages.filter(message=>Number(message.ordinal)>newest);
      const gap = !older && data.more && fresh.length===data.messages.length;
      const byId = new Map((gap ? [] : loaded).map(message=>[message.ordinal,message]));
      for (const message of data.messages) byId.set(message.ordinal,message);
      const merged = Array.from(byId.values()).sort((a,b) =>
        (admin && Date.parse(a.sent_at) - Date.parse(b.sent_at)) || a.ordinal - b.ordinal);
      if (JSON.stringify(loaded)!==JSON.stringify(merged)) {
        loaded=merged;
        list.innerHTML=draw(loaded);
        if (older) {
          atEnd = false;
          scroller.scrollTop += scroller.scrollHeight - previousHeight;
        }
        else if (wasNearEnd || !quiet) scroller.scrollTop=scroller.scrollHeight;
      }
      if (older || gap || !data.more) earlier.hidden=!data.more;
      oldest=loaded[0];
      newest=loaded.reduce((max,m)=>Math.max(max,Number(m.ordinal)),0);
      if (!older && (fresh.length || !quiet)) {
        unreadBelow = quiet && !wasNearEnd;
        if (!unreadBelow) void markRead();
      }
    } catch (error) {
      if ([403,404].includes(error.status)) { location.replace(inboxPath); return; }
      if (!quiet) notice(feedback, error.message, 'error');
    } finally {
      loadingMessages = earlier.disabled = false;
      if (refresh) refresh.disabled = false;
      if (pending) { pending = false; void readMessages(false, true); }
    }
  }

  refresh?.addEventListener('click', () => readMessages());
  earlier.addEventListener('click', () => readMessages(true));
  bindComposer(main.querySelector('.conversation-composer'), id, farmer, async () => {
    await readMessages();
    if (admin) void updateInbox();
  }, admin ? conversation.person : undefined);
  context?.addEventListener('click', async event => {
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

  return () => readMessages(false, true);
}

export async function renderConversations(main, profile, messengerEnabled = false) {
  document.title = 'Conversations | CropWatch';
  const params = new URLSearchParams(location.search);
  document.body.classList.add('chat-page');
  return renderInbox(main,profile,params,messengerEnabled);
}
