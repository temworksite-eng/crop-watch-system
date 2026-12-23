import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { once } from 'node:events';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { conversationRoutes } from '../src/routes/conversations.js';
import { personalRoutes } from '../src/routes/personal.js';

test('chat actions use the source thread, current access and private per-role pins', async t => {
  const db=new PGlite();
  t.after(()=>db.close());
  const source=await readFile(new URL('database.test.js',import.meta.url),'utf8');
  await db.exec(source.match(/const baseSql = \x60([\s\S]*?)\x60;/)[1]);
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for (const file of (await readdir(dir)).sort()) await db.exec(await readFile(new URL(file,dir),'utf8'));
  const people={};
  for (const role of ['farmer','technician','administrator','stranger']) {
    const id=randomUUID(), sid=randomUUID();
    people[role]={id,sid,role:role==='stranger'?'farmer':role};
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{full_name:'Isolated actor',contact_phone:'+12025550101'}]);
    await db.query('update profiles set role=$1 where id=$2',[people[role].role,id]);
    await db.query('insert into auth.sessions values($1,$2)',[sid,id]);
  }
  const {farmer,technician,administrator}=people;
  const details={province_code:null,municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon'};
  const report=(await db.query('select * from cw_submit_report_media($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10::uuid[])',
    [farmer.id,randomUUID(),'a'.repeat(64),'Corn','2026-01-01','Not sure','Leaf damage near the creek',details,[],[]])).rows[0];
  for (const type of ['review','assign']) await db.query('select * from cw_case_action($1,$2,$3,$4,$5,$6,null,null,null,$7)',
    [administrator.id,report.id,randomUUID(),'c'.repeat(64),type,type==='assign'?technician.id:null,[]]);
  const thread=randomUUID();
  await db.query("insert into cropwatch_private.conversations(id,farmer_id,incident_id,technician_id,subject) values ($1,$2,$3,$4,'Follow-up')",[thread,farmer.id,report.id,technician.id]);
  const original=randomUUID(), other=randomUUID();
  await db.query("select cw_conversation_message($1,$2,$3,null,'message','Check the leaves',null)",[farmer.id,thread,original]);
  await db.query("select cw_conversation_message($1,$2,$3,'Other subject','message','Other thread',null)",[farmer.id,other,original]);
  const app=express();
  const clients={service:{async rpc(name,args) {
    const params=Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',');
    try {
      const data=await db.transaction(async tx=>{
        await tx.exec('set local role service_role');
        return (await tx.query('select '+name+'('+params+') as result',Object.values(args))).rows[0].result;
      });
      return {data};
    } catch(error) { return {error}; }
  }}};
  function session(req,res,next) {
    req.actor=people[req.get('role')];
    req.mobileBearer=req.originalUrl.startsWith('/mobile/');
    req.db={from(){return this;},select(){return this;},eq(){return this;},maybeSingle(){return {data:{phone:'+12025550101'}};}};
    next();
  }
  app.use(express.json());
  for(const prefix of ['/mobile','/web']) app.use(prefix,personalRoutes(clients,session),conversationRoutes(clients,session));
  app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,cause:err.cause?.message}));
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  async function request(role,path,body,status=200) {
    const prefix=role==='administrator'?'/web':'/mobile';
    const res=await fetch('http://127.0.0.1:'+server.address().port+prefix+path,{
      method:body?'POST':'GET',headers:{role,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const json=await res.json();
    assert.equal(res.status,status,role+' '+path+' '+JSON.stringify(json));
    return json;
  }
  const chat='/conversations/'+thread;
  const read=role=>request(role,chat+'?chat=1');
  const item={kind:'message',thread,id:original};
  await request('stranger','/pins',{...item,pinned:true},404);
  await request('stranger',chat+'/reactions',{id:original,emoji:'👍'},404);
  await request('farmer',chat+'/reactions',{id:original,emoji:'other'},422);
  await request('farmer','/pins',{...item,pinned:'true'},422);
  await request('farmer',chat+'/messages',{id:randomUUID(),text:'Bad target',reply:{id:original,thread:other}},404);
  for (const actor of [farmer,technician,administrator]) {
    const who=actor.role;
    const send=(path,body,status)=>request(who,path,body,status);
    const initial=await read(who);
    assert.deepEqual(initial.pins,[]);
    const note=(await db.query('select id from notifications where recipient_id=$1 and incident_id=$2 limit 1',[actor.id,report.id])).rows[0];
    for(const [kind,id] of [['report',report.id],['notification',note.id],['conversation',thread]]) {
      await send('/pins',{kind,id,pinned:true,owner:randomUUID()});
    }
    await db.transaction(async tx=>{
      await tx.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify({sub:actor.id,session_id:actor.sid,is_anonymous:false})]);
      await tx.exec('set local role authenticated');
      for (const [view,id] of [['cw_my_reports',report.id],['cw_my_alerts',note.id]]) {
        assert.ok((await tx.query('select pinned_at from '+view+' where id=$1',[id])).rows[0].pinned_at);
      }
    });
    const first=(await send('/conversations')).items[0];
    assert.ok(first.pinned_at);
    await send('/pins',{kind:'conversation',id:first.id,pinned:false});
    assert.equal((await send('/conversations')).items.some(c=>c.pinned_at),false);
    await send('/pins',{...item,pinned:true});
    assert.equal((await read(who)).pins[0].title,'Check the leaves');
    await send(chat+'/reactions',{id:original,emoji:'👍'});
    await send(chat+'/reactions',{id:original,emoji:'❤️'});
    const mine=(await read(who)).messages.find(m=>m.id===original && (m.conversation_id||thread)===thread);
    assert.deepEqual(mine.reactions,[{emoji:'❤️',count:1,mine:true}]);
    const reply={id:randomUUID(),text:'Following up',reply:{thread,id:original}};
    await send(chat+'/messages',reply,201);
    await send(chat+'/messages',reply,201);
    const replies=(await read(who)).messages.filter(m=>m.id===reply.id);
    assert.equal(replies.length,1);
    assert.equal(replies[0].quote,'Check the leaves');
    await send(chat+'/reactions',{id:original,emoji:null});
    await send('/folders',{...item,from:'active',to:'archive'});
    const hidden=await read(who);
    assert.deepEqual(hidden.pins,[]);
    assert.equal(hidden.messages.find(m=>m.id===reply.id).quote,null);
    await send('/pins',{...item,pinned:true},404);
    await send('/folders',{...item,from:'archive',to:'active'});
    assert.equal((await read(who)).messages.find(m=>m.id===reply.id).quote,'Check the leaves');
  }
});
