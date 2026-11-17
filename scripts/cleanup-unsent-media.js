import { removeExpiredUploads } from '../src/routes/resumable-media.js';
import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { MEDIA_BUCKET } from '../src/media.js';
import { mutationData } from '../src/errors.js';

// Dry run unless explicitly invoked with --apply. No users, reports, actions,
// committed attachments or legacy photos are deleted by this operation.
const config = readConfig();
if (!config.ready) throw new Error('Configure this installation’s server-side Supabase credentials first.');
const service = createClients(config).service;
const rows = mutationData(await service.rpc('cw_expired_media', { p_limit: 100 }));
console.log(`${rows.length} uncommitted attachment(s) older than 14 days are eligible in this batch.`);
if (!process.argv.includes('--apply')) {
  console.log('Dry run. Add --apply to remove only these expired, unsent objects.');
} else if (rows.length) {
  const result = await service.storage.from(MEDIA_BUCKET).remove(rows.map(row => row.object_path));
  if (result.error) throw new Error('Storage cleanup failed. No tracking rows were removed; retry later.');
  const count = mutationData(await service.rpc('cw_finish_media_cleanup', { p_ids: rows.map(row => row.id) }));
  console.log(`${count} expired staging record(s) removed after Storage confirmed removal.`);
}

if (process.argv.includes('--apply')) console.log('Expired resumable uploads removed', await removeExpiredUploads(service));
