import { municipalities, provinces } from '../geography.js';
import { validateReport, isUuid } from '../validation.js';
import { isUnmatchedBarangayName } from '../../public/assets/location-data.js';
import { normalizePhone } from '../contact.js';
import { validateMedia } from '../media.js';
import { stageValidatedMedia } from '../routes/media.js';
import { dataOf } from '../errors.js';
import { digest, downloadPhoto, linkToken } from './meta.js';

const phrases = {
  farmer: ['Reports', 'Mga ulat', 'Mga report'],
  technician: ['Assignments', 'Mga nakaatas', 'Mga assignment'],
  administrator: ['Active reports', 'Aktibong ulat', 'Aktibong report'],
  conversations: ['Conversations', 'Mga usapan', 'Mga panag-istorya'],
  report: ['Report a problem', 'Mag-ulat', 'Pag-report'],
  help: ['Help', 'Tulong', 'Tabang'],
  menu: ['Menu', 'Menu', 'Menu'],
  submit: ['Submit report', 'Isumite ang ulat', 'Isumite ang report'],
  confirm: ['Save draft', 'I-save ang draft', 'I-save ang draft'],
  cancel: ['Cancel draft', 'Kanselahin', 'Kanselaha'],
  welcome: ['CropWatch demonstration. This Page is a project demo. For official assistance, contact your agriculture office. Sign in or create a CropWatch account, then confirm the connection.',
    'Demonstrasyon ng CropWatch. Demo ng proyekto ang Page na ito. Para sa opisyal na tulong, makipag-ugnayan sa inyong tanggapan ng agrikultura. Mag-sign in o gumawa ng account at kumpirmahin ang pag-ugnay.',
    'Demonstrasyon sa CropWatch. Demo sa proyekto kining Page. Alang sa opisyal nga tabang, kontaka ang inyong opisina sa agrikultura. Pag-sign in o paghimo og account ug kumpirmaha ang pagkonektar.'],
  home: ['Choose an action. Type Menu to see these options again.', 'Pumili ng gagawin. I-type ang Menu para makita muli ang mga pagpipilian.', 'Pagpili og aksyon. I-type ang Menu aron makita pag-usab ang mga kapilian.'],
  crop: ['What crop is affected?', 'Anong pananim ang apektado?', 'Unsang tanom ang naapektuhan?'],
  date: ['When did you see the problem? Enter YYYY-MM-DD.', 'Kailan mo napansin ang problema? Ilagay ang YYYY-MM-DD.', 'Kanus-a nimo namatikdan ang problema? Isulat ang YYYY-MM-DD.'],
  city: ['Enter Municipality, Province using their names in the Caraga directory. For Butuan City, enter Butuan City.', 'Ilagay ang Bayan o Lungsod, Lalawigan gamit ang pangalan sa direktoryo ng Caraga. Para sa Butuan, ilagay ang Butuan City.', 'Isulat ang Munisipyo o Siyudad, Probinsya gamit ang ngalan sa direktoryo sa Caraga. Alang sa Butuan, isulat ang Butuan City.'],
  barangay: ['What is the barangay name?', 'Ano ang pangalan ng barangay?', 'Unsa ang ngalan sa barangay?'],
  description: ['Describe the symptoms and what you observed. Use 10 to 2,000 characters.', 'Ilarawan ang mga sintomas at napansin mo. Gumamit ng 10 hanggang 2,000 karakter.', 'Ihulagway ang mga simtoma ug imong nakita. Gamit og 10 hangtod 2,000 ka karakter.'],
  review: ['Save these details as a draft to review before submitting.', 'I-save ang mga detalye bilang draft para masuri bago isumite.', 'I-save ang mga detalye isip draft aron marepaso sa dili pa isumite.'],
};
const commands = new Set(['menu', 'help', 'reports', 'conversations']);
const response = (text, quick = [], button = null) => ({ text, quick, button });
const locationName = name => name.toLowerCase().trim().replace(/^city of /, '').replace(/ city$/, '');
const fieldLength = text => [...text].length;

function findCity(value) {
  const [cityName, provinceName, extra] = value.split(',').map(locationName);
  if (!cityName || extra !== undefined) return null;
  const choices = [...municipalities.values()].filter(city => locationName(city.name) === cityName
    && (city.provinceCode ? provinceName === locationName(provinces.get(city.provinceCode).name) : provinceName === undefined));
  return choices.length === 1 ? choices[0] : null;
}

