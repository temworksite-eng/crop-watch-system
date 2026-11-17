import { processAnalysisJobs, registerAnalysisModel, researchConfigured } from '../src/analysis.js';
import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';

try {
  const config = readConfig();
  if (!config.ready || !researchConfigured(config)) {
    throw new Error('Configure an isolated research origin and its database before running analysis.');
  }
  const { service } = createClients(config);
  if (process.argv[2] === 'register') {
    await registerAnalysisModel(service);
    console.log('Registered the paused research model.');
  } else {
    console.log('CropWatch analysis jobs', await processAnalysisJobs(service));
  }
} catch {
  console.error('CropWatch analysis could not finish. Check the isolated configuration and migration.');
  process.exitCode = 1;
}
