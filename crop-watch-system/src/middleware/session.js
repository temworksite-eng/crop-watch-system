import { HttpError, dataOf } from '../errors.js';

export const dashboardPaths = Object.freeze({
  farmer: '/farmer',
  technician: '/technician',
  administrator: '/administrator',
});

export const cookieName = (config, suffix = '') => {
  const base = config.secure ? '__Host-cropwatch' : 'cropwatch';
  return suffix ? base + '-' + suffix : base;
};

export const cookieOptions = (config) => ({
  httpOnly: true, sameSite: 'lax', secure: config.secure, path: '/',
});

const rememberDuration = 30 * 24 * 60 * 60 * 1000;

export function setSession(res, config, session, remember = false) {
  res.cookie(cookieName(config), session.access_token, {
    ...cookieOptions(config),
    ...(remember ? { maxAge: (Math.min(session.expires_in || 3600, 3600) + 120) * 1000 } : {}),
  });
  if (session.refresh_token) {
    res.cookie(cookieName(config, 'refresh'), (remember ? 'r:' : 's:') + session.refresh_token, {
      ...cookieOptions(config), ...(remember ? { maxAge: rememberDuration } : {}),
    });
  }
}

export function clearSession(res, config) {
  for (const suffix of ['', 'refresh']) res.clearCookie(cookieName(config, suffix), cookieOptions(config));
}

export function authUnavailable(error) {
  return error?.name === 'AuthRetryableFetchError' || error?.status >= 500;
}

export function sessionReader(config, clients) {
  const refreshes = new Map();

  async function refresh(refreshToken) {
    if (!refreshes.has(refreshToken)) {
      refreshes.set(refreshToken, clients.auth().auth.refreshSession({ refresh_token: refreshToken })
        .finally(() => refreshes.delete(refreshToken)));
    }
    return refreshes.get(refreshToken);
  }

  async function credentials(req, res, rotate = true) {
    if (req.mobileBearer) {
      const token = /^Bearer ([\w.-]{1,8192})$/i.exec(req.get('authorization') || '')?.[1];
      if (!token) return null;
      if (!clients) throw new HttpError(503, 'CropWatch accounts are not configured for this environment.');
      const { data, error } = await clients.auth().auth.getUser(token);
      if (authUnavailable(error)) throw new HttpError(503, 'CropWatch could not check your session. Try again.');
      if (error || !data?.user || data.user.is_anonymous) return null;
      return { token, user: data.user };
    }
    const access = req.cookies[cookieName(config)];
    const cookie = req.cookies[cookieName(config, 'refresh')];
    const matched = typeof cookie === 'string' ? /^(r|s):([^\s:]{1,512})$/.exec(cookie) : null;
    if (typeof access !== 'string' && !matched) return null;
    if (!clients) throw new HttpError(503, 'CropWatch accounts are not configured for this environment.');

    if (typeof access === 'string') {
      const { data, error } = await clients.auth().auth.getUser(access);
      if (authUnavailable(error)) throw new HttpError(503, 'CropWatch could not check your session. Try again.');
      if (!error && data?.user && !data.user.is_anonymous) {
        return { token: access, user: data.user, refreshToken: matched?.[2], remember: matched?.[1] === 'r' };
      }
    }

    if (matched) {
      const { data, error } = await refresh(matched[2]);
      if (authUnavailable(error)) throw new HttpError(503, 'CropWatch could not renew your session. Try again.');
      if (!error && data?.session && data.user && !data.user.is_anonymous) {
        const remember = matched[1] === 'r';
        if (rotate) setSession(res, config, data.session, remember);
        return { token: data.session.access_token, user: data.user, refreshToken: data.session.refresh_token, remember };
      }
    }
    return null;
  }

  async function read(req, res) {
    const session = await credentials(req, res);
    if (session) {
      const db = clients.scoped(session.token);
      const profile = dataOf(await db.from('profiles').select('id, full_name, role')
        .eq('id', session.user.id).maybeSingle());
      if (profile && Object.hasOwn(dashboardPaths, profile.role)) {
        req.actor = profile;
        req.db = db;
        req.authSession = session;
        return profile;
      }
    }
    if (!req.mobileBearer && (req.cookies[cookieName(config)] || req.cookies[cookieName(config, 'refresh')])) clearSession(res, config);
    return null;
  }

  return {
    read,
    credentials,
    required: async (req, res, next) => {
      if (!await read(req, res)) throw new HttpError(401, 'Sign in to continue. Your previous session may have expired.');
      next();
    },
  };
}

export function roleRequired(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.actor.role)) throw new HttpError(403, 'This action is reserved for a different CropWatch role.');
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
