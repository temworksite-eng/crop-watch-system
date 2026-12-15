import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { fieldRoutes } from '../src/routes/field-tools.js';
import { incidentRoutes } from '../src/routes/incidents.js';

test('map downloads use the same filters and authorized scope as the map', async t => {
  const app = express();
  const areas = {
    administrator: [{ name: 'Ampayon', municipality_code: '1630400000', barangay_code: '1630400007', report_count: 4 }],
    technician: [{ name: '=2+2', municipality_code: '1630400000', report_count: 1 }],
  };
  const reports = Object.fromEntries(['administrator', 'technician', 'farmer'].map(role => [role,
    Array.from({ length: 54 }, (_, index) => ({
      reference_number: role + '-' + (index + 1), crop: 'Rice', status: 'Verified',
      municipality_code: '1630400000', barangay_name: 'Ampayon', created_at: '2026-11-25T00:00:00Z',
    })).concat({ reference_number: 'Different status', status: 'Submitted' })]));
  const monitoringCalls = [];
  const requireSession = (req, res, next) => {
    const role = req.get('X-Test-Role');
    if (!Object.hasOwn(reports, role)) return res.sendStatus(401);
    req.actor = { role };
    req.db = {
      rpc(name, filters) {
        assert.equal(name, 'cw_monitoring');
        monitoringCalls.push({ role, filters });
        const rows = filters.p_crop === 'large' ? Array(2001).fill(areas[role][0]) : areas[role];
        return { range: async (from, to) => ({ data: rows.slice(from, to + 1) }) };
      },
      from(table) {
        assert.equal(table, 'incidents');
        let rows = reports[role];
        const query = {
          select() { return query; },
          order() { return query; },
          eq(field, value) { rows = rows.filter(row => row[field] === value); return query; },
          range: async (from, to) => ({ data: rows.slice(from, to + 1), count: rows.length }),
          limit: async max => ({ data: rows.slice(0, max), count: rows.length }),
        };
        return query;
      },
    };
    next();
  };
  app.use('/api', incidentRoutes(undefined, requireSession));
  app.use('/api/mobile', fieldRoutes({}, requireSession, {}));
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const request = (path, role) => fetch('http://127.0.0.1:' + server.address().port + path,
    role ? { headers: { 'X-Test-Role': role } } : undefined);

  assert.equal((await request('/api/monitoring/export')).status, 401);
  assert.equal((await request('/api/monitoring/export', 'farmer')).status, 403);
  assert.equal(monitoringCalls.length, 0);
  const filters = '?crop=Rice&status=Verified&province=1630400000&municipality=1630400000';
  for (const role of ['administrator', 'technician']) {
    const { areas: onMap } = await (await request('/api/monitoring' + filters, role)).json();
    assert.equal(onMap[0].report_count, areas[role][0].report_count);
    const response = await request('/api/monitoring/export' + filters, role);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Disposition').replaceAll('"', ''), 'attachment; filename=cropwatch-monitoring-areas.csv');
    assert.match(response.headers.get('Content-Type'), /^text\/csv/);
    const csv = await response.text();
    assert.equal(csv.split('\r\n').length, 2);
    assert.match(csv, /"Barangay","Location match","Report count"/);
    assert.ok(csv.endsWith('"' + onMap[0].report_count + '"'));
    assert.ok(csv.includes(role === 'technician' ? "\"'=2+2\",\"Needs location verification\"" : '"Ampayon","PSGC barangay"'));
  }
  assert.deepEqual(monitoringCalls.map(call => call.filters),
    Array(4).fill({ p_crop: 'Rice', p_status: 'Verified', p_province: '1630400000', p_municipality: '1630400000' }));
  assert.equal((await request('/api/monitoring/export?crop=large', 'administrator')).status, 422);
  assert.equal((await request('/api/monitoring/export?status=invalid', 'administrator')).status, 422);

  for (const role of Object.keys(reports)) {
    const { items } = await (await request('/api/mobile/map-reports?status=Verified', role)).json();
    assert.equal(items.length, 50);
    const response = await request('/api/mobile/map-reports/export?status=Verified', role);
    assert.equal(response.status, 200);
    const { csv } = await response.json();
    assert.equal(csv.split('\r\n').length, 55);
    assert.ok(csv.includes('"' + role + '-54"'));
    assert.doesNotMatch(csv, /Different status/);
    assert.ok(Object.keys(reports).filter(other => other !== role).every(other => !csv.includes(other + '-')));
  }
  assert.equal((await request('/api/mobile/map-reports/export')).status, 401);
  reports.farmer = Array(501).fill(reports.farmer[0]);
  assert.equal((await request('/api/mobile/map-reports/export', 'farmer')).status, 422);
});
