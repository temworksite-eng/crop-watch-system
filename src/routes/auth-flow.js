import { Router } from 'express';
import { HttpError, dataOf } from '../errors.js';
import { authUnavailable, clearSession, cookieName, cookieOptions, setSession } from '../middleware/session.js';
import { workspaceReturn } from './workspace-return.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeAccountEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && emailPattern.test(email) ? email : null;
}

export function requireAccountsConfigured(clients) {
  if (!clients) throw new HttpError(503, 'CropWatch accounts are not configured for this environment.');
}
export const passwordAllowed = (password) => typeof password === 'string'
  && password.length >= 10 && Buffer.byteLength(password) <= 72;
export const accountError = (error, message) => new HttpError(
  error?.status === 429 ? 429 : authUnavailable(error) ? 503 : 422, message,
);

const flowWindow = 30 * 60 * 1000;
const recoveryWindow = 10 * 60 * 1000;

function putTicket(res, config, suffix, data, duration) {
  res.cookie(cookieName(config, suffix), { ...data, until: Date.now() + duration }, {
    ...cookieOptions(config), signed: true, maxAge: duration,
  });
}

function takeTicket(req, res, config, suffix) {
  const name = cookieName(config, suffix);
  const data = req.signedCookies[name];
  res.clearCookie(name, cookieOptions(config));
  return data && data.until > Date.now() ? data : null;
}

export function clearAuthFlows(res, config) {
  for (const suffix of ['confirmation', 'facebook', 'facebook-link', 'recovery', 'password-reset']) {
    res.clearCookie(cookieName(config, suffix), cookieOptions(config));
  }
}

function flowClient(clients, saved = []) {
  const values = new Map(saved);
  const auth = clients.auth({
    flowType: 'pkce', persistSession: true,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
      removeItem: (key) => { values.delete(key); },
    },
  }).auth;
  return { auth, verifiers: () => [...values].filter(([key]) => key.endsWith('-code-verifier')) };
}

const confirmationPath = '/auth/confirmation/callback';
const confirmationMessage = 'Check your inbox and spam folder. Open the latest confirmation link in this browser to finish signing up.';

export async function startRegistration(res, config, clients, { name, email, password, phone, target }) {
  const { auth, verifiers } = flowClient(clients);
  const { data, error } = await auth.signUp({
    email, password, options: { data: { full_name: name, contact_phone: phone }, emailRedirectTo: config.origin + confirmationPath },
  });
  if (error?.code === 'weak_password') {
    throw new HttpError(422, 'Choose a stronger password.', { password: 'Try a longer password with mixed characters.' });
  }
  if (error?.code === 'email_address_not_authorized') {
    throw new HttpError(503, 'CropWatch cannot deliver a confirmation email to this address yet. Contact the site administrator.');
  }
  if (error?.code === 'user_already_exists' || error?.code === 'email_exists') {
    throw new HttpError(409, 'An account may already use this address. Sign in or reset your password.');
  }
  if (error) throw accountError(error, 'This account could not be created. Check your details or try signing in.');
  // When email confirmation is on, GoTrue may return an obfuscated user with
  // no identities for an existing email. Do not create a profile or claim
  // that a new account was registered in that case.
  if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
    return res.status(200).json({ message: 'If this email address is eligible for registration, check your inbox. If you already have an account, sign in or reset your password.' });
  }
  if (!data?.user) throw new HttpError(503, 'CropWatch could not confirm that the account was created. Please try again.');
  if (data.session) {
    const profile = dataOf(await clients.scoped(data.session.access_token).from('profiles').select('id')
      .eq('id', data.user.id).maybeSingle());
    if (!profile) throw new HttpError(503, 'The account was created, but its CropWatch profile is unavailable. Contact the site administrator.');
    setSession(res, config, data.session);
    return res.status(201).json({ next: target || '/dashboard' });
  }
  putTicket(res, config, 'confirmation', { verifiers: verifiers(), email, target }, flowWindow);
  res.status(201).json({ message: confirmationMessage });
}

export async function rehydrateAuth(auth, session) {
  if (!session.refreshToken) throw new HttpError(409, 'Sign out and sign in again to manage your connected accounts.');
  const { error } = await auth.setSession({ access_token: session.token, refresh_token: session.refreshToken });
  if (error) throw accountError(error, 'CropWatch could not restore the account session. Please sign in again.');
  return auth;
}

