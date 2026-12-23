import { tr } from './i18n.js';
import { itemActions } from './folders.js';
import { mountAssignment } from './conversation-assignment.js';
import { showBantay } from './site.js';
import { mountDictation } from './dictation.js';
import { newKey } from './ids.js';
import { api, busy, escapeHtml, icon, loading, notice, retryView } from './ui.js';

const base = '/api/conversations';
const inboxPath = '/conversations';
const reportPath = id => '/incidents/' + encodeURIComponent(id);
const threadPath = id => inboxPath + '?id=' + encodeURIComponent(id);
const messageLabels = { question: 'Request for more information', update: 'Farmer update' };

function composer(start = false) {
  const status = '<div class="chat-dictation" data-dictation role="status"></div>';
  return `<form class="conversation-composer chat-compose">
    ${start ? '<label class="field"><span>Subject</span><input name="subject" minlength="3" maxlength="120" required></label>' : ''}
    <p class="notice" data-send-feedback role="status" hidden></p>
    <div class="chat-quote" data-reply-preview hidden></div>
    <div class="chat-file" data-file hidden></div>
    ${status}
    <div class="chat-entry">
      <span data-dictation-button></span>
      <label class="chat-tool chat-upload" title="Attach a photo">${icon('addPhoto')}
        <input type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="Attach a photo">
      </label>
      <textarea name="text" rows="1" aria-label="Message" maxlength="2000" placeholder="Write a message…"></textarea>
      <button type="submit" class="chat-tool chat-send" aria-label="${start ? 'Start conversation' : 'Send message'}">${icon('arrow')}</button>
    </div>
  </form>`;
}

function bindComposer(form, id, farmer, sent, person) {
  let messageId = newKey();
  let stagedId;
  const button = form.querySelector('[type=submit]');
  const feedback = form.querySelector('[data-send-feedback]');
  const preview = form.querySelector('[data-file]');
  mountDictation(form.querySelector('[data-dictation-button]'), form.querySelector('[data-dictation]'), form.elements.text, {
    message: true, compact: true,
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
        body: { id: messageId, person, text, subject,
          reply:form.dataset.parent ? {id:form.dataset.parent,thread:form.dataset.source} : undefined, photo: stagedId ?? null } });
      form.reset();
      form.dispatchEvent(new Event("clearreply"));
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
  if (item.participant_role === 'office') return 'Agriculture office';
  return farmer ? item.technician_name || 'Agriculture office' : item.farmer_name;
}

function avatar(item, farmer) {
  const id = farmer ? item.technician_id : item.farmer_id;
  const initials = participant(item, farmer).split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const source = item.participant_role === 'office' ? '/assets/brand.svg'
    : id && item.avatar_updated_at ? '/api/profiles/' + encodeURIComponent(id) + '/avatar'
    : item.page_picture ? base + '/' + encodeURIComponent(item.id) + '/avatar' : null;
  return `<span class="chat-avatar" aria-hidden="true">${escapeHtml(initials)}
    ${source ? `<img alt="" src="${source}" loading="lazy">` : ''}
  </span>`;
}

function listItem(item, farmer, selected) {
  const count = item.unread || 0;
  const stamp = new Date(item.updated_at);
  const sameDay = dayFormat.format(stamp) === dayFormat.format(new Date());
  const time = sameDay ? timeFormat.format(stamp) : stamp.toLocaleString('en-PH', { month:'short', day:'numeric', timeZone:'Asia/Manila' });
  return `<li class="thread-row"><a class="chat-row" href="${threadPath(item.id)}" ${selected===item.id || item.thread_ids?.includes(selected) ?'aria-current="page"':''}>
    ${avatar(item,farmer)}
    <span class="chat-snippet" data-user-content>
      <strong>${escapeHtml(participant(item,farmer))}</strong>
      <small>${item.reference_number ? escapeHtml(item.reference_number)+' · ' : ''}${escapeHtml(item.preview || 'New conversation')}</small>
    </span>
    <span class="chat-stamp"><time datetime="${escapeHtml(item.updated_at)}">${time}</time>
      ${count ? `<b aria-label="${count} unread">${count}</b>` : ''}
    </span></a>${itemActions('conversation',item.id,item.id,'active',item.pinned_at)}</li>`;
}

