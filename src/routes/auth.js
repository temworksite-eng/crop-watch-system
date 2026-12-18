import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { normalizePhone, phoneHelp } from '../contact.js';
import { dataOf, HttpError } from '../errors.js';
import { authUnavailable, clearSession, setSession } from '../middleware/session.js';
import { workspaceReturn } from './workspace-return.js';
import { authFlowRoutes, clearAuthFlows, normalizeAccountEmail, passwordAllowed, requireAccountsConfigured, startRegistration } from './auth-flow.js';

export function registrationInput(body) {
  const name = typeof body?.full_name === 'string' ? body.full_name.trim() : '';
  const email = normalizeAccountEmail(body?.email);
  const password = body?.password;
  const confirmation = body?.confirm_password;
  const phone = normalizePhone(body?.phone);
  const fields = {};
  if (name.length < 2 || name.length > 80) fields.full_name = 'Enter a name between 2 and 80 characters.';
  if (!phone) fields.phone = phoneHelp;
  if (!email) fields.email = 'Enter a valid email address.';
  if (!passwordAllowed(password)) fields.password = 'Use at least 10 characters and no more than 72 bytes.';
  if (typeof confirmation !== 'string' || confirmation !== password) {
    fields.confirm_password = 'Enter the same password again.';
  }
  if (Object.keys(fields).length) throw new HttpError(422, 'Check the fields below.', fields);
  return { name, email, password, phone };
}

export function authRoutes(config, clients, sessions) {
  const router = Router();
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many account attempts. Try again in 15 minutes.' },
  });

  router.get('/session', sessions.required, (req, res) => res.json({ profile: req.actor }));
  router.get('/context', async (req, res) => {
    const profile = await sessions.read(req, res);
    const preferences = profile
      ? dataOf(await req.db.from('account_preferences').select('language, phone').eq('profile_id', profile.id).maybeSingle())
      : null;
    if (profile) { const card = dataOf(await req.db.rpc('cw_profile_card', {p_target:profile.id}))[0]; profile.avatar_updated_at = card?.avatar_updated_at || null; }
    const facebook = clients ? await clients.facebookAvailable() : false;
    res.json({ profile: profile?.role==='farmer' && config.fieldLensCoach
      ? {...profile,fieldlensCoach:config.fieldLensCoach} : profile,
      contactRequired: Boolean(profile && !normalizePhone(preferences?.phone)),
      ...(config.fieldLensKnowledge ? { fieldlensKnowledge:true } : {}),
      ...(profile && config.fieldLensAdvisories ? { fieldlensAdvisories:true } : {}),
      language: preferences?.language || 'en', facebook, facebookLinking: facebook && Boolean(config.facebookLinking),
      ...(profile && config.messengerUrl ? { messengerUrl: config.messengerUrl } : {}),
      ...(config.messenger ? { messengerEnabled: true } : {}) });
  });

  router.post('/auth/sign-in', limit, async (req, res) => {
    requireAccountsConfigured(clients);
    const email = normalizeAccountEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      throw new HttpError(422, 'Enter a valid email address and password.');
    }
    const { data, error } = await clients.auth().auth.signInWithPassword({ email, password });
    if (error?.status === 429) throw new HttpError(429, 'Too many sign-in attempts. Try again in a few minutes.');
    if (authUnavailable(error)) throw new HttpError(503, 'Sign-in is temporarily unavailable. Please try again.');
    if (error || !data.session) {
      if (error?.code === 'email_not_confirmed') {
        throw new HttpError(401, 'Confirm your email before signing in.', { email: 'This address is still awaiting confirmation.' });
      }
      throw new HttpError(401, 'The email address or password is incorrect.');
    }
    const profile = dataOf(await clients.scoped(data.session.access_token).from('profiles').select('id')
      .eq('id', data.user.id).maybeSingle());
    if (!profile) {
      await clients.service.auth.admin.signOut(data.session.access_token, 'local');
      throw new HttpError(403, 'This account cannot access CropWatch. Ask your account administrator.');
    }
    setSession(res, config, data.session, req.body?.remember === true);
    res.json({ next: workspaceReturn(req.body?.workspace || {}) || '/dashboard' });
  });

  router.post('/auth/register', limit, async (req, res) => {
    requireAccountsConfigured(clients);
    const { name, email, password, phone } = registrationInput(req.body);
    await startRegistration(res, config, clients, { name, email, password, phone,
      target: workspaceReturn({ tools: req.body?.workspace?.tools }) });
  });

  router.post('/auth/sign-out', async (req, res) => {
    const session = clients ? await sessions.credentials(req, res, false) : null;
    if (session) {
      const { error } = await clients.service.auth.admin.signOut(session.token, 'local');
      if (error && ![400, 401, 403, 404].includes(error.status)) {
        throw new HttpError(503, 'CropWatch could not sign out. Please try again.');
      }
    }
    clearSession(res, config);
    clearAuthFlows(res, config);
    res.sendStatus(204);
  });

  const flows = authFlowRoutes(config, clients, sessions, limit);
  router.use(flows.router);
  return { router, callbacks: flows.callbacks };
}
