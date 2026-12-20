import { dataOf, HttpError } from '../errors.js';
import { roleRequired } from '../middleware/session.js';
import { sessionId } from './mobile.js';

export function registerPriorities(router, requireSession, service, {brief, ...sources}) {
  router.get('/fieldlens/priorities', requireSession, roleRequired('technician'),
    listHandler(service,'cw_fieldlens_priorities',sources,brief));
}

export function registerFarmerActions(router, requireSession, service, sources) {
  router.get('/fieldlens/farmer-actions', requireSession, roleRequired('farmer'),
    listHandler(service,'cw_fieldlens_farmer_actions',sources));
}

export function registerAdminDesk(router, requireSession, service, sources) {
  router.get('/fieldlens/admin-desk', requireSession, roleRequired('administrator'),
    listHandler(service,'cw_fieldlens_admin_desk',sources));
}

function listHandler(service, rpc, sources, brief) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const {filter='action', page='1'} = req.query;
    if (!['action','waiting'].includes(filter) || typeof page !== 'string' ||
        !/^[1-9]\d{0,6}$/.test(page) || Number(page)>1000000 ||
        Object.keys(req.query).some(key=>!['filter','page'].includes(key)))
      throw new HttpError(422,'Choose a valid list and page.');
    // Farmers can still answer questions and admins can review assignments without optional sources.
    if (rpc==='cw_fieldlens_priorities' && !Object.values(sources).some(Boolean)) return res.json({disabled:true});
    const reply = await service.rpc(rpc, {
      p_actor:req.actor.id, p_session:sessionId(req.authSession.token,'Sign in again to continue.'),
      bucket:filter, page_no:Number(page), ...sources,
    });
    if (reply.error?.code==='42501') throw new HttpError(403,'Check your access to this case.');
    const result = dataOf(reply);
    if (!result?.counts || !Array.isArray(result.items)) throw new HttpError(503,'Refresh priorities.');
    res.json({...result, brief, partial:!Object.values(sources).every(Boolean)});
  };
}
