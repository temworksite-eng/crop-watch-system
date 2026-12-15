import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { barangays } from '../src/geography.js';
import { digest } from '../src/photos.js';
import { incidentRoutes } from '../src/routes/incidents.js';
import { validateReport } from '../src/validation.js';
import { barangayNameRequired, barangayVerificationNote, inspectBarangay } from '../public/assets/location-data.js';

const butuan = '1630400000';
const buenavista = '1600201000';
const directory = [...barangays.values()];
const input = {
  submission_key: '36ca9221-a15e-4526-8dd5-aa64417b8662',
  province_code: butuan,
  municipality_code: butuan,
  crop: 'Rice',
  observed_on: '2025-02-28',
  description: 'Observed some marks on the sample leaves.',
};

test('observation end dates are optional and must fall between the start date and today', () => {
  const report = { ...input, barangay_name: 'Ampayon' };
  const singleDate = validateReport(report);
  assert.equal(Object.hasOwn(singleDate, 'observed_to'), false);
  assert.deepEqual(validateReport({ ...report, observed_to: '' }), singleDate);
  for (const date of ['2025-02-28', '2025-03-02']) {
    assert.equal(validateReport({ ...report, observed_to: date }).observed_to, date);
  }
  for (const date of ['2025-02-27', '2025-02-30', '9999-12-31', ['2025-03-02']]) {
    assert.throws(() => validateReport({ ...report, observed_to: date }), error =>
      error.status === 422 && Boolean(error.fields.observed_to));
  }
});

test('barangay selection matches within the municipality and keeps valid unmatched names for review', () => {
  const local = directory.filter(item => item.municipalityCode === butuan);
  const amp = inspectBarangay(local, '  Brgy.   ampayon  ');
  assert.equal(amp.match.code, '1630400007');
  assert.equal(amp.name, 'Ampayon');
  assert.ok(inspectBarangay(local, 'Bancasi', amp.match.code).error);

  for (const name of ['123456', 'Barangay', 'Brgy.', 'Bgy']) {
    const entry = inspectBarangay(local, name);
    assert.equal(entry.match, null);
    assert.equal(entry.incomplete, true, name);
  }
  for (const name of ['Sitio San José', 'Barangay 22']) {
    const entry = inspectBarangay(local, name);
    assert.equal(entry.match, null);
    assert.equal(entry.error, '');
    assert.equal(entry.incomplete, false, name);
  }
  assert.match(barangayVerificationNote(directory, buenavista, 'Brgy. Ampayon'), /another municipality/);
  assert.equal(barangayVerificationNote(directory, buenavista, 'Sitio Amihan'), 'This name will be sent for location verification.');
  const dapa = directory.filter(item => item.municipalityCode === '1606707000');
  assert.equal(inspectBarangay(dapa, 'Brgy. 1').match.name, 'Barangay 1');
});

test('the report API rejects incomplete new addresses while preserving existing submission receipts', async (t) => {
  let savedReport = null;
  let submitted;
  const lookup = { select: () => lookup, eq: () => lookup, maybeSingle: async () => ({ data: savedReport }) };
  const db = {
    from(table) {
      if (table === 'account_preferences') {
        const preferences = { select: () => preferences, eq: () => preferences,
          maybeSingle: async () => ({ data: { phone: '09123456789' } }) };
        return preferences;
      }
      assert.equal(table, 'incidents');
      return lookup;
    },
  };
  const receipt = { id: 'a6c29571-250a-44a8-a6b4-6581553edf00', reference_number: 'CW-1001', created_at: '2025-03-01T00:00:00Z' };
  const clients = { service: {
    storage: { from: () => ({}) },
    rpc: async (name, parameters) => {
      assert.equal(name, 'cw_submit_report_with_attachments');
      submitted = parameters;
      return { data: [receipt] };
    },
  } };
  const app = express();
  app.use(express.json());
  app.use(incidentRoutes(clients, (req, _res, next) => {
    req.actor = { id: 'address-test-farmer', role: 'farmer' };
    req.db = db;
    next();
  }));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message, fields: error.fields }));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const send = (body) => fetch(`http://127.0.0.1:${server.address().port}/incidents`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  const bareNumber = { ...input, barangay_name: '123456' };
  const invalid = await send(bareNumber);
  assert.equal(invalid.status, 422);
  assert.equal((await invalid.json()).fields.barangay_name, barangayNameRequired);
  assert.equal(submitted, undefined);

  // This payload was allowed before the new-address check. A retry still returns its receipt.
  savedReport = { ...receipt, submission_hash: digest(JSON.stringify([validateReport(bareNumber), null])) };
  const replay = await send(bareNumber);
  assert.equal(replay.status, 200);
  assert.deepEqual(await replay.json(), { report: receipt, replayed: true });
  const conflict = await send({ ...bareNumber, barangay_name: 'Sitio Amihan' });
  assert.equal(conflict.status, 409);

  savedReport = null;
  const pending = await send({
    ...input, province_code: '1600200000', municipality_code: buenavista, barangay_name: 'Ampayon', observed_to: '2025-03-02',
  });
  assert.equal(pending.status, 201);
  assert.equal(submitted.p_details.municipality_code, buenavista);
  assert.equal(submitted.p_details.barangay_code, null);
  assert.equal(submitted.p_details.barangay_name, 'Ampayon');
  assert.equal(submitted.p_details.observed_to, '2025-03-02');
});
