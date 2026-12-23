import { api, confirmAction, dateMarkup, escapeHtml, icon, loading, notice, workHeading } from './ui.js';
import { tr } from './i18n.js';

const kinds = { report: 'Incident report', notification: 'Notification', conversation: 'Conversation', message: 'Message' };
const choices = {
  archive: ['Archive', 'archive'], trash: ['Move to trash', 'trash'],
  active: ['Restore', 'restore'], removed: ['Delete permanently', 'trash'],
};

export function itemActions(kind, id, thread = id, from = 'active', pinned = false) {
  const label = (pinned ? tr('Pinned') + ' · ' : '') + tr('Manage item') + ' · ' + tr(kinds[kind]);
  return `<button type="button" class="item-actions" data-manage="${kind}" data-item="${escapeHtml(id)}"
    data-thread="${escapeHtml(thread)}" data-from="${from}" data-pinned="${!!pinned}" aria-haspopup="dialog"
    aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">${icon(kind==='message'?'verticalMenu':'more')}${pinned?'<span class="pin-indicator">'+icon('pushpin')+'</span>':''}</button>`;
}

export function enableFolders(main) {
  main.addEventListener('click', event => {
    const button = event.target.closest('button[data-manage]');
    if (button) openActions(button, main);
  });
}

function openActions(button, main) {
  const { manage:kind, item:id, thread, from } = button.dataset;
  const pinned = button.dataset.pinned === 'true';
  const dialog = document.createElement('dialog');
  const destinations = from === 'trash' ? ['active','removed'] : [from === 'active' ? 'archive' : 'active', 'trash'];
  dialog.className = 'app-dialog folder-dialog';
  dialog.setAttribute('aria-labelledby', 'manage-title');
  dialog.innerHTML = `<h2 id="manage-title">${tr(kinds[kind])}</h2>
    <p>${tr('Changes affect your account only.')}</p>
    ${from==='active'?`<button class="button primary" type="button" data-move="pin">${icon('pushpin')} ${tr(pinned?'Unpin':'Pin')}</button>`:''}
    ${destinations.map(to => `<button type="button" class="button ${to==='removed'?'danger':'outline'}" data-move="${to}">${icon(choices[to][1])} ${tr(from==='active'&&to==='trash'?'Delete':choices[to][0])}</button>`).join('')}
    <p class="notice" role="alert" hidden></p>
    <button class="button quiet" type="button" data-close>${tr('Cancel')}</button>`;
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('close', () => { dialog.remove(); if (button.isConnected) button.focus(); }, { once:true });
  let pending = false;
  dialog.oncancel = event => { if (pending) event.preventDefault(); };
  dialog.onclick = async event => {
    const to = event.target.closest('[data-move]')?.dataset.move;
    if (!to || pending) return;
    const confirmed = to === 'removed';
    if (confirmed && !await confirmAction(tr('Delete permanently'), tr('This item cannot be restored to your account. Other people keep their copies.'), tr('Delete permanently'))) return;
    pending = true;
    for (const action of dialog.querySelectorAll('button')) action.disabled = true;
    try {
      if (to==='pin') await api('/api/pins',{method:'POST',body:{kind,id,thread,pinned:!pinned}});
      else await api('/api/folders', { method: 'POST', body:{kind,id,thread,from,to,confirmed} });
      dialog.close();
      main.dispatchEvent(new CustomEvent('folderchange', { detail:{kind,id,thread,to} }));
      dispatchEvent(new Event('cropwatch:notifications-read'));
    } catch (error) {
      notice(dialog.querySelector('.notice'), error.message, 'error');
      for (const action of dialog.querySelectorAll('button')) action.disabled = false;
    } finally { pending=false; }
  };
  document.body.append(dialog);
  dialog.showModal();
}

export function renderFolders(main) {
  let folder='archive', page=1, revision=0;
  main.innerHTML = workHeading('Archive and trash', 'Changes affect your account only.') +
    `<section class="panel padded"><div class="button-row">
    <button class="button outline" data-folder="archive">${icon('archive')} Archive</button>
    <button class="button outline" data-folder="trash">${icon('trash')} Trash</button>
    </div><div data-contents aria-live="polite"></div></section>`;
  const content=main.querySelector('[data-contents]');
  async function load() {
    const current=++revision;
    for (const el of main.querySelectorAll('[data-folder]')) {
      el.setAttribute('aria-pressed', String(el.dataset.folder===folder));
      el.classList.toggle('primary', el.dataset.folder===folder);
      el.classList.toggle('outline', el.dataset.folder!==folder);
    }
    content.innerHTML=loading('Loading…');
    try {
      const data=await api('/api/folders?folder='+folder+'&page='+page);
      if (current!==revision) return;
      if (!data.items.length && page>1) { page--; return load(); }
      content.innerHTML=(data.items.length ? data.items.map(row=>`<article class="folder-record">
        <div><small>${tr(kinds[row.kind])} · ${dateMarkup(row.changed_at)}</small>
        <strong data-user-content>${escapeHtml(row.title)}</strong></div>
        ${itemActions(row.kind,row.id,row.thread,folder)}</article>`).join('') : '<p>This folder is empty.</p>')+
        `<div class="button-row">${page>1?'<button class="button outline" data-shift="-1">Previous page</button>':''}
        ${data.more?'<button class="button outline" data-shift="1">Next page</button>':''}</div>`;
    } catch(error) {
      if (current===revision) content.innerHTML='<p role="alert">'+escapeHtml(error.message)+'</p><button class="button outline" data-shift="0">Retry</button>';
    }
  }
  main.addEventListener('folderchange',load);
  main.addEventListener('click',event=>{
    const b=event.target.closest('[data-folder],[data-shift]');
    if (!b) return;
    if (b.dataset.folder) { folder=b.dataset.folder;page=1; } else page+=Number(b.dataset.shift);
    void load();
  });
  void load();
}
