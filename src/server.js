import { createApp } from './app.js';
import { startMessengerWorker } from './messenger/worker.js';
import { createClients } from './supabase.js';
import { readConfig } from './config.js';

const config = readConfig();
const server = createApp(config).listen(config.port, '0.0.0.0', () => {
  console.log(`CropWatch is running at ${config.origin}`);
  if (!config.ready) console.log('Add the dedicated Supabase credentials to .env to enable accounts and reports.');
});
server.requestTimeout = 60_000;

if (config.messengerDemo) {
  server.on('close', startMessengerWorker(config.messengerDemo, createClients(config)));
}
