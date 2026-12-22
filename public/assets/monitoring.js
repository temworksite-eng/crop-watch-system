import { api, busy, escapeHtml, icon, loading, notice, statusBadge, statuses } from './ui.js';
import { loadCaraga, locationGroups, municipalityOptions } from './location-data.js';
import { createCaragaMap } from './caraga-map.js';
import { openSheet } from './sheets.js';
import { verifiedBarangayPoint } from './map-basemap.js';

const number = new Intl.NumberFormat('en-PH');
const listPageSize = 12;
const countLabel = (count, noun) => number.format(count) + ' ' + noun + (Number(count) === 1 ? '' : 's');
const pinLabel = (area) => area.match === 'pending' ? 'Needs location verification'
  : area.match === 'legacy' ? 'Earlier reporting area' : 'Approximate barangay location';
const canPin = verifiedBarangayPoint;

function caseLinks(incidents) {
  return incidents.length ? '<ul class="map-case-links">' + incidents.slice(0, 5).map((item) =>
    `<li><a class="text-link" href="/incidents/${encodeURIComponent(item.id)}">${escapeHtml(item.reference_number + ' · ' + item.crop)}</a>
      ${statusBadge(item.status)}</li>`).join('') + '</ul>' : '<p class="muted">No matching reports in this area.</p>';
}

