import { readFile } from 'node:fs/promises';
import { municipalities, provinces } from '../geography.js';
import { download, monthAt } from './providers.js';
import { areaWeather, bulletinUrl, parseBulletin } from './weather.js';
import { decodeImage, imageUrl, mapPng, measure } from './satellite.js';
import { outlook } from './outlook.js';
import history from './data/history.json' with { type: 'json' };

const minute = 60_000;
const startOf = month => new Date(month + '-01T00:00:00+08:00');
const previous = monthAt(startOf(history.end), -1);

// Cache only regional public inputs. Simultaneous clients share a single upstream request.
function cache(load, lifetime, clock) {
  const entries = new Map();
  return key => {
    const now = +clock();
    for (const [name, entry] of entries) if (entry.until <= now) entries.delete(name);
    if (!entries.has(key)) {
      const entry = { until: Infinity };
      entry.task = Promise.resolve().then(() => load(key)).catch(() => null).then(value => {
        entry.until = +clock() + (value ? lifetime(value) : 2 * minute);
        return value;
      });
      entries.set(key, entry);
    }
    return entries.get(key).task;
  };
}

export function createContext(fetchBytes = download, clock = () => new Date()) {
  const weather = cache(async () => {
    const parsed = parseBulletin((await fetchBytes(bulletinUrl)).toString('utf8'));
    return parsed && parsed.issued <= +clock() && +clock() < parsed.expires ? parsed : null;
  }, value => Math.min(30 * minute, value.expires - clock()), clock);
  const image = cache(async month => {
    const packaged = month === history.end ? 'latest' : month === previous ? 'previous' : '';
    const bytes = packaged ? await readFile(new URL('./data/' + packaged + '.png', import.meta.url)) : await fetchBytes(imageUrl(month));
    const grid = await decodeImage(bytes);
    return grid.some(Boolean) ? grid : null;
  }, () => 360 * minute, clock);

  async function satellite(code, now) {
    // A bounded rolling window keeps old installations useful without bulk downloads.
    const end = monthAt(now, -1);
    const serial = month => Number(month.slice(0,4)) * 12 + Number(month.slice(5));
    const length = serial(end) - serial(history.start) + 1;
    if (length < 2) return null;
    const series = history.series[code].slice(0, length);
    const count = Math.max(2, Math.min(6, length - series.length));
    while (series.length < length) series.push(null);
    const months = Array.from({ length: count }, (_, i) => monthAt(now, i - count));
    const frames = await Promise.all(months.map(image));
    const readings = frames.map((grid, i) => {
      const sample = grid ? measure(grid, code) : { mean:null, coverage:null };
      series[length - count + i] = sample.mean;
      return { month:months[i], ...sample, grid };
    });
    const observations = await Promise.all(readings.slice(-2).map(async ({grid, ...reading}) => ({
      ...reading, image: reading.mean === null ? null : await mapPng(grid, code),
    })));
    return { observations, outlook: { month: monthAt(now, 1), ...outlook(series) } };
  }

  return async code => {
    const city = municipalities.get(code);
    if (!city) return null;
    const now = clock();
    const [bulletin, vegetation] = await Promise.all([weather('pagasa'), satellite(code, now).catch(() => null)]);
    return {
      code, area: [city.name, provinces.get(city.provinceCode)?.name].filter(Boolean).join(' · '),
      weather: areaWeather(bulletin, code, +clock()), vegetation,
    };
  };
}
export const fieldContext = createContext();
