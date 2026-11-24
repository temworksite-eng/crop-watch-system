import { browserPushConfig } from './web-push.js';

export function readConfig(env = process.env) {
  const port = Number(env.PORT || 3000);
  const origin = new URL(env.APP_ORIGIN || `http://localhost:${port}`);
  const secure = origin.protocol === 'https:';
  if (!secure && (origin.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))) {
    throw new Error('APP_ORIGIN must use HTTPS outside localhost.');
  }
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('APP_ORIGIN must contain only the protocol, host and optional port.');
  }

  const supabaseUrl = env.SUPABASE_URL?.trim();
  const publishableKey = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  const secretKey = env.SUPABASE_SECRET_KEY?.trim();
  const ready = Boolean(supabaseUrl && !supabaseUrl.includes('YOUR_CROPWATCH_PROJECT') && publishableKey && secretKey);
  if (env.NODE_ENV === 'production' && (!secure || !ready)) {
    throw new Error('Set an HTTPS APP_ORIGIN and the dedicated Supabase credentials before starting in production.');
  }

  if (ready) {
    const database = new URL(supabaseUrl);
    const localDatabase = !secure && ['localhost', '127.0.0.1', '[::1]'].includes(database.hostname);
    if (database.origin !== supabaseUrl.replace(/\/$/, '') || (database.protocol !== 'https:'
        && !(database.protocol === 'http:' && localDatabase))) {
      throw new Error('SUPABASE_URL must use an HTTPS origin outside local development.');
    }
  }
  const proxyValue = env.CROPWATCH_TRUST_PROXY_HOPS ?? (env.RENDER === 'true' ? '1' : '0');
  if (!/^[0-2]$/.test(proxyValue)) throw new Error('CROPWATCH_TRUST_PROXY_HOPS must be 0, 1 or 2.');
  const trustedProxyHops = Number(proxyValue);
  const facebook = ready && env.ENABLE_FACEBOOK_AUTH === '1';
  return {
    port, origin: origin.origin, secure, trustedProxyHops, ready, supabaseUrl, publishableKey, secretKey, facebook,
    facebookLinking: facebook && env.ENABLE_FACEBOOK_LINKING === '1',
    pushEnabled: env.CROPWATCH_PUSH_ENABLED === '1' && Boolean(env.EXPO_PUSH_ACCESS_TOKEN?.trim()),
    pushAccessToken: env.EXPO_PUSH_ACCESS_TOKEN?.trim(),
    browserPush: browserPushConfig(env),
    legacyGateway: env.CROPWATCH_GATEWAY_LEGACY_BEARER === '1',
    fieldSensors: env.CROPWATCH_SENSOR_PILOT === '1',
    aiConsent: env.CROPWATCH_AI_RESEARCH_CONSENT === '1',
    analysisResearchOrigin: env.CROPWATCH_AI_RESEARCH_ORIGIN?.trim(),
    photoGuide: env.CROPWATCH_PHOTO_GUIDE === '1',
  };
}
