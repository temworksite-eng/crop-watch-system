import { siteContext } from './site.js';
import { escapeHtml, icon, rolePaths } from './ui.js';
import { loadCaraga, locationGroups, municipalityOptions } from './location-data.js';
import { createCaragaMap } from './caraga-map.js';
import { resources } from './resource-catalog.js';
import { resourceCards } from './resources.js';

const details = document.querySelector('#coverage-details');
const form = document.querySelector('#coverage-filters');
const province = document.querySelector('#coverage-province');
const city = document.querySelector('#coverage-city');
const feedback = document.querySelector('#coverage-map-feedback');
const stage = document.querySelector('#coverage-map');
const staffLink = document.querySelector('#staff-map-link');
const regional = resources.filter(({ slug }) => ['caraga-crop-context', 'corn-fall-armyworm'].includes(slug));
document.querySelector('#regional-resources').innerHTML = resourceCards(regional);
let map;
let catalog;

function update() {
  if (!catalog) return;
  const group = locationGroups(catalog).find((item) => item.code === province.value);
  const cities = group ? municipalityOptions(catalog, group.code) : catalog.municipalities;
  const municipality = cities.find((item) => item.code === city.value);
  const selected = new Set(municipality ? [municipality.code] : cities.map(({ code }) => code));
  const total = catalog.barangays.filter(({ municipalityCode }) => selected.has(municipalityCode)).length;
  const format = new Intl.NumberFormat('en-PH');
  details.innerHTML = `<p class="eyebrow">PSGC directory · ${escapeHtml(catalog.version)}</p>
    <h3>${escapeHtml(municipality?.name || group?.name || 'Caraga')}</h3>
    <div class="coverage-metrics">${municipality ? '' : `<div><strong>${cities.length}</strong><span>Cities and municipalities</span></div>`}
      <div><strong>${format.format(total)}</strong><span>Barangays in the directory</span></div></div>
    ${!group ? '<p class="hint">Butuan is a highly urbanized city listed separately from the five Caraga provinces.</p>' : ''}
    <a class="text-link" href="https://psa.gov.ph/classification/psgc/summary">View the PSA geographic summary ${icon('arrow')}</a>`;
  map?.focus(municipality?.code || group?.code);
}

function updateCities() {
  const cities = province.value ? municipalityOptions(catalog, province.value) : catalog.municipalities;
  city.replaceChildren(new Option('All cities and municipalities', ''), ...cities.map((item) => new Option(item.name, item.code)));
  update();
}

loadCaraga().then((data) => {
  catalog = data;
  for (const group of locationGroups(catalog)) province.add(new Option(group.name, group.code));
  province.addEventListener('change', updateCities);
  city.addEventListener('change', update);
  form.addEventListener('reset', (event) => { event.preventDefault(); province.value = ''; updateCities(); });
  updateCities();
}).catch((error) => {
  details.innerHTML = '<p class="notice error">' + escapeHtml(error.message) + '</p>';
});
form.addEventListener('submit', (event) => event.preventDefault());
createCaragaMap(stage, feedback).then((view) => { map = view; update(); }).catch(() => {
  stage.innerHTML = '<p class="map-unavailable">The map could not load. You can still browse the area directory.</p>';
});
siteContext.then(({ profile }) => {
  if (profile && profile.role !== 'farmer') {
    staffLink.innerHTML = `<div class="button-row"><a class="button primary" href="/monitoring">Open staff monitoring map ${icon('map')}</a>
      <a class="button outline" href="${rolePaths[profile.role]}#reporting-insights">View your reporting insights ${icon('chart')}</a></div>`;
  }
}).catch(() => {});
