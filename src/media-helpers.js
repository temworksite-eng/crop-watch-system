const mediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'];
export const isMediaType = type => mediaTypes.includes(type);

export function attachmentName(value) {
  return (typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) : '') || 'Attachment';
}

// A lost response may have committed the same object. Never overwrite it.
export async function uploadOrExisting(bucket, path, bytes, contentType) {
  const { error } = await bucket.upload(path, bytes, { contentType, upsert: false });
  if (!error) return true;
  const { data, error: lookupError } = await bucket.info(path);
  return !lookupError && Boolean(data);
}
