import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { conversationRoutes, inboxEvents } from '../src/routes/conversations.js';
import { bantayRoutes } from '../src/routes/bantay.js';
import { drainMessenger, messengerWebhook } from '../src/messenger.js';
import relay from '../workers/messenger-relay.mjs';

test('signed Page messages, grouped admin history, realtime events and human replies', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const source = await readFile(new URL('database.test.js', import.meta.url), 'utf8');
  await db.exec(source.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const file of (await readdir(dir)).sort()) await db.exec(await readFile(new URL(file, dir), 'utf8'));
  const users = {};
  for (const role of ['administrator','farmer','technician']) {
    const id = randomUUID();
    users[role] = { id, role };
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)', [id, {full_name:'Same Name',contact_phone:'+12025550101'}]);
    await db.query('update profiles set role=$1 where id=$2', [role, id]);
  }
  const admin = users.administrator.id;
  const farmer = users.farmer.id;
  const tech = users.technician.id;
  await db.exec('set role authenticated');
  await assert.rejects(db.query("select cw_conversation_admin_search($1,'101',null,0,'','all')",[admin]), {code:'42501'});
  await db.exec('set role service_role');
  const service = {
    async rpc(name, args) {
      const params = Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',');
      const rows = ['cw_messenger_claim','cw_conversation_admin_media','cw_conversation_cases'].includes(name);
      try {
        const query = (rows ? 'select * from ' : 'select ') + name + '(' + params + ') as result';
        const result = await db.query(query,Object.values(args));
        return { data: rows ? result.rows : result.rows[0].result };
      } catch (error) { return { error }; }
    },
  };
  const meta = { inbox: true, assisted:true, appSecret:'a'.repeat(32), pageId:'101', version:'v27.0' };
  const events = inboxEvents();
  const app = express();
  const session = (req,res,next) => {
    req.actor = users[req.get('role') || 'administrator'];
    req.mobileBearer = req.get('fixture-mobile') === '1';
    req.db = {from(){return this;},select(){return this;},eq(){return this;},maybeSingle(){return {data:{phone:'+12025550101'}};}};
    next();
  };
  app.use('/webhook',messengerWebhook(meta,service,events.notify));
  app.use(express.json(),conversationRoutes({service},session,{page:meta.pageId,events}));
  app.use(bantayRoutes({},service,session));
  app.use((err,req,res,next)=>res.status(err.status || 500).json({ error:err.message,code:err.code }));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const base = 'http://127.0.0.1:'+server.address().port;
  const api = async (path = '',body,role='administrator',expected=body?201:200,mobile=false) => {
    const res = await fetch(base+'/conversations'+path,{method:body?'POST':'GET',headers:{role,'content-type':'application/json',...(mobile && {'fixture-mobile':'1'})},body:JSON.stringify(body)});
    const json = await res.json();
    assert.equal(res.status,expected,JSON.stringify(json.error));
    return json;
  };
  const send = async (psid,mid,text,timestamp=Date.now(),extra={}) => {
    const event = {sender:{id:psid},recipient:{id:'101'},timestamp,message:{mid,text,...extra}};
    const body = JSON.stringify({object:'page',entry:[{id:'101',messaging:[event]}]});
    const signature = createHmac('sha256',meta.appSecret).update(body).digest('hex');
    const response = await fetch(base+'/webhook',{method:'POST',body,headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+signature}});
    assert.equal(response.status,200);
  };
  const a = randomUUID(), b = randomUUID(), sharedMessageId = randomUUID();
  for (const id of [a,b]) await db.query("select cw_conversation_message($1,$2,$3,$4,'message',$5,null)",[farmer,id,sharedMessageId,id===a?'Brown leaves':'Maize','case '+id]);
  await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values ('101','202',$1,now()),('101','303',$2,now())",[farmer,tech]);
  assert.equal((await api()).items.length,1);
  await api('/events',undefined,'farmer',403);
  const stream = await fetch(base+'/conversations/events',{signal:AbortSignal.timeout(8000)});
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value),/ready/);
  const now = Date.now();
  await send('202','m1','Hello',now);
  assert.equal(new TextDecoder().decode((await reader.read()).value),'data: changed\n\n');
  await reader.cancel();
  await send('202','m1','Hello',now);
  await send('202','m3','Can you help with my rice?',now+2);
  await send('202','m2','My crop',now+1);
  await send('202','m4','Echo',now+3,{is_echo:true});
  const [joe] = (await api('?q=Brown')).items;
  assert.equal(joe.thread_ids.length,3);
  assert.equal(joe.preview,'Can you help with my rice?');
  assert.equal(joe.participant_role,'farmer');
  const history = await api('/'+a);
  assert.equal(history.messages.length,5);
  assert.deepEqual(history.messages.slice(-3).map(m=>m.body),['Hello','My crop','Can you help with my rice?']);
  assert.equal(history.conversation.person,joe.person);
  assert.equal((await api('/'+joe.id)).messages.length,5);
  assert.equal((await api('?inbox=1',undefined,'administrator',200,true)).items.length,1);
  assert.equal((await api('/'+joe.id+'?inbox=1',undefined,'administrator',200,true)).messages.length,5);
  await api('/'+joe.id+'?inbox=1',undefined,'technician',404,true);
  await api('/'+joe.id,undefined,'technician',404);
  await api('/'+joe.id,undefined,'farmer',404);
  assert.equal((await db.query("select count(*)::int n from cropwatch_private.messenger_outbound")).rows[0].n,0);
  await send('303','tech1','Technician request');
  const items = (await api()).items;
  assert.equal(items.length,2);
  const technician = items.find(m=>m.participant_role==='technician');
  assert.equal(technician.preview,'Technician request');
  assert.equal((await api('/'+technician.id)).messages[0].outgoing,false);
  const sent = [];
  const pump = () => drainMessenger(meta,base,service,async(url,options)=>{
    assert.equal(url,'https://graph.facebook.com/v27.0/101/messages');
    sent.push(JSON.parse(options.body));
    return Response.json({message_id:'sent'+sent.length});
  });
  for (const user of [joe,technician]) {
    const body = {id:randomUUID(),text:'A'.repeat(1999)+'!',person:user.person};
    const path = '/'+user.id+'/messages';
    await api(path,{...body,person:randomUUID()},'administrator',409);
    await api(path,body);
    await api(path,body);
    await pump();
    const reply = (await api('/'+user.id)).messages.at(-1);
    assert.equal(reply.outgoing,true);
    assert.equal(reply.messenger_state,'sent');
    assert.deepEqual(sent.at(-1).message,{text:body.text});
  }
  assert.deepEqual(sent.map(m=>m.recipient.id),['202','303']);
  await db.query("select cw_messenger_receipt('101','202',array['sent1'],null)");
  assert.equal((await api('/'+a)).messages.at(-1).messenger_state,'delivered');
  await db.query("select cw_messenger_inbox_receive('101','404','unlinked',now(),'Guest hello',null,'Same Name',null)");
  const guest = (await api()).items.find(m=>m.participant_role==='messenger');
  assert.ok(guest && guest.person !== joe.person);
  await api('/'+guest.id+'/messages',{id:randomUUID(),text:'Guest reply',person:guest.person});
  await pump();
  assert.equal(sent.at(-1).recipient.id,'404');
  await db.query("update cropwatch_private.messenger_contacts set last_message_at=now()-interval '25 hours' where psid='404'");
  await api('/'+guest.id+'/messages',{id:randomUUID(),text:'Outside window',person:guest.person});
  await pump();
  assert.equal(sent.length,3);
  assert.equal((await api('/'+guest.id)).messages.at(-1).messenger_state,'restricted');
  await db.query("select cw_messenger_inbox_receive('101','202','many-'||i,now(),'Another message',null,null,null) from generate_series(1,55) i");
  const page = await api('/'+joe.id);
  const older = await api('/'+joe.id+'?before='+page.messages[0].id+'&ordinal='+page.messages[0].ordinal);
  assert.equal(page.more,true);
  assert.equal(older.more,false);
  assert.equal(new Set([...page.messages,...older.messages].map(m=>m.ordinal)).size,61);
  await db.query("select cw_messenger_unlink('101',$1)",[farmer]);
  await api('/'+a+'/messages',{id:randomUUID(),text:'Stale',person:joe.person},'administrator',409);
  const queued = async mid => (await db.query(
    "select content from cropwatch_private.messenger_outbound where event_key='event:'||$1", [mid])).rows[0]?.content;
  async function technicianBantay(thread) {
    const res = await fetch(base+'/bantay/chat',{method:'POST',headers:{role:'technician','content-type':'application/json'},
      body:JSON.stringify({question:'What is my case status?',thread})});
    assert.equal(res.status,200);
    return res.json();
  }
  await send('404','start-bantay','Bisaya');
  assert.equal((await queued('start-bantay')).path, '/open?task=conversations');
  assert.match((await queued('start-bantay')).text, /Pangutana bahin sa tanom/);
  await send('404','guest-report','Unsaon pag-report?');
  assert.equal((await queued('guest-report')).path, '/open?task=report');
  await send('404','assistant-question','Ngano nanilaw ang akong humay?');
  assert.match((await queued('assistant-question')).text, /Bantay.*CropWatch/);
  await send('404','account-link','link');
  assert.match((await queued('account-link')).path, /^\/messenger\/link#link=[a-f0-9]{64}$/);
  await send('404','open-office','office');
  await send('404','message-office','Ngano nanilaw ang akong tanom?');
  assert.equal((await queued('message-office')), undefined);
  assert.equal((await api('/'+guest.id)).messages.at(-1).body, 'Ngano nanilaw ang akong tanom?');
  await send('303','staff-case-list','reports');
  assert.equal((await queued('staff-case-list')).path, undefined);
  assert.match((await queued('staff-case-list')).text, /after an administrator assigns/);
  assert.deepEqual((await technicianBantay()).links,[]);
  await send('303','staff-user-management','users');
  assert.match((await queued('staff-user-management')).text, /after an administrator assigns/);
  await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values('101','505',$1,now())", [admin]);
  await send('505','administrator-users','users');
  assert.equal((await queued('administrator-users')).path, '/open?task=users');
  assert.doesNotMatch((await queued('administrator-users')).text, /account authorized/);
  await send('404','guest-report-status','Bantay status CW-123');
  assert.equal((await queued('guest-report-status')).path, '/open?task=reports');
  assert.doesNotMatch((await queued('guest-report-status')).text, /CW-123/);
  await send('404','guest-report-status','Bantay status CW-123');
  assert.equal((await db.query("select count(*)::int n from cropwatch_private.messenger_outbound where event_key='event:guest-report-status'")).rows[0].n, 1);

  async function fixtureUser(role, name) {
    const id = randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',
      [id,{full_name:name,contact_phone:'+12025550101'}]);
    await db.query('update profiles set role=$1 where id=$2',[role,id]);
    return id;
  }
  async function submit(owner) {
    return (await db.query(
      "select * from cw_submit_report($1,$2,$3,null,'Corn','2026-01-01','Not sure','Several corn leaves have ragged holes.',$4,'[]')",
      [owner,randomUUID(),'d'.repeat(64),{municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon'}],
    )).rows[0];
  }
  await db.exec('reset role');
  const nextTech = await fixtureUser('technician','Second Technician');
  const stranger = await fixtureUser('farmer','Other Farmer');
  await db.exec('set role service_role');
  const report = await submit(farmer);
  const otherReport = await submit(stranger);
  await db.query("update cropwatch_private.messenger_contacts set profile_id=$1 where page_id='101' and psid='202'",[farmer]);
  await send('202','talk-about-report','I have an update on '+report.reference_number);
  const opening = await api('/'+joe.id+'?tools=1');
  assert.equal(opening.tools.canAssign,true);
  assert.equal(opening.tools.reference,report.reference_number);
  assert.deepEqual(opening.tools.actions.map(action=>action.label),['Assign technician','View report']);
  assert.deepEqual((await api('/'+joe.id+'/cases')).cases.map(item=>item.id),[report.id]);
  assert.deepEqual((await api('/'+joe.id+'/cases?reference='+otherReport.reference_number)).cases,[]);
  await api('/'+joe.id+'/cases',undefined,'technician',403);
  const assignment = {case_id:report.id,technician_id:tech,key:randomUUID(),expected:null,review:true,note:''};
  await api('/'+joe.id+'/assign-case',{...assignment,case_id:otherReport.id},'administrator',404);
  const record = await api('/'+joe.id+'/assign-case',assignment);
  assert.deepEqual(await api('/'+joe.id+'/assign-case',assignment),record);
  assert.equal((await api('/'+joe.id+'/cases')).cases[0].technician_id,tech);
  const caseThread = (await db.query('select id from cropwatch_private.conversations where incident_id=$1',[report.id])).rows[0].id;
  await db.query("select cw_conversation_message($1,$2,$3,null,'message','Can you check case status?',null)",[farmer,caseThread,randomUUID()]);
  const techConversation = await api('/'+caseThread+'?tools=1',undefined,'technician');
  assert.deepEqual(techConversation.tools.actions,[{label:'Open assigned case',href:'/incidents/'+report.id+'#case-actions'}]);
  assert.deepEqual((await technicianBantay(caseThread)).links,techConversation.tools.actions);
  await db.query("select cw_conversation_message($1,$2,$3,null,'message','Where is the monitoring map?',null)",[farmer,caseThread,randomUUID()]);
  assert.deepEqual((await api('/'+caseThread+'?tools=1',undefined,'technician')).tools.actions,
    [{label:'Monitoring Map',href:'/monitoring'}]);
  await send('303','assigned-monitoring','monitoring');
  assert.equal((await queued('assigned-monitoring')).path,'/open?task=monitoring');
  await api('/'+joe.id,undefined,'technician',404);
  await send('303','my-cases-now','My assignments');
  assert.equal((await queued('my-cases-now')).quick_replies[0].payload,'view:'+report.reference_number.slice(3));
  await send('303','my-case-now',report.reference_number);
  assert.equal((await queued('my-case-now')).path,'/incidents/'+report.id+'#case-actions');
  await send('303','someone-elses-case',otherReport.reference_number);
  assert.equal((await queued('someone-elses-case')).path,undefined);

  await api('/'+joe.id+'/assign-case',{...assignment,key:randomUUID(),technician_id:nextTech,expected:tech,review:false,note:'Coverage changed'});
  await api('/'+caseThread+'?tools=1',undefined,'technician',404);
  assert.deepEqual((await technicianBantay(caseThread)).links,[]);
  await send('303','reports-after-transfer','reports');
  assert.equal((await queued('reports-after-transfer')).path,undefined);
  await api('/'+joe.id+'/assign-case',{...assignment,key:randomUUID()},'administrator',409);

  await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values('101','606',$1,now())", [stranger]);
  await send('606','farmer-cannot-assign','assign '+otherReport.reference_number);
  assert.match((await queued('farmer-cannot-assign')).text,/administrator account/);
  await send('606','farmer-tool','Unsaon pag-report?');
  assert.equal((await queued('farmer-tool')).path,'/open?task=report');
  assert.deepEqual((await queued('farmer-tool')).quick_replies.map(choice=>choice.payload),['reports','human']);
  await db.query("select cw_conversation_message($1,$2,$3,null,'message','Unsaon pag-report?',null)",[farmer,a,randomUUID()]);
  assert.deepEqual((await api('/'+a+'?tools=1',undefined,'farmer')).tools.actions.map(action=>action.label),
    ['Report a problem','My reports']);
  await send('505','select-case','assign '+otherReport.reference_number);
  const techChoice = (await queued('select-case')).quick_replies.find(choice=>choice.payload==='tech:'+tech);
  assert.ok(techChoice);
  await send('505','select-technician',techChoice.title,Date.now(),{quick_reply:{payload:techChoice.payload}});
  const confirm = (await queued('select-technician')).quick_replies[0];
  assert.equal(confirm.title,'Confirm assignment');
  assert.equal((await db.query('select count(*)::int n from assignments where incident_id=$1',[otherReport.id])).rows[0].n,0);
  await send('505','confirm-technician',confirm.title,Date.now(),{quick_reply:{payload:confirm.payload}});
  assert.match((await queued('confirm-technician')).text,/Technician assigned to CW-/);
  await send('505','confirm-technician',confirm.title,Date.now(),{quick_reply:{payload:confirm.payload}});
  assert.deepEqual((await db.query('select technician_id from assignments where incident_id=$1',[otherReport.id])).rows,[{technician_id:tech}]);
  assert.equal((await db.query('select count(*)::int n from cropwatch_private.conversations where incident_id=$1',[otherReport.id])).rows[0].n,1);
});

