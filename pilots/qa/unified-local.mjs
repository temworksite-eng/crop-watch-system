import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { drainMessenger } from '../../src/messenger.js';
import { createClients } from '../../src/supabase.js';

const database = process.env.API_URL;
assert.equal(new URL(database).origin.replace('localhost', '127.0.0.1'), 'http://127.0.0.1:55421',
  'This smoke test must run against the dedicated local staging stack.');
const origin = 'http://127.0.0.1:3171';
const config = readConfig({
  APP_ORIGIN: origin, SUPABASE_URL: database,
  SUPABASE_PUBLISHABLE_KEY: process.env.PUBLISHABLE_KEY || process.env.ANON_KEY,
  SUPABASE_SECRET_KEY: process.env.SECRET_KEY || process.env.SERVICE_ROLE_KEY,
  CROPWATCH_ASSISTED_MESSENGER: '1', CROPWATCH_MESSENGER_DEMO: '1', CROPWATCH_META_GRAPH_VERSION: 'v27.0',
  CROPWATCH_META_PAGE_ID: String(Math.floor(Math.random()*1e9+1e9)), CROPWATCH_META_APP_SECRET: randomBytes(16).toString('hex'),
  CROPWATCH_META_PAGE_TOKEN: randomBytes(24).toString('hex'),
  CROPWATCH_META_VERIFY_TOKEN: randomBytes(24).toString('hex'),
});
const meta = config.messengerDemo;
const { service, auth } = createClients(config);

const account = async role => {
  const email = 'staging+' + randomUUID() + '@example.com';
  const password = randomBytes(24).toString('hex');
  const result = await service.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name: 'Fictional ' + role, contact_phone: '+639171234567' },
  });
  assert.ifError(result.error);
  const id = result.data.user.id;
  if (role !== 'farmer') {
    const { error } = await service.from('profiles').update({role}).eq('id', id);
    assert.ifError(error);
  }
  return { id, email, password };
};
const request = (path, { body, cookie, method = body === undefined ? 'GET' : 'POST' } = {}) => fetch(origin + path, {
  method, headers: { Origin: origin, 'Content-Type': 'application/json', ...(cookie && { Cookie: cookie }) },
  body: body === undefined ? undefined : JSON.stringify(body),
});
const signIn = async actor => {
  const response = await request('/api/auth/sign-in', {body: {email: actor.email, password: actor.password}});
  assert.equal(response.status, 200);
  return response.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ');
};
const seen = [];
const pump = () => drainMessenger(meta, origin, service, async (url, init) => {
  assert.equal(url, 'https://graph.facebook.com/v27.0/'+meta.pageId+'/messages');
  assert.equal(init.headers.Authorization, 'Bearer ' + meta.pageToken);
  const data = JSON.parse(init.body);
  assert.equal(data.messaging_type, 'RESPONSE');
  seen.push(data);
  return Response.json({ message_id: 'staging-send-' + seen.length });
});
const sender = '751' + String(parseInt(randomBytes(4).toString('hex'),16));
const signed = async (message, contact = sender) => {
  const body = JSON.stringify({object: 'page', entry: [{id: meta.pageId, messaging: [{
    sender: {id: contact}, recipient: {id: meta.pageId}, timestamp: Date.now(),
    message: {mid: randomUUID(), ...message},
  }]}]});
  const signature = createHmac('sha256', meta.appSecret).update(body).digest('hex');
  return fetch(origin + '/webhooks/messenger', {method:'POST', body,
    headers: {'Content-Type':'application/json', 'X-Hub-Signature-256':'sha256=' + signature},
  });
};
const originalFetch = global.fetch;
const sample = await readFile(new URL('../../public/assets/bantay-head.webp', import.meta.url));
global.fetch = (url,init) => String(url)==='https://example.fbcdn.net/field.webp'
  ? Promise.resolve(new Response(sample,{headers:{'content-type':'image/webp'}})) : originalFetch(url,init);
