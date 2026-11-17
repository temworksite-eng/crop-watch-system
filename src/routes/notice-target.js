import { dataOf, HttpError } from '../errors.js';
import { isUuid } from '../validation.js';
import { readCase } from './incidents.js';

export async function noticeTarget(req, config, id) {
  if (isUuid(id)) {
    const notice = dataOf(await req.db.from('notifications').select('incident_id,station_id,event_type').eq('id', id).maybeSingle());
    if (notice?.incident_id) {
      const report = await readCase(req, notice.incident_id);
      return { incident_id: report.id, reference_number: report.reference_number };
    }
    if (notice?.station_id && config.fieldSensors) {
      const enabled = dataOf(await req.db.rpc('cw_field_preferences'));
      if (enabled.sensors) {
        const stations = dataOf(await req.db.rpc('cw_stations', { p_id: notice.station_id }));
        if (stations.length) return { station_id: stations[0].id };
      }
    }
    if (notice?.event_type === 'mao_advisory') return { announcement: true };
  }
  throw new HttpError(404, 'This update is no longer available to your account.');
}
