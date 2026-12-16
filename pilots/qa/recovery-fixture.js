// Disposable PostgreSQL with synthetic identities. No credentials or hosted database.
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import express from 'express';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { incidentRoutes } from '../../src/routes/incidents.js';

const db=new PGlite();
await db.exec((await readFile('test/database.test.js','utf8')).match(/const baseSql = `([\s\S]*?)`;/)[1]);
for(const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort())
  await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
const actors={};
for (const role of ['farmer','technician','administrator']) {
  const id=randomUUID(),session=randomUUID();
  await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',[id,{full_name:'Test '+role,phone:'+639123456789'}]);
  await db.query('update profiles set role=$2 where id=$1',[id,role]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,id]);
  actors[role]={actor:{id,role},authSession:{token:'qa.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.test'}};
}
const id='00000000-0000-4000-8000-000000000029';
await db.query(`insert into incidents(id,farmer_id,crop,observed_on,suspected_type,description,status,submission_key,
  submission_hash,municipality_code,barangay_code,barangay_name)
  values($1,$2,'Rice',current_date-2,'Possible disease','Small spots','Under Investigation',$3,$4,'1630400000','1630400007','Ampayon')`,
  [id,actors.farmer.actor.id,randomUUID(),'b'.repeat(64)]);
await db.query("insert into assignments(incident_id,technician_id,assigned_by,assigned_at) values ($1,$2,$3,now()-interval '2 days')",
  [id,actors.technician.actor.id,actors.administrator.actor.id]);
await db.query(`insert into cropwatch_private.fieldlens_investigations(incident_id,technician_id,assigned_at,
  observed_on,sign,extent,evidence,followup,notes,inspected,affected)
  select incident_id,technician_id,assigned_at,current_date-1,'spots','patch','consistent','monitor','PRIVATE CHECK',25,4
  from assignments where incident_id=$1`,[id]);
await db.exec('set role service_role');
const service={async rpc(name,{p_actor,p_session,p_case,a,entry}){
  if(!['cw_fieldlens_recovery','cw_fieldlens_investigations'].includes(name)) throw Error('Unexpected operation');
  const value=name==='cw_fieldlens_recovery'?a:entry;
  try{return {data:(await db.query('select '+name+'($1,$2,$3,$4) value',[p_actor,p_session,p_case,value])).rows[0].value};}
  catch(error){return {error};}
}};
const app=express();
app.use(express.json());
function session(req,res,next) {
  const user=actors[req.get('X-QA-Role')];
  if(!user?.actor) return res.sendStatus(401);
  Object.assign(req,user);
  req.db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{phone:'+639123456789'}})})})})};
  next();
}
app.use(['/api/mobile','/api'],incidentRoutes({service},session,null,true,true,true,true,true,true,true));
app.use((error,req,res,next)=>res.status(error.status||500).json({error:error.message}));
app.use(createApp(readConfig({})));
const server=app.listen(0,'127.0.0.1',()=>console.log(server.address().port));
