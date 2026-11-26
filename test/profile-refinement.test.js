import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { validateReport } from '../src/validation.js';
import { queueChoices } from '../public/assets/report-guidance.js';
async function setup(t) {
 const db=new PGlite();t.after(()=>db.close());
 const source=await readFile(new URL('database.test.js',import.meta.url),'utf8');await db.exec(source.match(/const baseSql = `([\s\S]*?)`;/)[1]);
 const dir=new URL('../supabase/migrations/',import.meta.url);for(const file of(await readdir(dir)).sort())await db.exec(await readFile(new URL(file,dir),'utf8'));
 async function identity(role){const id=randomUUID(),session=randomUUID();await db.query('insert into auth.users(id,raw_user_meta_data)values($1,$2)',[id,{full_name:'Fictional '+role,contact_phone:'09123456789',role:'administrator'}]);assert.equal((await db.query('select role from profiles where id=$1',[id])).rows[0].role,'farmer');await db.query('update profiles set role=$2 where id=$1',[id,role]);await db.query('insert into auth.sessions values($1,$2)',[session,id]);return{id,session};}
 async function as(user,callback){await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:user.id,session_id:user.session,is_anonymous:false})]);await db.exec('set role authenticated');try{return await callback();}finally{await db.exec('reset role');}}
 async function service(callback){await db.exec('set role service_role');try{return await callback();}finally{await db.exec('reset role');}}
 return {db,identity,as,service};
}
test('profile cards, private pictures and contact data follow current case access, including after reassignment',async t=>{
 const {db,identity,as,service}=await setup(t),farmer=await identity('farmer'),other=await identity('farmer'),admin=await identity('administrator'),tech=await identity('technician'),tech2=await identity('technician');
 const scope=randomUUID();
 const report=(await service(()=>db.query('select * from cw_submit_report_media($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10::uuid[])',[farmer.id,scope,'a'.repeat(64),'Rice','2026-01-01','Others','Fictional leaves appear different.',{municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon',suspected_issue:'Flooding observed'},[],[]]))).rows[0];
 const action=(type,technician=null)=>service(()=>db.query('select * from cw_case_action($1,$2,$3,$4,$5,$6,$7,null,null,$8)',[admin.id,report.id,randomUUID(),'b'.repeat(64),type,technician,'Fictional case action',[]]));
 await action('review');await action('assign',tech.id);
 const path=farmer.id+'/'+randomUUID()+'.webp';await db.query("insert into storage.objects values('cropwatch-profile-pictures',$1)",[path]);
 await service(()=>db.query('select cw_save_avatar($1,$2,512)',[farmer.id,path]));
 await as(tech,async()=>{const card=(await db.query('select * from cw_profile_card($1)',[farmer.id])).rows[0];assert.equal(card.phone,'+639123456789');assert.ok(card.avatar_updated_at);assert.equal(card.email,undefined);assert.equal(card.object_path,undefined);});
 await as(other,async()=>{assert.equal((await db.query('select * from cw_case_assignment($1)',[report.id])).rows.length,0);assert.equal((await db.query('select * from cw_profile_card($1)',[farmer.id])).rows.length,0);await assert.rejects(db.query('select cw_avatar_path($1)',[farmer.id]),{code:'42501'});await assert.rejects(db.query('select cw_save_avatar($1,null,null)',[farmer.id]),{code:'42501'});assert.equal((await db.query("select * from storage.objects where bucket_id='cropwatch-profile-pictures'")).rows.length,0);});
 await as(farmer,async()=>{assert.equal((await db.query('select * from cw_case_assignment($1)',[report.id])).rows[0].remarks,null);assert.equal((await db.query('select * from cw_profile_card($1)',[tech.id])).rows.length,1);assert.equal((await db.query('select * from cw_profile_card($1)',[admin.id])).rows.length,1);assert.equal((await db.query('select * from cw_profile_card($1)',[other.id])).rows.length,0);await assert.rejects(db.query('update profiles set role=$1 where id=$2',['administrator',farmer.id]),{code:'42501'});});
 await service(()=>assert.rejects(db.query('select cw_save_avatar($1,$2,512)',[tech.id,path]),{code:'22023'}));
 await action('transfer',tech2.id);
 await as(tech,async()=>assert.equal((await db.query('select * from cw_profile_card($1)',[farmer.id])).rows.length,0));
 await as(tech2,async()=>assert.equal((await db.query('select * from cw_profile_card($1)',[farmer.id])).rows.length,1));
 const badScope=randomUUID();await service(()=>assert.rejects(db.query('select * from cw_submit_report_media($1,$2,$3,null,$4,$5,$6,$7,$8,$9,$10::uuid[])',[farmer.id,badScope,'c'.repeat(64),'Rice','2026-01-01','Others','Fictional leaves changed.',{municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon'},[],[]]),{code:'23514'}));
 assert.equal((await db.query('select count(*)::int n from incidents')).rows[0].n,1);
 await service(()=>db.query('select cw_save_avatar($1,null,null)',[farmer.id]));assert.equal((await db.query('select count(*)::int n from cropwatch_private.profile_pictures')).rows[0].n,0);
});
test('authorized Administrator promotions are audited, revoke old sessions, and protect the last active Administrator',async t=>{
 const {db,identity,as,service}=await setup(t),admin=await identity('administrator'),farmer=await identity('farmer'),other=await identity('farmer');
 const manage=(actor,target,role,active=true)=>db.query('select cw_manage_account($1,$2,$3,$4,$5)',[actor.id,target.id,role,active,'Fictional authorized access change']);
 await service(()=>assert.rejects(manage(farmer,farmer,'administrator'),{code:'42501'}));
 await as(farmer,()=>assert.rejects(manage(admin,farmer,'administrator'),{code:'42501'}));
 await service(()=>assert.rejects(manage(admin,admin,'farmer'),{code:'CW409'}));
 await service(()=>manage(admin,farmer,'administrator'));
 assert.equal((await db.query('select role from profiles where id=$1',[farmer.id])).rows[0].role,'administrator');
 assert.equal((await db.query('select * from auth.sessions where user_id=$1',[farmer.id])).rows.length,0);
 await as(farmer,async()=>assert.equal((await db.query('select * from profiles')).rows.length,0));
 await db.query('insert into auth.sessions values($1,$2)',[farmer.session,farmer.id]);
 await service(()=>manage(farmer,admin,'farmer'));
 await service(()=>assert.rejects(manage(farmer,farmer,'technician'),{code:'CW409'}));
 await service(()=>assert.rejects(manage(admin,other,'administrator'),{code:'42501'}));
 assert.equal((await db.query("select count(*)::int n from audit_events where action='account_changed'")).rows[0].n,2);
});
test('The observation is sufficient and legacy report details are preserved when supplied',()=>{
 const input={submission_key:randomUUID(),province_code:'1630400000',municipality_code:'1630400000',barangay_code:'1630400007',barangay_name:'Ampayon',crop:'Rice',observed_on:'2026-01-01',suspected_type:'Others',description:'Fictional crop changes observed.'};
 assert.equal(validateReport(input).suspected_type,'Not sure');
 const {suspected_type,...simple}=input;assert.equal(validateReport(simple).description,input.description);assert.throws(()=>validateReport({...input,suspected_issue:'x'.repeat(121)}),{status:422});
 assert.equal(validateReport({...input,suspected_issue:'  Flooding observed  '}).suspected_issue,'Flooding observed');
 assert.deepEqual(queueChoices('farmer'),[]);assert.deepEqual(queueChoices('technician')[0],['','All reports']);assert.ok(!queueChoices('administrator').some(([id])=>id==='action'));
});
