import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('hosted acceptance scripts exercise the complete schema and roll back their fixtures', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const fixture = await readFile(new URL('database.test.js', import.meta.url), 'utf8');
  await db.exec(fixture.match(/const baseSql = `([\s\S]*?)`;/)[1]);
  await db.exec('grant insert,delete on storage.objects to service_role');
  const migrations = new URL('../supabase/migrations/', import.meta.url);
  for (const name of (await readdir(migrations)).sort()) {
    await db.exec(await readFile(new URL(name, migrations), 'utf8'));
  }
  for (const name of ['hosted-role-rollback.sql', 'hosted-feature-rollback.sql']) {
    await t.test(name, async () => {
      const sql = await readFile(new URL('../pilots/qa/' + name, import.meta.url), 'utf8');
      const result = await db.exec(sql);
      assert.match(result.at(-1).rows[0].verification, /^Passed /);
      for (const table of ['public.profiles', 'public.incidents', 'public.notifications',
        'public.case_actions', 'public.verified_diagnoses', 'storage.objects',
        'cropwatch_private.mao_advisories', 'cropwatch_private.support_messages']) {
        assert.equal((await db.query('select count(*)::int as total from ' + table)).rows[0].total, 0,
          name + ' retained fixture rows in ' + table);
      }
    });
  }
});
