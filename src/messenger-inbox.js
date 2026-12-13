import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { fetchAttachment } from './assistant/messenger.js';
import { MEDIA_BUCKET } from './media.js';
import { mutationData } from './errors.js';
import { uploadOrExisting } from './media-helpers.js';

// Keep Meta CDN links and recipient identifiers out of the browser and the object name.
async function saveImage(service, item, avatar = false) {
  const media = await fetchAttachment(item);
  if (media.contentType !== 'image/webp') return null;
  const bytes = avatar ? await sharp(media.bytes).resize(128, 128).webp().toBuffer() : media.bytes;
  const hash = createHash('sha256').update(bytes).digest('hex');
  const path = 'messenger/' + (avatar ? 'avatars/' : 'photos/') + hash + '.webp';
  if (!await uploadOrExisting(service.storage.from(MEDIA_BUCKET), path, bytes, 'image/webp')) {
    throw new Error('Messenger photo storage is unavailable.');
  }
  return path;
}

async function profile(service, meta, psid) {
  // User Profile access is optional. A missing permission must never block a message.
  const url = meta.relay ? meta.relay.url + '/internal/messenger/profile'
    : 'https://graph.facebook.com/' + meta.version + '/' + psid + '?fields=first_name,last_name,profile_pic';
  const response = await fetch(url, {
    ...(meta.relay && { method: 'POST', body: JSON.stringify({ id: psid }) }),
    headers: { Authorization: 'Bearer ' + (meta.relay?.token ?? meta.pageToken), 'Content-Type': 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  if (!response.ok) return {};
  const data = await response.json();
  const name = [data.first_name, data.last_name].filter(value => typeof value === 'string').join(' ').replaceAll('\0','').trim();
  const avatar = data.profile_pic && await saveImage(service, { type: 'image', payload: { url: data.profile_pic } }, true).catch(() => null);
  return { name, avatar };
}

export async function readPageMessage(service, message) {
  let text = typeof message.text === 'string' ? message.text.trim() : '';
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  const image = attachments.find(item => item?.type === 'image');
  let photo = null;
  if (image) {
    try { photo = await saveImage(service, image); }
    catch (error) {
      if (![413, 422].includes(error.status)) throw error;
    }
  }
  if (attachments.length > Number(Boolean(photo))) {
    const note = '[Open Messenger to view the remaining attachment]';
    if (text.length + note.length < 2000) text = [text, note].filter(Boolean).join('\n');
  }
  return { text, photo };
}

export async function inboxMessage(service, meta, psid, eventId, time, message, knownContact) {
  const keys = { p_page: meta.pageId, p_psid: psid, p_event: eventId };
  const contact = knownContact ?? mutationData(await service.rpc('cw_messenger_context', keys));
  if (!contact) return false; // An acknowledged retry must not download media again.
  const identity = contact.actor || contact.knownContact ? {} : await profile(service, meta, psid).catch(() => ({}));
  const { text, photo } = await readPageMessage(service, message);
  if ((!text && !photo) || text.includes('\0') || Array.from(text).length > 2000) return false;
  return mutationData(await service.rpc('cw_messenger_inbox_receive', {
    ...keys, p_at: time, p_text: text, p_photo: photo, p_name: identity.name || null, p_avatar: identity.avatar || null,
  }));
}

export async function photoPayload(service, job) {
  const { data, error } = await service.storage.from(MEDIA_BUCKET).download(job.content.photo);
  if (error || !data || data.size > 5 * 1024 ** 2) throw new Error('Photo unavailable.');
  const bytes = await sharp(Buffer.from(await data.arrayBuffer())).jpeg({ quality: 88 }).toBuffer();
  const form = new FormData();
  form.set('recipient', JSON.stringify({ id: job.psid }));
  form.set('messaging_type', 'RESPONSE');
  form.set('message', JSON.stringify({ attachment: { type: 'image', payload: { is_reusable: false } } }));
  form.set('filedata', new Blob([bytes], { type: 'image/jpeg' }), 'photo.jpg');
  return form;
}
