import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';
import { processWebPush } from '../src/web-push.js';

const config = readConfig();
if (!config.secure || !config.browserPush || !config.ready) {
  console.log('CropWatch browser push is paused.');
} else {
  try {
    console.log('CropWatch browser push:', await processWebPush(createClients(config).service, config.browserPush));
  } catch {
    console.error('CropWatch browser push could not finish. Unacknowledged jobs retain their lease.');
    process.exitCode = 1;
  }
}