test('the relay wake-up requires a fresh signature and delivers no message content', async t => {
  const token = 'a'.repeat(64);
  let wakes = 0;
  const app = express().use(messengerWebhook({relay:{token}}, {}, null, () => wakes++));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const url = 'http://127.0.0.1:'+server.address().port+'/wake';
  assert.equal((await fetch(url,{method:'POST'})).status,401);
  const fetcher = globalThis.fetch;
  let result;
  t.mock.method(globalThis,'fetch',async (remote,options)=>{
    assert.equal(remote,'https://cropwatch-caraga.onrender.com/webhooks/messenger/wake');
    assert.equal(options.body,undefined);
    const response = await fetcher(url,options);
    result = response.status;
    return response;
  });
  const body = JSON.stringify({object:'page',entry:[{id:'111',messaging:[]}]});
  const secret = 'a'.repeat(32);
  const signature = createHmac('sha256',secret).update(body).digest('hex');
  const req = new Request('https://demo.invalid/webhooks/messenger',{method:'POST',body,headers:{'X-Hub-Signature-256':'sha256='+signature}});
  const queue = {prepare(){return this;},bind(){return this;},async batch(){}};
  let wake;
  const response = await relay.fetch(req,{CROPWATCH_META_APP_SECRET:secret,CROPWATCH_META_PAGE_ID:'111',
    CROPWATCH_MESSENGER_RELAY_TOKEN:token,MESSENGER_EVENTS:queue},{waitUntil(p){wake=p;}});
  await wake;
  assert.equal(response.status,200);
  assert.equal(result,204);
  assert.equal(wakes,1);
});

