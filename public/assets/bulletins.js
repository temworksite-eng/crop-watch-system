import { api, confirmAction, escapeHtml, icon, loading, notice } from './ui.js';
import { loadCaraga } from './location-data.js';
import { newKey } from './ids.js';
import { mountBriefs } from './fieldlens-bulletins.js';
import { mountContext } from './fieldlens-context.js';
import { mountFieldCheck, mountOutcomes } from './fieldlens-followups-web.js';

export const areaFields = '<div class="field"><label>Municipality or city<select data-city><option value="">All Caraga</option></select></label></div><div class="field"><label>Barangay<select data-village disabled><option value="">All barangays</option></select></label></div>';
export function bindArea(root, geo, city = '', village = '') {
  const cities = root.querySelector('[data-city]'), villages = root.querySelector('[data-village]');
  for (const item of geo.municipalities) cities.add(new Option(item.name, item.code));
  const update = () => {
    villages.length = 1;
    for (const item of geo.barangays.filter(x => x.municipalityCode === cities.value)) villages.add(new Option(item.name,item.code));
    villages.disabled = !cities.value;
  };
  cities.value = city || ''; update(); villages.value = village || ''; cities.onchange = update;
  return () => ({city:cities.value || null,village:villages.value || null});
}

const endpoint = '/api/field-tools/advisories';
const priorities = { normal:'Informational', important:'Important', warning:'Warning', urgent:'Urgent' };
const icons = { normal:'book', important:'check', warning:'clock', urgent:'bell' };
const states = { draft:'Draft', review:'Awaiting agricultural review', scheduled:'Scheduled', published:'Published' };
const crops = ['All crops','Rice','Corn','Coconut','Banana','Cacao','Vegetables','Root crops','Other crops'];
const options = (entries, selected) => entries.map(([value,label]) =>
  '<option value="' + escapeHtml(value) + '"' + (value === selected ? ' selected' : '') + '>' + escapeHtml(label) + '</option>').join('');
const input = (name, label, value = '', attrs = '') =>
  '<label>' + label + '<input name="' + name + '" value="' + escapeHtml(value) + '" ' + attrs + '></label>';

function heading(item, labels) {
  const area = labels.get(item.area_code) || 'Caraga';
  const status = item.is_archived ? 'Archived' : states[item.state] || 'Published';
  return `<span class="advisory-priority" data-priority="${escapeHtml(item.priority)}">${icon(icons[item.priority] || 'book')} ${escapeHtml(priorities[item.priority] || priorities.normal)}</span>
    <p class="muted">${escapeHtml([item.crop,item.category,area,status].filter(Boolean).join(' · '))}</p>
    <p class="muted">${escapeHtml([item.authority,item.published_at?.slice(0,10),
      item.expires_on && 'Expires ' + item.expires_on].filter(Boolean).join(' · '))}</p>`;
}

function draftForm(categories, areas, item = {}) {
  return `<details class="field-disclosure"><summary>${item.id ? 'Edit advisory' : 'Create advisory'}</summary>
    <form class="field-form" data-draft="${escapeHtml(item.id || '')}" data-revision="${Number(item.revision || 0)}">
      ${input('title','Title',item.title,'required minlength="3" maxlength="100"')}
      <label>Announcement<textarea name="message" required minlength="10" maxlength="1200">${escapeHtml(item.message)}</textarea></label>
      <div class="two-fields"><label>Category<select name="category" required>${options(categories.map(x=>[x,x]),item.category)}</select></label>
      <label>Crop<select name="crop">${options(crops.map(x=>[x,x]),item.crop)}</select></label>
      <label>Priority<select name="priority">${options(Object.entries(priorities),item.priority)}</select></label>
      <label>Target area<select name="area">${options([['','Caraga'],...areas],item.area_code || '')}</select></label>
      ${input('publish','Publication date',item.publish_on || '', 'type="date"')}
      ${input('expires','Expiration date',item.expires_on || '', 'type="date"')}</div>
      ${input('reference','Official reference',item.reference_url || '', 'type="url" maxlength="500"')}
      ${input('attachment','Official supporting image or document link',item.attachment_url || '', 'type="url" maxlength="500"')}
      <button class="button primary">Save draft</button>
    </form></details>`;
}

