// A feature flag alone does not prove that the Supabase provider is enabled.
export function facebookProviderCheck(config, request = fetch) {
  let cached = false;
  let validUntil = 0;
  let pending;
  return async function facebookAvailable() {
    if (!config.ready || !config.facebook) return false;
    if (Date.now() < validUntil) return cached;
    if (!pending) pending = (async () => {
      try {
        const response = await request(new URL('/auth/v1/settings', config.supabaseUrl), {
          headers: { apikey: config.publishableKey }, signal: AbortSignal.timeout(5000),
        });
        const settings = response.ok ? await response.json() : null;
        cached = settings?.external?.facebook === true;
        validUntil = Date.now() + (response.ok ? 60000 : 10000);
      } catch {
        cached = false;
        validUntil = Date.now() + 10000;
      } finally { pending = null; }
      return cached;
    })();
    return pending;
  };
}
