import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { conversationRoutes, inboxEvents } from '../src/routes/conversations.js';
import { bantayRoutes } from '../src/routes/bantay.js';
import { drainMessenger, messengerWebhook, runMessengerDelivery } from '../src/messenger.js';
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
  await assert.rejects(db.query("select cw_conversation_participant_messages($1,'101',$2,null,null)",[farmer,randomUUID()]),{code:'42501'});
  await assert.rejects(db.query("select cw_conversation_versions(array[$1::uuid],'101')",[farmer]),{code:'42501'});
  await assert.rejects(db.query("select cw_bantay_history($1,'farmer','read',null,null)",[farmer]),{code:'42501'});
  await assert.rejects(db.query("select * from cropwatch_private.bantay_history"),{code:'42501'});
  await db.exec('set role service_role');
  const service = {
    async rpc(name, args) {
      const params = Object.keys(args).map((key,i)=>key+' => $'+(i+1)).join(',');
      const rows = ['cw_messenger_claim','cw_conversation_admin_media','cw_conversation_participant_media','cw_conversation_cases'].includes(name);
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
  app.use(express.json(),conversationRoutes({service},session,{page:meta.pageId,events,assistant:meta}));
  app.use(bantayRoutes({},service,session,meta.pageId));
  app.use((err,req,res,next)=>res.status(err.status || 500).json({ error:err.message,code:err.code }));
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const base = 'http://127.0.0.1:'+server.address().port;
  await t.test('Bantay history respects consent, role, account, retention and deletion across devices', async () => {
    const read = async (role,body,expected=200) => {
      const response = await fetch(base+'/bantay/history',{method:body?'PUT':'GET',
        headers:{role,'content-type':'application/json'},body:JSON.stringify(body)});
      assert.equal(response.status,expected);
      return response.json();
    };
    const ask = async (role,question,saveRevision) => {
      const response = await fetch(base+'/bantay/chat',{method:'POST',headers:{role,'content-type':'application/json'},
        body:JSON.stringify({question,saveRevision})});
      assert.equal(response.status,200);
      return response.json();
    };
    const empty = {revision:null,turns:[]};
    for (const role of ['administrator','farmer','technician']) {
      assert.deepEqual(await read(role),empty);
      await ask(role,'hello');
      assert.deepEqual(await read(role),empty);
      const {revision} = await read(role,{enabled:true});
      const reply = await ask(role,'hello',revision);
      assert.equal(reply.saved,true);
      const snapshot = await read(role);
      assert.equal(snapshot.turns.length,1);
      assert.equal(snapshot.turns[0].question,'hello');
      assert.equal(snapshot.turns[0].reply.message,reply.message);
      if (role==='farmer') {
        await ask(role,'report',revision);
        await ask(role,'my cases',revision);
        assert.equal((await read(role)).turns.length,1);
        await assert.rejects(db.query("select cw_bantay_history($1,'administrator','read',null,null)",[farmer]),{code:'42501'});
        await db.query("select cw_bantay_history($1,'farmer','append',$2,jsonb_build_object('n',n)) from generate_series(1,101) n",[farmer,revision]);
        const recent = (await read(role)).turns;
        assert.equal(recent.length,100);
        assert.equal(recent[0].n,2);
        assert.equal(recent.at(-1).n,101);
      }
      await read(role,{enabled:false,revision:randomUUID()},409);
      assert.deepEqual(await read(role,{enabled:false,revision}),empty);
      const next = await read(role,{enabled:true});
      assert.notEqual(next.revision,revision);
      assert.equal((await ask(role,'hello',revision)).saved,false);
      assert.deepEqual((await read(role)).turns,[]);
      await read(role,{enabled:false,revision:next.revision});
    }
  });
  const api = async (path = '',body,role='administrator',expected=body?201:200,mobile=false) => {
    const res = await fetch(base+'/conversations'+path,{method:body?'POST':'GET',headers:{role,'content-type':'application/json',...(mobile && {'fixture-mobile':'1'})},body:JSON.stringify(body)});
    const json = await res.json();
    assert.equal(res.status,expected,JSON.stringify(json.error));
    return json;
  };
  const send = async (psid,mid,text,timestamp=Date.now(),extra={}) => {
    const event = {sender:{id:psid},recipient:{id:'101'},timestamp,message:{mid,text,...extra}};
    if (extra.is_echo && extra.fromPage) {
      event.sender.id='101';
      event.recipient.id=psid;
    }
    const body = JSON.stringify({object:'page',entry:[{id:'101',messaging:[event]}]});
    const signature = createHmac('sha256',meta.appSecret).update(body).digest('hex');
    const response = await fetch(base+'/webhook',{method:'POST',body,headers:{'content-type':'application/json','x-hub-signature-256':'sha256='+signature}});
    assert.equal(response.status,200);
  };
  const a = randomUUID(), b = randomUUID(), sharedMessageId = randomUUID();
  for (const id of [a,b]) await db.query("select cw_conversation_message($1,$2,$3,$4,'message',$5,null)",[farmer,id,sharedMessageId,id===a?'Brown leaves':'Maize','case '+id]);
  await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values ('101','202',$1,now()),('101','303',$2,now())",[farmer,tech]);
  assert.equal((await api()).items.length,1);
  await t.test('grouped inbox handles duplicate message IDs and keeps other accounts intact',async()=>{
    const move=(actor,kind,item,thread,from,to)=>db.query(
      "select cw_personal_move($1,'101',$2,$3,$4,$5,$6)",[actor,kind,item,thread,from,to]);
    const messages=async who=>(await api('/'+a,undefined,who)).messages;
    await move(admin,'message',sharedMessageId,a,'active','trash');
    assert.deepEqual((await messages('administrator')).map(m=>m.conversation_id),[b]);
    assert.equal((await messages('farmer')).length,2);
    await move(admin,'message',sharedMessageId,a,'trash','active');
    assert.equal((await messages('administrator')).length,2);
    await move(admin,'conversation',a,a,'active','archive');
    assert.equal((await api()).items.length,0);
    const items=(await db.query("select cw_personal_items($1,'101','archive',0) items",[admin])).rows[0].items;
    assert.equal(items.length,1);
    await move(admin,'conversation',items[0].id,items[0].id,'archive','active');
    assert.equal((await api()).items.length,1);
  });
  const [emptyOffice] = (await api('',undefined,'technician')).items;
  assert.equal(emptyOffice.office,true);
  assert.deepEqual((await api('/'+emptyOffice.id,undefined,'technician')).messages,[]);
  const farmerStream = await fetch(base+'/conversations/events',{headers:{role:'farmer'},signal:AbortSignal.timeout(8000)});
  const farmerReader = farmerStream.body.getReader();
  assert.match(new TextDecoder().decode((await farmerReader.read()).value),/ready/);
  const techStream = await fetch(base+'/conversations/events',{headers:{role:'technician','fixture-mobile':'1'},signal:AbortSignal.timeout(15000)});
  const techReader = techStream.body.getReader();
  assert.match(new TextDecoder().decode((await techReader.read()).value),/ready/);
  let sawChange = false;
  const nextTechEvent = techReader.read().then(event => { sawChange = true; return new TextDecoder().decode(event.value); });
  const stream = await fetch(base+'/conversations/events',{signal:AbortSignal.timeout(8000)});
  const reader = stream.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value),/ready/);
  const now = Date.now();
  await send('202','m1','Hello',now);
  assert.equal(new TextDecoder().decode((await reader.read()).value),'data: changed\n\n');
  await reader.cancel();
  assert.match(new TextDecoder().decode((await farmerReader.read()).value),/changed/);
  await farmerReader.cancel();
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
  const linked = await api('/'+joe.id,undefined,'farmer');
  assert.deepEqual(linked.messages.slice(-3).map(m=>m.body),['Hello','My crop','Can you help with my rice?']);
  assert.ok(linked.messages.every(m=>m.outgoing));
  assert.equal((await api('',undefined,'farmer')).items.length,1);
  assert.equal((await db.query("select count(*)::int n from cropwatch_private.messenger_outbound")).rows[0].n,0);
  assert.equal(sawChange,false,'unrelated farmer activity must not wake a technician');
  await send('303','tech1','Technician request');
  assert.match(await nextTechEvent,/changed/);
  await techReader.cancel();
  const items = (await api()).items;
  assert.equal(items.length,2);
  const technician = items.find(m=>m.participant_role==='technician');
  assert.equal(technician.id,emptyOffice.id);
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
    const unread = await db.query("select count(*)::int n from public.notifications where recipient_id=$1 and event_key=$2",
      [user.farmer_id,'conversation:'+user.id+':'+body.id]);
    assert.equal(unread.rows[0].n,1);
    assert.equal(reply.messenger_state,'sent');
    assert.deepEqual(sent.at(-1).message,{text:body.text,metadata:'cropwatch-outbox'});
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
  const farmerOlder = await api('/'+joe.id+'?before='+page.messages[0].id+'&ordinal='+page.messages[0].ordinal,undefined,'farmer');
  assert.deepEqual(farmerOlder.messages.map(m=>m.ordinal),older.messages.map(m=>m.ordinal));
  const echo = {is_echo:true,fromPage:true};
  await send('202','sent1','ignored echo',Date.now(),echo);
  await send('202','from-meta','Page reply',Date.now(),echo);
  await send('202','from-meta','Page reply',Date.now(),echo);
  await send('202','our-app','ignored app echo',Date.now(),{...echo,app_id:'1201146818929881'});
  await send('202','our-meta','ignored tagged copy',Date.now(),{...echo,metadata:'cropwatch-outbox'});
  const latest = (await api('/'+joe.id,undefined,'farmer')).messages;
  assert.equal(latest.filter(row=>row.body==='Page reply').length,1);
  assert.equal(latest.at(-1).outgoing,false);
  assert.equal(latest.some(row=>row.body.includes('ignored')),false);
  assert.equal((await api('/'+joe.id)).messages.at(-1).outgoing,true);
  for (const [role,contact,psid] of [['farmer',joe,'202'],['technician',technician,'303']]) {
    const post = {id:randomUUID(),text:'Sent by '+role+' in CropWatch'};
    await api('/'+contact.id+'/messages',post,role);
    await api('/'+contact.id+'/messages',post,role);
    const timeline = await api('/'+contact.id+'?tools=1',undefined,role,200,true);
    assert.equal(timeline.messages.at(-1).outgoing,true);
    assert.equal(timeline.messages.filter(m=>m.body===post.text).length,1);
    assert.equal((await api('/'+contact.id)).messages.at(-1).outgoing,false);
    await pump();
    assert.equal(sent.at(-1).recipient.id,psid);
    assert.equal(sent.at(-1).message.text,post.text);
    assert.equal((await api('/'+contact.id,undefined,role)).messages.at(-1).messenger_state,'sent');
  }
  const summary = await fetch(base+'/bantay/chat',{method:'POST',headers:{role:'farmer','content-type':'application/json'},
    body:JSON.stringify({question:'Summarize this conversation',thread:joe.id})});
  assert.equal(summary.status,200);
  assert.match((await summary.json()).message,/Sent by farmer in CropWatch/);
  await api('/'+technician.id+'/messages',{id:randomUUID(),text:'Wrong account'},'farmer',404);
  await db.query("select cw_messenger_inbox_receive('101','202','incoming-photo',now(),'Crop photo','messenger/photos/'||repeat('a',64)||'.webp',null,null)");
  const photo = (await api('/'+joe.id,undefined,'farmer')).messages.at(-1);
  assert.equal(photo.photo_name,'Messenger photo.webp');
  const photoPath = async actor => (await db.query("select object_path from cw_conversation_participant_media($1,'101',$2,$3)",[actor,joe.id,photo.id])).rows;
  assert.equal((await photoPath(farmer)).length,1);
  assert.equal((await photoPath(tech)).length,0);
  await db.query("select cw_messenger_unlink('101',$1)",[farmer]);
  await api('/'+joe.id,undefined,'farmer',404);
  assert.equal((await photoPath(farmer)).length,0);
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
  const bot = (await api('/'+guest.id)).messages;
  assert.equal(bot.at(-1).sender_role,'bantay');
  assert.equal(bot.at(-1).outgoing,true);
  assert.equal(bot.at(-2).body,'Ngano nanilaw ang akong humay?');
  assert.equal(bot.at(-2).outgoing,false);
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
  await db.query("update cropwatch_private.messenger_contacts set profile_id=$1 where page_id='101' and psid='202'",[stranger]);
  assert.equal((await photoPath(stranger)).length,0);
  await send('202','delayed','Delayed text from previous account',Date.now()-60000);
  await send('202','delayed-echo','Delayed reply to previous account',Date.now()-60000,echo);
  await send('202','delayed-tool','Bantay',Date.now()-60000);
  assert.deepEqual((await db.query("select cw_conversation_participant_messages($1,'101',$2,null,null) as history",[stranger,joe.id])).rows[0].history.messages,[]);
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
  const fromFarmer = {id:randomUUID(),text:'Please visit the field.'};
  await api('/'+caseThread+'/messages',fromFarmer,'farmer');
  const toTech = (await db.query("select content from cropwatch_private.messenger_outbound where psid='303' and event_key=$1",['conversation:'+caseThread+':'+fromFarmer.id])).rows[0].content;
  const ownCopy = await db.query("select content from cropwatch_private.messenger_outbound where event_key=$1",
    ['mirror:'+caseThread+':'+fromFarmer.id]);
  assert.equal(ownCopy.rows[0].content.text,fromFarmer.text);
  const replyButton = {quick_reply:{payload:toTech.quick_replies[0].payload}};
  await send('303','reply-to-case','Reply to case',Date.now(),replyButton);
  assert.match((await queued('reply-to-case')).text,/next message or photo/);
  await send('303','tech-case-reply','I can come tomorrow.');
  await send('303','tech-case-reply','I can come tomorrow.');
  const answers = (await api('/'+caseThread,undefined,'farmer')).messages.filter(m=>m.body==='I can come tomorrow.');
  assert.equal(answers.length,1);
  assert.equal(answers[0].outgoing,false);
  assert.equal((await api('/'+caseThread,undefined,'technician')).messages.at(-1).outgoing,true);
  const toFarmer = (await db.query("select content from cropwatch_private.messenger_outbound where psid='202' and event_key=$1",['conversation:'+caseThread+':'+answers[0].id])).rows[0].content;
  assert.equal(toFarmer.text,'Technician · '+report.reference_number+'\nI can come tomorrow.');
  const longText = 'Z'.repeat(2000);
  const longId = randomUUID();
  await api('/'+caseThread+'/messages',{id:longId,text:longText},'technician');
  const maxCopy = await db.query("select content from cropwatch_private.messenger_outbound where event_key=$1",
    ['conversation:'+caseThread+':'+longId]);
  assert.equal(maxCopy.rows[0].content.text,longText);
  const senderCopies = await db.query("select content from cropwatch_private.messenger_outbound where psid='303' and event_key like $1",['%:'+longId]);
  assert.deepEqual(senderCopies.rows.map(row=>row.content.text),[longText]);
  const pickFarmer = {quick_reply:{payload:toFarmer.quick_replies[0].payload}};
  // The pagination fixtures above intentionally exceeded the Page rate limit.
  // A case reply must never land in the office chat, even during throttling.
  await send('202','throttled-case','Reply to case',Date.now(),pickFarmer);
  assert.match((await queued('throttled-case')).text,/wait a minute/i);
  await db.query("update cropwatch_private.messenger_inbound set at=at-interval '2 minutes' where psid='202' and external_id like 'many-%'");
  await send('202','select-farmer-case','Reply to case',Date.now(),pickFarmer);
  await send('202','farmer-case-reply','That works for me.');
  assert.equal((await api('/'+caseThread,undefined,'technician')).messages.at(-1).body,'That works for me.');
  const oldAccess = (await api('/'+technician.id,undefined,'technician')).conversation.access_version;
  const photoId=randomUUID();
  const [upload]=(await db.query("select * from cw_stage_media($1,$2,null,repeat('d',64),'field.webp','image/webp',1000,null,$3)",[tech,photoId,caseThread])).rows;
  await db.exec('reset role');
  await db.query("insert into storage.objects(bucket_id,name) values('cropwatch-case-media',$1)",[upload.object_path]);
  await db.exec('set role service_role');
  for (let attempt=0;attempt<2;attempt++) await api('/'+caseThread+'/messages',{id:photoId,photo:upload.id},'technician');
  const copies = (await db.query("select psid,content from cropwatch_private.messenger_outbound where content->>'photo'=$1 order by psid",[upload.object_path])).rows;
  assert.deepEqual(copies.map(row=>row.psid),['202','303']);
  const emptyMirror = await db.query("select id from cropwatch_private.messenger_outbound where event_key=$1",['mirror:'+caseThread+':'+photoId]);
  assert.equal(emptyMirror.rows.length,0);
  assert.equal((await api('/'+caseThread,undefined,'farmer')).messages.at(-1).photo_name,'field.webp');
  await send('303','assigned-monitoring','monitoring');
  assert.equal((await queued('assigned-monitoring')).path,'/open?task=monitoring');
  await api('/'+joe.id,undefined,'technician',404);
  await send('303','my-cases-now','My assignments');
  assert.equal((await queued('my-cases-now')).quick_replies[0].payload,'view:'+report.reference_number.slice(3));
  await send('303','my-case-now',report.reference_number);
  assert.equal((await queued('my-case-now')).path,'/incidents/'+report.id+'#case-actions');
  await send('303','someone-elses-case',otherReport.reference_number);
  assert.equal((await queued('someone-elses-case')).path,undefined);

  await send('303','select-before-transfer','Reply to case',Date.now(),replyButton);
  await api('/'+joe.id+'/assign-case',{...assignment,key:randomUUID(),technician_id:nextTech,expected:tech,review:false,note:'Coverage changed'});
  await api('/'+caseThread+'?tools=1',undefined,'technician',404);
  assert.deepEqual((await technicianBantay(caseThread)).links,[]);
  const revokedPhoto = await db.query("select * from cw_conversation_participant_media($1,'101',$2,$3)",[tech,caseThread,photoId]);
  assert.deepEqual(revokedPhoto.rows,[]);
  const former = await api('/'+technician.id+'?tools=1',undefined,'technician');
  assert.notEqual(former.conversation.access_version,oldAccess);
  assert.equal(former.tools.assigned,false);
  assert.equal(former.messages.some(item=>item.assistant_path?.includes(report.id)),false);
  assert.ok(former.messages.some(item=>item.body==='Case unavailable'));
  await send('303','old-tech-replies','No permission now');
  assert.match((await queued('old-tech-replies')).text,/unavailable/);
  assert.equal((await api('/'+caseThread,undefined,'farmer')).messages.some(m=>m.body==='No permission now'),false);
  await send('303','reports-after-transfer','reports');
  assert.equal((await queued('reports-after-transfer')).path,undefined);
  await api('/'+joe.id+'/assign-case',{...assignment,key:randomUUID()},'administrator',409);
  await db.query("select * from cw_messenger_claim('101')");
  const revoked = await db.query("select state from cropwatch_private.messenger_outbound where event_key=$1 and psid='303'",['mirror-photo:'+caseThread+':'+photoId]);
  assert.equal(revoked.rows[0].state,'restricted');

  await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values('101','606',$1,now())", [stranger]);
  await send('606','farmer-cannot-assign','assign '+otherReport.reference_number);
  assert.match((await queued('farmer-cannot-assign')).text,/administrator account/);
  await send('606','farmer-tool','Unsaon pag-report?');
  assert.equal((await queued('farmer-tool')).path,'/open?task=report');
  assert.deepEqual((await queued('farmer-tool')).quick_replies.map(choice=>choice.payload),['reports','human']);
  await db.query("select cw_conversation_message($1,$2,$3,null,'message','Unsaon pag-report?',null)",[farmer,a,randomUUID()]);
  assert.deepEqual((await api('/'+a+'?tools=1',undefined,'farmer')).tools.actions.map(action=>action.label),
    ['Report a problem','My reports']);
  users.stranger = { id:stranger, role:'farmer' };
  const [office] = (await api('',undefined,'stranger')).items;
  const appQuestion = {id:randomUUID(),text:'Unsaon pag-report?'};
  for (let attempt=0;attempt<2;attempt++) await api('/'+office.id+'/messages',appQuestion,'stranger');
  const appHistory = await api('/'+office.id+'?tools=1',undefined,'stranger',200,true);
  assert.equal(appHistory.messages.filter(m=>m.id===appQuestion.id).length,1);
  assert.equal(appHistory.messages.at(-2).id,appQuestion.id);
  assert.equal(appHistory.messages.at(-1).sender_role,'bantay');
  assert.equal(appHistory.messages.at(-1).assistant_path,'/open?task=report');
  const answersQueued = await db.query("select content from cropwatch_private.messenger_outbound where event_key=$1",
    ['answer:'+office.id+':'+appQuestion.id]);
  assert.deepEqual(answersQueued.rows,[{content:await queued('farmer-tool')}]);
  await api('/'+office.id+'/messages',{id:randomUUID(),text:'office'},'stranger');
  await send('606','handoff','Please talk to me');
  assert.equal(await queued('handoff'),undefined);
  assert.equal((await api('/'+office.id,undefined,'stranger')).messages.at(-1).body,'Please talk to me');
  await t.test('account controls stay private and signed office messages without a mid persist once', async t => {
    const lines = [];
    t.mock.method(console, 'info', (...items) => lines.push(items.join(' ')));
    const thread = '/'+office.id;
    const count = (await api(thread,undefined,'stranger')).messages.length;
    await send('606','already-linked','link');
    assert.match((await queued('already-linked')).text, /office/i);
    assert.equal((await api(thread,undefined,'stranger')).messages.length,count);
    const stamp = Date.now();
    for (let n=0;n<2;n++) await send('606',undefined,'Private test text',stamp);
    for (const role of ['administrator','stranger']) {
      for (const mobile of [true,false]) {
        const {messages} = await api(thread+'?inbox=1',undefined,role,200,mobile);
        assert.equal(messages.filter(m=>m.body==='Private test text').length,1);
      }
    }
    assert.ok(lines.some(line=>line.includes('route=account result=accepted')));
    assert.ok(lines.some(line=>line.includes('route=office result=accepted')));
    assert.ok(lines.some(line=>line.includes('duplicate-or-ineligible')));
    assert.doesNotMatch(lines.join(' '),/Private test text|already-linked|606/);
  });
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