function oversight(data, areas) {
  const staff = new Map((data.staff || []).map(person => [person.value,person.label]));
  for (const grant of data.permissions) {
    if (!staff.has(grant.profile_id)) staff.set(grant.profile_id,'Inactive technician · '+grant.profile_id.slice(0,8));
  }
  return `<details class="panel padded field-panel"><summary>Publishing permissions and categories</summary>
    <p>Grant agricultural personnel permission for a reporting area. Review permission allows a different technician to approve submissions.</p>
    <form class="field-form" data-management="permissions">
      <label>Technician<select name="profile" required>${options([['','Choose a technician'],...staff])}</select></label>
      <label>Authorized area<select name="scope">${options([['region','Caraga'],...areas])}</select></label>
      <label>Permission<select name="access"><option value="author">Draft and submit</option><option value="review">Draft and review</option><option value="revoke">Revoke</option></select></label>
      <button class="button outline">Save permission</button>
    </form>
    <ul>${data.permissions.map(p=>'<li>'+escapeHtml([staff.get(p.profile_id),areas.find(a=>a[0]===p.scope)?.[1] || 'Caraga',p.can_review?'Reviewer':'Author'].join(' · '))+'</li>').join('')}</ul>
    <form class="field-form" data-management="categories">
      ${input('category','Category name','','required maxlength="60"')}
      <label>Availability<select name="enabled"><option value="true">Enable</option><option value="false">Disable</option></select></label>
      <button class="button outline">Save category</button>
    </form><a class="text-link" href="/administrator/audit">View publication and moderation history</a>
  </details>`;
}

