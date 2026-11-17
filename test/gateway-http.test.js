import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import express from 'express';
import { gatewayRoutes } from '../src/routes/field-tools.js';
import { credentialHash, gatewaySignature } from '../src/station-signature.js';

test('gateway receives the signed raw body with its station and rejects tampering before ingestion', async t => {
  const station = '00000000-0000-4000-8000-000000000111';
  const nonce = '00000000-0000-4000-8000-000000000222';
  const key = credentialHash('cws_'+'1'.repeat(64));
  const data = Buffer.from('{"readings":[]}');
  assert.equal(gatewaySignature(key,station,'1794827000',nonce,data),
    '81f0f76c75f9d5619a37ea66e0072864a3ebaed061645b5ecf0b4e73b2ae3d79');
  const app = express();
  let calls = 0;
  app.use(express.json({ verify(req, res, bytes) { req.gatewayBytes = bytes; } }), gatewayRoutes({fieldSensors:true}, {
    service:{ async rpc(name, input) {
      if (name === 'cw_station_verify_key') return {data:input.p_id === station ? key : null};
      assert.equal(name,'cw_station_ingest_signed');
      assert.equal(input.p_id,station);
      calls++;
      return {data:3};
    } },
  }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({message:error.message}));
  const listener = app.listen(0,'127.0.0.1');
  t.after(() => listener.close());
  await new Promise(resolve => listener.once('listening',resolve));
  const origin = 'http://127.0.0.1:' + listener.address().port;
  const stamp = String(Math.floor(Date.now()/1000));
  const headers = {'content-type':'application/json','x-cw-timestamp':stamp,'x-cw-nonce':nonce,
    'x-cw-signature':gatewaySignature(key,station,stamp,nonce,data)};
  const send = (id, body, auth = headers) => fetch(origin + '/stations/' + id + '/readings',{method:'POST',body,headers:auth});
  assert.equal((await send(station,data)).status,200);
  assert.equal((await send(station,'{"readings":[], "power_percent":12}')).status,401);
  assert.equal((await send(randomUUID(),data)).status,401);
  assert.equal((await send(station,data,{...headers,'x-cw-timestamp':'1794827000'})).status,401);
  assert.equal(calls,1);
});
