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

export function conversationRoutes(clients, requireSession, demoPageId) {
  const router = Router();
  const administrator = roleRequired('administrator');
  const limit = rateLimit({ windowMs: 60_000, limit: 25, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before sending another message or change.' } });
  async function rpc(req, name, args) {
    return mutationData(await clients.service.rpc('cw_conversation_' + name, { p_actor: req.actor.id, ...args }));
  }

  router.get('/conversations', requireSession, async (req, res) => {
    const { incident, page = '1' } = req.query;
    if (typeof page !== 'string' || !/^[1-9]\d{0,6}$/.test(page) || (incident !== undefined && !isUuid(incident))) {
      throw new HttpError(422, 'Choose a valid conversation filter.');
    }
    const items = await rpc(req, 'inbox', { p_incident: incident ?? null, p_offset: (Number(page) - 1) * pageSize });
    res.json({ items: items.slice(0, pageSize), more: items.length > pageSize });
  });
  router.get('/conversations/:id', requireSession, async (req, res) => {
    const before = req.query.before;
    const id = checkedId(req.params.id);
    const data = await rpc(req, 'detail', { p_id: id, p_before: before === undefined ? null : checkedId(before) });
    if (demoPageId) {
      const statuses = await clients.service.rpc('cw_messenger_delivery', {
        p_page: demoPageId, p_actor: req.actor.id, p_thread: id,
      });
      const delivery = new Map((statuses.data || []).map(row => [row.message_id, row.status]));
      for (const message of data.messages) {
        if (delivery.has(message.id)) message.messenger_status = delivery.get(message.id);
      }
      data.messenger_demo = true;
    }
    const more = data.messages.length > 50;
    res.json({ ...data, messages: more ? data.messages.slice(1) : data.messages, more });
  });
  router.get('/conversations/:id/photos/:message', requireSession, async (req, res) => {
    const [photo] = await rpc(req, 'photo', { p_id: checkedId(req.params.id), p_message: checkedId(req.params.message) });
    if (!photo) throw new HttpError(404, 'Attachment unavailable.');
    await proxyMedia(req, res, clients, photo);
  });

  router.post('/conversations/:id/messages', requireSession, requireContact, limit, async (req, res) => {
    const { id, subject, kind = 'message', text, photo = null } = req.body || {};
    const message = 'Enter a message of up to 2,000 characters or attach a photo.';
    if (!isUuid(id) || (photo !== null && !isUuid(photo)) || !['message', 'question', 'update'].includes(kind)) {
      throw new HttpError(422, message);
    }
    const result = await rpc(req, 'message', {
      p_id: checkedId(req.params.id), p_message: id, p_kind: kind, p_photo: photo,
      p_body: checkedText(text, photo ? 0 : 1, 2000, message),
      p_subject: subject === undefined ? null : checkedText(subject, 3, 120, 'Enter a subject of 3 to 120 characters.'),
    });
    res.status(201).json({ id: result });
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