async function renderInbox(main, profile, params) {
  const farmer = profile.role === 'farmer';
  const reportId = params.get('case');
  const assistant = params.get('assistant') === 'bantay';
  const starting = !assistant && farmer && !reportId && params.get('new') === '1';
  let selected = assistant ? null : params.get('id');
  let page = 1;
  let version = 0;
  let latest = '';
  main.innerHTML = `<div class="chat-space ${selected || starting || assistant ? 'has-chat' : ''}">
    <aside class="chat-directory" aria-label="Conversation list">
      ${reportId ? `<div class="chat-toolbar"><a href="${reportPath(reportId)}">Back to report</a><a href="/conversations">All conversations</a></div>` : ''}
      <div class="chat-search-row"><label class="chat-search">${icon('search')}<input type="search" maxlength="80" placeholder="Search" aria-label="Search conversations"></label>
        ${farmer ? `<a class="chat-tool" href="/conversations?new=1" aria-label="New conversation" title="New conversation">${icon('plus')}</a>` : ''}
      </div>
      <div class="chat-filters" role="group" aria-label="Filter conversations">
        <button data-filter="all" aria-pressed="true">All</button><button data-filter="unread" aria-pressed="false">Unread</button>
        <button data-filter="reports" aria-pressed="false">Reports</button>
      </div>
      <a class="chat-row ask-assistant" href="/conversations?assistant=bantay" ${assistant ? 'aria-current="page"' : ''}>
        <img alt="" src="/assets/bantay-head.webp" width="36" height="36">
        <span><strong translate="no">Bantay</strong><small>AI assistant · Private chat</small></span>
      </a>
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
  main.addEventListener('folderchange', ({ detail }) => {
    if (detail.to!=='pin' && detail.kind === 'conversation' && selected === detail.id) {
      location.replace('/conversations');
      return;
    }
    void refreshThread?.(detail);
    void load(true);
  });
  const open = async id => {
    try { refreshThread = await renderThread(stage,profile,id, () => load(true)); }
    catch (error) {
      stage.innerHTML = '<div class="chat-empty"><a href="/conversations">Back to conversations</a><div data-error></div></div>';
      retryView(stage.querySelector('[data-error]'),error,()=>open(id));
    }
  };
  main.addEventListener('error',e => { if (e.target.closest('.chat-avatar')) e.target.remove(); },true);
  async function load(quiet = false) {
    const current = ++version;
    const query = new URLSearchParams({ page:String(page), q:input.value, filter:filter() });
    if (reportId) query.set('incident',reportId);
    try {
      const {items,more} = await api(base+'?'+query);
      if (current!==version || !inbox.isConnected) return;
      if (!assistant && !selected && !starting && !reportId && !input.value && filter()==='all' && items.length && matchMedia('(min-width: 861px)').matches) {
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
  let stream, timer, pending;
  function sync() {
    if (!inbox.isConnected || document.hidden || !navigator.onLine) return;
    if (directory.offsetWidth) void load(true);
    void refreshThread?.();
  }
  function connect() {
    if (timer) return;
    if (window.EventSource) {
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
  if (assistant) {
    document.title = 'Bantay | CropWatch';
    await showBantay(profile,stage);
  } else if (starting) {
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
    ${message.quote ? `<blockquote data-user-content>${escapeHtml(message.quote)}</blockquote>` : ''}
    ${message.sender_role === 'bantay' ? '<strong class="chat-bantay-label">Bantay</strong>' : ''}
    ${label ? `<strong class="conversation-message-type">${label}</strong>` : ''}
    ${message.body ? `<p data-user-content>${escapeHtml(message.body)}</p>` : ''}
    ${message.photo_name ? `<a class="conversation-photo" href="${attachment}" target="_blank" rel="noopener">
      <img src="${attachment}" alt="Photo shared in the conversation" loading="lazy"><span data-user-content>${escapeHtml(message.photo_name)}</span></a>` : ''}
    ${message.assistant_path && /^\/(?:open\?task=[a-z]+|knowledge\/[a-z0-9-]+|incidents\/[a-f0-9-]+(?:#case-actions)?)$/i.test(message.assistant_path)
      ? `<a class="chat-resource" href="${escapeHtml(message.assistant_path)}">Open CropWatch</a>` : ''}
    ${receipt ? `<small class="chat-receipt">${receipt}</small>` : ''}
  </div>`;
}

