import { Router } from 'express';
import { createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { authUnavailable, roleRequired } from '../middleware/session.js';
import { isUuid } from '../validation.js';
import { normalizePhone } from '../contact.js';
import { registrationInput } from './auth.js';
import { noticeTarget } from './notice-target.js';
import { accountError, normalizeAccountEmail } from './auth-flow.js';

const fieldLimits = {
  province_code: 12, municipality_code: 12, barangay_code: 12, barangay_name: 120, barangay_id: 5,
  crop: 80, observed_on: 10, observed_to: 10, suspected_type: 32, suspected_issue: 120,
  symptoms: 500, description: 2000, location_notes: 300,
};
const fileLimits = {
  'image/jpeg': 5, 'image/png': 5, 'image/webp': 5, 'video/mp4': 20, 'video/webm': 20,
};
const revocationHash = (key) => createHash('sha256').update(key).digest('hex');
const validRevoker = (key) => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key);

function draftSnapshot(input) {
  if (!input || !input.fields || typeof input.fields !== 'object' || Array.isArray(input.fields)
      || !Array.isArray(input.files) || input.files.length > 6) throw new HttpError(422, 'Choose a valid draft.');
  const fields = {};
  for (const [key, value] of Object.entries(input.fields)) {
    if (!Object.hasOwn(fieldLimits, key) || typeof value !== 'string' || Array.from(value).length > fieldLimits[key]) {
      throw new HttpError(422, 'Check the draft fields and try again.');
    }
    fields[key] = value;
  }
  const ids = new Set();
  let totalSize = 0;
  const files = input.files.map((item) => {
    if (!item || !isUuid(item.id) || ids.has(item.id) || typeof item.name !== 'string' || item.name.length > 120
      || (item.stageId !== undefined && !isUuid(item.stageId)) || !Object.hasOwn(fileLimits, item.type) || !Number.isInteger(item.size) || item.size < 1
      || item.size > fileLimits[item.type] * 1024 ** 2) throw new HttpError(422, 'An attachment in this draft is invalid.');
    totalSize += item.size;
    ids.add(item.id);
    return { id: item.id, name: item.name, type: item.type, size: item.size, ...(item.stageId ? { stageId: item.stageId } : {}) };
  });
  if (totalSize > 40 * 1024 ** 2) throw new HttpError(422, 'Keep attachments below 40 MB combined.');
  return { fields, files };
}

export function sessionId(token, message = 'Sign in again to manage device notifications.') {
  try {
    const id = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).session_id;
    if (isUuid(id)) return id;
  } catch { /* The validated token must have a Supabase session ID. */ }
  throw new HttpError(401, message);
}

