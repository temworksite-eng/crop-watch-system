import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { mutationData } from '../src/errors.js';
import { credentialHash } from '../src/station-signature.js';
import { isUuid } from '../src/validation.js';

try {
  const config = readConfig();
  const clients = createClients(config);
  if (!clients || !config.fieldSensors) throw new Error('Configure the authorized station operations environment.');
  if (process.argv[2] === 'sweep') {
    console.log('Station offline alerts opened', mutationData(await clients.service.rpc('cw_station_sweep')));
  } else {
    const [action, station, operator, filename] = process.argv.slice(2);
    if (action !== 'issue' || !isUuid(station) || !isUuid(operator) || !filename) {
      throw new Error('Use issue STATION_UUID ADMIN_UUID NEW_KEY_FILE or sweep.');
    }
    const credential = 'cws_' + randomBytes(32).toString('hex');
    await writeFile(filename, credential + '\n', { flag:'wx', mode:0o600 });
    // Write first so a lost response never makes it impossible to recover the new credential.
    mutationData(await clients.service.rpc('cw_station_issue_key', { p_id:station, p_actor:operator, p_hash:credentialHash(credential) }));
    console.log('Station credential provisioned. Transfer the private key file to the authorized gateway.');
  }
} catch (error) {
  console.error('Station operation did not finish.', error.message);
  process.exitCode = 1;
}
