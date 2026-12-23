import { messageActions, reportReference } from '../../public/assets/conversation-actions.js';
import { officeReply } from '../assistant/page.js';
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
  let checking = false;
  let pending = false;
  async function refreshParticipants() {
    if (checking) { pending = true; return; }
    checking = true;
    try {
      do {
        pending = false;
        const clients = [...listeners].filter(client => client.role !== 'administrator');
        if (!clients.length) return;
        const actors = [...new Set(clients.map(client => client.id))];
        const versions = await clients[0].versions(actors);
        for (const client of clients) {
          const version = versions[client.id];
          if (!client.res.destroyed && client.version !== undefined && client.version !== version) {
            client.res.write('data: changed\n\n');
          }
          client.version = version;
        }
      } while (pending);
    } catch { /* The periodic signed-in refresh catches missed invalidations. */ }
    finally { checking = false; }
  }
  return {
    notify() {
      for (const {res,role} of listeners) {
        if (role === 'administrator') res.write('data: changed\n\n');
      }
      void refreshParticipants();
    },
    subscribe(req, res, versions) {
      res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'private, no-store, no-transform', 'X-Accel-Buffering': 'no' });
      res.write('retry: 2500\ndata: ready\n\n');
      const client = {res, id:req.actor.id, role:req.actor.role, versions};
      listeners.add(client);
      if (client.role !== 'administrator') void refreshParticipants();
      const heartbeat = setInterval(() => res.write(': keepalive\n\n'), 20_000);
      const renew = setTimeout(() => res.end(), 5 * 60_000);
      res.on('close', () => {
        listeners.delete(client);
        clearInterval(heartbeat);
        clearTimeout(renew);
      });
    },
  };
}

