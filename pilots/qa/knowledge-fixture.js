// Disposable, loopback-only test. No service credentials or hosted database.
import { PGlite } from '@electric-sql/pglite';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import express from 'express';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { fieldRoutes } from '../../src/routes/field-tools.js';
import { bantayRoutes } from '../../src/routes/bantay.js';

const db=new PGlite();
await db.exec((await readFile('test/database.test.js','utf8')).match(/const baseSql = `([\s\S]*?)`;/)[1]);
for (const file of (await readdir('supabase/migrations')).filter(x=>x.endsWith('.sql')).sort())
  await db.exec(await readFile('supabase/migrations/'+file,'utf8'));
const actors=new Map();
for (const role of ['farmer','technician','administrator']) {
  const id=randomUUID(),session=randomUUID();
  await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',[id,{full_name:'Test '+role,phone:'+639123456789'}]);
  await db.query('update profiles set role=$2 where id=$1',[id,role]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[session,id]);
  actors.set(role,{actor:{id,role,full_name:'Test '+role},authSession:{token:'qa.'+Buffer.from(JSON.stringify({session_id:session})).toString('base64url')+'.test'}});
}
await db.exec('set role service_role');
const service={async rpc(name,{p_actor,p_session,op,a}) {
  if (name==='cw_bantay_history') return {data:{enabled:false,turns:[]}};
  if (name!=='cw_fieldlens_knowledge') throw Error('Unexpected RPC '+name);
  try {return {data:(await db.query('select public.cw_fieldlens_knowledge($1,$2,$3,$4) value',[p_actor,p_session,op,a])).rows[0].value};}
  catch(error){return {error};}
}};
const config=readConfig({CROPWATCH_FIELDLENS_KNOWLEDGE:'1'});
const app=express();
app.use(express.json(),(req,res,next)=>{
  Object.assign(req,actors.get(req.get('X-QA-Role')));
  req.db={rpc:async()=>({data:{items:[],categories:['Crop Health'],permissions:[{scope:'region'}]}})};
  next();
});
const requireSession=(req,res,next)=>req.actor?next():res.sendStatus(401);
app.get('/api/notifications',(req,res)=>res.json({items:[],page:1,pages:1,total:0,unread:0}));
app.get('/api/context',(req,res)=>res.json({profile:req.actor,language:'en',fieldlensKnowledge:true,fieldlensAdvisories:true}));
app.use(['/api/mobile','/api'],fieldRoutes(config,requireSession,{service}),bantayRoutes(null,service,requireSession,null,true));
app.use((error,req,res,_next)=>res.status(error.status || 500).json({error:error.message}));
app.use(createApp(readConfig({})));
const server=app.listen(0,'127.0.0.1',()=>console.log(server.address().port));
