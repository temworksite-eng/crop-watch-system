import { createApp } from './app.js';
import { readConfig } from './config.js';

const config = readConfig();
const app = createApp(config);
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`CropWatch is running at ${config.origin}`);
  if (!config.ready) console.log('Add the dedicated Supabase credentials to .env to enable accounts and reports.');
});
server.requestTimeout = 60_000;
const stopMessengerDelivery = app.locals.startMessengerDelivery();
server.on('close', stopMessengerDelivery);
