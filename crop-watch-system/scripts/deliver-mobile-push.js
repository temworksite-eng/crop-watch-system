import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { runPushDelivery } from '../src/push.js';

try {
  const config = readConfig();
  if (!config.ready || !config.pushEnabled || !config.pushAccessToken) {
    throw new Error('Configure the CropWatch database, CROPWATCH_PUSH_ENABLED and EXPO_PUSH_ACCESS_TOKEN.');
  }
  const { service } = createClients(config);
  const claimed = await runPushDelivery(service, config.pushAccessToken);
  console.log('CropWatch push jobs processed', claimed);
} catch (error) {
  console.error('CropWatch push run failed', error.message);
  process.exitCode = 1;
}
