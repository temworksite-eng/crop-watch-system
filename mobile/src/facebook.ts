import { createClient } from '@supabase/supabase-js';
import { CryptoDigestAlgorithm, CryptoEncoding, digestStringAsync, getRandomBytes } from 'expo-crypto';
import { Linking } from 'react-native';
import { authClient, publicRequest, vaultNamespace } from './api';
import { readSecret, writeSecret, dropSecret } from './device';

const ticketKey = 'cropwatch.facebook.' + vaultNamespace;
const lifetime = 10 * 60_000;
const callback = 'cropwatch://auth/facebook';
export async function pendingFacebook() {
  const raw = await readSecret(ticketKey);
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (/^[a-f0-9]{64}$/.test(parsed.verifier) && parsed.until > Date.now() && parsed.until <= Date.now() + lifetime) return parsed.verifier as string;
  await dropSecret(ticketKey);
  return null;
}
export const cancelFacebook = () => dropSecret(ticketKey);
export async function startFacebook() {
  const verifier = Array.from(getRandomBytes(32), byte => byte.toString(16).padStart(2,'0')).join('');
  const challenge = (await digestStringAsync(CryptoDigestAlgorithm.SHA256, verifier, { encoding: CryptoEncoding.BASE64 }))
    .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const [{ url }, config] = await Promise.all([
    publicRequest<{url:string}>('/auth/facebook/start',{method:'POST',body:{challenge}}),
    publicRequest<{supabaseUrl:string}>('/config'),
  ]);
  const target = new URL(url);
  if (target.origin !== new URL(config.supabaseUrl).origin || target.searchParams.get('provider') !== 'facebook'
    || target.searchParams.get('code_challenge_method')?.toLowerCase() !== 's256' || target.protocol !== 'https:' || target.username || target.password || target.pathname !== '/auth/v1/authorize'
    || target.searchParams.get('redirect_to') !== callback || target.searchParams.get('code_challenge') !== challenge)
    throw new Error('Facebook sign-in is unavailable.');
  await writeSecret(ticketKey,JSON.stringify({verifier,until:Date.now()+lifetime}));
  try { await Linking.openURL(url); } catch { await cancelFacebook(); throw new Error('Could not open the sign-in browser.'); }
}
let exchanging = false;
export async function finishFacebook(link: string) {
  if (!link.startsWith(callback+'?') || exchanging) return;
  const returned = new URL(link);
  // Facebook may append its non-authentication #_=_ marker. It must not
  // suppress the PKCE code exchange. Never accept implicit token fragments.
  if (returned.hash && returned.hash !== '#_=_') return;
  const query = returned.searchParams;
  exchanging=true;
  try {
    const verifier = await pendingFacebook();
    if (!verifier) return;
    await cancelFacebook();
    if (query.has('error')) throw new Error(query.get('error') === 'access_denied' ? 'Facebook sign-in cancelled.' : 'Facebook could not complete sign-in.');
    const codes = query.getAll('code');
    if (codes.length !== 1 || !/^[a-zA-Z0-9_-]{16,256}$/.test(codes[0])) throw new Error('This sign-in link is invalid. Start again.');
    const config = await publicRequest<{supabaseUrl:string;publishableKey:string}>('/config');
    if (new URL(config.supabaseUrl).protocol !== 'https:') throw new Error('Sign-in requires HTTPS.');
    // Keep the candidate session isolated until the provider and verified email have been checked.
    const storageKey='cropwatch-facebook-exchange';
    const temporary = new Map([[storageKey+'-code-verifier',JSON.stringify(verifier)]]);
    const isolated=createClient(config.supabaseUrl,config.publishableKey,{auth:{storageKey, flowType:'pkce',detectSessionInUrl:false,
      persistSession:true,autoRefreshToken:false,storage:{getItem:k=>temporary.get(k)??null,setItem:(k,v)=>{temporary.set(k,v);},removeItem:k=>{temporary.delete(k);}}}});
    try {
      const {data,error}=await isolated.auth.exchangeCodeForSession(codes[0]);
      if (error || !data.session || !data.user?.email || !data.user.email_confirmed_at || !data.user.identities?.some(i=>i.provider==='facebook')) {
        if (data.session) await isolated.auth.signOut({scope:'local'});
        throw new Error('Facebook sign-in needs a confirmed email. Start again or use email sign-in.');
      }
      const accepted=await (await authClient()).auth.setSession({access_token:data.session.access_token,refresh_token:data.session.refresh_token});
      if (accepted.error || !accepted.data.session) throw new Error('CropWatch could not open this session.');
      return accepted.data.session;
    } finally {temporary.clear();}
  } finally {exchanging=false;}
}