function guided(job, state, command, t) {
  const start = command === 'report';
  if (!start && !state.draft) return null;
  const draft = start ? { id: job.id, step: 'crop', fields: {} } : structuredClone(state.draft);
  const choices = ['confirm', 'cancel'].map(key => [t(key), key]);
  const result = (text, next = draft, quick = []) => ({ change: { kind: 'draft', draft: next }, reply: response(text, quick) });
  if (command === 'cancel') return result('Messenger report entry has ended.', null);
  if (draft.step === 'saved') {
    if (command !== 'submit') return null;
    const input = validateReport({ ...draft.fields, submission_key: draft.id });
    return { change: { kind: 'submit_report', id: draft.id, input, hash: digest(JSON.stringify([input, null])) },
      reply: response('Report submitted.', [[t('menu'), 'menu']], ['Open report', '/farmer/reports']) };
  }
  if (start) return result(t('crop'), draft, [[t('cancel'), 'cancel']]);
  const value = job.payload.text?.trim() || '';
  const fields = draft.fields;
  if (draft.step === 'review') {
    if (command !== 'confirm') return result(t('review'), draft, choices);
    return { change: { kind: 'save_draft', id: draft.id, snapshot: { fields, files: [] }, draft: { ...draft, step: 'saved' } },
      reply: response('Draft saved. Submit this crop report with no attachments, or open the draft to review the details and add evidence.',
        [[t('submit'), 'submit']], ['Open report draft', '/farmer/report?draft=' + draft.id]) };
  }
  if (draft.step === 'crop' && fieldLength(value) >= 2 && fieldLength(value) <= 80) {
    fields.crop = value; draft.step = 'date';
  } else if (draft.step === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    fields.observed_on = value; draft.step = 'city';
  } else if (draft.step === 'city') {
    const city = findCity(value);
    if (city) {
      fields.municipality_code = city.code;
      fields.province_code = city.provinceCode ?? city.code;
      draft.step = 'barangay';
    }
  } else if (draft.step === 'barangay' && fieldLength(value) >= 1 && fieldLength(value) <= 120) {
    fields.barangay_name = value; draft.step = 'description';
  } else if (draft.step === 'description' && fieldLength(value) >= 10 && fieldLength(value) <= 2000) {
    fields.description = value;
    fields.suspected_type = 'Not sure';
    try {
      const validated = validateReport({ ...fields, submission_key: draft.id });
      if (!validated.barangay_code && !isUnmatchedBarangayName(validated.barangay_name)) {
        draft.step = 'barangay';
        return result(t('barangay'), draft, [[t('cancel'), 'cancel']]);
      }
      fields.barangay_name = validated.barangay_name;
      if (validated.barangay_code) fields.barangay_code = validated.barangay_code;
      draft.step = 'review';
      return result(fields.crop + ' · ' + fields.observed_on + ' · ' + fields.barangay_name + '\n' + t('review'), draft, choices);
    } catch (error) {
      if (!error.fields) throw error;
      draft.step = error.fields.observed_on ? 'date' : error.fields.crop ? 'crop'
        : error.fields.municipality_search || error.fields.province_search ? 'city'
          : error.fields.barangay_name ? 'barangay' : 'description';
      return result(Object.values(error.fields).join(' ') + '\n' + t(draft.step), draft, [[t('cancel'), 'cancel']]);
    }
  }
  return result(t(draft.step), draft, [[t('cancel'), 'cancel']]);
}

