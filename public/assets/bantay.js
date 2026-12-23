import { guideAnswerParts } from './guide-search.js';
import { mountDictation } from './dictation.js';
import { farmerGuidance, nextAction } from './report-guidance.js';
import { api, confirmAction, dateMarkup, escapeHtml, icon } from './ui.js';

const mascot = '/assets/bantay-head.webp';
const guestWelcome = 'Sign in or create a CropWatch account to use Bantay.';
const myReports = { href: '/farmer/reports', label: 'My Reports' };
const assignments = { href: '/technician/reports', label: 'My assignments' };
const reportForm = { href: '/farmer/report#report-form', label: 'Start a report' };
const caseUrl = id => '/incidents/' + encodeURIComponent(id);
const read = path => api(path, { redirectOnAuth: false });
const openCase = id => read('/api' + caseUrl(id));

function reportLinks(incidents, fragment = '') {
  return incidents.slice(0, 3).map(incident => ({ href: caseUrl(incident.id) + fragment,
    label: incident.reference_number, literal: true, detail: incident.status }));
}

async function farmerReports(caseId) {
  if (caseId) {
    const { incident, history } = await openCase(caseId);
    const { title, message } = farmerGuidance(incident.status);
    const needsReply = incident.status === 'Needs More Information';
    const question = needsReply ? history.find(entry => entry.to_status === 'Needs More Information')?.remarks : null;
    return { title, message: question ? '' : message, question, links: [needsReply
      ? { href: caseUrl(caseId) + '#case-actions', label: 'Reply to MAO' } : myReports] };
  }
  const waiting = await read('/api/incidents?work=needs-info');
  if (waiting.incidents.length) return { message: 'These reports are waiting for your reply.', links: [
    ...reportLinks(waiting.incidents, '#case-actions'), { href: '/farmer/reports?work=needs-info', label: 'View reports needing a reply' },
  ] };
  const { incidents } = await read('/api/incidents?sort=updated');
  return incidents.length
    ? { message: 'Here are your most recently updated reports.', links: [...reportLinks(incidents), myReports] }
    : { message: 'Your reports and their updates will appear here once you submit a report.', links: [reportForm] };
}

async function technicianAssignments() {
  const { totals } = await read('/api/work-summary');
  return { message: 'Open an assignment or check the cases that need attention.', links: [
    { href: '/technician/reports?work=action', label: 'Ready for staff action', count: totals.action },
    { href: '/technician/reports?work=follow-up', label: 'No update in 7 days', count: totals['follow-up'] },
    assignments,
  ] };
}

async function farmerReplies() {
  const { items } = await read('/api/notifications?scope=farmer-replies&compact=1');
  return { message: items.length ? 'Here are the latest farmer replies in your inbox.' : 'There are no farmer replies in your inbox yet.',
    links: [...items.filter(item => item.incident_id).slice(0, 3).map(item => ({
      href: caseUrl(item.incident_id) + (item.case_action_id ? '#action-' + encodeURIComponent(item.case_action_id) : ''),
      label: 'Open reply', detail: item.message, at: item.created_at,
    })), { href: '/notifications?scope=farmer-replies', label: 'View all farmer replies' }] };
}

async function technicianNext(caseId) {
  if (!caseId) return { message: 'Choose an assigned case to see the actions available at its current stage.', links: [assignments] };
  const { incident } = await openCase(caseId);
  return { title: incident.status, message: nextAction(incident.status, 'technician'),
    links: [{ href: caseUrl(caseId) + '#case-actions', label: 'Go to case actions' }] };
}

async function newReports() {
  const { incidents, total } = await read('/api/incidents?status=Submitted&sort=newest');
  return { message: incidents.length ? 'These newly submitted reports are ready for review.' : 'There are no newly submitted reports awaiting review.',
    links: [...reportLinks(incidents), { href: '/administrator/reports?status=Submitted&sort=newest', label: 'Open new reports', count: total }] };
}

async function administratorQueue(work) {
  const { totals } = await read('/api/work-summary');
  const location = work === 'unmatched';
  return { message: location ? 'Review reports that need a match to the barangay directory.' : 'Review reports that still need a technician.',
    links: [{ href: '/administrator/reports?work=' + work, label: location ? 'Open location review' : 'Open unassigned cases', count: totals[work] }] };
}