function threadMarkup(items, profile, endpoint) {
  let lastDay;
  return items.map(message => {
    const date = new Date(message.sent_at);
    const day = dayFormat.format(date);
    const divider = day === lastDay ? '' : `<li class="chat-day">${day}</li>`;
    lastDay = day;
    const outgoing = message.outgoing ?? message.sender_id === profile.id;
    const source=message.conversation_id || endpoint.split('/').pop();
    const reactions=message.reactions || [];
    const label=key=>escapeHtml(tr(key));
    return `${divider}<li class="bubble-line ${outgoing?'outgoing':''}" data-ordinal="${Number(message.ordinal)}">
      <div class="conversation-message ${outgoing ? 'conversation-message-own' : ''}">
        ${messageContent(message,endpoint)}
        <time datetime="${escapeHtml(message.sent_at)}">${timeFormat.format(date)}</time>
      </div>
      <div class="bubble-tools">
        <button type="button" data-react class="item-actions" aria-expanded="false" aria-label="${label('React to message')}" title="${label('React to message')}">${icon('reactFace')}</button>
        <button type="button" data-reply class="item-actions" aria-label="${label('Reply to message')}" title="${label('Reply to message')}">${icon('replyArrow')}</button>
        ${itemActions('message',message.id,source,'active',message.pinned_at)}
      </div>
      ${reactions.length?`<div class="bubble-badges">${reactions.map(r=>`<button data-emoji="${escapeHtml(r.emoji)}" aria-pressed="${!!r.mine}" type="button">${escapeHtml(r.emoji)} ${Number(r.count)}</button>`).join('')}</div>`:''}
      <div class="reaction-picker" hidden>${['👍','❤️','😂','😮','😢','🙏'].map(emoji=>`<button type="button" aria-pressed="${reactions.some(r=>r.emoji===emoji&&r.mine)}" data-emoji="${emoji}">${emoji}</button>`).join('')}</div>
    </li>`;
  }).join('');
}

function roleSubtitle(item, farmer) {
  const role = item.participant_role || (farmer ? (item.technician_name ? 'technician' : 'office') : 'farmer');
  return {farmer:'Farmer',technician:'Technician',administrator:'MAO administrator',office:'CropWatch'}[role] || 'Messenger';
}

