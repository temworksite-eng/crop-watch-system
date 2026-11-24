import { api, confirmAction, escapeHtml, loading, notice } from './ui.js';
import { loadCaraga } from './location-data.js';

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
export async function renderBulletins(main, profile) {
  main.innerHTML = '<h1>Agricultural advisories</h1>' + loading('Loading advisories…');
  try {
    const [data,geo] = await Promise.all([api('/api/field-tools/advisories'),loadCaraga()]);
    const labels = new Map([...geo.municipalities,...geo.barangays].map(x=>[x.code,x.name]));
    function editForm(item) {
      if(profile.role!=='administrator'||item.archived_at) return '';
      return `<details class="field-disclosure"><summary>Edit advisory</summary><form class="field-form" data-edit="${escapeHtml(item.id)}">
        <label>Title<input name="title" required minlength="3" maxlength="100" value="${escapeHtml(item.title)}"></label>
        <label>Message<textarea name="message" required minlength="10" maxlength="1200">${escapeHtml(item.message)}</textarea></label>
        <label>Priority<select name="priority">${['normal','important','urgent'].map(p=>'<option'+(p===item.priority?' selected':'')+'>'+p+'</option>').join('')}</select></label>
        <label>Expires on<input name="expires" type="date" value="${escapeHtml(item.expires_on||'')}"></label>
        <label>Official reference<input type="url" name="reference" maxlength="500" value="${escapeHtml(item.reference_url||'')}"></label>
        <button class="button primary">Save changes</button></form></details>`;
    }
    main.innerHTML = `<h1>Agricultural advisories</h1><section class="panel padded field-panel"><h2>Your advisory area</h2>
      <p>Regional notices reach everyone in their audience. Choose an area to also receive local notices in your inbox.</p>
      ${areaFields}<button type="button" class="button outline" data-save>Save area</button><p role="status"></p></section>
      <section class="panel padded field-panel"><h2>Official notices</h2>${data.items.map(item=>`<article><h3 data-user-content>${escapeHtml(item.title)}</h3>
      <p>${escapeHtml([item.priority, labels.get(item.area_code) || 'Caraga',item.audience,item.created_at.slice(0,10),
      item.expires_on && 'Expires '+item.expires_on,item.archived_at && 'Archived'].filter(Boolean).join(' · '))}</p>
      <p data-user-content>${escapeHtml(item.message)}</p>${item.reference_url ? '<a rel="noopener noreferrer" href="'+escapeHtml(item.reference_url)+'">Official reference</a>' : ''}${editForm(item)}${profile.role==='administrator' && !item.archived_at ? '<button class="button quiet" type="button" data-archive="'+escapeHtml(item.id)+'">Archive advisory</button>' : ''}</article>`).join('') || '<p>No official notices for your area and role.</p>'}</section>`;
    for(const form of main.querySelectorAll('form[data-edit]')) form.onsubmit=async e=>{
      e.preventDefault();const item=data.items.find(x=>x.id===form.dataset.edit), button=form.querySelector('button');
      button.disabled=true;
      try{await api('/api/field-tools/advisories/'+item.id,{method:'PATCH',body:{...Object.fromEntries(new FormData(form)),id:item.id,revision:item.revision,confirmed:true}});await renderBulletins(main,profile);}
      catch(error){notice(main.querySelector('[role=status]'),error.message,'error');}finally{button.disabled=false;}
    };
    const read = bindArea(main,geo,data.city,data.village);
    main.querySelector('[data-save]').onclick = async e => {
      const button=e.currentTarget; button.disabled=true;
      try { await api('/api/field-tools/advisories/area',{method:'PUT',body:read()}); await renderBulletins(main,profile); notice(main.querySelector('[role=status]'),'Advisory area saved.'); }
      catch(error) { notice(main.querySelector('[role=status]'),error.message,'error'); } finally { button.disabled=false; }
    };
    for(const button of main.querySelectorAll('[data-archive]')) button.onclick = async () => {
      if (!await confirmAction('Archive advisory?','This ends its display on the active advisory board.')) return;
      button.disabled=true;
      try { await api('/api/field-tools/advisories/'+button.dataset.archive+'/archive',{method:'POST',body:{confirmed:true}}); await renderBulletins(main,profile); }
      catch(error) { notice(main.querySelector('[role=status]'),error.message,'error'); } finally { button.disabled=false; }
    };
  } catch(error) {
    main.innerHTML='<h1>Agricultural advisories</h1><p role="alert"></p><button type="button">Retry</button>';
    main.querySelector('p').textContent=error.message; main.querySelector('button').onclick=()=>renderBulletins(main,profile);
  }
}