const server = createApp(config).listen(3171, '127.0.0.1');
await once(server, 'listening');
try {
  const farmer = await account('farmer');
  const admin = await account('administrator');
  const tech = await account('technician');
  const techCookie = await signIn(tech);
  const cookie = await signIn(farmer);
  const staffCookie = await signIn(admin);
  const send = async (value,who=sender) => {
    const response = await signed(typeof value==='string'?{text:value}:value,who);
    assert.equal(response.status,200);
    await pump();
    const reply=seen.findLast(item=>item.recipient.id===who)?.message;
    if (process.env.QA_TRACE) console.log(reply?.text.split('\n')[0].slice(0,90));
    return reply;
  };
  const click = payload => send({quick_reply:{payload}});
  const read = async (path,cookie) => {
    const response=await request(path,{cookie});
    assert.equal(response.status,200);
    return response.json();
  };
  const chat = async (cookie,question,draft) => {
    const response=await request('/api/bantay/chat',{cookie,body:{question,draft}});
    assert.equal(response.status,200);
    return response.json();
  };
  // Exercise the same bearer-only routes that the Android shell uses.
  const mobile = async actor=>{
    const login=await auth().auth.signInWithPassword({email:actor.email,password:actor.password});
    assert.ifError(login.error);
    const token=login.data.session.access_token;
    return async (path,body,method=body?'POST':'GET')=>{
      const response=await fetch(origin+'/api/mobile'+path,{method,
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:body?JSON.stringify(body):undefined});
      assert.equal(response.status, method==='PATCH' ? 204 : 200, path);
      if (response.status===204) return;
      return response.json();
    };
  };
  const android=await mobile(tech);
  const androidFarmer=await mobile(farmer);
  const androidAdmin=await mobile(admin);
  for (const [client,language] of [[androidFarmer,'fil'],[android,'ceb'],[androidAdmin,'en']]) {
    await client('/account/language',{language},'PATCH');
    assert.equal((await client('/session')).profile.language,language);
  }
  assert.equal((await android('/messenger-page')).pageUrl,meta.pageUrl);
  assert.match((await android('/bantay/chat',{question:'Asa mo report?'})).message,/pagrepaso/);
  assert.ok((await androidFarmer('/bantay/chat',{question:'Start a report'})).draft);
  assert.match((await androidAdmin('/bantay/chat',{question:'Which cases have not been assigned?'})).message,/assignment|No matching/);
  assert.match((await send('hello','84'+sender)).text,/no official DA affiliation/);
  const other='82'+sender;
  assert.match((await send('remember',other)).text,/remember/);
  await send('My rice leaves have brown spots.',other);
  assert.match((await send('report',other)).text,/Agree/);
  await send('agree',other);
  assert.match((await send('09171234567',other)).text,/first see/);
  await send('cancel',other);
  assert.match((await send('forget',other)).text,/cleared/);
  assert.match((await send('Asa mo report?')).text,/mag-uuma/);
  assert.match((await send('report')).text,/Agree/);
  await click('agree');
  assert.match((await send('09171234567')).text,/crop is affected/);
  await send('Rice');
  await send('Brown patches across the lower leaves');
  await send('yesterday');
  const initial=await send('Ampayon, Butuan');
  assert.match(initial.text,/Review before sending/);
  const photo={attachments:[{type:'image',payload:{url:'https://example.fbcdn.net/field.webp'}}]};
  assert.match((await send(photo)).text,/1 attachment/);
  const revised=await click(initial.quick_replies[0].payload);
  assert.match(revised.text,/review changed/i);
  assert.match(revised.text,/1 attachment/);
  const confirmation={mid:randomUUID(),quick_reply:{payload:revised.quick_replies[0].payload}};
  const saved=await send(confirmation);
  assert.match(saved.text,/CW-\d+ · Submitted/);
  const ref=saved.text.match(/CW-\d+/)[0];
  const sent=seen.length;
  await send(confirmation);
  assert.equal(seen.length,sent);
  const outsider='62'+sender;
  assert.doesNotMatch((await send(ref,outsider)).text,/Submitted/);
  assert.match((await send(ref)).text,/Submitted/);
  assert.match((await chat(staffCookie,ref)).message,/Submitted/);
  assert.doesNotMatch((await chat(cookie,ref)).message,/Submitted/);
  const { incidents }=await read('/api/incidents?q='+ref,staffCookie);
  assert.equal(incidents.length,1);
  const incident=incidents[0];
  const details=await read('/api/incidents/'+incident.id,staffCookie);
  assert.equal(details.attachments.length,1);
  assert.ok((await read('/api/notifications',staffCookie)).items.some(n=>n.incident_id===incident.id));
  const act = async (who,action,fields={})=>{
    const response = await request('/api/incidents/'+incident.id+'/actions',{cookie:who,body:{action_key:randomUUID(),action,...fields}});
    assert.equal(response.status,200,action+' '+JSON.stringify(await response.json()));
  };
  assert.doesNotMatch((await chat(techCookie,ref)).message,/Submitted/);
  await act(staffCookie,'review');
  await act(staffCookie,'assign',{technician_id:tech.id});
  assert.match((await chat(techCookie,ref)).message,/Assigned/);
  await act(techCookie,'investigate');
  await act(techCookie,'request_info',{message:'Which side of the field is affected?'});
  assert.match((await send(ref)).text,/Needs More Information/);
  assert.match((await send('reply '+ref)).text,/What changed/);
  assert.match((await send('The north side near the stream.')).text,/Review before sending/);
  const followup=await send(photo);
  assert.match(followup.text,/1 attachment/);
  assert.match((await click(followup.quick_replies[0].payload)).text,/Saved CW-/);
  assert.equal((await read('/api/incidents/'+incident.id,staffCookie)).attachments.length,2);
  assert.match((await send('I want to speak to a technician')).text,/office inbox/);
  await send('This is a second message to the office.');
  const inbox=await read('/api/conversations?filter=unread',staffCookie);
  const thread=inbox.items.find(item=>item.preview==='This is a second message to the office.').id;
  const denied=await request('/api/conversations/'+thread,{cookie:techCookie});
  assert.ok([403,404].includes(denied.status));
  const linked=await request('/api/conversations/'+thread+'/organize',{cookie:staffCookie,body:{action:'link',reference_number:ref}});
  assert.equal(linked.status,204);
  assert.equal((await read('/api/conversations/'+thread,techCookie)).conversation.incident_id,incident.id);
  const response=await request('/api/conversations/'+thread+'/messages',{cookie:techCookie,body:{
    id:randomUUID(),kind:'question',text:'When did the symptoms start?'}});
  assert.equal(response.status,201);
  assert.equal((await android('/conversations/'+thread)).messages.at(-1).kind,'question');
  await pump();
  assert.equal((await android('/conversations/'+thread)).messages.at(-1).messenger_state,'sent');
  assert.match(seen.at(-1).message.text,/Technician.*When did the symptoms start/);
  await send('Yesterday morning.');
  assert.equal((await read('/api/conversations/'+thread,staffCookie)).messages.at(-1).body,'Yesterday morning.');
  await click('assistant');
  const link=await click('link');
  const token=new URLSearchParams(new URL(link.text.split('\n').at(-1)).hash.slice(1)).get('link');
  const consent=importText=>request('/api/messenger/link',{cookie,body:{token,importText}});
  assert.equal((await consent(false)).status,422);
  assert.equal((await request('/api/messenger/link',{cookie:staffCookie,body:{token,importText:true}})).status,422);
  assert.equal((await consent(true)).status,200);
  assert.equal((await consent(true)).status,409);
  await pump();
  await click(seen.at(-1).message.quick_replies[0].payload);
  assert.equal((await read('/api/messenger/link',cookie)).linked,true);
  assert.equal((await read('/api/incidents/'+incident.id,cookie)).attachments.length,2);
  assert.equal((await read('/api/conversations/'+thread,cookie)).messages.length,4);
  assert.equal((await androidFarmer('/conversations/'+thread)).messages.at(-1).body,'Yesterday morning.');
  assert.match((await android('/bantay/chat',{thread,question:'Summarize this conversation'})).message,/Yesterday morning/);
  assert.match((await android('/bantay/chat',{caseId:incident.id,question:'Help me prepare an assessment based on this report'})).message,/Draft for review/);
  assert.match((await chat(cookie,ref)).message,new RegExp(ref));
  const draft=(await chat(cookie,'Start a report')).draft;
  let next=draft;
  for (const message of ['Corn','Holes in the upper leaves','today','Ampayon, Butuan']) next=(await chat(cookie,message,next)).draft;
  assert.ok(next.ready);
  const submit=()=>request('/api/bantay/confirm',{cookie,body:{confirm:true,draft:next}});
  const first=await submit();
  assert.equal(first.status,200);
  assert.equal((await request('/api/bantay/confirm',{cookie:techCookie,body:{confirm:true,draft:next}})).status,403);
  assert.deepEqual(await first.json(),await (await submit()).json());
  assert.match((await chat(staffCookie,'Asa mo report?')).message,/pagrepaso/);
  assert.equal((await request('/api/messenger/link',{method:'DELETE',cookie})).status,204);
  assert.doesNotMatch((await send(ref)).text,/Submitted/);
  console.log('Local Auth, mobile bearer sessions, REST, Storage, guest submission, replay, access, notifications, case clarification, technician assignment and replies, transfer and web confirmation passed. Meta and CDN simulated.');
} finally {
  server.close();
  global.fetch=originalFetch;
}