function isPublicSupabaseKey(key) {
  if (typeof key !== 'string') return false;
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const legacy = /^[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/.exec(key);
  if (!legacy) return false;
  try {
    return JSON.parse(Buffer.from(legacy[1], 'base64url').toString()).role === 'anon';
  } catch {
    return false;
  }
}

export function draftRoutes(clients, requireSession) {
  const router = Router();
  const farmer = roleRequired('farmer');
  router.get('/drafts', requireSession, farmer, async (req, res) => {
    const drafts = dataOf(await clients.service.rpc('cw_mobile_drafts', { p_actor: req.actor.id }));
    res.json({ drafts });
  });
  router.get('/drafts/:key', requireSession, farmer, async (req, res) => {
    if (!isUuid(req.params.key)) throw new HttpError(404, 'This report draft is unavailable.');
    const [draft] = dataOf(await clients.service.rpc('cw_report_draft', { p_actor: req.actor.id, p_key: req.params.key }));
    if (!draft) throw new HttpError(404, 'This report draft is unavailable.');
    res.json({ draft });
  });
  router.put('/drafts/:key', requireSession, farmer, async (req, res) => {
    const { version, snapshot } = req.body || {};
    if (!isUuid(req.params.key) || !Number.isInteger(version) || version < 0 || version >= 2147483647) {
      throw new HttpError(422, 'Choose a valid draft version.');
    }
    const saved = mutationData(await clients.service.rpc('cw_mobile_write_draft', {
      p_actor: req.actor.id, p_key: req.params.key, p_version: version,
      p_snapshot: snapshot === null ? null : draftSnapshot(snapshot),
    }));
    res.json({ version: saved });
  });
  return router;
}

export function mobileRoutes(config, clients, requireSession) {
  const router = Router();
  const publicLimit = rateLimit({
    windowMs: 15 * 60_000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many requests. Please try again later.' },
  });
  const pushLimit = rateLimit({
    windowMs: 15 * 60_000, limit: 30, keyGenerator: (req) => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Please try again later.' },
  });
  const configured = () => {
    if (!clients) throw new HttpError(503, 'CropWatch accounts are unavailable in this environment.');
  };
  router.get('/messenger-page', requireSession, (_req, res) => {
    res.json({ pageUrl: config.messenger?.pageUrl || null });
  });
  router.get('/session', requireSession, async (req, res) => {
    const preferences = dataOf(await req.db.from('account_preferences').select('language,phone').eq('profile_id', req.actor.id).maybeSingle());
    res.json({ profile: { ...req.actor, language: preferences?.language || 'en', contactRequired: !normalizePhone(preferences?.phone),
      ...(config.fieldLensKnowledge ? { fieldlensKnowledge:true } : {}),
      ...(config.fieldLensStudy && req.actor.role==='farmer' ? { fieldlensStudy:true } : {}),
      ...(config.fieldLensCoach && req.actor.role==='farmer' ? { fieldlensCoach:config.fieldLensCoach } : {}),
      ...(config.fieldLensAdvisories ? { fieldlensAdvisories:true } : {}) } });
  });
  router.get('/auth/providers', publicLimit, async (_req, res) => {
    res.set('Cache-Control','no-store').json({ facebook: Boolean(config.ready && config.facebook && clients && await clients.facebookAvailable()) });
  });
  router.post('/auth/facebook/start', publicLimit, async (req, res) => {
    configured();
    if (!config.facebook || !await clients.facebookAvailable()) throw new HttpError(403,'Facebook sign-in is unavailable.');
    const challenge = req.body?.challenge;
    if (typeof challenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) throw new HttpError(422,'Start a new sign-in attempt.');
    const target = new URL('/auth/v1/authorize',config.supabaseUrl);
    target.search = new URLSearchParams({provider:'facebook', scopes:'email', redirect_to:'cropwatch://auth/facebook',
      code_challenge_method:'s256', code_challenge:challenge}).toString();
    res.set('Cache-Control','no-store').json({url:target.href});
  });
  router.get('/config', (req, res) => {
    configured();
    // Only the existing public authentication credentials are returned.
    if (config.publishableKey === config.secretKey || !isPublicSupabaseKey(config.publishableKey)) {
      throw new HttpError(503, 'The server needs a Supabase publishable key.');
    }
    res.json({ supabaseUrl: config.supabaseUrl, publishableKey: config.publishableKey });
  });
  const confirmationUrl = config.origin + '/auth/mobile-confirmation';
  router.post('/auth/register', publicLimit, async (req, res) => {
    configured();
    const { name, email, password, phone } = registrationInput(req.body);
    // Email confirmation happens in the browser. Its one-time authorization
    // code stays unused; the app signs in with the existing account afterward.
    const { data, error } = await clients.auth({ flowType: 'pkce' }).auth.signUp({
      email, password, options: { data: { full_name: name, contact_phone: phone }, emailRedirectTo: confirmationUrl },
    });
    if (error && !['user_already_exists', 'email_exists'].includes(error.code)) {
      const message = error.code === 'weak_password' ? 'Choose a stronger password.'
        : error.code === 'email_address_not_authorized' ? 'This deployment cannot send a confirmation email to this address.'
          : 'CropWatch could not create the account. Check the details and try again.';
      if (error.code === 'email_address_not_authorized' || authUnavailable(error)) throw new HttpError(503, message);
      throw accountError(error, message);
    }
    if (data?.session) await clients.service.auth.admin.signOut(data.session.access_token, 'local');
    res.status(201).json({
      message: data?.session ? 'Your account is ready. Sign in with your email and password.'
        : 'Check your inbox and spam folder for a confirmation link. If you already have an account, sign in or reset your password.',
    });
  });
  router.post('/auth/resend', publicLimit, async (req, res) => {
    configured();
    const email = normalizeAccountEmail(req.body?.email);
    if (!email) throw new HttpError(422, 'Enter a valid email address.');
    const { error } = await clients.auth({ flowType: 'pkce' }).auth.resend({
      type: 'signup', email, options: { emailRedirectTo: confirmationUrl },
    });
    if (error && (error.status === 429 || authUnavailable(error))) throw accountError(error, 'Confirmation email is temporarily unavailable.');
    res.json({ message: 'If this email is awaiting confirmation, check your inbox and spam folder for a new link.' });
  });

  router.get('/push/settings', requireSession, (req, res) => res.json({ available: config.pushEnabled === true }));
  router.get('/push/devices/:id', requireSession, async (req, res) => {
    if (!isUuid(req.params.id)) throw new HttpError(404, 'This device registration is unavailable.');
    const registered = dataOf(await clients.service.rpc('cw_mobile_push_state', {
      p_actor: req.actor.id, p_session: sessionId(req.authSession.token), p_device: req.params.id,
    }));
    res.json({ registered });
  });
  router.put('/push/devices/:id', requireSession, pushLimit, async (req, res) => {
    if (!config.pushEnabled) throw new HttpError(503, 'Push delivery is awaiting server configuration.');
    const { token, revoke_key: key } = req.body || {};
    if (!isUuid(req.params.id) || !validRevoker(key) || typeof token !== 'string'
        || !/^(?:Expo|Exponent)PushToken\[[\w-]{8,180}\]$/.test(token)) {
      throw new HttpError(422, 'The device could not be registered for push notifications.');
    }
    mutationData(await clients.service.rpc('cw_mobile_push_register', {
      p_actor: req.actor.id, p_session: sessionId(req.authSession.token), p_id: req.params.id,
      p_token: token, p_revoke_hash: revocationHash(key),
    }));
    res.sendStatus(204);
  });
  router.post('/push/revoke', publicLimit, async (req, res) => {
    configured();
    const { device_id: id, revoke_key: key } = req.body || {};
    if (!isUuid(id) || !validRevoker(key)) throw new HttpError(422, 'Choose a valid device registration.');
    mutationData(await clients.service.rpc('cw_mobile_push_revoke', { p_id: id, p_revoke_hash: revocationHash(key) }));
    res.sendStatus(204);
  });
  router.get('/notifications/:id/target', requireSession, async (req, res) => {
    res.json(await noticeTarget(req, config, req.params.id));
  });
  return router;
}
