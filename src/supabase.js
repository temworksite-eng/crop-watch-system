import { createClient } from '@supabase/supabase-js';

const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
export const PHOTO_BUCKET = 'cropwatch-incident-photos';

export function createClients(config) {
  if (!config.ready) return null;
  return {
    service: createClient(config.supabaseUrl, config.secretKey, { auth: authOptions }),
    auth: (options = {}) => createClient(config.supabaseUrl, config.publishableKey, { auth: { ...authOptions, ...options } }),
    scoped: (token) => createClient(config.supabaseUrl, config.publishableKey, {
      accessToken: async () => token,
    }),
  };
}
