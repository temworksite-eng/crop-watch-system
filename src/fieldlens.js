import { signs } from '../public/assets/fieldlens-review.js';
import { HttpError, mutationData } from './errors.js';
import { municipalities } from './geography.js';
import { isUuid } from './validation.js';

export function reviewInput(body) {
  const { sign, views } = body || {};
  if (typeof sign !== 'string' || !Object.hasOwn(signs, sign)
      || !Array.isArray(views) || ![1, 2].includes(views.length) || new Set(views).size !== views.length
      || !views.every(ref => typeof ref === 'string' && /^(photos|media)\/[a-f0-9-]{36}$/.test(ref) && isUuid(ref.split('/')[1]))) {
    throw new HttpError(422, 'Choose a visible sign and one or two different photos.');
  }
  return { p_sign: sign, p_views: views };
}

// Send references to existing, access-checked media routes. No storage keys or raw thumbnails.
export function farmerViews(incident, photos, attachments, actions) {
  const images = attachments.filter(file => file.uploaded_by === incident.farmer_id && file.content_type.startsWith('image/'));
  const view = (file, reply = false) => ({ ref: 'media/' + file.id, created_at: file.created_at, reply });
  return [
    ...photos.map(photo => ({ ref: 'photos/' + photo.id, created_at: photo.created_at, reply: false })),
    ...images.filter(file => !file.action_id).map(file => view(file)),
    ...actions.filter(action => action.action_type === 'clarify' && action.actor_id === incident.farmer_id && action.visibility === 'farmer')
      .flatMap(action => images.filter(file => file.action_id === action.id).map(file => ({ ...view(file, true), actionId: action.id }))),
  ];
}

export function reviewResult(row) {
  const ref = (photo, media) => photo ? 'photos/' + photo : media ? 'media/' + media : null;
  return row ? {
    sign: row.sign, created_at: row.created_at, reviewer_id: row.reviewer_id,
    views: [ref(row.photo_id, row.media_id), ref(row.second_photo_id, row.second_media_id)].filter(Boolean),
  } : null;
}

export async function readReview(db, id) {
  const result = await db.from('fieldlens_reviews')
    .select('sign,created_at,reviewer_id,photo_id,media_id,second_photo_id,second_media_id')
    .eq('incident_id', id).maybeSingle();
  return reviewResult(mutationData(result));
}

export async function reviewSummary(db) {
  const rows = mutationData(await db.rpc('cw_fieldlens_summary'));
  return rows.map(row => ({ ...row, area: municipalities.get(row.area)?.name || row.area }));
}
