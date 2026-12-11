import { newKey } from './ids.js';
import { api, busy, confirmAction, dateMarkup, escapeHtml, icon, loading, notice, retryView, roleLabels, statusBadge } from './ui.js';

const base = '/api/conversations';
const inboxPath = '/conversations';
const reportPath = id => '/incidents/' + encodeURIComponent(id);
const threadPath = id => inboxPath + '?id=' + encodeURIComponent(id);
const messengerDelivery = {
  pending: 'Messenger delivery pending', done: 'Sent to Messenger', delivered: 'Delivered in Messenger',
  read: 'Read in Messenger', restricted: 'Available in CropWatch', failed: 'Messenger delivery failed',
  uncertain: 'Messenger delivery unconfirmed',
};
const messageLabels = { question: 'Request for more information', update: 'Farmer update' };

function composer(start, farmer) {
  return `<form class="conversation-composer">
    ${start ? '<label class="field"><span>Subject</span><input name="subject" minlength="3" maxlength="120" required></label>' : ''}
    ${farmer ? '' : `<label class="field"><span>Reply type</span><select name="kind">
      <option value="message">Reply</option><option value="question">Ask for more information</option>
      <option value="update">Send a farmer update</option></select></label>`}
    <label class="field"><span>${start ? 'Question or details' : 'Message'}</span>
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
  form.elements.photo?.addEventListener('change', () => { stagedId = undefined; messageId = newKey(); });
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
    busy(button, true, photo && !stagedId ? 'Uploading photo…' : 'Sending…');
    notice(feedback);
    try {
      if (photo && !stagedId) {
        const upload = new FormData();
        upload.set('scope_key', messageId);
        upload.set('file', photo);
        const { media } = await api('/api/media/stage', { method: 'POST', body: upload });
        stagedId = media.id;
        button.textContent = 'Sending…';
      }
      await api(`${base}/${encodeURIComponent(id)}/messages`, { method: 'POST',
        body: { id: messageId, kind, text, subject, photo: stagedId ?? null } });
      form.reset();
      stagedId = undefined;
      messageId = newKey();
      notice(feedback, 'Message sent.');
      await sent();
    } catch (error) {
      notice(feedback, error.message, 'error');
    } finally {
      controls.forEach(control => { control.disabled = false; });
      busy(button, false);
    }
  });
}

function listItem(item, farmer) {
  return `<li><a href="${threadPath(item.id)}">
    <div class="conversation-row-heading"><strong data-user-content>${escapeHtml(item.subject)}</strong>${dateMarkup(item.updated_at, true)}</div>
    ${farmer ? '' : `<span data-user-content>${escapeHtml(item.farmer_name)}</span>`}
    <span class="conversation-row-context">${item.reference_number ? `<span data-user-content>${escapeHtml(item.reference_number)}</span>`
      : item.draft_key ? '<span>Draft awaiting farmer review</span>' : '<span>No linked report</span>'}
      ${!farmer && item.technician_name ? `<span data-user-content>${escapeHtml(item.technician_name)}</span>` : ''}
    </span></a></li>`;
}

async function renderInbox(main, profile, params) {
  const farmer = profile.role === 'farmer';
  const reportId = params.get('case');
  const starting = farmer && !reportId && params.get('new') === '1';
  let page = 1;
  main.innerHTML = `<section class="panel padded conversation-panel">
    ${reportId ? `<p><a class="text-link" href="${reportPath(reportId)}">Back to report</a></p>` : ''}
    <div class="conversation-header"><div>
      <h1>${starting ? 'New conversation' : reportId ? 'Report conversations' : 'Conversations'}</h1>
      ${starting ? '<p>Send a question or photo to the agriculture office.</p>' : ''}
    </div>
    ${starting ? '<a class="button outline" href="/conversations">Back to conversations</a>'
      : farmer && !reportId ? '<a class="button primary" href="/conversations?new=1">New conversation</a>' : ''}
    </div>
    ${starting ? composer(true, farmer) : '<div data-inbox></div>'}
    ${reportId ? '<p><a class="text-link" href="/conversations">All conversations</a></p>' : ''}
  </section>`;
  if (starting) {
    const id = newKey();
    bindComposer(main.querySelector('form'), id, () => location.assign(threadPath(id)));
    return;
  }
  const inbox = main.querySelector('[data-inbox]');
  async function load() {
    inbox.innerHTML = loading('Loading conversations…', 'list');
    try {
      const query = new URLSearchParams({ page: String(page) });
      if (reportId) query.set('incident', reportId);
      const { items, more } = await api(base + '?' + query);
      inbox.innerHTML = items.length
        ? `<ul class="conversation-list">${items.map(item => listItem(item, farmer)).join('')}</ul>`
        : '<p class="muted">There are no conversations here yet.</p>';
      if (page > 1 || more) {
        inbox.insertAdjacentHTML('beforeend', `<div class="button-row conversation-pages">
          ${page > 1 ? '<button type="button" class="button outline" data-page="-1">Previous</button>' : ''}
          ${more ? '<button type="button" class="button outline" data-page="1">Next</button>' : ''}</div>`);
      }
    } catch (error) {
      retryView(inbox, error, load);
    }
  }
  inbox.addEventListener('click', event => {
    const button = event.target.closest('[data-page]');
    if (!button) return;
    page += Number(button.dataset.page);
    void load();
  });
  await load();
}

function messageItem(message, profile, id) {
  const attachment = `${base}/${encodeURIComponent(id)}/photos/${encodeURIComponent(message.id)}`;
  const label = messageLabels[message.kind];
  const delivery = messengerDelivery[message.messenger_status];
  return `<li class="conversation-message ${message.sender_id === profile.id ? 'conversation-message-own' : ''}">
    <div class="conversation-message-meta">
      <strong ${message.sender_name ? 'data-user-content' : ''}>${escapeHtml(message.sender_name || roleLabels[message.sender_role] || 'CropWatch participant')}</strong>
      ${dateMarkup(message.sent_at, true)}
    </div>
    ${label ? `<strong class="conversation-message-type">${label}</strong>` : ''}
    ${delivery ? `<small class="muted">${delivery}</small>` : ''}
    ${message.body ? `<p data-user-content>${escapeHtml(message.body)}</p>` : ''}
    ${message.photo_name ? `<a class="conversation-photo" href="${attachment}" target="_blank" rel="noopener">
      <img src="${attachment}" alt="Photo shared in the conversation" loading="lazy"><span data-user-content>${escapeHtml(message.photo_name)}</span></a>` : ''}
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

async function renderThread(main, profile, id) {
  const endpoint = `${base}/${encodeURIComponent(id)}`;
  const markRead = () => api('/api/notifications/read', { method: 'POST', body: { conversationId: id }, redirectOnAuth: false })
    .then(() => dispatchEvent(new Event('cropwatch:notifications-read'))).catch(() => undefined);
  main.innerHTML = loading('Opening conversation…');
  const { conversation, messages, more, messenger_demo } = await api(endpoint);
  let current = conversation;
  const farmer = profile.role === 'farmer';
  const admin = profile.role === 'administrator';
  const technicians = admin && !conversation.incident_id ? (await api('/api/technicians')).technicians : [];
  main.innerHTML = `<p><a class="text-link" href="/conversations">Back to conversations</a></p>
    <div class="conversation-layout"><aside class="conversation-sidebar"><div data-context></div><div data-organize></div></aside><section class="panel padded conversation-panel">
      <div class="conversation-header"><div><h1 data-user-content>${escapeHtml(conversation.subject)}</h1>
      ${farmer ? '' : `<p data-user-content>${escapeHtml(conversation.farmer_name)}</p>`}</div>
      <button class="button quiet" type="button" data-refresh>Refresh</button></div>
      <p class="notice" data-thread-feedback role="status" hidden></p>
      <button class="button quiet" data-older type="button" ${more ? '' : 'hidden'}>Load earlier messages</button>
      <ol class="conversation-thread" aria-label="Conversation messages" data-messages></ol>
      ${composer(false, farmer)}
    </section></div>`;

  const list = main.querySelector('[data-messages]');
  const earlier = main.querySelector('[data-older]');
  const refresh = main.querySelector('[data-refresh]');
  const feedback = main.querySelector('[data-thread-feedback]');
  const context = main.querySelector('[data-context]');
  const organize = main.querySelector('[data-organize]');
  let oldest = messages[0]?.id;
  let loadingMessages = false;
  let olderLoaded = false;
  const draw = items => items.map(message => messageItem(message, profile, id)).join('');

  function drawContext() {
    context.innerHTML = contextMarkup(current, profile);
    organize.innerHTML = admin ? organizationMarkup(current, technicians) : '';
  }
  let lastMarkup = draw(messages);
  list.innerHTML = lastMarkup;
  drawContext();
  void markRead();

  async function readMessages(older = false, background = false) {
    if (loadingMessages) return;
    loadingMessages = true;
    if (!background) {
      earlier.disabled = refresh.disabled = true;
      notice(feedback);
    }
    try {
      const data = await api(endpoint + (older ? '?before=' + encodeURIComponent(oldest) : ''));
      const changed = ['incident_id', 'status', 'draft_key', 'technician_id', 'technician_name']
        .some(key => current[key] !== data.conversation[key]);
      current = data.conversation;
      if (changed) drawContext();
      earlier.hidden = !data.more;
      const markup = draw(data.messages);
      if (older) {
        list.insertAdjacentHTML('afterbegin', markup);
        olderLoaded = true;
      } else {
        if (!background || lastMarkup !== markup) {
          list.innerHTML = lastMarkup = markup;
          void markRead();
        }
        if (!background) olderLoaded = false;
      }
      oldest = data.messages[0]?.id || oldest;
    } catch (error) {
      if (error.status === 404) { await renderConversations(main, profile); return; }
      if (!background) notice(feedback, error.message, 'error');
    } finally {
      loadingMessages = earlier.disabled = refresh.disabled = false;
    }
  }

  if (messenger_demo) {
    const poll = setInterval(() => {
      if (!refresh.isConnected) return clearInterval(poll);
      if (!document.hidden && !olderLoaded && !organize.contains(document.activeElement) && !context.contains(document.activeElement)) {
        void readMessages(false, true);
      }
    }, 7000);
    addEventListener('pagehide', () => clearInterval(poll), { once: true });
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

export async function renderConversations(main, profile) {
  document.title = 'Conversations | CropWatch';
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  if (!id) return renderInbox(main, profile, params);
  try {
    await renderThread(main, profile, id);
  } catch (error) {
    main.innerHTML = '<section class="panel padded"><h1>Conversation unavailable</h1><div data-error></div><p><a class="text-link" href="/conversations">Back to conversations</a></p></section>';
    retryView(main.querySelector('[data-error]'), error, () => renderConversations(main, profile));
  }
}
