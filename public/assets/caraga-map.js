import { addStreetBasemap } from './map-basemap.js';

const vendor = '/assets/vendor/leaflet/';
const mapLimits = [[7.85, 124.75], [10.6, 127.05]];
let leaflet;
let cluster;
const geography = new Map();

function script(url) {
  return new Promise((resolve, reject) => {
    const node = document.createElement('script');
    node.src = url;
    node.onload = resolve;
    node.onerror = () => { node.remove(); reject(new Error('The interactive map could not load.')); };
    document.head.append(node);
  });
}

function stylesheet(url) {
  if (document.querySelector('link[href="' + url + '"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  document.head.append(link);
}

async function mapLibrary(clustering) {
  stylesheet(vendor + 'leaflet.css');
  leaflet ??= script(vendor + 'leaflet.js').catch((error) => { leaflet = null; throw error; });
  await leaflet;
  if (clustering) {
    stylesheet(vendor + 'MarkerCluster.css');
    cluster ??= script(vendor + 'leaflet.markercluster.js').catch((error) => { cluster = null; throw error; });
    await cluster;
  }
  return window.L;
}

function loadMapData(filename) {
  if (!geography.has(filename)) geography.set(filename, fetch('/assets/geography/' + filename).then((response) => {
    if (!response.ok) throw new Error('Caraga map data could not load.');
    return response.json();
  }).catch((error) => { geography.delete(filename); throw error; }));
  return geography.get(filename);
}

export async function createCaragaMap(stage, feedback, { clustering = false } = {}) {
  const L = await mapLibrary(clustering);
  const map = L.map(stage, {
    minZoom: 5, maxZoom: 18, scrollWheelZoom: false, maxBounds: [[3, 114], [23, 130]], maxBoundsViscosity: .7,
    attributionControl: false,
  });
  const credits = L.control.attribution({ prefix: false }).addTo(map);
  credits.addAttribution('<a href="https://data.humdata.org/dataset/cod-ab-phl">PSA / NAMRIA boundaries</a>');
  map.createPane('regionalContext').style.zIndex = '150';
  let selected = '';
  let outlines = null;
  const style = (feature) => {
    const province = feature.properties.kind === 'province';
    const highlight = feature.properties.code === selected;
    return {
      color: highlight ? '#824c1d' : province ? '#315a43' : '#739080',
      weight: highlight ? 2.8 : province ? 1.5 : .8,
      fillColor: highlight ? '#efc477' : '#b2c9a7',
      fillOpacity: highlight ? .2 : province ? .06 : .025,
      interactive: false,
    };
  };
  function fit(bounds, maxZoom) { map.fitBounds(bounds, { padding: [22, 22], maxZoom, animate: false }); }
  function focus(code = '') {
    selected = code;
    outlines?.setStyle(style);
    const target = outlines?.getLayers().find((layer) => layer.feature.properties.code === code);
    fit(target?.getBounds() || outlines?.getBounds() || mapLimits, target ? 12 : 9);
  }

  focus();
  const regionalStyles = {
    land: { color: '#a4b3a5', weight: 1, fillColor: '#f4f3e5', fillOpacity: 1 },
    river: { color: '#6898a4', weight: 2, opacity: .65 },
    road: { color: '#a27a49', weight: 1.15, opacity: .55 },
  };
  const national = loadMapData('philippines-outline.geojson').then((data) => {
    L.geoJSON(data, { pane: 'regionalContext', interactive: false,
      style: { color: '#738b7b', weight: 1, fillColor: '#f3f1e4', fillOpacity: 1 } }).addTo(map);
  });
  const drawContext = national.catch(() => {}).then(() => loadMapData('caraga-context.geojson')).then((data) => {
    L.geoJSON(data, { pane: 'regionalContext', interactive: false,
      style: (feature) => regionalStyles[feature.properties.kind] }).addTo(map);
    credits.addAttribution('<a href="https://www.naturalearthdata.com/about/terms-of-use/">Natural Earth</a>');
  });
  const drawOutlines = loadMapData('caraga-boundaries.geojson').then((data) => {
    outlines = L.geoJSON(data, { style, interactive: false }).addTo(map);
    focus(selected);
  });
  Promise.allSettled([national, drawContext, drawOutlines]).then((results) => {
    if (results.some((result) => result.status === 'rejected')) {
      feedback.textContent = 'Some geographic layers could not load. Use the reporting areas directory to continue.';
      feedback.hidden = false;
    }
  });
  const basemap = addStreetBasemap(L, map, feedback);
  const toolbar = document.createElement('div');
  toolbar.className = 'map-view-options';
  toolbar.setAttribute('role', 'group');
  toolbar.setAttribute('aria-label', 'Map view');
  for (const [label, action] of [
    ['Philippines', () => fit([[4.4, 116.8], [21.2, 126.8]], 6)],
    ['Caraga', () => focus()],
    ['Geographic map', () => basemap.fallback()],
  ]) {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'button outline'; button.textContent = label;
    button.addEventListener('click', action); toolbar.append(button);
  }
  stage.before(toolbar);
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(stage);
  return { L, map, focus };
}