const guides = {
  farmer: {
    welcome: 'Hi, I’m Bantay. How can I help with your crop reports?',
    replies: [
      ['Report a crop problem', () => ({ message: 'Get your farm location, observation date, and a description ready. Add clear photos if you have them.', links: [reportForm] })],
      ['Check my report', farmerReports],
      ['Get help', () => ({ message: 'Browse crop guides or send the agriculture office a message in CropWatch.', links: [
        { href: '/knowledge', label: 'Browse crop resources' }, { href: '/conversations', label: 'Conversations' },
      ] })],
    ],
  },
  technician: {
    welcome: 'Hi, I’m Bantay. What would you like to check in your assignments?',
    replies: [['Review my assignments', technicianAssignments], ['See farmer replies', farmerReplies], ['What’s my next action?', technicianNext]],
  },
  administrator: {
    welcome: 'Hi, I’m Bantay. What needs your attention today?',
    replies: [['Review new reports', newReports], ['Unassigned cases', () => administratorQueue('unassigned')],
      ['Check locations for verification', () => administratorQueue('unmatched')]],
  },
};

function answerMarkup({ title, message, question, links = [] }) {
  const guide = guideAnswerParts(title, message);
  const body = guide ? `<p>${escapeHtml(guide.next)}</p>
    <aside class="bantay-passage"><strong>${escapeHtml(guide.heading)}</strong><p>${escapeHtml(guide.passage)}</p></aside>`
    : message ? `<p>${escapeHtml(message)}</p>` : '';
  return `${title ? `<strong>${escapeHtml(title)}</strong>` : ''}${body}
    ${question ? `<blockquote data-user-content>${escapeHtml(question)}</blockquote>` : ''}
    ${links.length ? `<ul class="bantay-links">${links.map(link => `<li><a href="${escapeHtml(link.href)}"${link.href.startsWith('https://') ? ' target="_blank" rel="noopener noreferrer"' : ''}>
      <span><strong ${link.literal ? 'data-user-content' : ''}>${escapeHtml(link.label)}</strong>
      ${link.detail ? `<small>${escapeHtml(link.detail)}</small>` : ''}${link.at ? dateMarkup(link.at, true) : ''}</span>
      ${Number.isInteger(link.count) ? `<span class="bantay-count">${link.count}</span>` : icon('arrow')}</a></li>`).join('')}</ul>` : ''}`;
}