export async function renderMonitoring(main, profile) {
  document.title = 'Monitoring Map | CropWatch';
  main.innerHTML = `<div class="work-heading"><div><p class="eyebrow">Caraga · Staff monitoring</p><h1>Agricultural Monitoring Map</h1>
    <p>See the barangay locations of the reports you can access. Each marker represents a barangay area.</p></div></div>
    <section class="panel padded regional-monitoring">
      <details class="filter-disclosure" ${matchMedia('(min-width: 1001px)').matches ? 'open' : ''}>
      <summary>Map filters <span id="map-filter-count"></span>${icon('chevron')}</summary>
      <form class="filters monitoring-filters">
        <div class="field"><label for="map-province">Province or independent city</label><select id="map-province" name="province"><option value="">All areas</option></select></div>
        <div class="field"><label for="map-city">City or municipality</label><select id="map-city" name="municipality"><option value="">All cities and towns</option></select></div>
        <div class="field"><label for="map-crop">Crop</label><input id="map-crop" name="crop" maxlength="60" placeholder="e.g. corn" list="map-crop-options">
          <datalist id="map-crop-options"><option>Rice</option><option>Corn</option><option>Coconut</option><option>Banana</option><option>Cacao</option><option>Vegetables</option><option>Root crops</option></datalist></div>
        <div class="field"><label for="map-status">Case status</label><select id="map-status" name="status"><option value="">All statuses</option>
          ${statuses.map((status) => '<option>' + status + '</option>').join('')}</select></div>
        <div class="filter-buttons"><button class="button primary" type="submit">Apply filters</button>
          <button class="button quiet" id="map-clear" type="button">Clear</button>
          <button class="button outline" id="map-export" type="button" aria-describedby="map-export-hint">Download CSV</button></div>
      </form>
      <p id="map-export-hint" class="hint">The CSV includes one row per matching report. Select only Crop to download just the Crop column.</p>
      </details>
      <p id="map-export-feedback" class="notice" role="status" hidden></p>
      <p id="map-feedback" class="notice" role="status" hidden></p>
      <div class="map-layout">
        <div class="map-column">
          <div class="map-controls"><span class="map-legend"><span aria-hidden="true"></span> Approximate barangay pins</span>
            <button class="button outline" type="button" id="map-reset" disabled>Reset map view</button></div>
          <div class="map-stage" id="map-stage" role="region" aria-label="Interactive Caraga monitoring map" aria-describedby="map-help"></div>
          <p class="hint" id="map-help">Drag to pan. Use the zoom buttons or select a numbered group. Pin locations represent barangays and do not identify farms.</p>
          <p id="map-tiles-feedback" class="hint" role="status" hidden></p>
        </div>
        <section class="map-results" aria-labelledby="map-results-title">
          <h2 id="map-results-title">Reporting areas</h2>
          <p class="hint" id="map-count" role="status"></p>
          <div class="map-area-list" id="map-areas"></div>
          <div id="map-area-detail" aria-live="polite"></div>
        </section>
      </div>
    </section>`;

  const form = main.querySelector('form');
  const submit = form.querySelector('button[type=submit]');
  const exportButton = form.querySelector('#map-export');
  const exportFeedback = main.querySelector('#map-export-feedback');
  const feedback = main.querySelector('#map-feedback');
  const tileFeedback = main.querySelector('#map-tiles-feedback');
  const stage = main.querySelector('#map-stage');
  const count = main.querySelector('#map-count');
  const list = main.querySelector('#map-areas');
  const detail = main.querySelector('#map-area-detail');
  const reset = main.querySelector('#map-reset');
  const reportList = profile.role === 'administrator' ? '/administrator/reports' : '/technician/reports';
  let regions;
  let mapView;
  let markerLayer;
  let areas = [];
  let selected = -1;
  let visibleAreas = listPageSize;
  let filters = new URLSearchParams();
  let mapRequest = 0;
  let detailRequest = 0;
  let pins = new Map();

  function selectedFilters() {
    return new URLSearchParams([...new FormData(form)]
      .map(([name, value]) => [name, value.trim()]).filter(([, value]) => value));
  }

  function areaQuery(area) {
    const query = new URLSearchParams(filters);
    if (area.municipalityCode) query.set('municipality', area.municipalityCode);
    if (area.barangayCode || area.id) query.set('barangay', area.barangayCode || area.id);
    if (area.match === 'pending') query.set('manual', area.barangay);
    return query;
  }

  function drawAreas() {
    list.innerHTML = areas.length ? areas.slice(0, visibleAreas).map((area, index) =>
      `<button type="button" class="button outline map-area-button" data-area="${index}" aria-pressed="${selected === index}">
        <span><strong>${escapeHtml(area.barangay)}</strong><small>${escapeHtml(area.municipality || pinLabel(area))}</small>
        ${area.match === 'pending' ? '<small>Location verification needed</small>' : ''}</span>
        <span class="map-area-number">${number.format(area.report_count)}</span></button>`).join('')
      + (areas.length > visibleAreas ? '<button type="button" class="button quiet" id="more-map-areas">Show more areas</button>' : '')
      : '<p class="muted">No authorized reports match these filters.</p>';
  }

  async function selectArea(index, popup = null) {
    const area = areas[index];
    if (!area) return;
    const request = ++detailRequest;
    selected = index;
    for (const button of list.querySelectorAll('[data-area]')) button.setAttribute('aria-pressed', String(Number(button.dataset.area) === index));
    const query = areaQuery(area);
    const link = `<a class="text-link" href="${reportList}?${escapeHtml(query.toString())}">Open filtered reports ${icon('arrow')}</a>`;
    const title = `<h3>${escapeHtml(area.barangay)}</h3><p class="hint">${escapeHtml(area.municipality || '')}
      ${area.municipality ? ' · ' : ''}${pinLabel(area)} · ${countLabel(area.report_count, 'report')}</p>`;
    const loadingContent = loading('Loading area reports…');
    const display = (content) => {
      detail.innerHTML = '<div class="map-selected">' + title + content + link + '</div>';
      if (popup) popup.setContent(title + content + link);
    };
    display(loadingContent);
    if (matchMedia('(max-width: 600px)').matches) {
      if (popup) mapView.map.closePopup();
      openSheet('Reporting area', detail, list.querySelector('[data-area="' + index + '"]'));
    }
    try {
      const { incidents } = await api('/api/incidents?' + query);
      if (request === detailRequest) display(caseLinks(incidents));
    } catch (error) {
      if (request === detailRequest) display('<p class="notice error">' + escapeHtml(error.message) + '</p>');
    }
  }

  function drawPins() {
    if (!markerLayer) return;
    const { L, map } = mapView;
    map.closePopup();
    markerLayer.clearLayers();
    pins = new Map();
    const markers = areas.flatMap((area, index) => {
      if (!canPin(area)) return [];
      const label = area.label + ', ' + countLabel(area.report_count, 'report') + '. Approximate barangay location.';
      const marker = L.marker([area.latitude, area.longitude], {
        title: label, alt: label, reportCount: Number(area.report_count),
        icon: L.divIcon({ className: 'report-pin', html: number.format(area.report_count), iconSize: [42, 42] }),
      });
      marker.bindPopup('Loading area reports…', { maxWidth: 280 });
      marker.on('popupopen', (event) => selectArea(index, event.popup));
      pins.set(index, marker);
      return [marker];
    });
    markerLayer.addLayers(markers);
  }

  async function load() {
    const request = ++mapRequest;
    detailRequest++;
    selected = -1;
    visibleAreas = listPageSize;
    detail.replaceChildren();
    list.innerHTML = loading('Loading reporting areas…');
    count.textContent = '';
    notice(feedback);
    try {
      const result = await api('/api/monitoring?' + filters);
      if (request !== mapRequest) return;
      areas = result.areas;
      const mapped = areas.filter(canPin).length;
      count.textContent = countLabel(areas.length, 'area') + ' · ' + number.format(mapped) + ' mapped';
      if (result.truncated) notice(feedback, 'Showing the first 2,000 areas. Narrow the filters to see a smaller set.', 'warning');
      else if (areas.length > mapped) notice(feedback, 'Areas without verified barangay coordinates remain in the list.');
      drawAreas();
      drawPins();
    } catch (error) {
      if (request !== mapRequest) return;
      areas = [];
      drawPins();
      notice(feedback, error.message, 'error');
      list.innerHTML = '<button type="button" class="button outline" id="retry-map-reports">Retry loading reports</button>';
    } finally {
      if (request === mapRequest && submit.disabled) busy(submit, false);
    }
  }

  function changeCities() {
    const choices = form.elements.province.value
      ? municipalityOptions(regions, form.elements.province.value) : regions.municipalities;
    form.elements.municipality.replaceChildren(new Option('All cities and towns', ''),
      ...choices.map((item) => new Option(item.name, item.code)));
  }

  list.addEventListener('click', (event) => {
    if (event.target.closest('#retry-map-reports')) return load();
    if (event.target.closest('#more-map-areas')) {
      const firstNew = visibleAreas;
      visibleAreas += listPageSize;
      drawAreas();
      list.querySelector('[data-area="' + firstNew + '"]')?.focus();
      return;
    }
    const index = Number(event.target.closest('[data-area]')?.dataset.area);
    if (!areas[index]) return;
    const pin = pins.get(index);
    if (pin) markerLayer.zoomToShowLayer(pin, () => { if (pins.get(index) === pin) pin.openPopup(); });
    else { mapView?.map.closePopup(); selectArea(index); }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    const next = selectedFilters();
    if (next.toString() === filters.toString()) return;
    filters = next;
    main.querySelector('#map-filter-count').textContent = filters.size ? '(' + filters.size + ')' : '';
    if (matchMedia('(max-width: 1000px)').matches) {
      const disclosure = form.closest('details');
      disclosure.open = false;
      disclosure.querySelector('summary').focus();
    }
    busy(submit, true, 'Loading…');
    mapView?.focus(filters.get('municipality') || filters.get('province') || '');
    load();
  });
  form.querySelector('#map-clear').addEventListener('click', () => {
    form.reset();
    main.querySelector('#map-filter-count').textContent = '';
    if (regions) changeCities();
    filters = new URLSearchParams();
    mapView?.focus();
    load();
  });
  exportButton.addEventListener('click', async () => {
    const downloadFilters = selectedFilters();
    busy(exportButton, true, 'Exporting…');
    notice(exportFeedback);
    try {
      const response = await fetch('/api/monitoring/export?' + downloadFilters, {
        credentials: 'same-origin', cache: 'no-store', signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || 'The reports could not be exported.');
      }
      const url = URL.createObjectURL(await response.blob());
      Object.assign(document.createElement('a'), { href: url, download: 'cropwatch-monitoring-reports.csv' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      notice(exportFeedback, error.message, 'error');
    } finally {
      busy(exportButton, false);
    }
  });
  reset.addEventListener('click', () => mapView?.focus());

  loadCaraga().then((catalog) => {
    regions = catalog;
    for (const area of locationGroups(catalog)) form.elements.province.add(new Option(area.name.replace(/^City of /, ''), area.code));
    changeCities();
    form.elements.province.addEventListener('change', changeCities);
  }).catch(() => {
    form.elements.province.options[0].textContent = 'Province directory unavailable';
    form.elements.municipality.options[0].textContent = 'Municipality directory unavailable';
  });
  createCaragaMap(stage, tileFeedback, { clustering: true }).then((view) => {
    mapView = view;
    markerLayer = view.L.markerClusterGroup({
      maxClusterRadius: 48, showCoverageOnHover: false, animate: false,
      iconCreateFunction(group) {
        const total = group.getAllChildMarkers().reduce((sum, pin) => sum + pin.options.reportCount, 0);
        return view.L.divIcon({ className: 'report-cluster', html: number.format(total), iconSize: [46, 46] });
      },
    }).addTo(view.map);
    reset.disabled = false;
    drawPins();
  }).catch(() => {
    stage.innerHTML = '<p class="map-unavailable">The map could not load. Use the reporting areas list to open reports.</p>';
  });
  void load();
}
