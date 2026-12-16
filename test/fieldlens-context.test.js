import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import express from 'express';
import sharp from 'sharp';
import { readConfig } from '../src/config.js';
import { municipalities } from '../src/geography.js';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { createContext } from '../src/fieldlens/context.js';
import history from '../src/fieldlens/data/history.json' with { type:'json' };
import { predict, outlook } from '../src/fieldlens/outlook.js';
import { monthAt, download } from '../src/fieldlens/providers.js';
import { decodeImage, imageUrl, mapPng, measure } from '../src/fieldlens/satellite.js';
import { areaWeather, bulletinUrl, parseBulletin } from '../src/fieldlens/weather.js';
import { areaChoices, changeInMean } from '../public/assets/fieldlens-environment.js';

const butuan = '1630400000', bayugan = '1600301000', cabadbaran = '1600203000';
const now = new Date('2026-12-16T01:00:00Z');
const headers = 'Forecast Area Agri-Weather Winds Temperature Relative Humidity Leaf Wetness Lowland Upland';
const row = (area, text) => '<tr>' + [area, text, 'Light','22 – 36','19 – 30','60 – 98','0 – 4']
  .map(cell => '<td class="text-center">' + cell + '</td>').join('') + '</tr>';
const html = `<div id="farm-weather-forecast">
  <h5>Issued at: 7:00 AM Wednesday, December 16, 2026</h5>
  <h5>Valid until: 7:00 AM Thursday, December 17, 2026</h5>
  <table><thead>${headers}</thead><tbody>
  ${row('Manila and the rest of the country','Cloudy')}
  ${row('Caraga Region, and Davao Region','Isolated rain')}
  ${row('Agusan del Norte','Rain<br>showers')}
  </tbody></table></div>`;
const archive = name => readFile(new URL('../src/fieldlens/data/' + name + '.png', import.meta.url));

test('PAGASA uses Philippine dates, the most specific area and only the current bulletin', () => {
  const data = parseBulletin(html);
  assert.equal(new Date(data.issued).toISOString(),'2026-12-15T23:00:00.000Z');
  assert.equal(areaWeather(data, butuan, data.issued).forecast, 'Rain showers');
  assert.equal(areaWeather(data, bayugan, +now).forecast, 'Isolated rain');
  const city = parseBulletin(html.replace('Caraga Region', 'Butuan City'));
  assert.equal(areaWeather(city, butuan, +now).forecast, 'Isolated rain');
  assert.equal(areaWeather(data, butuan, data.expires), null);
  assert.equal(areaWeather(data, butuan, data.issued-1), null);
  assert.equal(areaWeather(data, 'unknown', +now), null);
  for (const broken of [html.replace('7:00 AM','13:00 AM'),html.replace('December 17','December 32'),
    html.replace('Lowland','Cloud'),html.replace('<td class="text-center">Light</td>',''),'']) {
    assert.equal(parseBulletin(broken), null);
  }
  const national = parseBulletin(html.replace('Caraga Region','Ilocos Region'));
  assert.equal(areaWeather(national, bayugan, +now).forecast, 'Cloudy');
  const ambiguous = parseBulletin(html.replace('Agusan del Norte','Caraga'));
  assert.equal(areaWeather(ambiguous, butuan, +now), null);
  assert.equal(areaWeather(parseBulletin(html.replace('Caraga Region','Caraga except Agusan del Sur')), bayugan, +now), null);
});

test('coverage, area clipping, dates and means agree with the archived satellite rasters', async () => {
  const catalog = JSON.parse(await readFile(new URL('../public/assets/geography/caraga.json',import.meta.url)));
  const areas = areaChoices(catalog);
  assert.equal(areas.length,73);
  assert.equal(new Set(areas.map(c => c.label)).size,73);
  assert.equal(Object.keys(history.series).length,73);
  for (const [name, offset] of [['previous',-2],['latest',-1]]) {
    const grid = await decodeImage(await archive(name));
    for (const code of municipalities.keys()) {
      const {mean, coverage} = measure(grid,code);
      assert.equal(mean, history.series[code].at(offset));
      assert.ok(mean === null || coverage >= 65 && coverage <= 100 && mean <= 1 && mean > 0);
    }
    const map = await mapPng(grid,butuan);
    const metadata = await sharp(Buffer.from(map.split(',')[1],'base64')).metadata();
    assert.equal(metadata.width,192);
    assert.equal(metadata.hasAlpha,true);
  }
  assert.equal(changeInMean([{ mean:null }, { mean:0.6 }]),null);
  assert.equal(changeInMean([{ mean:0.6 }, { mean:0.54 }]),'-0.060');
  assert.equal(history.series[butuan][135],null); // GIBS has no April 2025 composite.
});

test('malformed, missing, transparent and unknown pixels cannot produce observations', async () => {
  await assert.rejects(decodeImage(Buffer.from('bad image')));
  const blank = async (width, background) => sharp({create:{width,height:384,channels:4,background}}).png().toBuffer();
  await assert.rejects(decodeImage(await blank(128,'#095944')));
  for (const color of ['#f1ecec00','#ff00ff']) {
    const grid = await decodeImage(await blank(256,color));
    assert.deepEqual(measure(grid,butuan),{mean:null,coverage:0});
  }
  const grid = await decodeImage(await archive('latest'));
  grid.fill(0,0,grid.length-1);
  assert.equal(measure(grid,butuan).mean,null);
});

