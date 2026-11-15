import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const baseSql = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create schema storage;
  grant usage on schema auth, storage to anon, authenticated, service_role;
  create table auth.users (id uuid primary key, raw_user_meta_data jsonb, is_anonymous boolean default false);
  create table auth.sessions (id uuid primary key, user_id uuid not null references auth.users);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb;
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt()->>'sub')::uuid;
  $$;
  create table storage.buckets (id text primary key, name text not null, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (bucket_id text references storage.buckets(id), name text, primary key (bucket_id, name));
  alter table storage.objects enable row level security;
  grant select on storage.objects to authenticated, service_role;
  grant insert on storage.objects to service_role;
  create policy test_unrelated_permissive_policy on storage.objects for select to authenticated using (true);
`;

// Regression checks exercise real PostgreSQL routines and RLS with Supabase-like
// auth/session/storage fixture tables; they do NOT replace live integration tests.
test('case videos, contact validation, notifications, action replay and private-media RLS', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(baseSql);
  const dir = new URL('../supabase/migrations/', import.meta.url);
  for (const filename of (await readdir(dir)).sort()) {
    await db.exec(await readFile(new URL(filename, dir), 'utf8'));
  }
  async function identity(role, phone = null) {
    const id = randomUUID(), session = randomUUID();
    await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',
      [id,{full_name:'Sample '+role,role:'administrator',...(phone ? {phone}: {})}]);
    assert.equal((await db.query('select role from public.profiles where id=$1',[id])).rows[0].role,'farmer');
    await db.query('update public.profiles set role=$2 where id=$1',[id,role]);
    await db.query('insert into auth.sessions values ($1,$2)',[session,id]);
    return {id,session};
  }
  const farmer = await identity('farmer','+639171234567');
  const otherFarmer = await identity('farmer');
  const admin = await identity('administrator');
  const technician = await identity('technician');
  const strangerTech = await identity('technician');
  assert.equal((await db.query('select phone from public.account_preferences where profile_id=$1',[farmer.id])).rows[0].phone,'+639171234567');
  async function asUser(user,fn) {
    await db.query("select set_config('request.jwt.claims',$1,false)",
      [JSON.stringify({sub:user.id,session_id:user.session,is_anonymous:false})]);
    await db.exec('set role authenticated');
    try { return await fn(); } finally { await db.exec('reset role'); }
  }
  async function service(fn) { await db.exec('set role service_role');try{return await fn()}finally{await db.exec('reset role')} }
  await service(async () => {
    await assert.rejects(db.query('select public.cw_save_account($1,$2,$3,$4,true)',
      [technician.id,'Sample Tech','12345','en']), {code:'22023'});
    await assert.rejects(db.query('select public.cw_manage_account_with_phone($1,$2,$3,true,$4)',
      [admin.id, otherFarmer.id,'technician','Training appointment']), {code:'22023'});
    await db.query('select public.cw_update_language($1,$2)',[farmer.id,'ceb']);
    await db.query('select public.cw_save_account($1,$2,$3,$4,true)',
      [technician.id,'Sample Tech','+639191234567','en']);
  });
  assert.equal((await db.query('select language from public.account_preferences where profile_id=$1',[farmer.id])).rows[0].language,'ceb');
  const reportKey = randomUUID(), videoHash='d'.repeat(64);
  const reportVideoPath=`${farmer.id}/${reportKey}/${videoHash}.mp4`;
  await db.query("insert into storage.objects values ('cropwatch-case-media',$1)",[reportVideoPath]);
  const submit = (refs) => db.query('select * from public.cw_submit_report_media($1,$2,$3,1::smallint,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb)',[
    farmer.id,reportKey,'a'.repeat(64),'Rice','2026-02-07','Not sure',
    'Brown spots on the leaves near the field entrance.',JSON.stringify({}),JSON.stringify([]),JSON.stringify(refs),
  ]);
  const video = {path:reportVideoPath,type:'video/mp4',bytes:1200};
  let incident;
  await service(async () => {
    await assert.rejects(submit([{...video,path:reportVideoPath+'-missing'}]),{code:'22023'});
    assert.equal((await db.query('select count(*)::int n from public.incidents')).rows[0].n,0);
    incident=(await submit([video])).rows[0];
    assert.equal((await submit([video])).rows[0].replayed,true);
    assert.equal((await db.query('select count(*)::int n from public.case_media')).rows[0].n,1);
    const adminNotice=(await db.query('select event_type from public.notifications where recipient_id=$1',[admin.id])).rows;
    assert.ok(adminNotice.some(({event_type})=>event_type==='report_submitted'));
  });
  const action=(who,name,key,message=null,assign=null,files=[]) => db.query(
    'select public.cw_record_case_action($1,$2,$3,$4,$5,null,$6,$7::jsonb) status',
    [who.id,incident.id,name,assign,message,key,JSON.stringify(files)]);
  let clarificationId;
  await service(async () => {
    await action(admin,'review',randomUUID());
    await action(admin,'assign',randomUUID(),null,technician.id);
    assert.ok((await db.query('select * from public.notifications where recipient_id=$1',[technician.id])).rows.length);
    await action(technician,'investigate',randomUUID());
    await action(admin,'staff_message',randomUUID(),'Please check the farmer’s crop notes.');
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[technician.id])).rows
      .some(({title})=>title==='Administrator sent a case message'));
    await action(technician,'staff_message',randomUUID(),'I will check the crop notes today.');
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[admin.id])).rows
      .some(({title})=>title==='Technician replied on a case'));
    await action(technician,'request_info',randomUUID(),'Please explain which leaves are affected.');
    await action(admin,'review_note',randomUUID(),'Please ask about the lower leaves.');
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[technician.id])).rows
      .some(({title})=>title==='Administrator message on your case'));
    const replyKey=randomUUID();
    const replyPath=`${farmer.id}/${replyKey}/${'e'.repeat(64)}.webp`;
    await db.query("insert into storage.objects values ('cropwatch-case-media',$1)",[replyPath]);
    const replyMedia=[{path:replyPath,type:'image/webp',bytes:1500}];
    assert.equal((await action(farmer,'clarify',replyKey,'The spots are mostly on the lower leaves.',null,replyMedia)).rows[0].status,'Under Investigation');
    assert.equal((await action(farmer,'clarify',replyKey,'The spots are mostly on the lower leaves.',null,replyMedia)).rows[0].status,'Under Investigation');
    const replies=(await db.query("select id from public.case_events where incident_id=$1 and action='clarify'",[incident.id])).rows;
    assert.equal(replies.length,1);
    clarificationId=replies[0].id;
    assert.equal((await db.query('select count(*)::int n from public.case_media where event_id=$1',[clarificationId])).rows[0].n,1);
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[admin.id])).rows
      .some(({title})=>title==='Farmer replied to information request'));
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[technician.id])).rows
      .some(({title})=>title==='Farmer provided more information'));
    await action(technician,'assessment',randomUUID(),'Possible blight, sample verification needed.');
    await action(technician,'release_update',randomUUID(),'We are checking the observed damage.');
    assert.ok((await db.query('select title from public.notifications where recipient_id=$1',[farmer.id])).rows
      .some(({title})=>title==='Technician shared a case update'));
    const keyed=(await db.query('select event_key, count(*)::int n from public.notifications where event_key is not null group by event_key')).rows;
    assert.ok(keyed.every(({n})=>n>=1));
  });
  await asUser(farmer, async () => {
    const visible=(await db.query('select action from public.case_events where incident_id=$1',[incident.id])).rows;
    assert.ok(visible.some(({action})=>action==='clarify'));
    assert.ok(!visible.some(({action})=>action==='assessment'));
    assert.ok(!visible.some(({action})=>action==='staff_message'));
    assert.equal((await db.query('select id from public.case_media where incident_id=$1',[incident.id])).rows.length,2);
    await assert.rejects(db.query('select object_path from public.case_media'),{code:'42501'});
    assert.equal((await db.query('select * from storage.objects where bucket_id=$1',['cropwatch-case-media'])).rows.length,0);
    assert.equal((await db.query('select phone from public.account_preferences')).rows.length,1);
  });
  await asUser(otherFarmer, async () => {
    assert.equal((await db.query('select id from public.case_media')).rows.length,0);
    assert.equal((await db.query('select id from public.case_events')).rows.length,0);
    assert.equal((await db.query('select id from public.notifications')).rows.length,0);
  });
  await asUser(strangerTech,async () => assert.equal((await db.query('select id from public.case_media')).rows.length,0));
  await asUser(technician,async () => assert.equal((await db.query('select id from public.case_media')).rows.length,2));
});
