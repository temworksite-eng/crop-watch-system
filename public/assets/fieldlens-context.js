import { api, dateMarkup, escapeHtml as safe } from './ui.js';
import { tr } from './i18n.js';
import { loadCaraga } from './location-data.js';
import { accuracyHelp, areaChoices, boundaryCredit, changeInMean, contextMissing, contextTitle, greenHelp,
  historyHelp, modelHelp, pagasa, scale, scaleHelp, weatherDetails, weatherMissing, worldview } from './fieldlens-environment.js';

const label = text => safe(tr(text));
const link = (url, title) => `<a class="text-link" href="${safe(url)}" target="_blank" rel="noopener noreferrer">${label(title)}</a>`;

function forecast(w) {
  return `<h3>${label('PAGASA farm forecast')}</h3>
    ${w && Date.parse(w.expires) > Date.now() ? `
      <p class="hint" data-user-content>${safe(w.area)}</p>
      <strong data-user-content>${safe(w.forecast)}</strong>
      <dl>${weatherDetails(w).map(([key,value]) =>
        `<div><dt>${label(key)}</dt><dd data-user-content>${safe(value)}</dd></div>`).join('')}</dl>
      <p class="hint"><span>${label('Issued')}</span> · ${dateMarkup(w.issued,true)}<br>
        <span>${label('Valid until')}</span> · ${dateMarkup(w.expires,true)} PHT</p>`
      : `<p>${label(weatherMissing)}</p>`}
    ${link(pagasa,'Check PAGASA')}`;
}

function estimate(o) {
  return `<aside><strong><span>${label('Experimental NDVI outlook')}</span> · <span class="lens-period">${safe(o.month)}</span></strong>
    ${o.reason ? `<p>${label(o.reason === 'accuracy' ? accuracyHelp : historyHelp)}</p>` :
      `<strong class="lens-index">${o.value.toFixed(3)}</strong>`}
    ${o.months ? `<p><span>${label('Months tested')}</span> · ${o.months}</p>
      <p><span>${label('Mean absolute error')}</span> · ${o.error.toFixed(4)}<br>
        <span>${label('Best simple forecast')}</span> · ${o.baseline.toFixed(4)}</p>
      <p class="hint">${label(modelHelp)}</p>` : ''}</aside>`;
}

function vegetation(v) {
  const change = v && changeInMean(v.observations);
  return `<h3><span>${label('Satellite greenness')}</span> · NASA MODIS</h3>
    ${!v ? `<p>${label('Satellite data unavailable.')}</p>` : `
    <div class="lens-months">${v.observations.map(m => `
      <figure><strong>${safe(m.month)}</strong>
        ${m.mean === null ? `<p>${label('Insufficient coverage')}</p>` :
          `<img src="${safe(m.image)}" alt="${label('Satellite greenness')} · ${safe(m.month)}">
          <strong>NDVI ${m.mean.toFixed(3)}</strong>`}
        <figcaption>${m.coverage === null ? '' : `<span>${label('Coverage')}</span> · ${m.coverage}%<br>`}
          ${link(worldview(m.month),'NASA Worldview')}</figcaption>
      </figure>`).join('')}</div>
    ${change === null ? '' : `<p><strong><span>${label('NDVI change')}</span> · ${change}</strong></p>`}
    <div class="lens-scale" data-no-translate>${scale.map(([,range]) => `<span>${safe(range)}</span>`).join('')}</div>
    <p class="hint">${label(scaleHelp)}</p><small>${boundaryCredit}</small>
    <p>${label(greenHelp)}</p>${estimate(v.outlook)}`}`;
}

// Keep the connection optional and isolated from draft fields, review forms and plans.
export function mountContext(root, code, picker = false) {
  root.replaceChildren();
  if (!code && !picker) return;
  root.innerHTML = `<details class="lens-context"><summary>${label(contextTitle)}</summary>
    <div class="lens-body">
      ${picker ? `<label class="field">${label('City or municipality')}<select data-area disabled></select></label>` : ''}
      <div data-conditions aria-live="polite"></div>
      <button type="button" class="button outline" data-reload hidden>${label('Refresh conditions')}</button>
    </div></details>`;
  const box = root.firstElementChild;
  const out = box.querySelector('[data-conditions]');
  const button = box.querySelector('[data-reload]');
  const select = box.querySelector('[data-area]');
  let controller, expiry;
  async function load() {
    controller?.abort();
    clearTimeout(expiry);
    if (!box.open) { out.replaceChildren(); return; }
    controller = new AbortController();
    const { signal } = controller;
    button.hidden = true;
    out.textContent = tr('Loading…');
    try {
      if (select?.disabled) {
        const choices = areaChoices(await loadCaraga());
        if (signal.aborted) return;
        select.innerHTML = `<option value="">${label('Choose a city or municipality.')}</option>` +
          choices.map(c => `<option value="${safe(c.value)}">${safe(c.label)}</option>`).join('');
        select.value = code || '';
        select.disabled = false;
        select.onchange = load;
      }
      const area = select ? select.value : code;
      if (!area) { out.replaceChildren(); return; }
      const data = await api('/api/fieldlens/context/' + encodeURIComponent(area), { signal, redirectOnAuth:false });
      if (signal.aborted || !box.isConnected) return;
      if (data.code !== area) throw new Error('Unexpected area');
      out.innerHTML = `<strong data-user-content>${safe(data.area)}</strong><div class="lens-conditions">
        <section data-weather>${forecast(data.weather)}</section><section>${vegetation(data.vegetation)}</section></div>`;
      if (data.weather) expiry = setTimeout(() => {
        if (box.isConnected) out.querySelector('[data-weather]').innerHTML = forecast(null);
      }, Math.max(0, Date.parse(data.weather.expires) - Date.now()));
    } catch {
      if (!signal.aborted) out.textContent = tr(contextMissing);
    }
    if (!signal.aborted) button.hidden = false;
  }
  button.onclick = load;
  box.ontoggle = load;
}
