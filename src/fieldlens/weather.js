import { municipalities, provinces } from '../geography.js';

export const bulletinUrl = 'https://www.pagasa.dost.gov.ph/agri-weather';

function plain(html) {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&ndash;|&#8211;/gi, '–').replace(/\s+/g, ' ').trim();
}

function timestamp(text) {
  const m = text.match(/^(\d{1,2}):([0-5]\d)\s*([AP]M)\s+(?:[a-z]+,?\s+)?([a-z]+)\s+(\d{1,2}),?\s+(20\d\d)$/i);
  if (!m || +m[1] < 1 || +m[1] > 12) return NaN;
  const month = 'january february march april may june july august september october november december'.split(' ').indexOf(m[4].toLowerCase());
  const hour = +m[1] % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0);
  const local = new Date(Date.UTC(+m[6], month, +m[5], hour, +m[2]));
  return local.getUTCMonth() === month ? +local - 8 * 3600_000 : NaN;
}

export function parseBulletin(html) {
  const section = html.split(/id=["']farm-weather-forecast["']/i)[1]?.split(/<\/table>/i)[0];
  if (!section) return null;
  const [intro, table] = section.split(/<table\b/i);
  if (!table || !/Forecast Area.*Agri-Weather.*Winds.*Temperature.*Relative Humidity.*Leaf Wetness.*Lowland.*Upland/i.test(plain(table))) return null;
  const headings = [...intro.matchAll(/<h5\b[^>]*>(.*?)<\/h5>/gis)].map(m => plain(m[1]));
  const time = prefix => timestamp(headings.find(h => h.toLowerCase().startsWith(prefix))?.slice(prefix.length).trim() || '');
  const issued = time('issued at:'), expires = time('valid until:');
  if (!(expires > issued && expires - issued <= 36 * 3600_000)) return null;
  const rows = [];
  for (const row of table.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gis)) {
    const cells = [...row[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/gis)].map(cell => plain(cell[1]));
    if (!cells.length) continue;
    if (cells.length !== 7 || cells.some(c => !c || c.length > 600)) return null;
    const [area, forecast, wind, lowland, upland, humidity, wetness] = cells;
    rows.push({ area, forecast, wind, lowland, upland, humidity, wetness });
  }
  return rows.length ? { issued, expires, rows } : null;
}

export function areaWeather(bulletin, code, now) {
  const city = municipalities.get(code);
  if (!city || !bulletin || now < bulletin.issued || now >= bulletin.expires) return null;
  // Butuan is administratively independent, geographically in Agusan del Norte.
  const province = provinces.get(city.provinceCode)?.name || 'Agusan del Norte';
  const cityName = city.name.toLowerCase();
  const names = [[cityName, cityName.replace(/^city of (.+)$/, '$1 city')],
    [province.toLowerCase()], ['caraga', 'region xiii'], ['mindanao'], ['country', 'philippines']];
  let best = Infinity, selected = null;
  for (const row of bulletin.rows) {
    const area = row.area.toLowerCase();
    if (/\b(except|excluding|portions?|parts? of)\b/.test(area) &&
        names.flat().some(n => area.includes(n))) return null;
    const labels = area.split(/,|\band\b/).map(s => s.trim().replace(/^(?:the )?(?:rest of (?:the )?|whole (?:of )?(?:the )?)?/, '')
      .replace(/^caraga region$/, 'caraga').replace(/^dinagat islands? province$/, 'dinagat islands'));
    const rank = names.findIndex(aliases => aliases.some(name => labels.includes(name)));
    if (rank === -1 || rank > best) continue;
    selected = rank === best ? null : row;
    best = rank;
  }
  return selected && { ...selected, issued: new Date(bulletin.issued).toISOString(), expires: new Date(bulletin.expires).toISOString() };
}
