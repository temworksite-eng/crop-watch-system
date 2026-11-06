import { createDemoAccount, demoIdentities, demoSetup, demoSuffix } from './demo-support.js';

try {
  const { clients } = demoSetup();
  const suffix = demoSuffix();
  const identities = demoIdentities(process.argv.includes('--with-access-tests'));
  for (const identity of identities) {
    const account = await createDemoAccount(clients.service, identity, suffix);
    console.log(`\n${account.role.toUpperCase()} · ${account.fullName}\nEmail     ${account.email}\nPassword  ${account.password}`);
  }
  console.log('\nUse these credentials on the same CropWatch sign-in page.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
