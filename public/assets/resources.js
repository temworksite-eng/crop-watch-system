import { escapeHtml, icon } from './ui.js';
import { resources } from './resource-catalog.js';

export function resourceCards(items, query = '') {
  return items.map((item) => `<article class="panel resource-card">
    ${item.image ? `<img class="resource-image" src="/assets/${item.image[0]}" alt="${escapeHtml(item.image[1])}" width="640" height="320" loading="lazy">` : ''}
    <div class="resource-card-body"><div class="resource-card-meta">
      <span class="panel-icon">${icon(item.icon)}</span><span class="eyebrow"><span>${escapeHtml(item.crop)}</span> · <span>${escapeHtml(item.topic)}</span></span></div>
      <h3>${escapeHtml(item.title)}</h3><p class="muted">${escapeHtml(item.description)}</p>
      <a class="text-link" aria-label="View resource: ${escapeHtml(item.title)}" href="/knowledge/${item.slug}${query ? '?' + escapeHtml(query) : ''}">View resource ${icon('arrow')}</a>
    </div></article>`).join('');
}

export function resourcePreview(count = 2) {
  return resourceCards(resources.slice(0, count));
}
