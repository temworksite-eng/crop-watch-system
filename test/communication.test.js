import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, webcrypto } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import sharp from 'sharp';
import { normalizePhone } from '../src/contact.js';
import { normalizePhone as browserPhone } from '../public/assets/phone.js';
import { validateMedia } from '../src/media.js';
import { mediaIds } from '../src/routes/media.js';
import { tr } from '../public/assets/i18n.js';
import { newKey } from '../public/assets/ids.js';
import { groupMessages } from '../public/assets/message-groups.js';
import { translations } from '../public/assets/translations.js';

test('message bubbles group consecutive authors across minutes and preserve photo and receipt data', () => {
  const first = { sender_id: 'one', sender_role: 'technician', sent_at: '2026-12-12T23:58', body: 'Hello' };
  const photo = { ...first, sent_at: '2026-12-12T23:59', photo_name: 'rice.webp', messenger_state: 'sent' };
  const messages = [first, photo, { ...first, sender_id: 'two' }, first, { ...first, sent_at: '2026-12-13T00:00' },
    { ...first, sender_id: null }, { ...first, sender_id: null }];
  const groups = groupMessages(messages, time => time.slice(0, 10));
  assert.deepEqual(groups.map(group => group.entries.length), [2, 1, 1, 1, 1, 1]);
  assert.deepEqual(groups.flatMap(group => group.entries), messages);
});

