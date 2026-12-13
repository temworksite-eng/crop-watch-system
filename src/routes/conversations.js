import { messageActions, reportReference } from '../../public/assets/conversation-actions.js';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireContact } from '../contact.js';
import { HttpError, mutationData } from '../errors.js';
import { proxyMedia } from '../media.js';
import { isUuid } from '../validation.js';
import { roleRequired } from '../middleware/session.js';

const pageSize = 25;

function checkedId(value) {
  if (!isUuid(value)) throw new HttpError(404, 'This conversation is unavailable.');
  return value;
}

function checkedText(value, min, max, message) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (Array.from(clean).length < min || Array.from(clean).length > max || clean.includes('\0')) {
    throw new HttpError(422, message);
  }
  return clean;
}

// Send only invalidations. Every read goes back through session and database authorization.
export function inboxEvents() {
  const listeners = new Set();
  return {
    notify() {
      for (const res of listeners) res.write('data: changed\n\n');
    },
    subscribe(req, res) {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2500\ndata: ready\n\n');
      listeners.add(res);
      const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 20_000);
      const renew = setTimeout(() => res.end(), 5 * 60_000);
      res.on('close', () => {
        listeners.delete(res);
        clearInterval(heartbeat);
        clearTimeout(renew);
      });
    },
  };
}

