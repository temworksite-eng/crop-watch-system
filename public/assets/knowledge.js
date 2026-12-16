import { siteContext } from './site.js';
import { api, escapeHtml, icon } from './ui.js';
import { mountDictation } from './dictation.js';
import { sourceCard, mountDesk } from './knowledge-desk.js';
import { sourcePath } from './knowledge-sources.js';
import { createGuideIndex, fromGuide, guideNote, referenceOnline, sourceSearch } from './guide-search.js';
import { tr } from './i18n.js';
import { resourceCrops, resources, resourceTopics } from './resource-catalog.js';
import { resourceCards } from './resources.js';

const filters = ['q', 'crop', 'topic'];
const library = createGuideIndex(resources,tr);

function renderPassage(hit,query) {
  if (!hit) return '';
  const {guide,section}=hit;
  const [heading,body]=guide.sections[section];
  const label=text=>escapeHtml(tr(text));
  return `<article class="panel guide-passage" data-guide="${escapeHtml(guide.slug)}">
    <p class="eyebrow">${label(fromGuide)}</p>
    <h3>${label(heading)}</h3><p>${label(body)}</p>
    <p class="muted">${label(guideNote)}</p>
    <a class="text-link" href="/knowledge/${escapeHtml(guide.slug)}?${escapeHtml(query)}#section-${section+1}">
      ${label(guide.title)} ${icon('arrow')}</a>
  </article>`;
}

function filterState(query) {
  const q = (query.get('q') || '').trim().slice(0, 100);
  const crop = query.get('crop');
  const topic = query.get('topic');
  return { q, crop: resourceCrops.includes(crop) ? crop : '', topic: resourceTopics.includes(topic) ? topic : '' };
}

function filterQuery(state) {
  return new URLSearchParams(filters.filter((key) => state[key]).map((key) => [key, state[key]])).toString();
}

function renderLibrary() {
  const form = document.querySelector('#knowledge-filters');
  const grid = document.querySelector('#knowledge-results');
  const search = form.elements.q;
  const count = document.querySelector('#resource-count');
  const chips = document.querySelector('#resource-chips');
  const clearSearch = form.querySelector('#clear-resource-search');
  const clearAll = document.querySelector('#clear-resource-filters');
  let state = filterState(new URLSearchParams(location.search));

  for (const crop of resourceCrops) form.elements.crop.add(new Option(crop, crop));
  for (const topic of resourceTopics) form.elements.topic.add(new Option(topic, topic));
  form.querySelector('#search-resources').insertAdjacentHTML('afterbegin', icon('search'));
  clearSearch.innerHTML = icon('close');

  const office=document.querySelector('#office-results');
  const cancel=mountDictation(document.querySelector('[data-voice]'),document.querySelector('.office-speech small'),search,
    {purpose:'Dictate search',compact:true});
  let rows=[],failed=false,loaded=false;
  let initialSource=new URLSearchParams(location.search).get('source');
  function update(keepInput=false) {
    const query = filterQuery(state);
    if (keepInput!==true) for (const key of filters) form.elements[key].value = state[key];
    clearSearch.hidden = !search.value;
    clearAll.hidden = !query;
    const results=library.search(state.q,state);
    const matches=results.map(row=>row.guide);
    const selected=new URLSearchParams(location.search).get('source');
    const local=selected ? rows.filter(row=>row.id===selected) : sourceSearch(rows,state.q,state);
    const total=matches.length+local.length;
    office.innerHTML=local.map(sourceCard).join('') || ((loaded && (selected || failed)) ?
      `<p class="notice">${escapeHtml(tr('Reviewed sources are unavailable. The field guides are still here.'))}</p>`:'');
    if (selected) {
      clearAll.hidden=false;
      if (loaded && initialSource===selected) {
        initialSource=null;
        office.tabIndex=-1;
        office.focus({preventScroll:true});
        office.scrollIntoView({block:'start'});
      }
    }
    // A narrow filter may hide the strongest passage. Never substitute another crop.
    const hit=state.q && library.passage(state.q);
    document.querySelector('#guide-excerpt').innerHTML=hit && matches[0]===hit.guide ? renderPassage(hit,query) : '';
    count.textContent = total + (total === 1 ? ' resource' : ' resources') + ' found';
    chips.innerHTML = filters.filter((key) => state[key]).map((key) => {
      const label = key === 'q' ? 'Search' : key === 'crop' ? 'Crop' : 'Topic';
      return `<button type="button" data-filter="${key}" aria-label="Remove ${label.toLowerCase()} filter: ${escapeHtml(state[key])}">
        <span><span>${label}:</span> <span ${key === 'q' ? 'data-user-content' : ''}>${escapeHtml(state[key])}</span></span>${icon('close')}</button>`;
    }).join('');
    grid.innerHTML = resourceCards(matches, query) || (local.length ? "" : `<div class="panel padded knowledge-empty">
      <span class="panel-icon">${icon('search')}</span><h3>No matching resources</h3>
      <p class="muted">Try a crop name, one visible symptom, or fewer filters.</p></div>`);
  }

  function apply(values) {
    cancel();
    state = filterState(new URLSearchParams(values));
    const query = filterQuery(state);
    const url = '/knowledge' + (query ? '?' + query : '') + location.hash;
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
    update();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    apply(new FormData(form));
  });
  search.addEventListener('input', () => { clearSearch.hidden = !search.value; });
  clearSearch.addEventListener('click', () => { apply({ ...Object.fromEntries(new FormData(form)), q: '' }); search.focus(); });
  clearAll.addEventListener('click', () => { apply({}); search.focus(); });
  chips.addEventListener('click', (event) => {
    const key = event.target.closest('[data-filter]')?.dataset.filter;
    if (key) { apply({ ...state, [key]: '' }); form.elements[key].focus(); }
  });
  addEventListener('cropwatch:language', update);
  addEventListener('popstate', () => {
    state = filterState(new URLSearchParams(location.search));
    update();
  });
  const directory = document.querySelector('#crop-directory-list');
  directory.innerHTML = resourceCrops.map((crop) => {
    const total = resources.filter((item) => item.crop === crop).length;
    return `<a class="panel crop-directory-card" href="/knowledge?${new URLSearchParams({ crop })}#resources">
      <span class="panel-icon">${icon('leaf')}</span><span><strong>${escapeHtml(crop)}</strong>
      <small>${total} ${total === 1 ? 'guide' : 'guides'}</small></span>${icon('arrow')}</a>`;
  }).join('');
  update();
  let request;
  async function reload() {
    request?.abort();
    request=new AbortController();
    const {signal}=request;
    try {
      const result=await api('/api'+sourcePath,{signal});
      if (signal.aborted) return;
      rows=result.items;
      failed=false;
    } catch {
      if (signal.aborted) return;
      rows=[];
      failed=true;
    }
    loaded=true;
    update(true);
  }
  void siteContext.then(ctx=>{
    if (!ctx.fieldlensKnowledge) {loaded=true;update(true);return;}
    if (['technician','administrator'].includes(ctx.profile?.role))
      mountDesk(document.querySelector('.office-desk'),ctx.profile,reload);
    void reload();
    addEventListener('pageshow',event=>{if (event.persisted) location.reload();});
    addEventListener('online',reload);
  }).catch(()=>{loaded=true;update(true);});
}

