import { Router } from 'express';
import { HttpError, mutationData } from '../errors.js';
import { isUuid } from '../validation.js';

const transitions = new Map([
  ['active', ['archive', 'trash']], ['archive', ['active', 'trash']], ['trash', ['active', 'removed']],
]);

export function personalRoutes(clients, requireSession, page = null) {
  const router = Router();
  router.get('/folders', requireSession, async (req, res) => {
    const { folder, page: number = '1' } = req.query;
    if (!['archive', 'trash'].includes(folder) || typeof number !== 'string' || !/^[1-9]\d{0,5}$/.test(number))
      throw new HttpError(422, 'Choose a valid folder and page.');
    const rows = mutationData(await clients.service.rpc('cw_personal_items', {
      p_actor: req.actor.id, p_page: page, p_folder: folder, p_offset: (Number(number) - 1) * 25,
    }));
    res.json({ items: rows.slice(0, 25), more: rows.length > 25 });
  });
  router.post('/pins', requireSession, async (req, res) => {
    const { kind, id, thread = id, pinned } = req.body || {};
    if (!['report','message','conversation','notification'].includes(kind) || !isUuid(id) || !isUuid(thread)
      || (kind !== 'message' && thread !== id) || typeof pinned !== 'boolean')
      throw new HttpError(422, 'Choose a valid pin action.');
    res.json(mutationData(await clients.service.rpc('cw_personal_pin', {
      p_actor:req.actor.id, p_page:page, p_kind:kind, p_item:id, p_thread:thread, p_pin:pinned,
    })));
  });
  router.post('/folders', requireSession, async (req, res) => {
    const { kind, id, thread = id, from, to, confirmed } = req.body || {};
    if (!['report', 'message', 'conversation', 'notification'].includes(kind) || !isUuid(id) || !isUuid(thread)
      || (kind !== 'message' && thread !== id) || !transitions.get(from)?.includes(to)
      || (to === 'removed' && confirmed !== true)) throw new HttpError(422, 'Choose a valid folder action.');
    res.json(mutationData(await clients.service.rpc('cw_personal_move', {
      p_actor: req.actor.id, p_page: page, p_kind: kind, p_item: id, p_thread: thread, p_from: from, p_to: to,
    })));
  });
  return router;
}
