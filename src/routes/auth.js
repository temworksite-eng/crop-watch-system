import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { HttpError } from '../errors.js';
import { clearSession, cookieName, setSession } from '../middleware/session.js';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function authRoutes(config, clients, requireSession) {
  const router = Router();
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Too many account attempts. Try again in 15 minutes.' },
  });
  const ensureConfigured = () => {
    if (!clients) throw new HttpError(503, 'Set up the dedicated Supabase project before using CropWatch accounts.');
  };

  router.get('/session', requireSession, (req, res) => res.json({ profile: req.actor }));

  router.post('/auth/sign-in', limit, async (req, res) => {
    ensureConfigured();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;
    if (!emailPattern.test(email) || email.length > 254 || typeof password !== 'string' || !password || password.length > 72) {
      throw new HttpError(422, 'Enter a valid email address and password.');
    }
    const { data, error } = await clients.auth().auth.signInWithPassword({ email, password });
    if (error?.status === 429) throw new HttpError(429, 'Too many sign-in attempts. Try again in a few minutes.');
    if (error?.name === 'AuthRetryableFetchError' || error?.status >= 500) throw new HttpError(503, 'Sign-in is temporarily unavailable. Please try again.');
    if (error || !data.session) {
      const message = error?.code === 'email_not_confirmed'
        ? 'Confirm your email before signing in.'
        : 'The email address or password is incorrect.';
      throw new HttpError(401, message);
    }
    setSession(res, config, data.session);
    res.json({ next: '/dashboard' });
  });

  router.post('/auth/register', limit, async (req, res) => {
    ensureConfigured();
    const name = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = req.body?.password;
    const fields = {};
    if (name.length < 2 || name.length > 80) fields.full_name = 'Enter a name between 2 and 80 characters.';
    if (!emailPattern.test(email) || email.length > 254) fields.email = 'Enter a valid email address.';
    if (typeof password !== 'string' || password.length < 10 || Buffer.byteLength(password) > 72) {
      fields.password = 'Use at least 10 characters and no more than 72 bytes.';
    }
    if (Object.keys(fields).length) throw new HttpError(422, 'Check the fields below.', fields);
    const { data, error } = await clients.auth().auth.signUp({
      email, password, options: { data: { full_name: name }, emailRedirectTo: `${config.origin}/sign-in` },
    });
    if (error?.status === 429) throw new HttpError(429, 'Too many registration attempts. Try again in a few minutes.');
    if (error?.name === 'AuthRetryableFetchError' || error?.status >= 500) throw new HttpError(503, 'Registration is temporarily unavailable. Please try again.');
    if (error?.code === 'weak_password') throw new HttpError(422, 'Choose a stronger password.', { password: 'Try a longer password with mixed characters.' });
    if (error) throw new HttpError(422, 'This account could not be created. Check your details or try signing in.');
    if (data.session) {
      setSession(res, config, data.session);
      return res.status(201).json({ next: '/farmer' });
    }
    res.status(201).json({ message: 'Check your inbox for the confirmation link, then sign in.' });
  });

  router.post('/auth/sign-out', async (req, res) => {
    const token = req.cookies[cookieName(config)];
    if (clients && typeof token === 'string') {
      const { error } = await clients.service.auth.admin.signOut(token, 'local');
      if (error && ![400, 401, 403, 404].includes(error.status)) {
        throw new HttpError(503, 'CropWatch could not sign out. Please try again.');
      }
    }
    clearSession(res, config);
    res.sendStatus(204);
  });

  return router;
}
