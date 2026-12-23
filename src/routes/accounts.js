import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { dataOf, HttpError, mutationData } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { normalizePhone, phoneHelp, requireContact } from '../contact.js';
import { isUuid } from '../validation.js';
import { accountError, passwordAllowed, rehydrateAuth } from './auth-flow.js';

const text = (value) => typeof value === 'string' ? value.trim() : '';
const permissions = ['farmer', 'technician', 'administrator'];
const languageKeys = ['en', 'fil', 'ceb'];
const pageSize = 20;

function pageNumber(value = '1') {
  if (typeof value !== 'string' || !/^[1-9]\d{0,5}$/.test(value)) throw new HttpError(422, 'Choose a valid page.');
  return Number(value);
}

function paginated(result, page) {
  if (result.error?.code === 'PGRST103' && page > 1) return { items: [], page, pages: 1, total: 0 };
  return { items: dataOf(result), page, pages: Math.max(1, Math.ceil(result.count / pageSize)), total: result.count };
}

export function accountRoutes(config, clients, requireSession) {
  const router = Router();
  const admin = roleRequired('administrator');
  const passwordLimit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 12, keyGenerator: (req) => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Too many attempts. Try again in 15 minutes.' },
  });

  const adminWriteLimit = rateLimit({
    windowMs: 10 * 60_000, limit: 40, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before changing more accounts or areas.' },
  });

  router.get('/account', requireSession, async (req, res) => {
    const preferences = dataOf(await req.db.from('account_preferences')
      .select('phone, language, case_updates').eq('profile_id', req.actor.id).maybeSingle());
    const user = req.authSession.user;
    res.json({
      email: user.email || null, created_at: user.created_at,
      providers: [...new Set((user.identities || []).map(({ provider }) => provider))],
      profile: req.actor, preferences: preferences || { phone: null, language: 'en', case_updates: true },
      facebookLinking: !req.mobileBearer && Boolean(config.facebookLinking) && await clients.facebookAvailable(),
    });
  });

  router.patch('/account', requireSession, async (req, res) => {
    const name = text(req.body?.full_name);
    const phone = normalizePhone(req.body?.phone);
    const language = req.body?.language;
    const caseUpdates = req.body?.case_updates;
    if (name.length < 2 || name.length > 80) throw new HttpError(422, 'Enter a name between 2 and 80 characters.');
    if (!phone) throw new HttpError(422, phoneHelp, { phone: phoneHelp });
    if (!languageKeys.includes(language) || typeof caseUpdates !== 'boolean') throw new HttpError(422, 'Choose valid account preferences.');
    mutationData(await clients.service.rpc('cw_save_account', {
      p_actor: req.actor.id, p_name: name, p_phone: phone || null, p_language: language, p_case_updates: caseUpdates,
    }));
    res.sendStatus(204);
  });

  router.patch('/account/language', requireSession, async (req, res) => {
    if (!languageKeys.includes(req.body?.language)) throw new HttpError(422, 'Choose an available language.');
    mutationData(await clients.service.rpc('cw_set_language', { p_actor: req.actor.id, p_language: req.body.language }));
    res.sendStatus(204);
  });

  router.post('/account/password', requireSession, passwordLimit, async (req, res) => {
    const { current_password: current, password } = req.body || {};
    if (!passwordAllowed(password) || typeof current !== 'string' || !current || Buffer.byteLength(current) > 72) {
      throw new HttpError(422, 'Enter your current password and a new password of at least 10 characters.');
    }
    const auth = clients.auth().auth;
    const login = await auth.signInWithPassword({ email: req.authSession.user.email, password: current });
    if (login.error || login.data?.user?.id !== req.actor.id) {
      throw accountError(login.error, 'The current password could not be verified. Check it or request a reset link.');
    }
    try {
      const change = await auth.updateUser({ password });
      if (change.error) throw accountError(change.error, 'The password could not be changed. You can also use an email reset link.');
    } finally {
      await clients.service.auth.admin.signOut(login.data.session.access_token, 'local');
    }
    res.sendStatus(204);
  });

  router.delete('/account/providers/facebook', requireSession, passwordLimit, async (req, res) => {
    const identities = req.authSession.user.identities || [];
    const facebook = identities.find((identity) => identity.provider === 'facebook');
    if (!facebook || identities.length < 2) throw new HttpError(409, 'Keep at least one connected sign-in method.');
    const auth = await rehydrateAuth(clients.auth().auth, req.authSession);
    const { error } = await auth.unlinkIdentity(facebook);
    if (error) throw accountError(error, 'Facebook could not be disconnected. Please try again.');
    res.sendStatus(204);
  });

  router.get('/notifications', requireSession, async (req, res) => {
    const page = pageNumber(req.query.page);
    const compact = req.query.compact === '1';
    const start = (page - 1) * pageSize;
    const state = req.query.state ?? '';
    if (!['', 'read', 'unread'].includes(state)) throw new HttpError(422, 'Choose a valid notification filter.');
    const scope = req.query.scope ?? '';
    if (!['','reports','updates','announcements','farmer-replies'].includes(scope)) throw new HttpError(422, 'Choose a valid inbox category.');
    let list = req.db.from('cw_my_alerts').select('id, incident_id, title, message, read_at, created_at, event_type, case_action_id, advisory_id, conversation_id, pinned_at', { count: 'exact' })
      .order('pinned_at', { ascending:false, nullsFirst:false })
      .order('created_at', { ascending: false }).order('id').range(start, start + (compact ? 3 : pageSize - 1));
    if (state) list = state === 'unread' ? list.is('read_at', null) : list.not('read_at', 'is', null);
    if (scope === 'reports') list = list.not('incident_id','is',null);
    if (scope === 'updates') list = list.or('event_type.is.null,event_type.not.in.(report_submitted,mao_advisory)');
    if (!config.fieldLensAdvisories && scope !== 'updates') list = list.or('event_type.is.null,event_type.neq.mao_advisory');
    if (scope === 'announcements') list = list.eq('event_type','mao_advisory');
    if (scope === 'farmer-replies') list = list.eq('event_type', 'farmer_reply');
    if (req.mobileBearer) list = list.is('conversation_id', null);
    let unread = req.db.from('cw_my_alerts').select('id', { count: 'exact', head: true }).is('read_at', null);
    if (!config.fieldLensAdvisories) unread = unread.or('event_type.is.null,event_type.neq.mao_advisory');
    if (req.mobileBearer) unread = unread.is('conversation_id', null);
    const [items, count] = await Promise.all([list, unread]);
    dataOf(count);
    const response = paginated(items, page);
    if (req.mobileBearer) {
      const ids = [...new Set(response.items.map(item => item.incident_id).filter(Boolean))];
      const related = ids.length ? dataOf(await req.db.from('incidents').select('id,reference_number').in('id', ids)) : [];
      const references = new Map(related.map(report => [report.id, report.reference_number]));
      response.items = response.items.map(item => ({ ...item, reference_number: references.get(item.incident_id) }));
    }
    res.json({ ...response, unread: count.count });
  });

  router.post('/notifications/read', requireSession, async (req, res) => {
    const id = req.body?.id;
    if (id !== undefined && !isUuid(id)) throw new HttpError(422, 'Choose a valid notification.');
    const advisoryId = req.body?.advisoryId;
    if (advisoryId !== undefined && (!id || !isUuid(advisoryId))) throw new HttpError(422, 'Choose a valid advisory notification.');
    const conversationId = req.body?.conversationId;
    if (conversationId !== undefined && (!isUuid(conversationId) || id || advisoryId)) {
      throw new HttpError(422, 'Choose a valid conversation.');
    }
    const unread = req.body?.read === false;
    if (unread && !id) throw new HttpError(422, 'Choose one notification to mark unread.');
    let update = req.db.from('notifications').update({ read_at: unread ? null : new Date().toISOString() });
    if (id) update = update.eq('id', id); else update = update.is('read_at', null);
    if (advisoryId) update = update.eq('advisory_id', advisoryId);
    if (conversationId) update = update.eq('conversation_id', conversationId);
    if (req.mobileBearer && !conversationId) update = update.is('conversation_id', null);
    const updated = dataOf(await update.select('id'));
    if (id && !updated.length) throw new HttpError(404, 'This notification is unavailable.');
    res.sendStatus(204);
  });

  router.get('/admin/users', requireSession, admin, async (req, res) => {
    const { q = '', role = '', access = '', joined = '' } = req.query;
    if (typeof q !== 'string' || !/^[\p{L}\p{N} .'-]{0,60}$/u.test(q) || typeof role !== 'string'
        || (role && ![...permissions, 'administrator'].includes(role))
        || !['', 'active', 'inactive'].includes(access) || !['', 'recent'].includes(joined)) throw new HttpError(422, 'Choose valid directory filters.');
    const page = pageNumber(req.query.page);
    const start = (page - 1) * pageSize;
    let query = req.db.from('profiles').select('id, full_name, role, active, created_at', { count: 'exact' })
      .order('full_name').order('id').range(start, start + pageSize - 1);
    if (q.trim()) query = query.ilike('full_name', '%' + q.trim() + '%');
    if (role) query = query.eq('role', role);
    if (access) query = query.eq('active', access === 'active');
    if (joined === 'recent') query = query.gte('created_at', new Date(Date.now() - 7 * 86400000).toISOString());
    const result = paginated(await query, page);
    res.json(result);
  });

  router.patch('/admin/users/:id', requireSession, admin, requireContact, adminWriteLimit, async (req, res) => {
    const target = req.params.id;
    const { role, active, reason } = req.body || {};
    if (!isUuid(target) || !permissions.includes(role) || typeof active !== 'boolean'
        || text(reason).length < 3 || text(reason).length > 500 || req.body.confirmed !== true) {
      throw new HttpError(422, 'Choose the allowed role and account state, enter a reason, and confirm the change.');
    }
    mutationData(await clients.service.rpc('cw_manage_account', {
      p_actor: req.actor.id, p_target: target, p_role: role, p_active: active, p_reason: text(reason),
    }));
    res.sendStatus(204);
  });

  router.get('/admin/summary', requireSession, admin, async (req, res) => {
    const roles = ['farmer', 'technician', 'administrator'];
    const counts = await Promise.all(roles.map((role) => req.db.from('profiles').select('id', { count: 'exact', head: true }).eq('role', role)));
    counts.forEach((entry) => dataOf(entry));
    const [inactive, recent] = await Promise.all([
      req.db.from('profiles').select('id', { count: 'exact', head: true }).eq('active', false),
      req.db.from('profiles').select('id', { count: 'exact', head: true }).gte('created_at', new Date(Date.now() - 7 * 86400000).toISOString()),
    ]);
    dataOf(inactive); dataOf(recent);
    res.json({ roles: roles.map((role, i) => ({ role, count: counts[i].count })), inactive: inactive.count, recent: recent.count });
  });

  router.get('/admin/audit', requireSession, admin, async (req, res) => {
    const page = pageNumber(req.query.page);
    const start = (page - 1) * pageSize;
    const result = await req.db.from('audit_events')
      .select('id, action, details, created_at, actor:profiles!actor_id(full_name), subject:profiles!subject_id(full_name)', { count: 'exact' })
      .order('created_at', { ascending: false }).order('id').range(start, start + pageSize - 1);
    res.json(paginated(result, page));
  });

  router.post('/admin/areas', requireSession, admin, adminWriteLimit, async (req, res) => {
    const { id = null, active, latitude, longitude } = req.body || {};
    const name = text(req.body?.name);
    const unlocated = latitude === null && longitude === null;
    if (name.length < 2 || name.length > 80 || typeof active !== 'boolean'
      || (id !== null && (!Number.isInteger(id) || id < 1 || id > 32767))
      || (!unlocated && (!Number.isFinite(latitude) || latitude < 4 || latitude > 22
        || !Number.isFinite(longitude) || longitude < 116 || longitude > 128))) {
      throw new HttpError(422, 'Enter a name and either a Philippine barangay center or leave both coordinates blank.');
    }
    const result = await clients.service.rpc('cw_save_area', {
      p_actor: req.actor.id, p_id: id, p_name: name, p_active: active,
      p_lat: unlocated ? null : Math.round(latitude * 1000) / 1000, p_lon: unlocated ? null : Math.round(longitude * 1000) / 1000,
    });
    if (result.error?.code === '23505') throw new HttpError(409, 'A reporting area already uses that name.');
    mutationData(result);
    res.sendStatus(204);
  });
  return router;
}
