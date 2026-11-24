import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import sharp from 'sharp';
import { PART_BYTES, QUARANTINE, resumableMediaRoutes } from '../src/routes/resumable-media.js';
import { storageObjectReady } from '../src/routes/media.js';

test('private media checks distinguish a missing object from a temporary storage or authorization failure', () => {
  assert.equal(storageObjectReady({data:{name:'photo'}}), true);
  assert.equal(storageObjectReady({error:{statusCode:'404',message:'Object not found'}}), false);
  assert.equal(storageObjectReady({error:{status:400,message:'Object not found'}}), false);
  for (const result of [{data:null},{error:{status:403}},{error:{status:503}}]) {
    assert.throws(()=>storageObjectReady(result), { status:503 });
  }
});

test('a lost chunk response resumes from private Storage without exposing chunks or duplicating staged media', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const spec = await readFile(new URL('database.test.js',import.meta.url),'utf8');
  await db.exec(spec.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  const dir = new URL('../supabase/migrations/',import.meta.url);
  for (const file of (await readdir(dir)).sort()) await db.exec(await readFile(new URL(file,dir),'utf8'));
  const owner = randomUUID(), another = randomUUID(), file = randomUUID(), scope = randomUUID();
  const name = 'Isolated sample.png', type = 'image/png';
  const bytes = await sharp(randomBytes(650*650*3),{raw:{width:650,height:650,channels:3}})
    .png({compressionLevel:0}).toBuffer();
  const p1 = bytes.subarray(0,PART_BYTES), p2 = bytes.subarray(PART_BYTES);
  assert.ok(p2.length > 0 && p2.length < PART_BYTES);
  await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$3),($2,$3)',[owner,another,
    {full_name:'Isolated Farmer',phone:'+639123456789'}]);
  await db.query('select cw_mobile_write_draft($1,$2,0,$3)',[owner,scope,{fields:{},files:[{id:file,name,type,size:bytes.length}]}]);
  await db.query("insert into storage.objects(bucket_id,name) values($1,'test-part')",[QUARANTINE]);
  await db.exec('set role authenticated');
  assert.deepEqual((await db.query('select * from storage.objects where bucket_id=$1',[QUARANTINE])).rows,[]);
  await assert.rejects(db.query('select * from cropwatch_private.resumable_media'),{code:'42501'});
  await db.exec('reset role');
  const storage = new Map();
  let failCommit = true;
  const service = {
    async rpc(method, args) {
      if (method==='cw_resumable_media' && args.p_action==='commit' && failCommit) {
        failCommit=false; return {error:{code:'TEMPORARY'}};
      }
      const parameters=Object.values(args);
      await db.exec('set role service_role');
      try {
        const isComposite=method==='cw_stage_media';
        const inputs=parameters.map((_,i)=>'$'+(i+1)).join(',');
        const {rows}=await db.query(isComposite?`select * from ${method}(${inputs})`:`select ${method}(${inputs}) data`,parameters);
        return {data:isComposite?rows:rows[0].data};
      } catch (error) { return {error}; }
      finally { await db.exec('reset role'); }
    },
    storage:{from(bucket) {
      const key=path=>bucket+'/'+path;
      return {
        async upload(path,bytes) {
          if (storage.has(key(path))) return {error:{code:'exists'}};
          storage.set(key(path),Buffer.from(bytes)); return {data:{path}};
        },
        async info(path) { return {data:storage.has(key(path))?{path}:null}; },
        async download(path) { return {data:storage.has(key(path))?new Blob([storage.get(key(path))]):null}; },
        async remove(paths) { for(const path of paths) storage.delete(key(path)); return {data:[]}; },
      };
    }},
  };
  const app=express();
  app.use(express.json());
  app.use(resumableMediaRoutes({service},(req,res,next)=>{
    req.actor={id:req.get('x-test-role')==='other'?another:owner,role:'farmer'};
    req.db={from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{phone:'+639123456789'}})})})})};
    next();
  }));
  app.use((error,req,res,next)=>res.status(error.status || 500).json({error:error.message}));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(()=>server.close());
  const base='http://127.0.0.1:'+server.address().port+'/media/resume/'+file;
  const send=(path,method,body,other=false)=>fetch(base+path,{method,body:Buffer.isBuffer(body)?body:JSON.stringify(body),
    headers:{ 'content-type':Buffer.isBuffer(body)?'application/octet-stream':'application/json',...(other?{'x-test-role':'other'}:{}) }});
  const open=(other=false)=>send('','POST',{scope,size:bytes.length,type,name},other);
  assert.equal((await open(true)).status,409);
  assert.equal((await (await open()).json()).next_part,0);
  assert.equal((await send('/parts/1','PUT',p2)).status,409);
  assert.equal((await send('/parts/0','PUT',p1)).status,503);
  assert.equal((await (await open()).json()).next_part,0);
  const altered = Buffer.from(p1); altered[97] ^= 1;
  assert.equal((await send('/parts/0','PUT',altered)).status,409);
  assert.equal((await (await send('/parts/0','PUT',p1)).json()).next_part,1);
  assert.equal((await (await open()).json()).next_part,1);
  assert.equal((await (await send('/parts/1','PUT',p2)).json()).next_part,2);
  const finalize = await send('/finish','POST',{});
  const finished = await finalize.json();
  assert.equal(finalize.status,200,JSON.stringify(finished));
  assert.match(finished.media_id,/^[\da-f-]{36}$/);
  assert.equal((await (await send('/finish','POST',{})).json()).media_id,finished.media_id);
  assert.equal((await db.query('select count(*)::int from cropwatch_private.staged_media')).rows[0].count,1);
  assert.ok([...storage.keys()].every(key=>!key.startsWith(QUARANTINE)));
});
