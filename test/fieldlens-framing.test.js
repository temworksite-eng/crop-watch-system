import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { readConfig } from '../src/config.js';
import { framingCopy, framingCards, framingRoot, instruction, sequence, submission, shot } from '../public/assets/fieldlens-framing.js';

test('Phase 14 is independently gated on both clients and requires an authenticated session',async t=>{
  const framing={APP_ORIGIN:'http://localhost:3000',CROPWATCH_FIELDLENS_FRAMING:'1'};
  assert.equal(readConfig(framing).fieldLensFraming,false);
  for(const enabled of [false,true]){
    const config=readConfig({...framing,CROPWATCH_FIELDLENS_REVIEW:'1',CROPWATCH_FIELDLENS_FRAMING:enabled?'1':'0'});
    assert.equal(config.fieldLensFraming,enabled);
    assert.equal(config.fieldLensStudy,false);
    const server=createApp(config).listen(0,'127.0.0.1');
    t.after(()=>server.close());
    if(!server.listening) await new Promise(resolve=>server.once('listening',resolve));
    const base='http://127.0.0.1:'+server.address().port;
    for(const api of ['/api','/api/mobile']){
      for(const endpoint of [framingRoot,'/incidents/'+randomUUID()+'/framing']){
        const res=await fetch(base+api+endpoint);
        assert.equal(res.status,enabled?401:404,api+endpoint);
      }
    }
  }
});

test('both capture orders send the same six fields, with bounded durations and no reference timing',()=>{
  for(const guidedFirst of [true,false]){
    const order=sequence(guidedFirst);
    assert.equal(order[0],'reference');
    assert.equal(order[1],guidedFirst?'guided':'ordinary');
    const frames=Object.fromEntries(order.map(key=>[key,shot('img-'+key,key==='ordinary'?0:1900000)]));
    const form=submission('trial',frames);
    assert.deepEqual(Object.fromEntries(form),{trial:'trial',referencePhoto:'img-reference',guidedPhoto:'img-guided',
      ordinaryPhoto:'img-ordinary',ordinary:'1',guided:'1800000'});
  }
});

test('all three languages separate uncertainty, marker fit and paired comparability',()=>{
  const data={pairs:10,farmers:9,guided:{yes:7,aligned:8,unsure:2,ms:8600},
    ordinary:{yes:5,aligned:4,unsure:1,ms:9000},both:4,neither:2,deltaMs:300};
  for(const lang of ['en','fil','ceb']){
    const c=framingCopy(lang);
    assert.ok(Object.values(c).every(value=>value.trim()));
    assert.equal(instruction(c,'ordinary'),c.repeat);
    assert.ok(instruction(c,'guided').includes(c.grid));
    assert.deepEqual(framingCards({pending:true},c),[{title:c.results,lines:[c.pending]}]);
    const [,ordinary,guided,paired]=framingCards(data,c);
    assert.ok(ordinary.lines[2].includes('4 / 10 (40.0%)'));
    assert.ok(guided.lines[0].includes('7 / 10 (70.0%)'));
    assert.ok(guided.lines[1].includes(c.no+' · 1'));
    assert.ok(guided.lines[1].includes(c.unsure+' · 2'));
    assert.ok(paired.lines[0].includes(c.onlyGuided+' · 3'));
    assert.ok(paired.lines[0].includes(c.onlyOrdinary+' · 1'));
    assert.ok(paired.lines[2].includes('0.3 s'));
  }
});