test('upgrade keeps historical Page messages with their original account and never sends old copies', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const source = await readFile(new URL('database.test.js', import.meta.url), 'utf8');
  await db.exec(source.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  const files = (await readdir(dir)).sort();
  const migration = files.find(file => file.endsWith('_shared_inbox.sql'));
  for (const file of files.slice(0,files.indexOf(migration))) await db.exec(await readFile(new URL(file,dir),'utf8'));
  const [farmer,other,admin] = [randomUUID(),randomUUID(),randomUUID()];
  for (const id of [farmer,other,admin]) {
    await db.query('insert into auth.users(id,raw_user_meta_data) values($1,$2)',[id,{full_name:'Test User',contact_phone:'+12025550101'}]);
  }
  await db.query("update profiles set role='administrator' where id=$1",[admin]);
  const receive = async body => db.query("select cw_messenger_inbox_receive('101','202',$1,now(),$2,null,null,null)",[randomUUID(),body]);
  const link = actor => db.query("update cropwatch_private.messenger_contacts set profile_id=$1 where psid='202'",[actor]);
  await receive('Unlinked text');
  await link(farmer);
  await receive('Linked text');
  const [{id,person}] = (await db.query("select * from cropwatch_private.admin_threads($1,'101')",[admin])).rows;
  await db.query("select cw_conversation_admin_message($1,'101',$2,$3,$4,null,'message','Office reply',null)",
    [admin,person,id,randomUUID()]);
  await link(null);
  await link(other);
  await receive('Other account');
  const counts = async () => (await db.query(`select
    (select count(*)::int from cropwatch_private.conversation_messages) as messages,
    (select count(*)::int from cropwatch_private.messenger_outbound) as queued`)).rows[0];
  const before = await counts();
  assert.deepEqual(before,{messages:4,queued:1});
  await db.exec(await readFile(new URL(migration,dir),'utf8'));
  assert.deepEqual(await counts(),before);
  await db.exec('set role service_role');
  const history = async actor => (await db.query(
    "select cw_conversation_participant_messages($1,'101',$2,null,null) as result",[actor,id]
  )).rows[0].result.messages.map(item => item.body);
  assert.deepEqual(await history(other),['Other account']);
  await assert.rejects(history(farmer),{code:'P0002'});
  await link(null);
  await link(farmer);
  assert.deepEqual(await history(farmer),['Linked text','Office reply']);
  assert.deepEqual(await counts(),before);
});

