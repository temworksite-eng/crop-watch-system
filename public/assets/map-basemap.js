// Public OSM tiles are for ordinary interactive viewing. No offline download or prefetch.
// To change providers, update this URL, attribution, and Express img-src together.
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
  let failures = 0;
  let deadline;
  let showingStreet = false;

  function fallback(message = 'Geographic fallback is showing. Street labels are unavailable. Use the area list to continue.') {
    showingStreet = false;
    clearTimeout(deadline);
    map.removeLayer(tile);
    stage.dataset.basemap = 'fallback';
    feedback.replaceChildren(document.createTextNode(message + ' '));
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'button outline';
    retry.textContent = 'Retry street map';
    retry.addEventListener('click', street);
    feedback.append(retry);
    feedback.hidden = false;
  }
  function street() {
    if (showingStreet) return;
    showingStreet = true;
    failures = 0;
    stage.dataset.basemap = 'loading';
    feedback.hidden = false;
    feedback.textContent = 'Loading the street basemap… The reporting areas list is available below.';
    deadline = setTimeout(() => fallback('Street tiles did not finish loading. The geographic fallback and area list are available.'), 15000);
    tile.addTo(map);
  }
  tile.on('tileerror', () => { failures++; });
  tile.on('load', () => {
    if (!showingStreet) return;
    clearTimeout(deadline);
    if (failures) return fallback('Some street tiles could not load. The geographic fallback and area list are available.');
    stage.dataset.basemap = 'street';
    feedback.textContent = 'Street basemap selected. If tiles are blank or show an access notice, choose Geographic map.';
    feedback.hidden = false;
  });
  map.on('unload', () => clearTimeout(deadline));
  street();
  return { street, fallback };
}
