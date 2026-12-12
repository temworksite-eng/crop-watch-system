import { randomUUID, createHash } from 'node:crypto';
import { barangays, municipalities, provinces } from '../geography.js';
import { normalizePlace } from '../../public/assets/location-data.js';
import { isCalendarDate, isUuid, validateReport } from '../validation.js';
import { HttpError } from '../errors.js';

const places = new Map();
for (const row of barangays.values()) {
  const name = normalizePlace(row.name);
  if (!places.has(name)) places.set(name, []);
  places.get(name).push(row);
}
const crops = /\b(rice|palay|humay|corn|maize|mais|tomato(?:es)?|kamatis|banana|saging|coconut|lubi|niyog|cacao|sweet potato|kamote|eggplant|talong|pepper|okra|cassava|coffee|mango|squash|ampalaya)\b/i;
const symptoms = /brown|yellow|wilting|holes|damag|spots?|insects?|leaves|leaf|peste|dahon|nanilaw|dalag|laya|uod|sira|guba|gik[aá]on/i;
const manilaDay = offset => new Date(Date.now() - offset * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Manila' });

function observed(text) {
  const date = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  if (date) return isCalendarDate(date) && date >= '1900-01-01' && date <= manilaDay(0) ? date : null;
  if (/\b(today|ngayon|karon)\b/i.test(text)) return manilaDay(0);
  if (/\b(yesterday|kahapon|gahapon)\b/i.test(text)) return manilaDay(1);
  const ago = text.match(/\b(\d{1,3}) days? ago\b/i);
  return ago ? manilaDay(Number(ago[1])) : null;
}

function place(text) {
  const [local, city, province] = text.split(',').map(normalizePlace);
  const simple = s => s?.replace(/^city of | city$/g, '');
  const matches = (places.get(local) ?? []).filter(row => {
    const town = municipalities.get(row.municipalityCode);
    return (!city || simple(normalizePlace(town.name)) === simple(city)) &&
      (!province || normalizePlace(provinces.get(town.provinceCode)?.name) === province);
  });
  if (matches.length !== 1) return;
  const row = matches[0];
  const town = municipalities.get(row.municipalityCode);
  return { barangay_name: row.name, barangay_code: row.code, municipality_code: town.code,
    province_code: town.provinceCode ?? town.code };
}

export function startDraft(text = '', incident) {
  const draft = { submission_key: randomUUID(), media: [], suspected_type: 'Not sure' };
  if (incident) return { ...draft, incident: incident.id, reference: incident.reference_number };
  const crop = text.match(crops)?.[0];
  if (crop) draft.crop = crop;
  if (text.length >= 10 && symptoms.test(text)) draft.description = text;
  draft.observed_on = observed(text);
  const location = text.match(/(?:\bin |barangay |brgy\.? | sa )([\p{L} -]+?)(?:[,.?!]|$)/iu);
  if (location) Object.assign(draft, place(location[1]));
  return draft;
}

const prompts = {
  crop: 'Which crop is affected?',
  description: 'What changed? Describe the symptoms and the affected part of the plant in at least 10 characters.',
  observed_on: 'When did you first see this? Use today, yesterday or YYYY-MM-DD.',
  location: 'Which barangay and city or municipality? For example, Ampayon, Butuan.',
};

export function advanceDraft(input, text = '') {
  const draft = { ...input };
  const value = text.trim();
  const edit = value.match(/^(?:change |edit )?(crop|description|symptoms|date|location|barangay)\s*[:=]\s*(.+)$/i);
  const aliases = { symptoms: 'description', date: 'observed_on', barangay: 'location' };
  let field = edit ? (aliases[edit[1].toLowerCase()] || edit[1].toLowerCase()) : draft.field;
  const answer = edit?.[2]?.trim() || value;
  if (draft.incident) field = 'description';
  if (answer && field && Object.hasOwn(prompts,field)) {
    let valid = false;
    if (field === 'location') {
      const location = place(answer);
      valid = Boolean(location);
      if (valid) Object.assign(draft, location);
    } else if (field === 'observed_on') {
      const date = observed(answer);
      valid = Boolean(date);
      if (valid) draft.observed_on = date;
    } else {
      valid = field === 'crop' ? answer.length >= 2 && answer.length <= 80 : answer.length >= 10 && answer.length <= 2000;
      if (valid) draft[field] = answer;
    }
    if (!valid) return { draft: { ...draft, ready: false, field }, message: 'Please check that detail. ' + prompts[field] };
    if (!draft.incident && field === 'description' && !draft.observed_on) draft.observed_on = observed(answer);
  }
  const fields = draft.incident ? ['description'] : ['crop','description','observed_on','location'];
  draft.field = fields.find(key => key === 'location' ? !draft.barangay_code : !draft[key]);
  draft.ready = !draft.field;
  if (draft.field) return { draft, message: prompts[draft.field] };
  const title = draft.incident ? 'More information for ' + draft.reference :
    [draft.crop, draft.barangay_name, municipalities.get(draft.municipality_code)?.name, draft.observed_on].join(' · ');
  return { draft, message: [title, draft.description, draft.media.length + ' attachment(s).',
    'Review before sending. Attach evidence, type “description: …” to correct a detail' +
    (draft.incident ? '' : ' or use crop, date or location followed by a colon') + ', then confirm or cancel.'].join('\n') };
}

export function checkDraft(draft) {
  if (!draft || !isUuid(draft.submission_key) || !Array.isArray(draft.media) || draft.media.length > 6 ||
      !draft.media.every(isUuid) || new Set(draft.media).size !== draft.media.length) {
    throw new HttpError(422, 'Start a new report or check the attached files.');
  }
  if (draft.incident) {
    if (!isUuid(draft.incident) || typeof draft.description !== 'string' || draft.description.trim().length < 10 ||
        draft.description.length > 2000) throw new HttpError(422,'Check the requested information.');
    return { submission_key: draft.submission_key, incident: draft.incident, description: draft.description };
  }
  if (!draft.barangay_code) throw new HttpError(422, prompts.location);
  return validateReport(draft);
}

export function reportHash(report, media) {
  return createHash('sha256').update(JSON.stringify([report, { photos: [], media }])).digest('hex');
}
