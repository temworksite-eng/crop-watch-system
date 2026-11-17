import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError, mutationData } from '../errors.js';
import { pushEndpoint, pushSubscription } from '../web-push.js';
import { sessionId } from './mobile.js';

export function webPushRoutes(config, clients, requireSession) {
  const router = Router();
  const limit = rateLimit({
    windowMs: 60_000, limit: 10, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Try again shortly.' },
  });
  const ready = Boolean(config.secure && config.browserPush);
  router.get('/web-push/settings', requireSession, (req, res) => {
    res.json({ available: ready, ...(ready ? { publicKey: config.browserPush.publicKey } : {}) });
  });
  router.put('/web-push/subscription', requireSession, limit, async (req, res) => {
    if (!ready) throw new HttpError(503, 'Browser notifications are awaiting server configuration.');
    const subscription = pushSubscription(req.body);
    if (!subscription) throw new HttpError(422, 'This browser notification provider is unsupported.');
    mutationData(await clients.service.rpc('cw_web_push_register', {
      p_actor: req.actor.id, p_session: sessionId(req.authSession.token),
      p_endpoint: subscription.endpoint, p_p256dh: subscription.keys.p256dh, p_auth: subscription.keys.auth,
    }));
    res.sendStatus(204);
  });
  router.delete('/web-push/subscription', requireSession, limit, async (req, res) => {
    const endpoint = pushEndpoint(req.body?.endpoint);
    if (!endpoint) throw new HttpError(422, 'Choose a valid browser notification subscription.');
    mutationData(await clients.service.rpc('cw_web_push_remove', {
      p_actor: req.actor.id, p_session: sessionId(req.authSession.token), p_endpoint: endpoint,
    }));
    res.sendStatus(204);
  });
  return router;
}
