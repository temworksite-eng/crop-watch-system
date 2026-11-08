import { randomBytes } from 'node:crypto';
import { readConfig } from '../src/config.js';
import { createClients } from '../src/supabase.js';

export function demoSetup() {
  if (process.env.ENABLE_DEMO_TOOLS !== '1') {
    throw new Error('Set ENABLE_DEMO_TOOLS=1 in your local .env for the dedicated CropWatch demo project.');
  }
  const config = readConfig();
  if (!config.ready) throw new Error('Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY first.');
  return { config, clients: createClients(config) };
}

export function demoIdentities(withAccessTests = false) {
  const accounts = [
    { slug: 'farmer', role: 'farmer', fullName: 'Mila Verde' },
    { slug: 'administrator', role: 'administrator', fullName: 'Ari Amihan' },
    { slug: 'technician', role: 'technician', fullName: 'Tala Silong' },
  ];
  if (withAccessTests) {
    accounts.push(
      { slug: 'other-farmer', role: 'farmer', fullName: 'Nico Haraya' },
      { slug: 'other-technician', role: 'technician', fullName: 'Lina Dalisay' },
    );
  }
  return accounts;
}

export async function createDemoAccount(service, identity, suffix) {
  const email = `${identity.slug}.${suffix}@example.com`;
  const password = `Cw!${randomBytes(16).toString('base64url')}7a`;
  // Fictional demonstration contact ONLY. Never use it to place actual calls.
  // Live Farmer and staff accounts must provide their real, consented numbers.
  const demoPhone = '+63900000000' + (['farmer','administrator','technician','other-farmer','other-technician'].indexOf(identity.slug) + 1);
  const { data, error } = await service.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: identity.fullName, phone: demoPhone },
  });
  if (error) throw new Error(`Could not create the ${identity.slug} demo account: ${error.message}`);
  const id = data.user.id;
  const profile = await service.from('profiles').update({ role: identity.role }).eq('id', id).select('id, role').single();
  if (profile.error || profile.data?.role !== identity.role) {
    const removed = await service.auth.admin.deleteUser(id);
    const extra = removed.error ? ` Remove the partial demo account ${email} in Supabase Authentication.` : '';
    throw new Error(`Could not set the ${identity.slug} role. Check the CropWatch migrations and Data API settings.${extra}`);
  }
  // Verify the private contact row exists even when an older trigger version
  // was used while provisioning. This script is limited to the demo project.
  const savedPhone = await service.from('account_preferences').upsert({ profile_id: id, phone: demoPhone }, { onConflict: 'profile_id' });
  if (savedPhone.error) {
    await service.auth.admin.deleteUser(id);
    throw new Error(`Could not save the ${identity.slug} demo phone number. Apply the latest migration before continuing.`);
  }
  return { ...identity, id, email, password, demoPhone };
}

export const demoSuffix = () => randomBytes(5).toString('hex');