test('photo sends use multipart image bytes through the relay and never share a storage link',async t=>{
  const { default:sharp } = await import('sharp');
  const sample = await sharp({create:{width:8,height:8,channels:3,background:'green'}}).webp().toBuffer();
  const token = 'a'.repeat(64);
  let result;
  const service = {
    rpc(name,args){
      if(name==='cw_messenger_claim') return {data:[{id:34,psid:'202',content:{photo:'private/file.webp'}}]};
      result=args;
      return {data:null};
    },
    storage:{from:()=>({download:async path=>{
      assert.equal(path,'private/file.webp');
      return {data:new Blob([sample])};
    }})},
  };
  const meta = {pageId:'101',relay:{url:'https://relay.example',token}};
  const env = {CROPWATCH_MESSENGER_RELAY_TOKEN:token,CROPWATCH_META_PAGE_TOKEN:'page-token',CROPWATCH_META_PAGE_ID:'101',MESSENGER_EVENTS:{}};
  let graph;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    graph={url,options};
    return Response.json({message_id:'accepted'});
  });
  await drainMessenger(meta,'https://example.org',service,async(url,options)=>{
    const request = new Request(url,options);
    request.headers.set('content-length',String((await request.clone().arrayBuffer()).byteLength));
    return relay.fetch(request,env,{});
  });
  assert.equal(result.p_state,'sent');
  assert.equal(graph.url,'https://graph.facebook.com/v27.0/101/messages');
  assert.equal(graph.options.body.get('recipient'),'{"id":"202"}');
  assert.equal(graph.options.body.get('filedata').type,'image/jpeg');
  assert.equal(JSON.parse(graph.options.body.get('message')).attachment.type,'image');
  assert.ok(!graph.options.body.get('message').includes('private'));
});

test('unlinked contacts can send a photo even if Meta withholds their profile',async t=>{
  const { inboxMessage } = await import('../src/messenger-inbox.js');
  const bytes = await readFile(new URL('../public/assets/cropwatch-192.png',import.meta.url));
  const uploads = [];
  const service = {
    rpc(name,args){
      if(name==='cw_messenger_context') return {data:{}};
      return {data:args};
    },
    storage:{from:()=>({upload:async(...args)=>{uploads.push(args);return {data:{}};}})},
  };
  t.mock.method(globalThis,'fetch',async url=>String(url).startsWith('https://graph.facebook.com/') ?
    new Response(null,{status:403}) : new Response(bytes,{headers:{'content-type':'image/png'}}));
  const result = await inboxMessage(service,{pageId:'101',version:'v27.0'},'123','msg',new Date().toISOString(),{
    text:'Image caption',attachments:[{type:'image',payload:{url:'https://example.fbcdn.net/photo.png'}}],
  });
  assert.equal(result.p_name,null);
  assert.equal(result.p_text,'Image caption');
  assert.match(result.p_photo,/^messenger\/photos\/[a-f0-9]{64}\.webp$/);
  assert.equal(uploads[0][1].toString('ascii',8,12),'WEBP');
});
