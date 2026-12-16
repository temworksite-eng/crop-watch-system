// Callers only use fixed public bulletin and regional imagery URLs. No user headers.
export async function download(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000), redirect: 'error' });
  if (!response.ok) throw new Error('Source unavailable');
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > 1_000_000) throw new Error('Source response too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function monthAt(date, offset = 0) {
  const local = new Date(+date + 8 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + offset, 1)).toISOString().slice(0, 7);
}
