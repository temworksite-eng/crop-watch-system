import { dataOf, HttpError } from '../errors.js';
import { isUuid } from '../validation.js';
import { readCase } from './incidents.js';

export async function noticeTarget(req, config, id) {
  if (isUuid(id)) {
    const notice = dataOf(await req.db.from('notifications').select('incident_id,event_type,advisory_id,conversation_id').eq('id', id).maybeSingle());
    if (notice?.conversation_id && !req.mobileBearer) return { conversation_id: notice.conversation_id };
    if (notice?.incident_id) {
      const report = await readCase(req, notice.incident_id);
      return { incident_id: report.id, reference_number: report.reference_number };
    }
    if (notice?.event_type === 'mao_advisory') return { announcement: true, advisory_id: notice.advisory_id };
  }
  throw new HttpError(404, 'This update is no longer available to your account.');
}
