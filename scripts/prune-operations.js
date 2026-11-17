import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { mutationData } from '../src/errors.js';

const clients = createClients(readConfig());
if (!clients || !process.argv.includes('--apply')) throw new Error('Configure the intended database and pass --apply to prune expired operational aggregates.');
console.log('Expired operational observations removed', mutationData(await clients.service.rpc('cw_prune_operations')));