export function conversationRoutes(clients, requireSession, { page = null, events = inboxEvents(), deliver } = {}) {
  const router = Router();
  const administrator = roleRequired('administrator');
  const limit = rateLimit({ windowMs: 60_000, limit: 25, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before sending another message or change.' } });
  async function rpc(req, name, args) {
    return mutationData(await clients.service.rpc('cw_conversation_' + name, { p_actor: req.actor.id, ...args }));
  }

  const adminInbox = req => req.actor.role === 'administrator' && (!req.mobileBearer || req.query.inbox === '1');
  const read = (req, name, args, extra = {}) => adminInbox(req)
    ? rpc(req, 'admin_' + name, { p_page: page, ...args, ...extra }) : rpc(req, name, args);

  router.get('/conversations/events', requireSession, administrator, events.subscribe);
  router.get('/conversations', requireSession, async (req, res) => {
    const { incident, page = '1', q = '', filter = 'all' } = req.query;
    if (typeof q !== 'string' || q.length > 80 || q.includes('\0') || !['all','unread','reports'].includes(filter)
        || typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page) || (incident !== undefined && !isUuid(incident))) {
      throw new HttpError(422, 'Choose a valid conversation filter.');
    }
    const items = await read(req, 'search', { p_query: q.trim(), p_filter: filter, p_incident: incident ?? null, p_offset: (Number(page) - 1) * pageSize });
    res.json({ items: items.slice(0, pageSize), more: items.length > pageSize });
  });
  router.get('/conversations/:id', requireSession, async (req, res) => {
    const before = req.query.before;
    const ordinal = req.query.ordinal;
    if (ordinal !== undefined && (typeof ordinal !== 'string' || !/^[1-9]\d{0,17}$/.test(ordinal))) {
      throw new HttpError(422, 'Refresh the conversation to see earlier messages.');
    }
    const data = await read(req, 'messages', {
      p_id: checkedId(req.params.id), p_before: before === undefined ? null : checkedId(before),
    }, { p_ordinal: ordinal ?? null });
    const more = data.messages.length > 50;
    const payload = { ...data, messages: more ? data.messages.slice(1) : data.messages, more };
    if (req.query.tools === '1' && before === undefined) {
      const recent = data.messages.findLast(entry => entry.body && (req.actor.role === 'farmer'
        || !(entry.outgoing ?? entry.sender_id === req.actor.id))) || data.messages.at(-1);
      const reference = reportReference(recent?.body);
      const cases = await rpc(req, 'cases', { p_page: page, p_id: req.params.id, p_reference: reference });
      payload.tools = {
        actions: messageActions(req.actor.role, recent?.body, cases),
        reference,
        canAssign: req.actor.role === 'administrator' && (data.conversation.participant_role === 'farmer' || (!adminInbox(req) && !!data.conversation.farmer_id)),
        assigned: req.actor.role !== 'technician' || cases.length > 0,
      };
    }
    res.json(payload);
  });
  router.get(['/conversations/:id/photos/:message', '/conversations/:id/avatar'], requireSession, async (req, res) => {
    const args = { p_id: checkedId(req.params.id), p_message: req.params.message ? checkedId(req.params.message) : null };
    const [photo] = adminInbox(req)
      ? await rpc(req, 'admin_media', { p_page: page, ...args })
      : await rpc(req, 'photo', args);
    if (!photo) throw new HttpError(404, 'Attachment unavailable.');
    await proxyMedia(req, res, clients, photo);
  });

  router.post('/conversations/:id/messages', requireSession, requireContact, limit, async (req, res) => {
    const { id, subject, kind = 'message', text, photo = null } = req.body || {};
    const message = 'Enter a message of up to 2,000 characters or attach a photo.';
    if (!isUuid(id) || (photo !== null && !isUuid(photo)) || !['message', 'question', 'update'].includes(kind)) {
      throw new HttpError(422, message);
    }
    const managed = req.actor.role === 'administrator' && (page || req.body.person !== undefined);
    const result = await rpc(req, managed ? 'admin_message' : 'message', {
      ...(managed && { p_page: page, p_person: req.body.person === undefined ? null : checkedId(req.body.person) }),
      p_id: checkedId(req.params.id), p_message: id, p_kind: kind, p_photo: photo,
      p_body: checkedText(text, photo ? 0 : 1, 2000, message),
      p_subject: subject === undefined ? null : checkedText(subject, 3, 120, 'Enter a subject of 3 to 120 characters.'),
    });
    events.notify();
    deliver?.();
    res.status(201).json({ id: result });
  });

  router.get('/conversations/:id/cases', requireSession, administrator, async (req, res) => {
    const reference = req.query.reference ?? null;
    if (reference !== null && (typeof reference !== 'string' || !/^CW-\d{1,12}$/i.test(reference))) {
      throw new HttpError(422, 'Enter a report reference such as CW-1023.');
    }
    const cases = await rpc(req, 'cases', { p_page: page, p_id: checkedId(req.params.id), p_reference: reference?.toUpperCase() ?? null });
    res.json({ cases });
  });

  router.post('/conversations/:id/assign-case', requireSession, administrator, requireContact, limit, async (req, res) => {
    const { case_id, technician_id, expected, key, review, note } = req.body || {};
    if (![case_id, technician_id, key].every(isUuid) || (expected !== null && !isUuid(expected)) || typeof review !== 'boolean') {
      throw new HttpError(422, 'Select a report and a technician before confirming.');
    }
    const action = await rpc(req, 'assign_case', {
      p_page: page, p_id: checkedId(req.params.id), p_case: case_id, p_key: key, p_tech: technician_id,
      p_expected: expected, p_review: review,
      p_note: checkedText(note, expected ? 3 : 0, 1000, 'Enter a reason for reassignment of 3 to 1,000 characters.') || null,
    });
    events.notify();
    deliver?.();
    res.status(201).json({ id: action });
  });

  router.post('/conversations/:id/organize', requireSession, administrator, limit, async (req, res) => {
    const { action, technician_id, reference_number, crop, description } = req.body || {};
    let value;
    switch (action) {
      case 'assign':
        if (technician_id !== null && !isUuid(technician_id)) throw new HttpError(422, 'Choose an active technician.');
        value = { technician_id };
        break;
      case 'link':
        if (typeof reference_number !== 'string' || !/^CW-\d{1,12}$/i.test(reference_number.trim())) {
          throw new HttpError(422, 'Enter a CropWatch reference number such as CW-1023.');
        }
        value = { reference_number };
        break;
      case 'draft':
        value = {
          crop: checkedText(crop, 2, 80, 'Enter a crop of 2 to 80 characters.'),
          description: checkedText(description, 10, 2000, 'Describe the observation in 10 to 2,000 characters.'),
        };
        break;
      default: throw new HttpError(422, 'Choose a valid conversation action.');
    }
    await rpc(req, 'manage', { p_id: checkedId(req.params.id), p_action: action, p_value: value });
    res.sendStatus(204);
  });

  return router;
}
