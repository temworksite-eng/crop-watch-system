import { createClient } from '@supabase/supabase-js';
import { facebookProviderCheck } from './auth-providers.js';

const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
export const PHOTO_BUCKET = 'cropwatch-incident-photos';

function boundedFetch(input, init) {
  const timeout = AbortSignal.timeout(15_000);
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  return fetch(input, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
}
const global = { fetch: boundedFetch };

export function createClients(config) {
  if (!config.ready) return null;
  return {
    facebookAvailable: facebookProviderCheck(config),
    service: createClient(config.supabaseUrl, config.secretKey, { global, auth: authOptions }),
    auth: (options = {}) => createClient(config.supabaseUrl, config.publishableKey, { global, auth: { ...authOptions, ...options } }),
    scoped: (token) => createClient(config.supabaseUrl, config.publishableKey, {
      global, accessToken: async () => token,
    }),
  };
}
