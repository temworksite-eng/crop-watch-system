import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { PGlite } from '@electric-sql/pglite';

const requested = process.argv.slice(2).map(Number);
const levels = requested.length ? requested : [2000, 20000];
if (levels.some((size, index) => !Number.isInteger(size) || size < 1 || size > 100000 || (index && size <= levels[index - 1]))) {
  throw new Error('Choose increasing fixture sizes between 1 and 100,000 reports.');
}
const folder = new URL('../supabase/migrations/', import.meta.url);
const fixture = await readFile(new URL('../test/database.test.js', import.meta.url),'utf8');
const db = new PGlite();
try {
  await db.exec(fixture.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  for (const file of (await readdir(folder)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file,folder),'utf8'));
  }
  const admin = randomUUID(), session = randomUUID();
  await db.query('insert into auth.users(id,raw_user_meta_data) values ($1,$2)',[admin,{full_name:'Benchmark administrator'}]);
  await db.query("update profiles set role='administrator' where id=$1",[admin]);
  await db.query('insert into auth.sessions(id,user_id) values ($1,$2)',[session,admin]);
  const owners = (await db.query(`insert into auth.users(id,raw_user_meta_data)
    select gen_random_uuid(),jsonb_build_object('full_name','Benchmark farmer ' || n)
    from generate_series(1,100) n returning id`)).rows.map(row => row.id);
  const measured = [];
  let previous = 0;
  for (const size of levels) {
    await db.query(`insert into incidents(farmer_id,crop,observed_on,suspected_type,description,status,submission_key,submission_hash,
      municipality_code,barangay_name,symptoms,created_at)
      select ($1::uuid[])[1+n%100],(array['Rice','Maize','Banana','Cacao'])[1+n%4],current_date,
        'Possible pest','Synthetic analytics fixture record.',
        (array['Submitted','Under Review','Needs More Information','Resolved'])[1+n%4],
        gen_random_uuid(),repeat('a',64),'1630400000','Synthetic benchmark area',
        case when n%2=0 then 'Fixture symptoms' end,now()-(n%80)*interval '1 day'
      from generate_series($2::int+1,$3::int) n`,[owners,previous,size]);
    await db.query(`insert into status_history(incident_id,changed_by,actor_role,from_status,to_status,created_at)
      select id,$1,'administrator','Submitted','Under Review',created_at+interval '1 hour'
      from incidents i where i.created_at < now()-interval '1 hour'
      and not exists(select 1 from status_history h where h.incident_id=i.id)`,[admin]);
    await db.exec('analyze');
    await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:admin,session_id:session})]);
    await db.exec('set role authenticated');
    await db.query('select cw_case_analytics(90),cw_operations_analytics(90)');
    const times = [];
    for (let i=0;i<9;i++) {
      const start=performance.now();
      await db.query('select cw_case_analytics(90),cw_operations_analytics(90)');
      times.push(Math.round((performance.now()-start)*10)/10);
    }
    times.sort((a,b)=>a-b);
    measured.push({reports:size, iterations:times.length, median_ms:times[4], max_ms:times[8]});
    await db.exec('reset role');
    previous=size;
  }
  console.log(JSON.stringify({database:'PostgreSQL WASM via PGlite',workload:'synthetic isolated Administrator report and operations summaries',measured},null,2));
} finally { await db.close(); }