test('rolling forecasts cannot see future observations and lose eligibility on ties, poor scores or gaps', () => {
  const series = history.series[butuan];
  const expected = predict(series,120);
  assert.ok(expected > 0 && expected < 1);
  assert.equal(predict(series.slice(0,119),120),expected);
  assert.equal(predict(series.with(119,1).with(120,0).with(125,0),120),expected);
  assert.equal(outlook(series.with(-1,null)).reason,'coverage');
  assert.equal(outlook(Array(160).fill(0.5)).reason,'accuracy');
  assert.equal(outlook(series.slice(0,92)).reason,'history');
  let accepted = 0;
  for (const observations of Object.values(history.series)) {
    const result = outlook(observations);
    if (result.reason) assert.equal(result.value, undefined);
    else {
      accepted++;
      assert.ok(result.months >= 24 && result.error < result.baseline);
      assert.ok(result.value >= 0 && result.value <= 1);
    }
  }
  if (history.end === '2026-11') {
    assert.equal(accepted,48);
    assert.equal(outlook(series).months,33);
    assert.equal(outlook(history.series[cabadbaran]).reason,'accuracy');
  }
});

test('shared public inputs contain no user fields and expire even in a running process', async () => {
  let clock = now;
  const calls = [];
  const context = createContext(async url => {
    calls.push(url);
    if (url === bulletinUrl) return Buffer.from(html);
    throw new Error('Unavailable');
  }, () => clock);
  assert.equal(await context('not-a-code'),null);
  assert.deepEqual(calls,[]);
  const [city, other] = await Promise.all([context(butuan),context(bayugan)]);
  assert.deepEqual(calls,[bulletinUrl]);
  assert.equal(city.weather.area,'Agusan del Norte');
  assert.notEqual(city.weather.area, other.weather.area);
  assert.notEqual(city.vegetation.observations[0].image, other.vegetation.observations[0].image);
  assert.deepEqual(city.vegetation.observations.map(o => o.month),['2026-10','2026-11']);
  assert.equal(city.vegetation.outlook.month,'2027-01');
  clock = new Date('2026-12-16T23:00:00Z');
  assert.equal((await context(butuan)).weather,null);
  assert.equal(calls.length,2);
  clock = new Date('2026-12-31T16:00:00Z');
  assert.equal(monthAt(clock),'2027-01');
  const next = await context(butuan);
  assert.equal(next.vegetation.outlook.reason,'coverage');
  assert.equal(next.vegetation.observations[1].month,'2026-12');
  assert.equal(next.vegetation.observations[1].image,null);
  assert.equal(next.vegetation.observations[0].month,'2026-11');
  assert.equal(calls.at(-1),imageUrl('2026-12'));
});

test('future composites refresh from GIBS even with a PAGASA outage, without shifting the comparison dates', async () => {
  const calls = [];
  const context = createContext(async url => {
    calls.push(url);
    if (url === bulletinUrl) throw Error('Offline');
    return archive('latest');
  }, () => new Date('2027-02-02'));
  const [a,b] = await Promise.all([context(butuan),context(cabadbaran)]);
  assert.deepEqual(calls.sort(),[bulletinUrl,imageUrl('2026-12'),imageUrl('2027-01')].sort());
  assert.equal(a.weather,null);
  assert.equal(b.vegetation.observations[1].month,'2027-01');
  assert.equal(a.vegetation.outlook.month,'2027-03');
  assert.ok(a.vegetation.observations.every(o => o.image && o.mean > 0));
});

test('the provider client bounds response size, blocks redirects and uses a timeout', async t => {
  t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal instanceof AbortSignal);
    return new Response(Buffer.alloc(1_000_001));
  });
  await assert.rejects(download(bulletinUrl), /too large/);
});

test('both API prefixes limit context to signed-in CropWatch roles and support rollback', async t => {
  const app = express();
  const nativeFetch = globalThis.fetch;
  t.mock.method(globalThis,'fetch',async () => new Response(null,{status:503}));
  const session = (req,res,next) => {
    if (!req.headers.role) return res.sendStatus(401);
    req.actor = {role:req.headers.role};
    next();
  };
  const routes = fieldRoutes(readConfig({}),session);
  app.use('/api/mobile',routes);
  app.use('/api',routes);
  app.use('/off',fieldRoutes(readConfig({CROPWATCH_FIELDLENS_CONTEXT:'0'}),session));
  app.use((error,req,res,next) => res.sendStatus(error.status || 500));
  const server = app.listen(0,'127.0.0.1');
  t.after(() => server.close());
  await once(server,'listening');
  const call = (prefix, role, code=butuan) => nativeFetch('http://127.0.0.1:' + server.address().port + prefix + '/fieldlens/context/' + code, {headers: {role}});
  assert.equal((await call('/off','administrator')).status,404);
  for (const prefix of ['/api','/api/mobile']) {
    assert.equal((await call(prefix,'')).status,401);
    assert.equal((await call(prefix,'visitor')).status,403);
    assert.equal((await call(prefix,'farmer','unknown')).status,404);
    for (const role of ['farmer','technician','administrator']) {
      const response = await call(prefix,role);
      assert.equal(response.status,200);
      assert.equal(response.headers.get('cache-control'),'no-store');
      const result = await response.json();
      assert.deepEqual(Object.keys(result).sort(),['area','code','vegetation','weather']);
      assert.equal(result.weather,null);
    }
  }
});
