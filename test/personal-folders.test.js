import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { personalRoutes } from '../src/routes/personal.js';

test('folder endpoints scope every operation to the session and require deliberate removal', async t => {
  const app = express();
  const actor = randomUUID(), id = randomUUID(), stranger = randomUUID();
  const calls = [];
  const clients = { service:{rpc:async (name,args) => {
    calls.push({name,args});
    return {data:name==='cw_personal_items' ? Array.from({length:26},()=>({id})) : {folder:args.p_to}};
  }} };
  function session(req,res,next) {
    if (!req.headers.authorization) return res.sendStatus(401);
    req.actor={id:actor};
    next();
  }
  app.use(express.json());
  const routes=personalRoutes(clients,session,'101');
  app.use('/api/mobile',routes);
  app.use('/api',routes);
  app.use((error,req,res,next)=>res.sendStatus(error.status||500));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await new Promise(resolve=>server.once('listening',resolve));
  for (const prefix of ['/api','/api/mobile']) {
    const url='http://127.0.0.1:'+server.address().port+prefix+'/folders';
    const headers={authorization:'isolated','content-type':'application/json'};
    assert.equal((await fetch(url+'?folder=archive')).status,401);
    const data=await (await fetch(url+'?folder=trash&page=2&owner='+stranger,{headers})).json();
    assert.equal(data.items.length,25);
    assert.equal(data.more,true);
    assert.deepEqual(calls.at(-1).args,{p_actor:actor,p_page:'101',p_offset:25,p_folder:'trash'});
    assert.equal((await fetch(url+'?folder=removed',{headers})).status,422);
    const move=changes=>fetch(url,{method:'POST',headers,body:JSON.stringify({
      kind:'report',id,actor:stranger,from:'trash',to:'removed',...changes,
    })});
    const count=calls.length;
    for (const invalid of [{},{confirmed:'true'},{confirmed:true,from:'active'},{confirmed:true,thread:stranger},
      {confirmed:true,id:'invalid'},{confirmed:true,kind:'account'}]) assert.equal((await move(invalid)).status,422);
    assert.equal(calls.length,count);
    assert.equal((await move({confirmed:true})).status,200);
    assert.deepEqual(calls.at(-1).args,{p_actor:actor,p_page:'101',p_thread:id,p_item:id,p_kind:'report',p_from:'trash',p_to:'removed'});
  }
});