export function workflow(config, clients, rpc, photoTransport) {
  const conversationList = async actor => dataOf(await clients.service.rpc('cw_conversation_inbox', {
    p_actor: actor, p_incident: null, p_offset: 0,
  }));
  return async (job, state) => {
    const { actor, role, thread, language } = state;
    const m = job.payload;
    const t = key => phrases[key][{ fil: 1, ceb: 2 }[language] || 0];
    const noChange = reply => ({ change: { kind: 'none' }, reply });
    if (m.type === 'delivery' || m.type === 'read') return { change: { kind: m.type }, reply: null };
    if (!actor || m.type === 'referral') {
      return { change: { kind: 'link', digest: digest(linkToken(config.secret, job.id)),
        ...(m.ref ? { ref: m.ref } : {}),
        ...(m.type === 'message' && !m.quick && m.text && fieldLength(m.text) <= 2000 && !/^menu$/i.test(m.text.trim())
          ? { retain: 'yes' } : {}) },
        reply: response(t('welcome'), [], ['Connect CropWatch', '/messenger/connect#event=' + job.id]) };
    }
    const typed = m.text?.trim().toLowerCase();
    const command = m.quick || (commands.has(typed) ? typed : m.type === 'postback' ? 'menu' : '');
    if (command === 'menu') {
      const options = [[t(role), 'reports'], [t('conversations'), 'conversations'], [t('help'), 'help']];
      if (role === 'farmer') options.unshift([t('report'), 'report']);
      return noChange(response(t('home'), options));
    }
    if (command === 'help') return noChange(response('Find field guides, get help or review your account in CropWatch.',
      [[t('menu'), 'menu']], ['Knowledge Center', '/knowledge']));
    if (command === 'reports') {
      const reports = await rpc('reports', { p_actor: actor });
      const href = { farmer: '/farmer/reports', administrator: '/administrator/reports', technician: '/technician/reports' }[role];
      const summary = reports.map(report => report.reference_number + ' · ' + report.status).join('\n');
      return noChange(response(summary || 'There are no reports available to show.', [[t('menu'), 'menu']], ['Open reports', href]));
    }
    if (command === 'conversations') {
      const items = await conversationList(actor);
      return noChange(response(items.length ? 'Choose a conversation to continue here.' : 'There are no conversations to continue yet.',
        items.slice(0, 5).map((item, index) => [item.reference_number || 'Conversation ' + (index + 1), 'thread:' + item.id]),
        ['Open Conversations', '/conversations']));
    }
    const selected = command.startsWith('thread:') && command.slice(7);
    if (isUuid(selected)) {
      const item = (await conversationList(actor)).find(row => row.id === selected);
      if (!item) return noChange(response('This conversation is unavailable.', [[t('conversations'), 'conversations']]));
      return { change: { kind: 'thread', thread: item.id }, reply: response(role === 'farmer'
        ? 'Conversation selected. Send a message or one photo.' : 'Conversation selected. To send a farmer-facing message, begin with Reply:, Question: or Update:.',
        [], ['Open conversation', '/conversations?id=' + item.id]) };
    }
    if (command === 'submit' && (role !== 'farmer' || state.draft?.step !== 'saved')) {
      return noChange(response('There is no active Messenger draft to submit. Open CropWatch to review your reports.',
        [], ['Open CropWatch', '/dashboard']));
    }
    if (!normalizePhone(state.phone)) return noChange(response('Add your contact number in CropWatch before sending messages.',
      [], ['Open Profile', '/profile?required=phone']));
    if (role === 'farmer') {
      const report = guided(job, state, command, t);
      if (report) return report;
    }
    const text = m.text?.trim() || '';
    const composition = /^(reply|question|update):\s+([\s\S]+)$/i.exec(text);
    if (role !== 'farmer' && (!thread || !composition)) {
      return noChange(response('Choose a conversation, then start your message with Reply:, Question: or Update:.',
        [[t('conversations'), 'conversations']], ['Open Conversations', '/conversations']));
    }
    const body = role === 'farmer' ? text : composition[2];
    if (fieldLength(body) > 2000 || (!body && !m.photo && !m.hasAttachment)) {
      return noChange(response('Send up to 2,000 characters or attach one photo.'));
    }
    let photo = null;
    if (m.hasAttachment) {
      if (role !== 'farmer' || !m.photo) return noChange(response('Open CropWatch to send a video or other evidence.', [],
        ['Open CropWatch', thread ? '/conversations?id=' + thread : '/farmer/report']));
      let media;
      try {
        const image = await downloadPhoto(m.photo, photoTransport);
        media = await validateMedia({ mimetype: image.type, buffer: image.data });
      } catch {
        return noChange(response('The photo could not be processed. Try one clear JPEG, PNG or WebP image up to 5 MB.', [],
          ['Open Conversations', '/conversations']));
      }
      photo = (await stageValidatedMedia(clients, actor, job.id, null, 'Messenger photo.webp', media)).id;
    }
    const messageKind = role === 'farmer' || composition[1].toLowerCase() === 'reply' ? 'message' : composition[1].toLowerCase();
    return { change: { kind: 'message', body, photo, message_kind: messageKind },
      reply: response('Saved in CropWatch.', [[t('menu'), 'menu']], ['Open conversation', '/conversations?id=' + (thread || job.id)]) };
  };
}