test('an interrupted relay batch still wakes clients and permits outbound delivery before retry', async t => {
  const meta = {pageId:'101',inbox:true,relay:{url:'https://example.invalid',token:'a'.repeat(64)}};
  const body = JSON.stringify({object:'page',entry:[{id:'101',messaging:['first','second'].map(mid=>({
    sender:{id:'202'},recipient:{id:'101'},timestamp:Date.now(),message:{mid,text:'Field message'},
  }))}]});
  const events = [{id:'c'.repeat(64),body}];
  let attempts=0, claims=0, delivered=false, changes=0, acks=0;
  const saved=[];
  const service = { async rpc(name,args) {
    if (name==='cw_messenger_context') return {data:saved.includes(args.p_event) ? null : {role:'farmer',actor:'linked',state:{pageMode:'office'}}};
    if (name==='cw_messenger_inbox_receive') {
      if (args.p_event==='second' && ++attempts===1) return {error:{code:'CW503'}};
      saved.push(args.p_event);
      return {data:true};
    }
    if (name==='cw_messenger_claim') return {data:claims++===0?[{id:5,psid:'303',content:{text:'Sent independently'}}]:[]};
    if (name==='cw_messenger_finish') { delivered=args.p_state==='sent'; return {data:null}; }
    assert.fail(name);
  }};
  t.mock.method(globalThis,'fetch',async url=>{
    const path=new URL(url).pathname;
    if (path.endsWith('/status')) return Response.json({pageId:'101',pageTokenMatches:true});
    if (path.endsWith('/events')) return Response.json({events});
    if (path.endsWith('/send')) return Response.json({message_id:'sent'});
    if (path.endsWith('/ack')) { acks++; events.length=0; return Response.json({ok:true}); }
    assert.fail(path);
  });
  const stop=runMessengerDelivery(meta,'https://example.invalid',service,()=>changes++);
  t.after(stop);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(saved,['first']);
  assert.equal(acks,0);
  assert.equal(changes,2);
  assert.equal(delivered,true);
  await stop.wake();
  assert.equal(acks,1);
  assert.deepEqual(saved,['first','second']);
  assert.equal(changes,3);
});
