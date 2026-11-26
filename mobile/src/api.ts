import Constants from 'expo-constants';
import { createClient } from '@supabase/supabase-js';
import { authStorage, readSecret, writeSecret } from './device';

export const origin: string = Constants.expoConfig?.extra?.apiOrigin ?? 'https://cropwatch-caraga.onrender.com';
const localHttp = Constants.expoConfig?.extra?.localHttp === true;
const url = new URL(origin);
if ((url.protocol !== 'https:' && !(localHttp && url.protocol === 'http:' && ['10.0.2.2', 'localhost', '127.0.0.1'].includes(url.hostname)))
    || url.origin !== origin) throw new Error('Configure the CropWatch API origin as an HTTPS URL without a path.');
const authConfigKey = 'cropwatch.public-auth.' + url.host.replace(/[^a-zA-Z0-9.-]/g, '_');
export const vaultNamespace = url.protocol.replace(':', '') + '.' + url.host.replace(/[^a-zA-Z0-9.-]/g, '_');
const authKey = 'cropwatch-supabase-' + vaultNamespace;
export const deviceIdentityKey = authKey + '.verified-owner';

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}
export function responseError(status: number, body: { error?: string; fields?: Record<string, string> } | undefined) {
  return new ApiError(status, body?.error || 'CropWatch could not complete this request. Try again.', body?.fields);
}

export function apiUrl(path: string) {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('..')) throw new Error('Invalid CropWatch route.');
  return origin + '/api/mobile' + path;
}

type AuthConfig = { origin: string; supabaseUrl: string; publishableKey: string };
type Client = ReturnType<typeof safeAuthConfig>;
let opening: Promise<Client> | undefined;
function safeAuthConfig(input: AuthConfig) {
  if (input.origin !== origin || !input.publishableKey || input.publishableKey.startsWith('sb_secret_')) throw new Error('Invalid CropWatch sign-in configuration.');
  const target = new URL(input.supabaseUrl);
  if (target.username || target.password || target.search || target.hash
      || (target.protocol !== 'https:' && !(localHttp && target.protocol === 'http:' && target.hostname === url.hostname))) {
    throw new Error('CropWatch sign-in requires HTTPS.');
  }
  const create = createClient(input.supabaseUrl, input.publishableKey, {
    auth: { storage: authStorage, storageKey: authKey, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'pkce' },
  });
  return create;
}

export function authClient() {
  opening ??= (async () => {
    const saved = await readSecret(authConfigKey);
    const cached = saved ? JSON.parse(saved) as AuthConfig : undefined;
    if (cached?.origin === origin) return safeAuthConfig(cached);
    const config = { ...await publicRequest<Omit<AuthConfig, 'origin'>>('/config'), origin };
    const client = safeAuthConfig(config);
    await writeSecret(authConfigKey, JSON.stringify(config));
    return client;
  })().catch(error => { opening = undefined; throw error; });
  return opening;
}

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal };
async function request<T>(path: string, options: RequestOptions = {}, token?: string): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  options.signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 25_000);
  try {
    const response = await fetch(apiUrl(path), {
      method: options.method || 'GET', credentials: 'omit', redirect: 'error', signal: controller.signal,
      headers: { Accept: 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(options.body === undefined || options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined || options.body instanceof FormData ? options.body : JSON.stringify(options.body),
    });
    if (response.status === 204) return undefined as T;
    const data = await response.json().catch(() => undefined);
    if (!response.ok) throw responseError(response.status, data);
    if (!data) throw new ApiError(503, 'CropWatch did not return a response. Check the app server and try again.');
    return data as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'The connection was interrupted. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', abort);
  }
}
export function publicRequest<T>(path: string, options?: RequestOptions) {
  return request<T>(path, options);
}

export async function getAccess(owner: string) {
  const client = await authClient();
  const { data, error } = await client.auth.getSession();
  if (error && (error.name === 'AuthRetryableFetchError' || Number(error.status) >= 500)) {
    throw new ApiError(0, 'CropWatch could not reconnect. Your saved work is still on this device.');
  }
  if (data.session?.user.id !== owner) throw new ApiError(401, 'Sign in to continue.');
  return data.session;
}
let renewal: { owner: string; promise: ReturnType<Client['auth']['refreshSession']> } | undefined;
export async function api<T>(owner: string, path: string, options?: RequestOptions): Promise<T> {
  const active = await getAccess(owner);
  try { return await request<T>(path, options, active.access_token); }
  catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401 || options?.signal?.aborted) throw error;
  }
  const client = await authClient();
  const current = await getAccess(owner);
  if (current.access_token !== active.access_token) return request<T>(path, options, current.access_token);
  if (renewal?.owner !== owner) {
    const promise = client.auth.refreshSession().finally(() => { if (renewal?.promise === promise) renewal = undefined; });
    renewal = { owner, promise };
  }
  const result = await renewal.promise;
  if (result.error?.name === 'AuthRetryableFetchError' || Number(result.error?.status) >= 500) {
    throw new ApiError(0, 'CropWatch could not reconnect. Try again after your connection returns.');
  }
  if (result.data.session?.user.id !== owner) throw new ApiError(401, 'Sign in again to continue.');
  return request<T>(path, options, result.data.session.access_token);
}

export async function clearAuthSession() {
  await authStorage.removeItem(authKey);
}
