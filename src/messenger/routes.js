import { randomBytes } from 'node:crypto';
import { Router, raw } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from '../errors.js';
import { isUuid } from '../validation.js';
import { requireContact } from '../contact.js';
import { cookieName, cookieOptions } from '../middleware/session.js';
import { authentic, digest, referralToken, safeEqual, webhookEvents } from './meta.js';

export function messengerRpc(clients) {
  return async (name, args) => mutationData(await clients.service.rpc('cw_messenger_' + name, args));
}

export function messengerWebhook(config, rpc) {
  const router = Router();
  router.get('/', (req, res) => {
    const challenge = req.query['hub.challenge'];
    if (req.query['hub.mode'] !== 'subscribe' || !safeEqual(req.query['hub.verify_token'], config.verify)
      || typeof challenge !== 'string' || !/^\d{1,32}$/.test(challenge)) return res.sendStatus(403);
    res.type('text').send(challenge);
  });
  router.post('/', raw({ type: 'application/json', limit: '1mb', inflate: false }), async (req, res) => {
    if (!authentic(req.body, req.get('X-Hub-Signature-256'), config.secret)) return res.sendStatus(403);
    let payload;
    try { payload = JSON.parse(req.body.toString('utf8')); } catch { return res.sendStatus(400); }
    const events = webhookEvents(payload, config.id);
    if (events.length) await rpc('ingest', { p_page: config.id, p_events: events });
    res.sendStatus(200);
  });
  return router;
}

export function messengerAccount(config, rpc, requireSession, secure) {
  const router = Router();
  const limit = rateLimit({ windowMs: 60_000, limit: 12, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Wait before trying another Messenger account change.' } });
  const account = (req, action, token = null, thread = null) => rpc('account', {
    p_page: config.id, p_actor: req.actor.id, p_action: action, p_digest: token ? digest(token) : null, p_thread: thread,
  });
  const linkCookie = cookieName({ secure }, 'messenger-consent');
  const options = { ...cookieOptions({ secure }), signed: true };
  const rememberLimit = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
  router.post('/messenger/remember', rememberLimit, (req, res) => {
    if (req.mobileBearer || !referralToken(req.body?.token)) throw new HttpError(422, 'Open a new link in Messenger.');
    res.cookie(linkCookie, req.body.token, { ...options, maxAge: 20 * 60_000 }).sendStatus(204);
  });
  router.get('/messenger', requireSession, async (req, res) => {
    res.json({ ...await account(req, 'status'), pageUrl: config.pageUrl,
      pending: referralToken(req.signedCookies[linkCookie]), name: req.actor.full_name });
  });
  router.post('/messenger/start', requireSession, requireContact, limit, async (req, res) => {
    const thread = req.body?.thread ?? null;
    if (thread !== null && !isUuid(thread)) throw new HttpError(422, 'Choose a valid CropWatch conversation.');
    const value = randomBytes(32).toString('base64url');
    await account(req, 'start', value, thread);
    res.json({ url: config.pageUrl + '?ref=cw_' + value });
  });
  router.post('/messenger/claim', requireSession, requireContact, limit, async (req, res) => {
    const token = req.signedCookies[linkCookie];
    const consent = req.body?.consent;
    if (!referralToken(token) || consent !== true) throw new HttpError(422, 'Open a new link and confirm that you want to connect Messenger.');
    const result = await account(req, 'claim', token);
    res.clearCookie(linkCookie, options).json(result);
  });
  router.delete('/messenger', requireSession, limit, async (req, res) => {
    const result = await account(req, 'unlink');
    res.clearCookie(linkCookie, options).json(result);
  });
  return router;
}