async function database(t) {
  const db=new PGlite();t.after(()=>db.close());
  const source=await readFile(new URL('database.test.js',import.meta.url),'utf8');
  await db.exec(source.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  await db.exec('grant insert,delete on storage.objects to service_role');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of(await readdir(dir)).sort())await db.exec(await readFile(new URL(file,dir),'utf8'));
  return db;
}
test('required contact normalization agrees in browser and server and never treats phone as authentication',()=>{
  for(const [input,expected] of [['09123456789','+639123456789'],['639123456789','+639123456789'],['+1 (202) 555-0101','+12025550101'],['',null],['call me',null],['+00012345',null],['12345678',null]]){
    assert.equal(normalizePhone(input),expected);assert.equal(browserPhone(input),expected);
  }
});
test('scoped bulletins and support across roles',async t=>{
  const db=await database(t);
  async function identity(role,phone='+12025550101'){
    const id=randomUUID(),session=randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{full_name:'Fictional '+role,contact_phone:phone,role:'administrator'}]);
    assert.equal((await db.query('select role from profiles where id=$1',[id])).rows[0].role,'farmer');
    await db.query('update profiles set role=$2 where id=$1',[id,role]);await db.query('insert into auth.sessions values($1,$2)',[session,id]);return {id,session};
  }
  const farmer=await identity('farmer'),other=await identity('farmer'),admin=await identity('administrator'),admin2=await identity('administrator'),tech=await identity('technician'),tech2=await identity('technician'),incomplete=await identity('farmer',null);
  async function as(user,callback){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user.id,session_id:user.session,is_anonymous:false})]);await db.exec('set role authenticated');try{return await callback();}finally{await db.exec('reset role');}}
  const key=randomUUID(), details={province_code:null,municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon'};
  const submit=(user=farmer,hash='a'.repeat(64),media=[])=>db.query('select * from cw_submit_report_media($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10::uuid[])',[user.id,key,hash,'Fictional rice','2026-01-01','Not sure','Fictional changes observed in the leaves.',details,[],media]);
  await t.test('scoped drafts, independent review, notification deduplication, bookmarks and archive',async()=>{
    const rpc=(user,op,a={})=>as(user,async()=>(await db.query('select public.cw_bulletins($1,$2) result',[op,a])).rows[0].result);
    const city='1606701000';
    const data={id:randomUUID(),title:'Field meeting',message:'Join the local field meeting.',priority:'urgent',
      area:city,category:'Programs and activities',crop:'Rice',reference:'https://www.da.gov.ph/'};
    await rpc(farmer,'subscribe',{city,village:null});
    await assert.rejects(rpc(farmer,'draft',data),{code:'42501'});
    await assert.rejects(rpc(tech,'draft',data),{code:'42501'});
    await assert.rejects(rpc(admin,'draft',data),{code:'42501'});
    await assert.rejects(rpc(admin,'publish',data),{code:'42501'});
    await rpc(admin,'permission',{profile:tech.id,scope:city,enabled:true,review:false});
    await rpc(admin,'permission',{profile:tech2.id,scope:city,enabled:true,review:true});
    await assert.rejects(rpc(tech,'draft',{...data,area:''}),{code:'42501'});
    assert.equal(await rpc(tech,'draft',data),data.id);
    assert.equal((await rpc(farmer,'detail',{id:data.id})).items.length,0);
    assert.equal((await rpc(tech2,'list')).items.length,0);
    assert.equal((await rpc(admin,'list')).items[0].state,'draft');
    await assert.rejects(rpc(tech,'review',{id:data.id,revision:2}),{code:'CW409'});
    await db.query("insert into storage.objects(bucket_id,name) values('cropwatch-advisory-files',$1)",[data.id+'/'+randomUUID()+'.pdf']);
    const file=(await db.query("select name from storage.objects where bucket_id='cropwatch-advisory-files'")).rows[0].name;
    await rpc(tech,'attach',{id:data.id,revision:1,path:file,name:'Field programme.pdf'});
    await rpc(tech,'review',{id:data.id,revision:2});
    await assert.rejects(rpc(tech,'approve',{id:data.id,revision:3}),{code:'42501'});
    await assert.rejects(rpc(admin,'approve',{id:data.id,revision:3}),{code:'42501'});
    await rpc(tech2,'approve',{id:data.id,revision:3});
    await assert.rejects(rpc(tech2,'approve',{id:data.id,revision:3}),{code:'42501'});
    const published=(await rpc(farmer,'detail',{id:data.id})).items[0];
    assert.equal(published.state,'published');
    assert.match(published.published_at,/\+08:00$/);
    assert.equal(published.attachment_path,file);
    assert.equal(published.authority,'Fictional technician');
    assert.equal((await rpc(other,'list')).items.length,0);
    assert.deepEqual((await db.query('select recipient_id,advisory_id from public.notifications where event_key=$1',['advisory:'+data.id])).rows,
      [{recipient_id:farmer.id,advisory_id:data.id}]);
    await rpc(farmer,'bookmark',{id:data.id,enabled:true});
    await rpc(farmer,'bookmark',{id:data.id,enabled:true});
    assert.equal((await rpc(farmer,'list')).items[0].bookmarked,true);
    await assert.rejects(rpc(farmer,'archive',{id:data.id}),{code:'42501'});
    await db.query("update cropwatch_private.mao_advisories set expires_on='2000-01-01' where id=$1",[data.id]);
    assert.equal((await rpc(farmer,'list')).items[0].is_archived,true);
    const future={...data,id:randomUUID(),publish:'2099-01-01'};
    await rpc(tech,'draft',future);
    await rpc(tech,'review',{id:future.id,revision:1});
    await rpc(tech2,'approve',{id:future.id,revision:2});
    assert.equal((await rpc(admin,'detail',{id:future.id})).items[0].state,'scheduled');
    assert.equal((await rpc(farmer,'detail',{id:future.id})).items.length,0);
    await db.query("update cropwatch_private.mao_advisories set publish_on=current_date-1 where id=$1",[future.id]);
    assert.equal((await rpc(farmer,'detail',{id:future.id})).items[0].state,'published');
  });
  await t.test('support inbox preserves ownership, retries and administrative resolution',async()=>{
    const rpc=(user,op,a)=>as(user,async()=>(await db.query('select public.cw_support($1,$2) result',[op,a])).rows[0].result);
    const data={id:randomUUID(),category:'feedback',message:'The draft photo stayed attached.'};
    assert.equal(await rpc(farmer,'send',data),data.id);await rpc(farmer,'send',data);
    assert.equal((await rpc(farmer,'list',{})).length,1);
    assert.deepEqual(await rpc(other,'list',{}),[]);assert.deepEqual(await rpc(tech,'list',{}),[]);
    await assert.rejects(rpc(farmer,'resolve',{id:data.id}),{code:'42501'});
    assert.equal((await rpc(admin,'list',{}))[0].message,data.message);
    await rpc(admin,'resolve',{id:data.id});assert.ok((await rpc(farmer,'list',{}))[0].resolved_at);
  });
  await t.test('a local database backup restores private bulletin, support and audit records with their grants',async()=>{
    const copy=await db.dumpDataDir('gzip');
    const restored=await PGlite.create({loadDataDir:copy});
    try {
      for(const table of ['cropwatch_private.mao_advisories','cropwatch_private.support_messages','public.audit_events']) {
        const query='select to_jsonb(t) as record from '+table+' t order by to_jsonb(t)::text';
        const rows=(await db.query(query)).rows;
        assert.ok(rows.length);
        assert.deepEqual((await restored.query(query)).rows,rows);
      }
      const {rows}=await restored.query("select has_function_privilege('anon','public.cw_support(text,jsonb)','execute') as guest, has_table_privilege('authenticated','cropwatch_private.support_messages','select') as direct");
      assert.deepEqual(rows,[{guest:false,direct:false}]);
    } finally {await restored.close();}
  });
});
test('actual communication transactions preserve contacts, event recipients, idempotency and private media RLS',async t=>{
  const db=await database(t);
  async function identity(role,phone='+12025550101'){
    const id=randomUUID(),session=randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{full_name:'Fictional '+role,contact_phone:phone,role:'administrator'}]);
    assert.equal((await db.query('select role from profiles where id=$1',[id])).rows[0].role,'farmer');
    await db.query('update profiles set role=$2 where id=$1',[id,role]);await db.query('insert into auth.sessions values($1,$2)',[session,id]);return {id,session};
  }
  const farmer=await identity('farmer'),other=await identity('farmer'),admin=await identity('administrator'),admin2=await identity('administrator'),tech=await identity('technician'),tech2=await identity('technician'),incomplete=await identity('farmer',null);
  async function service(callback){await db.exec('set role service_role');try{return await callback();}finally{await db.exec('reset role');}}
  async function as(user,callback){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user.id,session_id:user.session,is_anonymous:false})]);await db.exec('set role authenticated');try{return await callback();}finally{await db.exec('reset role');}}
  const key=randomUUID(), details={province_code:null,municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon'};
  const submit=(user=farmer,hash='a'.repeat(64),media=[])=>db.query('select * from cw_submit_report_media($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10::uuid[])',[user.id,key,hash,'Fictional rice','2026-01-01','Not sure','Fictional changes observed in the leaves.',details,[],media]);
  const stage=async(user,scope,incident=null,letter='b',type='image/webp')=>(await db.query('select * from cw_stage_media($1,$2,$3,$4,$5,$6,$7,$8)',[user.id,scope,incident,letter.repeat(64),'Fictional evidence',type,100,type.startsWith('video/')?1:null])).rows[0];
  const store=row=>db.query("insert into storage.objects values('cropwatch-case-media',$1)",[row.object_path]);
  const action=async(user,incident,type,{key:retry=randomUUID(),hash='c'.repeat(64),message=null,technician=null,related=null,media=[]}={})=>(await db.query('select * from cw_case_action($1,$2,$3,$4,$5,$6,$7,null,$8,$9)',[user.id,incident,retry,hash,type,technician,message,related,media])).rows[0];
  await service(async()=>{
    await assert.rejects(submit(incomplete),{code:'22023'});
    await assert.rejects(db.query('select cw_save_account($1,$2,null,$3,true)',[incomplete.id,'Fictional Farmer','en']),{code:'22023'});
  });
  await service(async()=>{
    const countScope=randomUUID();
    for(const letter of ['2','3','4','5','6','7'])await stage(farmer,countScope,null,letter);
    await assert.rejects(stage(farmer,countScope,null,'8'),{code:'22023'});
    const sizeScope=randomUUID();
    const large=(letter,size)=>db.query('select * from cw_stage_media($1,$2,null,$3,$4,$5,$6,1)',[farmer.id,sizeScope,letter.repeat(64),'Fictional video','video/mp4',size]);
    await large('2',20971520);await large('3',20971520);
    await assert.rejects(large('4',100),{code:'22023'});
    await assert.rejects(db.query('select cw_manage_contact($1,$2,$3,true,$4,$5)',[farmer.id,other.id,'technician','Unauthorized role attempt','+12025550101']),{code:'42501'});
  });
  const upload=await service(()=>stage(farmer,key));
  await service(()=>assert.rejects(submit(farmer,'a'.repeat(64),[upload.id]),{code:'CW409'}));
  assert.equal((await db.query('select count(*)::int n from incidents')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from notifications')).rows[0].n,0);
  await store(upload);
  const report=(await service(()=>submit(farmer,'a'.repeat(64),[upload.id]))).rows[0];
  const receipt=(await service(()=>submit(farmer,'a'.repeat(64),[upload.id]))).rows[0];assert.equal(receipt.id,report.id);assert.equal(receipt.replayed,true);
  await service(()=>assert.rejects(submit(farmer,'d'.repeat(64),[upload.id]),{code:'CW409'}));
  assert.equal((await db.query('select count(*)::int n from notifications')).rows[0].n,3);
  await t.test('personal folders protect shared reports, receipt retries and alerts', async()=>{
    const move=(who,kind,id,from,to)=>service(()=>db.query(
      'select cw_personal_move($1,null,$2,$3,$3,$4,$5)',[who.id,kind,id,from,to]));
    const folder=async (who,name)=>(await service(()=>db.query(
      'select cw_personal_items($1,null,$2,0) items',[who.id,name]))).rows[0].items;
    const visible=async who=>(await as(who,()=>db.query('select id from cw_my_reports'))).rows.length;
    await as(farmer,()=>assert.rejects(db.query('select cw_personal_items($1,null,$2,0)',[admin.id,'trash']),{code:'42501'}));
    await assert.rejects(move(other,'report',report.id,'active','trash'),{code:'P0002'});
    await assert.rejects(move(farmer,'report',report.id,'active','removed'),{code:'22023'});
    assert.equal(await visible(farmer),1);
    await move(farmer,'report',report.id,'active','archive');
    assert.equal((await folder(farmer,'archive'))[0].id,report.id);
    assert.deepEqual(await folder(admin,'archive'),[]);
    assert.equal(await visible(farmer),0);
    assert.equal((await as(farmer,()=>db.query('select cw_dashboard_summary() summary'))).rows[0].summary.total,0);
    assert.equal((await as(admin,()=>db.query('select cw_dashboard_summary() summary'))).rows[0].summary.total,1);
    assert.equal(await visible(admin),1);
    assert.equal((await service(()=>submit(farmer,'a'.repeat(64),[upload.id]))).rows[0].replayed,true);
    await move(farmer,'report',report.id,'archive','active');
    assert.equal(await visible(farmer),1);
    const alerts=async()=>(await as(admin,()=>db.query('select id from cw_my_alerts'))).rows;
    const notice=(await alerts())[0].id;
    await assert.rejects(move(other,'notification',notice,'active','trash'),{code:'P0002'});
    await move(admin,'notification',notice,'active','trash');
    assert.equal((await alerts()).length,0);
    await move(admin,'notification',notice,'trash','active');
    assert.equal((await alerts())[0].id,notice);
    await move(admin2,'report',report.id,'active','trash');
    await move(admin2,'report',report.id,'trash','removed');
    await assert.rejects(move(admin2,'report',report.id,'trash','active'),{code:'22023'});
    assert.equal(await visible(admin2),0);
    assert.equal(await visible(admin),1);
    assert.deepEqual(await folder(admin2,'trash'),[]);
  });
  await as(other,async()=>{
    assert.equal((await db.query('select * from case_attachments')).rows.length,0);
    assert.equal((await db.query("select * from storage.objects where bucket_id='cropwatch-case-media'")).rows.length,0);
    assert.equal((await db.query('select * from cw_case_contacts($1)',[report.id])).rows.length,0);
    const preferences=(await db.query('select profile_id from account_preferences')).rows;assert.ok(preferences.every(p=>p.profile_id===other.id));
    await assert.rejects(db.query('select * from cw_case_action($1,$2,$3,$4,$5,null,null,null,null,$6)',[other.id,report.id,randomUUID(),'a'.repeat(64),'review',[]]),{code:'42501'});
  });
  let request, assessment, info;
  await service(async()=>{
    await action(admin,report.id,'review');
    await action(admin,report.id,'assign',{technician:tech.id});
    await action(tech,report.id,'investigate');
    request=await action(admin,report.id,'work_request',{message:'Please document the field observations.'});
    const assessmentKey=randomUUID();const privateMedia=await stage(tech,assessmentKey,report.id,'e');await store(privateMedia);
    assessment=await action(tech,report.id,'assessment',{key:assessmentKey,message:'Fictional internal assessment.',media:[privateMedia.id]});
    await action(tech,report.id,'staff_message',{message:'I have started the requested work.',related:request.action_id});
    const infoKey=randomUUID();const video=await stage(tech,infoKey,report.id,'f','video/mp4');await store(video);
    info=await action(tech,report.id,'request_info',{key:infoKey,message:'Please describe when the leaves changed.',media:[video.id]});
  });
  // Even a misrouted internal-event notice must not reveal staff activity.
  const privateNotice=(await db.query("insert into notifications(recipient_id,incident_id,title,message,case_action_id)values($1,$2,'Internal event','Fictional internal detail',$3)returning id",[farmer.id,report.id,assessment.action_id])).rows[0].id;
  await as(farmer,async()=>{
    assert.equal((await db.query('select * from notifications where id=$1',[privateNotice])).rows.length,0);
    assert.equal((await db.query('select * from case_actions where id=$1',[assessment.action_id])).rows.length,0);
    assert.equal((await db.query('select * from case_actions where id=$1',[request.action_id])).rows.length,0);
    assert.equal((await db.query('select * from case_attachments')).rows.length,2);
    assert.equal((await db.query("select * from storage.objects where bucket_id='cropwatch-case-media'")).rows.length,0);
    const contacts=(await db.query('select * from cw_case_contacts($1)',[report.id])).rows;
    assert.deepEqual(contacts.map(row=>row.id),[tech.id]);assert.equal(contacts[0].phone,'+12025550101');
    assert.equal((await db.query('select phone from account_preferences where profile_id=$1',[tech.id])).rows.length,0);
    const notice=(await db.query("select id from notifications where event_type='information_requested'")).rows[0];
    await db.query('update notifications set read_at=now() where id=$1',[notice.id]);await db.query('update notifications set read_at=null where id=$1',[notice.id]);
    assert.equal((await db.query('select read_at from notifications where id=$1',[notice.id])).rows[0].read_at,null);
  });
  let reply,complete;
  await service(async()=>{
    const replyKey=randomUUID();const evidence=await stage(farmer,replyKey,report.id,'1');await store(evidence);
    reply=await action(farmer,report.id,'clarify',{key:replyKey,message:'I first noticed the change yesterday.',media:[evidence.id]});
    const replay=await action(farmer,report.id,'clarify',{key:replyKey,message:'I first noticed the change yesterday.',media:[evidence.id]});assert.equal(replay.action_id,reply.action_id);assert.equal(replay.replayed,true);
    const completeKey=randomUUID();complete=await action(tech,report.id,'work_complete',{key:completeKey,message:'The requested observation record is complete.',related:request.action_id});
    assert.equal((await action(tech,report.id,'work_complete',{key:completeKey,message:'The requested observation record is complete.',related:request.action_id})).replayed,true);
    await assert.rejects(action(tech,report.id,'work_complete',{message:'Duplicate completion.',related:request.action_id}),{code:'CW409'});
  });
  const replyRecipients=(await db.query('select recipient_id from notifications where case_action_id=$1 order by recipient_id',[reply.action_id])).rows.map(row=>row.recipient_id).sort();
  assert.deepEqual(replyRecipients,[admin.id,admin2.id,tech.id].sort());
  assert.deepEqual((await db.query('select recipient_id from notifications where case_action_id=$1',[complete.action_id])).rows.map(row=>row.recipient_id).sort(),[admin.id,admin2.id].sort());
  assert.equal((await db.query('select count(*)::int n from status_history where case_action_id=$1',[reply.action_id])).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from case_attachments where action_id=$1',[reply.action_id])).rows[0].n,1);
  await as(tech,async()=>{const contacts=(await db.query('select * from cw_case_contacts($1)',[report.id])).rows;assert.ok(contacts.some(row=>row.id===farmer.id&&row.phone));});
  await as(tech,()=>assert.rejects(db.query("select cw_bantay_cases($1,null,'all')",[tech.id]),{code:'42501'}));
  const facts=async user=>(await db.query("select cw_bantay_cases($1,$2,'all') facts",[user.id,report.id])).rows[0].facts;
  await service(async()=>{
    assert.equal((await facts(tech)).total,1);
    assert.equal((await facts(tech2)).total,0);
    assert.equal((await facts(other)).total,0);
    assert.equal((await facts(admin)).areas,null);
    await db.query("insert into cropwatch_private.messenger_contacts(page_id,psid,profile_id,last_message_at) values('4321','1234',$1,now())",[tech.id]);
    await db.query("insert into cropwatch_private.messenger_outbound(page_id,psid,event_key,content,profile_id,required_role,case_scope) values('4321','1234','queued', $1,$2,'technician',array[$3::uuid])",[{text:'private case'},tech.id,report.id]);
  });
  await service(()=>action(admin,report.id,'transfer',{technician:tech2.id,message:'Fictional reassignment for role-access verification.'}));
  await service(async()=>{
    assert.equal((await facts(tech)).total,0);
    assert.equal((await facts(tech2)).total,1);
    await db.query("select * from cw_messenger_claim('4321')");
    const queued=(await db.query("select state,content from cropwatch_private.messenger_outbound where event_key='queued'")).rows[0];
    assert.deepEqual(queued,{state:'restricted',content:{}});
  });
  await as(tech,async()=>{
    assert.equal((await db.query('select * from case_attachments')).rows.length,0);
    assert.equal((await db.query('select * from notifications where incident_id=$1',[report.id])).rows.length,0);
    assert.equal((await db.query('select * from cw_case_contacts($1)',[report.id])).rows.length,0);
    assert.equal((await db.query("select * from storage.objects where bucket_id='cropwatch-case-media'")).rows.length,0);
  });
  await as(tech2,async()=>assert.equal((await db.query('select * from case_actions where incident_id=$1',[report.id])).rows.length,10));
  const abandoned=await service(()=>stage(farmer,randomUUID(),null,'9'));
  await db.query("update cropwatch_private.staged_media set created_at=now()-interval '15 days' where id=$1",[abandoned.id]);
  await service(async()=>{
    assert.ok((await db.query('select * from cw_expired_media(100)')).rows.some(row=>row.id===abandoned.id));
    assert.equal((await db.query('select cw_finish_media_cleanup($1) n',[[upload.id]])).rows[0].n,0);
    assert.equal((await db.query('select cw_finish_media_cleanup($1) n',[[abandoned.id]])).rows[0].n,1);
  });
  await as(other,()=>assert.rejects(db.query('select * from cw_expired_media(100)'),{code:'42501'}));
  await db.query('delete from auth.sessions where id=$1',[farmer.session]);
  await as(farmer,async()=>assert.equal((await db.query('select * from case_attachments')).rows.length,0));
});
test('media validation re-encodes real images and rejects disguised or incomplete videos',async()=>{
  const png=await sharp({create:{width:24,height:24,channels:3,background:'#315b38'}}).png().toBuffer();
  for(const [name,type] of [['sample-video.mp4','video/mp4'],['sample-video.webm','video/webm']]) {
    const bytes=await readFile(new URL('fixtures/'+name,import.meta.url));
    const video=await validateMedia({buffer:bytes,size:bytes.length,mimetype:type});assert.equal(video.contentType,type);assert.ok(video.duration>0&&video.duration<2);
  }
  const media=await validateMedia({buffer:png,size:png.length,mimetype:'image/png'});assert.equal(media.contentType,'image/webp');
  await assert.rejects(validateMedia({buffer:Buffer.from('not video'),size:9,mimetype:'video/mp4'}),{status:422});
  await assert.rejects(validateMedia({buffer:png,size:png.length,mimetype:'video/webm'}),{status:422});
  await assert.rejects(validateMedia({buffer:png,size:png.length,mimetype:'image/jpeg'}),{status:422});
  assert.throws(()=>mediaIds([randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID(),randomUUID()]),{status:422});
});
test('each curated Farmer interface string has Filipino and Cebuano wording while user text remains literal',()=>{
  for(const [source,fil,ceb] of translations){assert.ok(source&&fil&&ceb);assert.equal(tr(source,'fil'),fil);assert.equal(tr(source,'ceb'),ceb);}
  assert.equal(tr('Fictional farmer observations about an unnamed crop.','ceb'),'Fictional farmer observations about an unnamed crop.');
  assert.equal(tr('Needs More Information','ceb'),'Gikinahanglan ang dugang nga impormasyon');
  assert.equal(tr('2 reports · Page 1 of 3','fil'),'2 ulat · Pahina 1 sa 3');
});

test('retry keys remain cryptographically random on local HTTP without randomUUID',()=>{
  const fallback={getRandomValues:bytes=>webcrypto.getRandomValues(bytes)};
  const keys=new Set(Array.from({length:100},()=>newKey(fallback)));
  assert.equal(keys.size,100);for(const key of keys)assert.match(key,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
});