export function conversationRoutes(clients, requireSession, { page = null, events = inboxEvents(), deliver, assistant } = {}) {
  const router = Router();
  const administrator = roleRequired('administrator');
  const limit = rateLimit({ windowMs: 60_000, limit: 25, keyGenerator: req => req.actor.id,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Wait before sending another message or change.' } });
  async function rpc(req, name, args) {
    return mutationData(await clients.service.rpc('cw_conversation_' + name, { p_actor: req.actor.id, ...args }));
  }

  const adminInbox = req => req.actor.role === 'administrator' && (!req.mobileBearer || req.query.inbox === '1');
  const participantInbox = req => req.actor.role !== 'administrator' && Boolean(page && assistant);
  function read(req, name, args, extra = {}) {
    if (adminInbox(req)) return rpc(req, 'admin_' + name, { p_page:page, ...args, ...extra });
    if (participantInbox(req)) return rpc(req, 'participant_' + name, { p_page:page, ...args, ...extra });
    return rpc(req, name, args);
  }

  router.get('/conversations/events', requireSession, (req,res) => {
    events.subscribe(req,res,async actors => mutationData(await clients.service.rpc('cw_conversation_versions',
      {p_actors:actors,p_page:page})));
  });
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
    const data = req.query.chat === '1' ? await rpc(req, 'chat', {
      p_page:page, p_mode:adminInbox(req) ? 'admin' : participantInbox(req) ? 'participant' : 'single',
      p_id:checkedId(req.params.id), p_before:before === undefined ? null : checkedId(before), p_ordinal:ordinal ?? null,
    }) : await read(req, 'messages', {
      p_id: checkedId(req.params.id), p_before: before === undefined ? null : checkedId(before),
    }, { p_ordinal: ordinal ?? null });
    const more = data.messages.length > 50;
    const payload = { ...data, messages: more ? data.messages.slice(1) : data.messages, more };
    if (req.query.tools === '1' && before === undefined) {
      const recent = data.messages.findLast(entry => entry.sender_role !== 'bantay' && entry.body
        && (data.conversation.office || req.actor.role === 'farmer' || !(entry.outgoing ?? entry.sender_id === req.actor.id)))
        || data.messages.findLast(entry => entry.sender_role !== 'bantay');
      const reference = reportReference(recent?.body);
      let cases;
      if (data.conversation.office && participantInbox(req)) {
        const facts = mutationData(await clients.service.rpc('cw_bantay_cases',
          {p_actor:req.actor.id,p_reference:reference,p_filter:'all'}));
        cases = facts.cases;
      } else {
        cases = await rpc(req,'cases',{p_page:page,p_id:req.params.id,p_reference:reference});
      }
      payload.tools = {
        actions: messageActions(req.actor.role, recent?.body, cases).filter(action => action.action !== 'assign'
          || (recent?.sender_role === 'farmer' && !(recent.outgoing ?? recent.sender_id === req.actor.id))),
        reference,
        canAssign: req.actor.role === 'administrator' && (data.conversation.participant_role === 'farmer' || (!adminInbox(req) && !!data.conversation.farmer_id)),
        assigned: req.actor.role !== 'technician' || cases.length > 0,
      };
    }
    res.json(payload);
  });
  router.get(['/conversations/:id/photos/:message', '/conversations/:id/avatar'], requireSession, async (req, res) => {
    const args = { p_id: checkedId(req.params.id), p_message: req.params.message ? checkedId(req.params.message) : null };
    const [photo] = adminInbox(req) || participantInbox(req)
      ? await read(req, 'media', args) : await rpc(req, 'photo', args);
    if (!photo) throw new HttpError(404, 'Attachment unavailable.');
    await proxyMedia(req, res, clients, photo);
  });

  router.post('/conversations/:id/reactions', requireSession, requireContact, limit, async (req,res) => {
    const { id, emoji } = req.body || {};
    if (!isUuid(id) || ![null,'👍','❤️','😂','😮','😢','🙏'].includes(emoji))
      throw new HttpError(422,'Choose a valid reaction.');
    const reactions = await rpc(req,'react',{p_page:page,p_id:checkedId(req.params.id),p_message:id,p_emoji:emoji});
    events.notify();
    res.json({ reactions });
  });

  router.post('/conversations/:id/messages', requireSession, requireContact, limit, async (req, res) => {
    const { id, subject, kind = 'message', text, photo = null } = req.body || {};
    const message = 'Enter a message of up to 2,000 characters or attach a photo.';
    if (!isUuid(id) || (photo !== null && !isUuid(photo)) || !['message', 'question', 'update'].includes(kind)) {
      throw new HttpError(422, message);
    }
    const reply = req.body.reply;
    if (reply !== undefined && (!isUuid(reply?.id) || !isUuid(reply?.thread) || subject !== undefined))
      throw new HttpError(422, 'Choose a message to reply to.');
    const managed = req.actor.role === 'administrator' && (page || req.body.person !== undefined);
    const action = managed ? 'admin_message' : participantInbox(req) ? 'participant_message' : 'message';
    const thread = checkedId(req.params.id);
    const body = checkedText(text, photo ? 0 : 1, 2000, message);
    const title = subject === undefined ? null : checkedText(subject, 3, 120, 'Enter a subject of 3 to 120 characters.');
    const turn = participantInbox(req) && assistant && kind === 'message'
      ? await officeReply(clients.service, assistant, req.actor, thread, { id, text:body, photo, subject:title })
      : null;
    const result = reply ? await rpc(req, 'reply', {
      p_page:page, p_mode:managed ? 'admin' : participantInbox(req) ? 'participant' : 'single',
      p_person:managed && req.body.person !== undefined ? checkedId(req.body.person) : null,
      p_id:thread, p_message:id, p_kind:kind, p_body:body, p_photo:photo, p_turn:turn,
      p_source:reply.thread, p_parent:reply.id,
    }) : await rpc(req, action, {
      ...(participantInbox(req) && { p_page:page, p_turn:turn }),
      ...(managed && { p_page: page, p_person: req.body.person === undefined ? null : checkedId(req.body.person) }),
      p_id: thread, p_message: id, p_kind: kind, p_photo: photo, p_body:body, p_subject:title,
    });
    if (page) {
      const source = req.mobileBearer ? 'mobile' : 'web';
      console.info(`CropWatch chat source=${source} role=${req.actor.role} result=accepted`);
    }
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
    events.notify();
    res.sendStatus(204);
  });

  return router;
}
