// Ordinary interactive OSM viewing only: no prefetch, offline download or proxy.
export const streetTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
};
export function verifiedBarangayPoint(area) {
  return area.match === 'catalog' && Number.isFinite(area.latitude) && Number.isFinite(area.longitude)
    && area.latitude >= 4 && area.latitude <= 22 && area.longitude >= 116 && area.longitude <= 128;
}
export function addStreetBasemap(L, map, feedback) {
  const stage = map.getContainer();
  const tile = L.tileLayer(streetTiles.url, {
    attribution: streetTiles.attribution, minZoom: 5, maxZoom: 18, maxNativeZoom: 19,
    updateWhenIdle: true, keepBuffer: 0, detectRetina: false,
    referrerPolicy: 'strict-origin-when-cross-origin',
  });
  let failures = 0, deadline, retryTimer, attempts = 0, pending = false, removed = false;
  function error() {
    pending = false; clearTimeout(deadline); stage.dataset.basemap = 'error';
    feedback.replaceChildren(document.createTextNode('Street map tiles are unavailable. Your reporting areas and report links are still available. '));
    const reload = document.createElement('button'); reload.type = 'button'; reload.className = 'button outline';
    reload.textContent = 'Reload map'; reload.addEventListener('click', () => { attempts = 0; street(); });
    feedback.append(reload); feedback.hidden = false;
    // One bounded recovery attempt; do not continuously retry a blocked provider.
    if (attempts < 2 && navigator.onLine) retryTimer = setTimeout(street, 5000);
  }
  function street() {
    if (removed || pending) return;
    clearTimeout(retryTimer); clearTimeout(deadline); pending = true; failures = 0; attempts++;
    stage.dataset.basemap = 'loading'; feedback.hidden = false;
    feedback.textContent = 'Loading the street map… The reporting areas list is available below.';
    deadline = setTimeout(error, 15000);
    if (map.hasLayer(tile)) tile.redraw(); else tile.addTo(map);
  }
  tile.on('tileerror', () => failures++);
  tile.on('load', () => {
    if (!pending) return;
    clearTimeout(deadline);
    if (failures) return error();
    pending = false; stage.dataset.basemap = 'street'; feedback.hidden = true;
  });
  const online = () => { if (stage.dataset.basemap === 'error') { attempts = 0; street(); } };
  addEventListener('online', online);
  map.on('unload', () => { removed = true; clearTimeout(deadline); clearTimeout(retryTimer); removeEventListener('online', online); });
  street(); return { street };
}