function renderArticle(main) {
  const slug = location.pathname.split('/').filter(Boolean).at(-1);
  const article = resources.find((item) => item.slug === slug);
  if (!article) return;
  const query = filterQuery(filterState(new URLSearchParams(location.search)));
  const back = '/knowledge' + (query ? '?' + escapeHtml(query) : '') + '#resources';
  const similar = resources.filter((item) => item !== article);
  const related = [...similar.filter((item) => item.crop === article.crop),
    ...similar.filter((item) => item.crop !== article.crop && item.topic === article.topic),
    ...similar.filter((item) => item.crop !== article.crop && item.topic !== article.topic)].slice(0, 2);
  document.title = article.title + ' | CropWatch';
  main.innerHTML = `<article class="panel prose resource-article">
    <a class="back-link" href="${back}">← Back to Knowledge Center</a>
    <p class="eyebrow"><span>${escapeHtml(article.crop)}</span> · <span>${escapeHtml(article.topic)}</span></p>
    <h1>${escapeHtml(article.title)}</h1><p class="article-lead">${escapeHtml(article.description)}</p>
    ${article.image ? `<img class="resource-article-image" src="/assets/${article.image[0]}" alt="${escapeHtml(article.image[1])}" width="640" height="320">` : ''}
    ${article.sections.map(([title, content],i) => `<section id="section-${i+1}"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(content)}</p></section>`).join('')}
    <p class="resource-note">Use this guide to document observations. An agricultural technician can assess the suspected incident.</p>
    <section class="resource-sources"><h2>Sources and further reading</h2><ul>${article.sources.map(([name, href]) => !referenceOnline(href) ?
      `<li>${escapeHtml(name)} · ${escapeHtml(tr('Link unavailable'))}</li>` :
      `<li><a class="text-link" href="${escapeHtml(href)}">${escapeHtml(name)} ${icon('arrow')}</a></li>`).join('')}</ul></section>
    </article><section class="related-resources" aria-labelledby="related-title"><h2 id="related-title">Related resources</h2>
    <div class="resource-grid">${resourceCards(related, query)}</div></section>`;
}

const article = document.querySelector('[data-resource]');
if (article) {
  renderArticle(article);
  if (/^#section-[12]$/.test(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
else {
  renderLibrary();
  const link=document.createElement('a'); link.href='/support'; link.textContent='CropWatch help and feedback';
  document.querySelector('main')?.append(link);
}