function facebookFailure(query) {
  const code = typeof query.error_code === 'string' ? query.error_code : query.error;
  if (code === 'access_denied') return 'facebook-cancelled';
  if (['provider_email_needs_verification', 'email_not_confirmed', 'email_address_not_authorized'].includes(code)) return 'facebook-email';
  if (['identity_already_exists', 'email_exists', 'user_already_exists'].includes(code)) return 'facebook-existing';
  // Facebook's missing-email failure sometimes uses only a generic OAuth code.
  const description = typeof query.error_description === 'string' ? query.error_description.slice(0, 500) : '';
  if (/email/i.test(description) && /missing|not found|not provided|permission/i.test(description)) return 'facebook-email';
  return 'facebook-failed';
}

export function authFlowRoutes(config, clients, sessions, limit) {
  const router = Router();
  const callbackUrl = (flow) => config.origin + '/auth/' + flow + '/callback';

  async function beginFacebook(req, res, flow) {
    requireAccountsConfigured(clients);
    const linking = flow === 'facebook-link';
    if (!config.facebook || (linking && !config.facebookLinking)) throw new HttpError(403, 'Facebook access is not enabled.');
    if (!await clients.facebookAvailable()) throw new HttpError(503, 'Facebook sign-in is unavailable. Use email and password, or try again later.');
    const { auth, verifiers } = flowClient(clients);
    const options = { redirectTo: callbackUrl(flow), scopes: 'email,public_profile', skipBrowserRedirect: true };
    const result = linking
      ? await (await rehydrateAuth(auth, req.authSession)).linkIdentity({ provider: 'facebook', options })
      : await auth.signInWithOAuth({ provider: 'facebook', options });
    if (result.error || !result.data?.url) throw accountError(result.error, 'Facebook could not start. Please try again.');
    putTicket(res, config, flow, {
      verifiers: verifiers(), userId: req.actor?.id, target: linking ? null : workspaceReturn(req.body?.workspace || {}),
      remember: linking ? req.authSession.remember : req.body?.remember === true,
    }, flowWindow);
    res.json({ url: result.data.url });
  }

  router.post('/auth/facebook', limit, (req, res) => beginFacebook(req, res, 'facebook'));
  router.post('/account/link-facebook', limit, sessions.required, (req, res) => beginFacebook(req, res, 'facebook-link'));

  router.post('/auth/resend-confirmation', limit, async (req, res) => {
    requireAccountsConfigured(clients);
    const email = normalizeAccountEmail(req.body?.email);
    if (!email) throw new HttpError(422, 'Enter a valid email address.');
    const { auth, verifiers } = flowClient(clients);
    const { error } = await auth.resend({ email, type: 'signup', options: { emailRedirectTo: config.origin + confirmationPath } });
    if (authUnavailable(error) || error?.status === 429) {
      throw accountError(error, 'CropWatch could not send another link yet. Wait a few minutes and try again.');
    }
    const target = workspaceReturn({ tools: req.body?.workspace?.tools });
    if (!error) putTicket(res, config, 'confirmation', { verifiers: verifiers(), email, target }, flowWindow);
    res.json({ message: 'If this address is awaiting confirmation, another link will arrive. Open it in this browser.' });
  });

  router.post('/auth/forgot-password', limit, async (req, res) => {
    requireAccountsConfigured(clients);
    const email = normalizeAccountEmail(req.body?.email);
    if (!email) throw new HttpError(422, 'Enter a valid email address.');
    const { auth, verifiers } = flowClient(clients);
    const { error } = await auth.resetPasswordForEmail(email, { redirectTo: callbackUrl('recovery') });
    if (authUnavailable(error) || error?.status === 429) throw accountError(error, 'The email request could not be processed. Try again later.');
    if (!error) putTicket(res, config, 'recovery', { verifiers: verifiers(), email }, flowWindow);
    res.json({ message: 'If that address is registered, a reset link will arrive by email. Open it in this browser.' });
  });

  router.post('/auth/reset-password', limit, async (req, res) => {
    requireAccountsConfigured(clients);
    const password = req.body?.password;
    if (!passwordAllowed(password)) throw new HttpError(422, 'Use at least 10 characters and no more than 72 bytes.', { password: 'Choose a longer password.' });
    const ticket = req.signedCookies[cookieName(config, 'password-reset')];
    if (!ticket || ticket.until <= Date.now()) throw new HttpError(401, 'Request a new password reset link and open it in the same browser.');
    const { data, error } = await clients.auth().auth.getUser(ticket.token);
    if (authUnavailable(error)) throw new HttpError(503, 'CropWatch could not check the reset link. Try again.');
    const profile = !error && data?.user
      ? dataOf(await clients.scoped(ticket.token).from('profiles').select('id').eq('id', data.user.id).maybeSingle())
      : null;
    if (!profile) throw new HttpError(401, 'This reset link is no longer active. Request a new one.');

    const changed = await clients.service.auth.admin.updateUserById(profile.id, { password });
    if (changed.error) throw accountError(changed.error, 'The password could not be saved. Check the password requirements and try again.');
    takeTicket(req, res, config, 'password-reset');
    clearSession(res, config);
    const revoked = await clients.service.auth.admin.signOut(ticket.token, 'global');
    res.json({ next: '/sign-in?reason=password-changed', sessionsRevoked: !revoked.error || revoked.error.name === 'AuthSessionMissingError' });
  });

  const callbacks = Router();
  callbacks.get('/auth/:flow/callback', limit, async (req, res, next) => {
    const flow = req.params.flow;
    if (!['confirmation', 'facebook', 'facebook-link', 'recovery'].includes(flow)) return next();
    res.set('Cache-Control', 'private, no-store');
    const confirmation = flow === 'confirmation';
    const linking = flow === 'facebook-link';
    const recovery = flow === 'recovery';
    const saved = takeTicket(req, res, config, flow);
    const retry = new URLSearchParams({ reason: 'confirmation-link' });
    if (confirmation && (saved?.target === '/open' || saved?.target?.startsWith('/open?task='))) {
      retry.set('next', 'tools');
      if (saved.target.includes('=')) retry.set('task', saved.target.split('=')[1]);
    }
    const fallback = confirmation ? '/sign-in?' + retry
      : linking ? '/account?result=facebook-failed'
      : recovery ? '/forgot-password?reason=invalid-link' : '/sign-in?reason=facebook-failed';
    if (flow === 'facebook' && req.query.error) return res.redirect(303, '/sign-in?reason=' + facebookFailure(req.query));
    const { code, sb_flow_id: flowId } = req.query;
    if (!clients || !saved || typeof code !== 'string' || code.length > 512 || req.query.error
        || (!confirmation && !recovery && !config.facebook) || (linking && !config.facebookLinking)) return res.redirect(303, fallback);
    if (linking && (await sessions.read(req, res))?.id !== saved.userId) return res.redirect(303, fallback);

    const { auth } = flowClient(clients, saved.verifiers);
    const { data, error } = await auth.exchangeCodeForSession(code, typeof flowId === 'string' ? { flowId } : undefined);
    if (error || !data?.session || (linking && data.user.id !== saved.userId)
        || (recovery && !data.user?.id)
        || ((confirmation || recovery) && saved.email && data.user?.email?.trim().toLowerCase() !== saved.email)) {
      return res.redirect(303, fallback);
    }
    if ((flow === 'facebook' || linking) && (!data.user?.email || !emailPattern.test(data.user.email)
        || !data.user.identities?.some((identity) => identity.provider === 'facebook'))) {
      await clients.service.auth.admin.signOut(data.session.access_token, 'local');
      return res.redirect(303, linking ? '/account?result=facebook-failed' : '/sign-in?reason=facebook-email');
    }
    if (recovery) {
      putTicket(res, config, 'password-reset', { token: data.session.access_token }, recoveryWindow);
      return res.redirect(303, '/reset-password');
    }
    const profile = dataOf(await clients.scoped(data.session.access_token).from('profiles')
      .select('id').eq('id', data.user.id).maybeSingle());
    if (!profile) {
      await clients.service.auth.admin.signOut(data.session.access_token, 'local');
      return res.redirect(303, fallback);
    }
    setSession(res, config, data.session, saved.remember);
    res.redirect(303, linking ? '/account?result=facebook-linked' : saved.target || '/dashboard');
  });
  return { router, callbacks };
}