export async function renderBulletins(main, profile) {
  main.innerHTML = '<h1>Agricultural advisories</h1>' + loading('Loading advisories…');
  try {
    const [data,geo] = await Promise.all([api(endpoint),loadCaraga()]);
    const areas = [...geo.provinces,...geo.municipalities,...geo.barangays].map(x=>[x.code,x.name +
      (x.municipalityCode ? ' · ' + geo.municipalities.find(m=>m.code===x.municipalityCode)?.name : '')]);
    const labels = new Map(areas);
    const query = new URLSearchParams(location.search);
    const id = query.get('id');
    const detail = id ? await api(endpoint+'/'+encodeURIComponent(id)) : null;
    const item = detail?.item;
    const noticeId = query.get('notice');
    if (item && noticeId) {
      void api('/api/notifications/read',{method:'POST',body:{id:noticeId,advisoryId:item.id}})
        .then(()=>dispatchEvent(new Event('cropwatch:notifications-read'))).catch(()=>undefined);
    }
    const categories = data.categories || [];
    const farmer = profile.role === 'farmer';
    const status = '<p class="notice" role="status" hidden></p>';
    const actions = x => [
      x.editable && x.state==='draft' && ['review','Submit for review'],
      x.reviewable && ['approve','Approve publication'],
      x.reviewable && ['return','Return to draft'],
      x.archivable && ['archive','Archive advisory'],
    ].filter(Boolean).map(([action,label]) =>
      '<button type="button" class="button outline" data-action="' + action + '">' + label + '</button>').join('');
    const bookmark = x => farmer && x.state==='published' ? `<button type="button" class="button quiet" data-bookmark="${escapeHtml(x.id)}"
      aria-pressed="${Boolean(x.bookmarked)}">${x.bookmarked ? 'Remove bookmark' : 'Bookmark'}</button>` : '';
    const details = x => `<a class="back-link" href="/advisories">← All advisories</a>
      <article class="panel padded field-panel"><h1 data-user-content>${escapeHtml(x.title)}</h1>${heading(x,labels)}
      <p class="long-text" data-user-content>${escapeHtml(x.message)}</p>
      <div data-field-check></div>
      <div data-briefs></div>
      ${x.reference_url ? '<a href="'+escapeHtml(x.reference_url)+'" rel="noopener noreferrer">Official reference</a>' : ''}
      ${x.attachment_url ? '<a href="'+escapeHtml(x.attachment_url)+'" rel="noopener noreferrer">Supporting image or document</a>' : ''}
      ${x.attachment_path ? '<button type="button" class="button outline" data-download>Download '+escapeHtml(x.attachment_name)+'</button>' : ''}
      ${x.editable && x.state==='draft' ? `<form class="field-form" data-upload><label>Supporting image or PDF
        <input type="file" name="file" accept="image/jpeg,image/png,image/webp,application/pdf" required></label>
        <button class="button outline">Upload attachment</button></form>` : ''}
      <div class="button-row">${bookmark(x)}${actions(x)}</div>
      ${x.editable ? draftForm(categories,areas,x) : ''}</article>`;
    main.innerHTML = status + (item ? details(item) : `<h1>Agricultural advisories</h1>
      <details class="panel padded field-panel"><summary>Your advisory area</summary>
        <p>Choose an area to receive relevant notices in your inbox.</p>
        <div class="two-fields">${areaFields}</div><button class="button outline" data-save>Save area</button></details>
      ${profile.role==='technician' && data.permissions?.length ? draftForm(categories,areas) : ''}
      <div data-outcomes></div>
      <div data-briefs></div>
      ${profile.role==='administrator' ? oversight(data,areas) : ''}
      <details class="panel padded field-panel" open><summary>Search and filters</summary>
        <form class="field-form" data-filters>
          ${input('q','Search advisories','','type="search" maxlength="100"')}
          <div class="two-fields"><label>Crop<select name="crop">${options([['','All crops'],...crops.filter(x=>x!=='All crops').map(x=>[x,x])])}</select></label>
          <label>Category<select name="category">${options([['','All categories'],...categories.map(x=>[x,x])])}</select></label>
          <label>Area<select name="area">${options([['','All areas'],['region','Caraga'],...areas])}</select></label>
          ${input('since','Published on or after','','type="date"')}</div>
          <label>Show<select name="view">${options([['active','Active'],['archive','Archive'],...(farmer ? [['saved','Bookmarked']] : [['drafts','Drafts and review']])])}</select></label>
        </form></details>
      <div class="advisory-grid" data-advisory-results aria-live="polite"></div>`);

    const briefRoot = main.querySelector('[data-briefs]');
    if (farmer && item) mountFieldCheck(main.querySelector('[data-field-check]'),item,detail.followup);
    const editor=main.querySelector('form[data-draft=""]');
    if (editor && data.knowledge?.length) {
      editor.insertAdjacentHTML('afterbegin',`<label>Reviewed staff draft<select data-source>
        ${options([['','Choose an option'],...data.knowledge.map(row=>[row.id,row.title])],'')}</select></label>`);
      const select=editor.querySelector('[data-source]');
      select.onchange=async()=>{
        const seed=data.knowledge.find(row=>row.id===select.value);
        select.value='';
        if (!seed) return;
        if ((editor.elements.title.value || editor.elements.message.value) &&
          !await confirmAction('Reviewed staff draft','Replace the current draft text?','Continue')) return;
        for (const key of ['title','message','crop','reference','expires']) editor.elements[key].value=seed[key];
      };
    }
    if (!farmer && !item) mountOutcomes(main.querySelector('[data-outcomes]'),data.followups,labels,profile.role==='administrator');
    if (farmer && item?.state === 'published' && geo.municipalities.some(city=>city.code===item.area_code)) {
      mountContext(briefRoot,item.area_code);
    } else if (!farmer) {
      mountBriefs(briefRoot,data,labels,profile.role,item);
      if (item && data.fieldlens?.some(b=>b.advisoryId===item.id)) {
        for (const control of main.querySelectorAll('form[data-draft] :is([name=area],[name=crop])')) control.disabled = true;
      }
    }
    function updateResults() {
      const form = main.querySelector('[data-filters]');
      if (!form) return;
      const {q,crop,category,area,since,view} = Object.fromEntries(new FormData(form));
      const rows = data.items.filter(x =>
        (!q || (x.title + ' ' + x.message).toLowerCase().includes(q.toLowerCase().trim())) &&
        (!crop || x.crop === crop) && (!category || x.category === category) &&
        (!area || (x.area_code || 'region') === area) && (!since || x.published_at?.slice(0,10) >= since) &&
        (view==='saved' ? x.bookmarked : view==='archive' ? x.is_archived
          : view==='drafts' ? !x.is_archived && x.state !== 'published' : !x.is_archived && (!x.state || x.state==='published')));
      main.querySelector('[data-advisory-results]').innerHTML = rows.map(x=>`<article class="panel padded advisory-card">
        <h2 data-user-content>${escapeHtml(x.title)}</h2>${heading(x,labels)}
        <p data-user-content>${escapeHtml(x.message.length > 150 ? x.message.slice(0,150)+'…' : x.message)}</p>
        <div class="button-row"><a class="button outline" href="/advisories?id=${encodeURIComponent(x.id)}">${x.state==='published' ? 'Read more' : 'Preview'}</a>${bookmark(x)}</div>
      </article>`).join('') || '<p>No advisories match this view.</p>';
    }
    const feedback = main.querySelector('[role=status]');
    async function change(button, work, after) {
      button.disabled = true;
      try { await work(); await after?.(); }
      catch(error) { notice(feedback,error.message,'error'); feedback.scrollIntoView({block:'nearest'}); }
      finally { button.disabled = false; }
    }
    const download = main.querySelector('[data-download]');
    if (download) download.onclick = () => change(download, async () => {
      const { url } = await api(endpoint+'/'+item.id+'/attachment');
      location.assign(url);
    });
    const upload = main.querySelector('[data-upload]');
    if (upload) upload.onsubmit = event => {
      event.preventDefault();
      const body = new FormData(upload);
      body.set('revision', String(item.revision));
      void change(event.submitter, () => api(endpoint+'/'+item.id+'/attachment',{method:'POST',body}), () => renderBulletins(main,profile));
    };
    const filters = main.querySelector('[data-filters]');
    if (filters) {
      filters.addEventListener('input', updateResults);
      filters.addEventListener('submit', event => event.preventDefault());
      updateResults();
      const read = bindArea(main,geo,data.city,data.village);
      main.querySelector('[data-save]').onclick = e => change(e.currentTarget,
        () => api(endpoint+'/area',{method:'PUT',body:read()}), async () => {
          await renderBulletins(main,profile); notice(main.querySelector('[role=status]'),'Advisory area saved.');
        });
    }
    main.onclick = e => {
      const button = e.target.closest('[data-bookmark],[data-action]');
      if (!button || !main.contains(button)) return;
      if (button.hasAttribute('data-bookmark')) {
        const entry = item || data.items.find(x=>x.id===button.dataset.bookmark);
        if (!entry) return;
        const enabled = !entry.bookmarked;
        void change(button, () => api(endpoint+'/'+entry.id+'/bookmark',{method:'POST',body:{enabled}}), () => {
          entry.bookmarked = enabled;
          button.textContent = enabled ? 'Remove bookmark' : 'Bookmark';
          button.setAttribute('aria-pressed',String(enabled));
          updateResults();
        });
      } else if (item) {
        void (async () => {
          const action = button.dataset.action;
          if (!await confirmAction(button.textContent+'?', 'This action will be recorded in advisory history.')) return;
          await change(button, () => api(endpoint+'/'+item.id+'/'+action,{method:'POST',
            body:{revision:item.revision,confirmed:true}}), () => renderBulletins(main,profile));
        })();
      }
    };
    for (const form of main.querySelectorAll('form[data-draft],form[data-management]')) form.onsubmit = event => {
      event.preventDefault();
      const fields = Object.fromEntries(new FormData(form));
      const management = form.dataset.management;
      const known = form.dataset.draft;
      if (known && item && data.fieldlens?.some(b=>b.advisoryId===item.id)) {
        fields.area = item.area_code;
        fields.crop = item.crop;
      }
      const id = known || (form.dataset.newId ||= newKey());
      void change(event.submitter, () => management
        ? api(endpoint+'/'+management,{method:'POST',body:management==='permissions'
          ? {profile:fields.profile.trim(),scope:fields.scope,enabled:fields.access!=='revoke',review:fields.access==='review'}
          : {category:fields.category,enabled:fields.enabled==='true'}})
        : api(endpoint+(known?'/'+known:''),{method:known?'PATCH':'POST',body:{...fields,id,revision:Number(form.dataset.revision)}}),
        () => management ? renderBulletins(main,profile) : location.assign('/advisories?id='+encodeURIComponent(id)));
    };
  } catch(error) {
    main.innerHTML='<h1>Agricultural advisories</h1><p role="alert"></p><a class="text-link" href="/advisories">All advisories</a> <button class="button outline" type="button">Retry</button>';
    main.querySelector('p').textContent=error.message;
    main.querySelector('button').onclick=()=>renderBulletins(main,profile);
  }
}