export function mountBantay(profile, path, host) {
  if (document.querySelector('.bantay')) return;
  const guide = profile && Object.hasOwn(guides, profile.role) ? guides[profile.role] : null;
  const farmerChat = profile?.role === 'farmer';
  const caseId = path.match(/^\/incidents\/([a-f0-9-]{36})$/i)?.[1];
  const avatar = `<img src="${mascot}" width="52" height="52" alt="">`;
  const root = document.createElement('div');
  root.className = host ? 'chat-thread bantay-inline' : 'bantay';
  const header = host ? `<div class="chat-head">
      <a class="chat-tool chat-back" aria-label="Back to conversations" href="/conversations">${icon('arrow')}</a>
      ${avatar}<div><h2 id="bantay-heading" translate="no">Bantay</h2><small>AI assistant · Private chat</small></div>
    </div>` : `<header class="bantay-header">${avatar}<div><h2 id="bantay-heading" translate="no">Bantay</h2><p>CropWatch guide</p></div>
        <div class="bantay-window-actions">
          ${guide ? `<button class="bantay-size" type="button" aria-label="Expand Bantay" aria-pressed="false">
            <span class="bantay-size-icon" aria-hidden="true"></span></button>` : ''}
          <button class="bantay-close" type="button" aria-label="Close Bantay">${icon('close')}</button>
        </div></header>`;
  root.innerHTML = (host ? '' : `<button class="bantay-launcher" type="button" aria-label="Open Bantay" aria-haspopup="dialog" aria-expanded="false" aria-controls="bantay-panel">
    ${avatar}</button>`) + `<section class="${host ? 'bantay-thread' : 'bantay-panel'}${guide ? '' : ' bantay-panel-guest'}"
        id="bantay-panel" aria-labelledby="bantay-heading" ${host ? '' : 'role="dialog" hidden'}>
      ${header}
      ${guide ? `<div class="bantay-preference">
        <label class="bantay-memory"><input type="checkbox" data-remember autocomplete="off" disabled> Save my last 100 Bantay exchanges</label>
        <div data-history-error hidden><span role="status"></span> <button type="button">Retry</button></div>
      </div>` : ''}
      <div class="bantay-log" role="log" aria-label="Conversation with Bantay" tabindex="0">
        ${guide ? '<p class="bantay-policy">Saving covers new messages. Drafts, case details and shared conversations are excluded.</p>' : ''}
        <div class="bantay-message"><p>${escapeHtml(guide?.welcome || guestWelcome)}</p></div></div>
      <div class="bantay-controls">${guide ? `<div class="bantay-replies" role="group" aria-label="Quick replies">${(path === '/conversations' ? [] : guide.replies).map(([label], index) =>
        `<button type="button" data-bantay-reply="${index}">${escapeHtml(label)}</button>`).join('')}</div>${guide ? `
        <form class="bantay-compose">
          ${farmerChat ? `<div data-draft hidden>
            <label>Attach<input type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" aria-label="Attach report evidence"></label>
            <button type="button" data-remove-file hidden>Remove last file</button>
            <button type="button" data-cancel-draft>Cancel</button>
            <button type="button" data-submit-draft hidden>Review &amp; submit</button>
            <small data-draft-status role="status"></small></div>` : ''}
          <label class="visually-hidden" for="bantay-question">Ask Bantay</label>
          <input id="bantay-question" maxlength="500" placeholder="Ask about crops or reports…" autocomplete="off" required>
          <span data-voice></span>
          <button type="submit" aria-label="Send">${host ? icon('arrow') : 'Send'}</button>
          <small role="status" data-speech></small>
        </form>` : ''}`
        : `<div class="bantay-auth"><a class="button primary" href="/sign-in">Sign in</a>
          <a class="button outline" href="/register">Create an account</a></div>`}</div>
    </section>`;
  const launcher = root.querySelector('.bantay-launcher');
  const panel = root.querySelector('#bantay-panel');
  const close = root.querySelector('.bantay-close');
  const size = root.querySelector('.bantay-size');
  const log = root.querySelector('.bantay-log');
  const replies = [...root.querySelectorAll('[data-bantay-reply]')];
  const composer = root.querySelector('.bantay-compose');
  const input = composer?.querySelector('#bantay-question');
  const send = composer?.querySelector('button[type=submit]');
  const cancelVoice=input && (document.permissionsPolicy || document.featurePolicy)?.allowsFeature('microphone')!==false ?
    mountDictation(composer.querySelector('[data-voice]'),composer.querySelector('[data-speech]'),input,
      {purpose:'Dictate question',compact:true}) : ()=>{};
  const history = [];
  const remember = root.querySelector('[data-remember]');
  const warning = root.querySelector('[data-history-error]');
  const endpoint = '/api/bantay/history';
  try { sessionStorage.removeItem('cropwatch.bantay.session'); } catch { /* Storage can be disabled. */ }
  let revision = null;
  function historyError(message = '') {
    warning.hidden = !message;
    warning.querySelector('span').textContent = message;
  }
  function keepContext(question, reply) {
    if (!['AI guidance','CropWatch guide'].includes(reply.title) || reply.message.length > 1000) return;
    history.push({question,answer:reply.message,title:reply.title});
    if (history.length > 2) history.shift();
  }
  function restore(saved) {
    revision = saved.revision;
    remember.checked = Boolean(revision);
    history.length = 0;
    log.querySelectorAll('[data-remembered]').forEach(node => node.remove());
    const fragment = document.createDocumentFragment();
    for (const {question,reply} of saved.turns) {
      const selection = document.createElement('p');
      selection.className = 'bantay-message bantay-message-user';
      selection.setAttribute('data-user-content','');
      selection.textContent = question;
      const answer = document.createElement('div');
      answer.className = 'bantay-message bantay-chat-answer';
      answer.innerHTML = answerMarkup(reply);
      selection.dataset.remembered = answer.dataset.remembered = '';
      fragment.append(selection,answer);
      keepContext(question,reply);
    }
    log.querySelector('.bantay-message').after(fragment);
    log.scrollTop = log.scrollHeight;
  }
  async function loadHistory(enabled) {
    if (!remember || pending) return;
    setPending(true);
    historyError();
    try {
      if (enabled === false) {
        remember.checked = true;
        if (!await confirmAction('Turn off saving?', 'This deletes your saved Bantay history for this role on all devices.', 'Delete history')) return;
      }
      const options = enabled === undefined ? {} : {method:'PUT',body:{enabled,revision}};
      restore(await api(endpoint,{...options,redirectOnAuth:false}));
    } catch (error) {
      remember.checked = Boolean(revision);
      historyError(enabled === undefined ? 'Could not load saved chats.' : error.message);
    } finally { setPending(false); }
  }
  remember?.addEventListener('change', () => void loadHistory(remember.checked));
  warning?.querySelector('button').addEventListener('click', () => void loadHistory());
  let pending = false;

  function setPending(waiting) {
    pending = waiting;
    if (remember) remember.disabled = waiting;
    replies.forEach(button => button.setAttribute('aria-disabled', String(waiting)));
    if (waiting) cancelVoice();
    if (send) send.disabled = waiting;
    const voice=composer?.querySelector('[data-voice] button');
    if (voice) voice.disabled=waiting;
    composer?.querySelectorAll('[data-draft] button').forEach(button=>{ button.disabled=waiting; });
  }

  function scrollToReply(element) {
    log.scrollTop = element.offsetTop;
  }

  let returnTo;
  function setOpen(open, restoreFocus = true) {
    if (host) return;
    if (open && !draft) void loadHistory();
    if (open) returnTo = document.activeElement?.closest('[data-bantay],.ask-assistant') || launcher;
    if (!open) cancelVoice();
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    launcher.setAttribute('aria-label', open ? 'Close Bantay' : 'Open Bantay');
    if (open) scrollToReply(log.lastElementChild);
    if (restoreFocus) (open ? close : returnTo || launcher).focus();
  }

  async function respond(index, existing) {
    if (pending) return;
    const [label, getAnswer] = guide.replies[index];
    setPending(true);
    const bubble = existing || document.createElement('div');
    bubble.className = 'bantay-message';
    bubble.textContent = 'Checking CropWatch…';
    if (!existing) {
      const selection = document.createElement('p');
      selection.className = 'bantay-message bantay-message-user';
      selection.textContent = label;
      log.append(selection, bubble);
    } else {
      replies[index].focus();
    }
    scrollToReply(bubble);
    try {
      bubble.innerHTML = answerMarkup(await getAnswer(caseId));
    } catch (error) {
      bubble.innerHTML = error.status === 401 ? answerMarkup({ message: 'Sign in again to see your case information.',
        links: [{ href: '/sign-in?reason=session', label: 'Sign in' }] })
        : `<p>${navigator.onLine ? 'Bantay could not load this information. Try again.' : 'You are offline. Reconnect and try again.'}</p>
          <button type="button" data-bantay-retry="${index}">Retry</button>`;
    } finally {
      setPending(false);
      scrollToReply(bubble);
    }
  }

  let draft;
  const file = composer?.querySelector('input[type=file]');
  const tools = composer?.querySelector('[data-draft]');
  const confirm = composer?.querySelector('[data-submit-draft]');
  const status = composer?.querySelector('[data-draft-status]');
  const remove = composer?.querySelector('[data-remove-file]');
  remove?.addEventListener('click',()=>{
    if (pending || !draft) return;
    draft.media.pop();
    renderDraft();
  });
  function renderDraft() {
    if (!tools) return;
    tools.hidden = !draft;
    remove.hidden = !draft?.media.length;
    const summary = log.querySelector('.bantay-chat-answer:last-child p');
    if (draft?.ready && summary) summary.textContent=summary.textContent.replace(/\n\d+ attachment\(s\)\./,'\n'+draft.media.length+' attachment(s).');
    confirm.hidden = !draft?.ready;
    if (file) file.disabled = !draft || draft.media.length >= 6;
    status.textContent = draft?.media.length ? draft.media.length+' attached' : '';
  }

  file?.addEventListener('change', async () => {
    const item=file.files[0];
    if (!item || pending || !draft) return;
    const form = new FormData();
    form.set('file',item);
    form.set('scope_key',draft.submission_key);
    setPending(true);
    status.textContent='Attaching…';
    try {
      const { media } = await api('/api/media/stage',{ method:'POST',body:form });
      if (!draft.media.includes(media.id)) draft.media.push(media.id);
      renderDraft();
    } catch (error) {
      status.textContent=error.message;
    } finally {
      file.value='';
      setPending(false);
    }
  });

  composer?.querySelector('[data-cancel-draft]')?.addEventListener('click',()=>{
    if (pending) return;
    draft=undefined;
    renderDraft();
    const message=document.createElement('p');
    message.className='bantay-message';
    message.textContent='Draft canceled.';
    log.append(message);
    scrollToReply(message);
  });
  confirm?.addEventListener('click', async () => {
    if (input.value.trim()) { status.textContent='Send or clear your pending correction before submitting.'; return; }
    if (pending || !draft?.ready || !await confirmAction('Submit this report?',
      'Send your reviewed report and '+draft.media.length+' attachment(s) to the agriculture office?', 'Submit report')) return;
    if (pending || !draft?.ready) return;
    setPending(true);
    status.textContent='Submitting…';
    try {
      const receipt=await api('/api/bantay/confirm',{method:'POST',body:{draft,confirm:true}});
      const message=document.createElement('div');
      message.className='bantay-message';
      message.innerHTML=answerMarkup(receipt);
      log.append(message);
      draft=undefined;
      renderDraft();
      scrollToReply(message);
    } catch (error) {
      status.textContent=error.message;
    } finally { setPending(false); }
  });

  composer?.addEventListener('submit', async event => {
    event.preventDefault();
    const question = input.value.trim();
    if (pending || !question) return;
    setPending(true);
    input.value = '';
    input.focus();
    const selection = document.createElement('p');
    selection.className = 'bantay-message bantay-message-user';
    selection.setAttribute('data-user-content', '');
    selection.textContent = question;
    const bubble = document.createElement('div');
    bubble.className = 'bantay-message bantay-chat-answer';
    bubble.textContent = 'Checking CropWatch…';
    log.append(selection, bubble);
    scrollToReply(bubble);
    try {
      const thread = !host && path==='/conversations' ? new URLSearchParams(location.search).get('id') : undefined;
      const answer = await api('/api/bantay/chat', {
        method: 'POST', redirectOnAuth: false, body: { question, history, saveRevision:revision, draft, thread, caseId, language: document.documentElement.lang },
      });
      bubble.innerHTML = answerMarkup(answer);
      draft = answer.draft;
      renderDraft();
      if (!draft) keepContext(question,answer);
      if (answer.saved) selection.dataset.remembered = bubble.dataset.remembered = '';
      if (answer.saved === false) historyError('This reply was not saved. Refresh history to check your settings.');
    } catch (error) {
      if (!input.value) input.value = question;
      bubble.innerHTML = answerMarkup(error.status === 401
        ? { message: 'Sign in again to keep chatting with Bantay.', links: [{ href: '/sign-in?reason=session', label: 'Sign in' }] }
        : { message: error.message });
    } finally {
      setPending(false);
      scrollToReply(bubble);
    }
  });

  size?.addEventListener('click', () => {
    const expanded = panel.classList.toggle('bantay-panel-expanded');
    size.setAttribute('aria-pressed', String(expanded));
    size.setAttribute('aria-label', expanded ? 'Restore Bantay size' : 'Expand Bantay');
  });
  launcher?.addEventListener('click', () => setOpen(panel.hidden));
  close?.addEventListener('click', () => setOpen(false));
  replies.forEach((button, index) => button.addEventListener('click', () => void respond(index)));
  log.addEventListener('click', event => {
    const retry = event.target.closest('[data-bantay-retry]');
    if (retry) void respond(Number(retry.dataset.bantayRetry), retry.closest('.bantay-message'));
    if (event.target.closest('a')) setOpen(false, false);
  });
  root.addEventListener('keydown', event => {
    if (host || event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  });
  if (host) {
    host.replaceChildren(root);
    void loadHistory();
  } else {
    document.body.append(root);
    keepDockClear(root,launcher);
  }
}

// The dock lives outside the menu. Find the nearest clear space along the
// right edge, including when a sticky toolbar, list action or pager moves.
function keepDockClear(root,launcher) {
  let scheduled=false;
  function position() {
    scheduled=false;
    if (!root.isConnected || launcher.getAttribute('aria-expanded')!=='false') return;
    const box=launcher.getBoundingClientRect();
    if (!box.height) return;
    const bottom=innerHeight-parseFloat(getComputedStyle(root).bottom);
    const controls=[];
    for (const element of document.querySelectorAll('a,button,input,select,textarea,summary,[role=button],[role=tab],.mobile-work-actions')) {
      if (root.contains(element)) continue;
      const rect=element.getBoundingClientRect();
      if (rect.right>box.left-5 && rect.left<box.right && rect.top<bottom && rect.bottom>0
          && rect.width && rect.height && getComputedStyle(element).visibility!=='hidden') controls.push(rect);
    }
    controls.sort((a,b)=>b.bottom-a.bottom);
    function offset(maxWidth) {
      let edge=bottom;
      for (const rect of controls) {
        if (rect.width>maxWidth) continue;
        if (rect.bottom<=edge-box.height-5) break;
        if (rect.top<edge+5) edge=rect.top-6;
      }
      return edge>=box.height+76 && bottom-edge<=Math.min(120,innerHeight/4) ? Math.round(edge-bottom) : null;
    }
    launcher.style.translate='0 '+(offset(Infinity) ?? offset(innerWidth*.6) ?? 0)+'px';
  }
  function schedule() {
    if (!scheduled) { scheduled=true; requestAnimationFrame(position); }
  }
  schedule();
  addEventListener('resize',schedule);
  addEventListener('scroll',schedule,{capture:true,passive:true});
  new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});
  new MutationObserver(()=>{
    launcher.style.translate='';
    schedule();
  }).observe(launcher,{attributes:true,attributeFilter:['aria-expanded']});
}
