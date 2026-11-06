import { HttpError, dataOf } from '../errors.js';

export const dashboardPaths = {
  farmer: '/farmer',
  technician: '/technician',
  administrator: '/administrator',
};

export const cookieName = (config) => config.secure ? '__Host-cropwatch' : 'cropwatch';

function cookieOptions(config) {
  return { httpOnly: true, sameSite: 'lax', secure: config.secure, path: '/' };
}

export function setSession(res, config, session) {
  res.cookie(cookieName(config), session.access_token, {
    ...cookieOptions(config),
    maxAge: (Math.min(session.expires_in || 3600, 3600) + 120) * 1000,
  });
}

export function clearSession(res, config) {
  res.clearCookie(cookieName(config), cookieOptions(config));
}

export function sessionRequired(config, clients) {
  return async (req, res, next) => {
    const token = req.cookies[cookieName(config)];
    const expired = () => {
      clearSession(res, config);
      throw new HttpError(401, 'Sign in to continue. Your previous session may have expired.');
    };

    if (!token || typeof token !== 'string') return expired();
    if (!clients) throw new HttpError(503, 'Set up the dedicated Supabase project before using CropWatch accounts.');
    const { data, error } = await clients.auth().auth.getUser(token);
    if (error?.name === 'AuthRetryableFetchError' || error?.status >= 500) throw new HttpError(503, 'Sign-in is temporarily unavailable. Please try again.');
    if (error || !data.user || data.user.is_anonymous) return expired();

    const db = clients.scoped(token);
    const profile = dataOf(await db.from('profiles').select('id, full_name, role')
      .eq('id', data.user.id).maybeSingle());
    if (!profile) return expired();
    req.actor = profile;
    req.db = db;
    next();
  };
}

export function roleRequired(role) {
  return (req, res, next) => {
    if (req.actor.role !== role) throw new HttpError(403, 'This action is reserved for a different CropWatch role.');
    next();
  };
}

export function requireSameOrigin(config) {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    if (req.get('origin') !== config.origin) {
      throw new HttpError(403, 'Open CropWatch at its configured address and try again.');
    }
    next();
  };
}