async function renderThread(main, profile, id, updateInbox) {
  const endpoint = `${base}/${encodeURIComponent(id)}`;
  async function markRead() {
    if (document.hidden) return;
    try {
      await Promise.all((current.thread_ids || [id]).map(conversationId =>
        api('/api/notifications/read', { method: 'POST', body: { conversationId }, redirectOnAuth: false })));
      dispatchEvent(new Event('cropwatch:notifications-read'));
      void updateInbox();
    } catch { /* Retry unread counts on the next update. */ }
  }
  main.innerHTML = loading('Opening conversation…');
  const { conversation, messages, more, tools, pins } = await api(endpoint + '?tools=1&chat=1');
  let current = conversation;
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  main.innerHTML = `<div class="chat-thread">
    <div class="chat-head">
      <a class="chat-tool chat-back" aria-label="Back to conversations" href="/conversations">${icon('arrow')}</a>
      ${avatar(conversation,farmer)}
      <div><h2 data-user-content>${escapeHtml(participant(conversation,farmer))}</h2><small>${roleSubtitle(conversation,farmer)}</small></div>
    </div>
    <details class="chat-pins" hidden><summary></summary><div></div></details>
    <div class="chat-scroll">
      <button class="button quiet" data-older type="button" ${more ? '' : 'hidden'}>Load earlier messages</button>
      <ol class="conversation-thread" aria-label="Conversation messages" aria-live="polite" data-messages></ol>
    </div>
    <p class="notice" data-thread-feedback role="status" hidden></p>
    <nav class="chat-actions" data-quick-actions aria-label="Suggested actions" hidden></nav>
    ${composer()}
  </div>`;
  const scroller = main.querySelector('.chat-scroll');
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
  const feedback = main.querySelector('[data-thread-feedback]');
  const actionsBar = main.querySelector('[data-quick-actions]');
  let confirmationTimer;
  const assignment = admin ? mountAssignment(main,endpoint,message => {
    notice(feedback,message);
    clearTimeout(confirmationTimer);
    confirmationTimer = setTimeout(() => {
      if (feedback.textContent === message) notice(feedback);
    },4500);
    void readMessages(false,true);
  }) : null;
  let previousTools = '';
  function drawTools(data) {
    const actions = [...(data?.actions || [])];
    if ((profile.role !== 'technician' || data?.assigned) && current.incident_id && !actions.some(action => action.href?.startsWith(reportPath(current.incident_id)))) {
      actions.unshift({label:current.reference_number || 'View report',href:reportPath(current.incident_id)});
    }
    if (farmer && current.draft_key) {
      actions.unshift({label:'Review report draft',href:'/farmer/report?draft='+encodeURIComponent(current.draft_key)});
    }
    if (current.office) {
      actions.push({label:'Ask Bantay', command:'Bantay, '}, {label:'Talk to staff', command:'office'});
    }
    const serialized = JSON.stringify([data,actions]);
    if (serialized === previousTools) return;
    previousTools = serialized;
    actionsBar.replaceChildren(...actions.map(action => {
      const control = document.createElement(action.href ? 'a' : 'button');
      control.textContent = action.label;
      if (action.href) control.href = action.href;
      else {
        control.type = 'button';
        control.onclick = action.command ? () => {
          const field = main.querySelector('textarea[name=text]');
          if (field.disabled) return;
          // Keep the draft intact. The user still chooses when to send.
          if (!field.value.trim()) field.value = action.command;
          else if (action.command === 'Bantay, ' && !/^bantay\b/i.test(field.value)) field.value = action.command + field.value;
          else if (action.command === 'office') {
            notice(feedback, 'Send or clear your draft before switching to staff.');
          }
          field.focus();
        } : () => assignment?.(data.reference || '');
      }
      return control;
    }));
    actionsBar.hidden = !actionsBar.childElementCount;
  }

  let oldest = messages[0];
  let newest = messages.reduce((max,m)=>Math.max(max,Number(m.ordinal)),0);
  let loadingMessages = false;
  let loaded = messages;
  const draw = items => threadMarkup(items,profile,endpoint);
  const form=main.querySelector('.conversation-composer');
  const preview=form.querySelector('[data-reply-preview]');
  function setReply(parent) {
    if (form.querySelector('[type=submit]').disabled && parent) return;
    preview.hidden=!parent;
    if (!parent) {
      delete form.dataset.parent;
      delete form.dataset.source;
      preview.replaceChildren();
      return;
    }
    form.dataset.parent=parent.id;
    form.dataset.source=parent.thread;
    preview.innerHTML=`<div><strong>${tr('Replying to')}</strong><span data-user-content>${escapeHtml(parent.title)}</span></div>
      <button type="button" class="item-actions" aria-label="${tr('Cancel reply')}">×</button>`;
    preview.querySelector('button').onclick=()=>{setReply();form.elements.text.focus();};
    form.elements.text.focus();
  }
  form.addEventListener('clearreply',()=>setReply());
  const shelf=main.querySelector('.chat-pins');
  let pinned;
  function showPins(items=[]) {
    if (JSON.stringify(items)===JSON.stringify(pinned)) return;
    pinned=items;
    shelf.hidden=!items.length;
    shelf.querySelector('summary').innerHTML=icon('pushpin')+' '+tr('Pinned messages')+' · '+items.length;
    shelf.querySelector('div').innerHTML=items.map((p,i)=>`<div class="pin-row">
      <button type="button" data-pin-reply="${i}" title="${tr('Reply to message')}">${icon('replyArrow')} <span data-user-content>${escapeHtml(p.title)}</span></button>
      ${itemActions('message',p.id,p.thread,'active',true)}</div>`).join('');
  }
  shelf.addEventListener('click',event=>{
    const b=event.target.closest('[data-pin-reply]');
    if (b) {shelf.open=false;setReply(pinned[Number(b.dataset.pinReply)]);}
  });
  showPins(pins);
  function closePickers() {
    for (const el of list.querySelectorAll('.reaction-picker:not([hidden])')) el.hidden=true;
    for (const el of list.querySelectorAll('[data-react]')) el.setAttribute('aria-expanded','false');
  }
  list.addEventListener('keydown',event=>{
    if (event.key==='Escape') {
      const active=list.querySelector('[data-react][aria-expanded=true]');
      closePickers();active?.focus();
    }
  });
  list.addEventListener('click',async event=>{
    const row=event.target.closest('[data-ordinal]');
    const m=loaded.find(entry=>Number(entry.ordinal)===Number(row?.dataset.ordinal));
    const picker=row?.querySelector('.reaction-picker');
    const opened=picker && !picker.hidden;
    closePickers();
    if (!m) return;
    const source=m.conversation_id||id;
    const react=event.target.closest('[data-react]');
    if (react && !opened) {
      react.setAttribute('aria-expanded','true');
      picker.hidden=false;
      picker.scrollIntoView({block:'nearest'});
      picker.querySelector('button')?.focus({preventScroll:true});
    }
    if (event.target.closest('[data-reply]')) {
      setReply({id:m.id,thread:source,title:m.body?.slice(0,96)||m.photo_name||tr('Photo')});
    }
    const emoji=event.target.closest('[data-emoji]')?.dataset.emoji;
    if (!emoji || row.hasAttribute('aria-busy')) return;
    row.setAttribute('aria-busy','true');
    try {
      const remove=m.reactions?.some(r=>r.emoji===emoji&&r.mine);
      const result=await api(base+'/'+encodeURIComponent(source)+'/reactions',
        {method:'POST',body:{id:m.id,emoji:remove?null:emoji}});
      const target=loaded.find(entry=>entry.ordinal===m.ordinal);
      if (target) {
        target.reactions=result.reactions;
        list.innerHTML=draw(loaded);
        list.querySelector('[data-ordinal="'+Number(m.ordinal)+'"] [data-react]')?.focus({preventScroll:true});
      }
    } catch(error) {notice(feedback,error.message,'error');}
    finally {row.removeAttribute('aria-busy');}
  });
  list.innerHTML = draw(messages);
  drawTools(tools);
  scroller.scrollTop=scroller.scrollHeight;
  void markRead();

  let pending = false;
  let unreadBelow = false;
  scroller.addEventListener('scroll', () => {
    if (unreadBelow && atEnd) { unreadBelow = false; void markRead(); }
  });
  async function readMessages(older = false, quiet = false) {
    if (loadingMessages) { pending = true; return; }
    loadingMessages = earlier.disabled = true;
    if (!quiet) notice(feedback);
    try {
      const data = await api(endpoint + (older ? '?before=' + encodeURIComponent(oldest.id) + '&ordinal=' + oldest.ordinal : '?tools=1') + '&chat=1');
      if (data.conversation.person !== current.person || data.conversation.farmer_id !== current.farmer_id
          || (!admin && data.conversation.technician_id !== current.technician_id)) {
        location.replace(inboxPath);
        return;
      }
      const membershipChanged = (current.thread_ids || []).some(threadId => !data.conversation.thread_ids?.includes(threadId));
      if (membershipChanged) { location.replace(inboxPath); return; }
      const accessChanged = data.conversation.access_version !== current.access_version;
      if (accessChanged && older) { pending = true; return; }
      if (accessChanged) setReply();
      showPins(data.pins);
      current = data.conversation;
      if (!older) drawTools(data.tools);
      const wasNearEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 90;
      const previousHeight = scroller.scrollHeight;
      const fresh = data.messages.filter(message=>Number(message.ordinal)>newest);
      const gap = accessChanged || (!older && (!data.more || fresh.length===data.messages.length));
      const byId = new Map((gap ? [] : loaded).map(message=>[message.ordinal,message]));
      for (const message of data.messages) byId.set(message.ordinal,message);
      const merged = Array.from(byId.values()).sort((a,b) =>
        Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.ordinal - b.ordinal);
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
      if (pending) { pending = false; void readMessages(false, true); }
    }
  }

  earlier.addEventListener('click', () => readMessages(true));
  bindComposer(main.querySelector('.conversation-composer'), id, farmer, async () => {
    await readMessages();
    void updateInbox();
  }, admin ? conversation.person : undefined);
  return detail => {
    if (detail?.kind==='message' && detail.to==='pin') {
      const target=loaded.find(m=>m.id===detail.id && (m.conversation_id||id)===detail.thread);
      if (target) { target.pinned_at=target.pinned_at?null:new Date().toISOString();list.innerHTML=draw(loaded); }
    }
    if (detail?.kind === 'message' && detail.to!=='pin') {
      if(form.dataset.parent===detail.id && form.dataset.source===detail.thread) setReply();
      loaded = loaded.filter(m => m.id !== detail.id || (m.conversation_id || id) !== detail.thread);
      oldest = loaded[0];
      list.innerHTML = draw(loaded);
    }
    return readMessages(false, true);
  };
}

export async function renderConversations(main, profile) {
  document.title = 'Conversations | CropWatch';
  const params = new URLSearchParams(location.search);
  document.body.classList.add('chat-page');
  return renderInbox(main,profile,params);
}
