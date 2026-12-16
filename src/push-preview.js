// Only this fixed wording can appear outside the app. Inbox text can contain private details.
const previews = {
  field_recovery: ['Recovery plan updated', 'Na-update ang plano sa pagbangon', 'Gi-update ang plano sa pagbangon'],
  field_visit: ['Field visit update', 'Balita sa pagbisita sa bukid', 'Balita sa pagbisita sa uma'],
  report_submitted: ['Crop report submitted', 'Naisumite ang ulat sa pananim', 'Nasumite ang taho sa tanom'],
  case_assigned: ['Case assigned to a technician', 'Naitalaga ang kaso sa tekniko', 'Gitugyan ang kaso sa teknisyan'],
  case_reassigned: ['Case reassigned to a different technician', 'Naitalaga ang kaso sa ibang tekniko', 'Gitugyan ang kaso sa laing teknisyan'],
  information_requested: ['More information requested', 'Humingi ng karagdagang impormasyon', 'Nangayo og dugang nga impormasyon'],
  farmer_reply: ['Farmer replied', 'Sumagot ang magsasaka', 'Mitubag ang mag-uuma'],
  case_status: ['Case status updated', 'Na-update ang kalagayan ng kaso', 'Na-update ang kahimtang sa kaso'],
  case_action: ['Case action recorded', 'Naitala ang gawain sa kaso', 'Narekord ang gibuhat sa kaso'],
  'case_action:review': ['Case review started', 'Nagsimula ang pagsusuri ng kaso', 'Nagsugod ang pagsusi sa kaso'],
  'case_action:investigate': ['Field investigation started', 'Nagsimula ang imbestigasyon', 'Nagsugod ang imbestigasyon'],
  'case_action:assessment': ['Technician assessment recorded', 'Naitala ang pagsusuri ng tekniko', 'Narekord ang pagsusi sa teknisyan'],
  'case_action:review_note': ['Case review note added', 'Nagdagdag ng tala sa pagsusuri', 'Gidugangan og nota sa pagsusi'],
  'case_action:verify': ['Case verification recorded', 'Naitala ang beripikasyon ng kaso', 'Narekord ang pagberipika sa kaso'],
  'case_action:reject': ['Crop report rejected', 'Hindi tinanggap ang ulat sa pananim', 'Wala gidawat ang taho sa tanom'],
  'case_action:resolve': ['Case resolved', 'Nalutas ang kaso', 'Nasulbad ang kaso'],
  'case_action:close': ['Case closed', 'Isinara ang kaso', 'Gisirad-an ang kaso'],
  farmer_update: ['New case update for the farmer', 'Bagong update sa kaso para sa magsasaka', 'Bag-ong update sa kaso alang sa mag-uuma'],
  staff_message: ['New staff message on a case', 'May bagong mensahe mula sa kawani tungkol sa kaso', 'Bag-ong mensahe gikan sa kawani bahin sa kaso'],
  work_request: ['Case work requested', 'Humiling ng gawain tungkol sa kaso', 'Nangayo og buluhaton bahin sa kaso'],
  work_completed: ['Requested case work completed', 'Natapos ang hiniling na gawain sa kaso', 'Nahuman ang gihangyong buluhaton sa kaso'],
  verified_finding: ['Field finding verified', 'Naberipika ang natuklasan sa bukid', 'Naberipika ang nakaplagan sa uma'],
  station_offline: ['Field monitoring station offline', 'Offline ang istasyon ng pagsubaybay sa bukid', 'Offline ang estasyon sa pagbantay sa uma'],
  station_threshold: ['Station reading outside its normal range', 'Lumampas sa itinakdang saklaw ang sukat ng istasyon', 'Niggawas sa gitakdang sukod ang pagbasa sa estasyon'],
  mao_advisory: ['New agricultural advisory published', 'Naglabas ng bagong abiso sa agrikultura', 'Gipatik ang bag-ong pahibalo sa agrikultura'],
};

const languageIndex = new Map([['en', 0], ['fil', 1], ['ceb', 2]]);

export function pushPreview(eventType, locale) {
  const copy = Object.hasOwn(previews, eventType) ? previews[eventType] : undefined;
  return copy?.[languageIndex.get(locale) ?? 0];
}

export const allowedPushPreviews = Object.values(previews).flat();
