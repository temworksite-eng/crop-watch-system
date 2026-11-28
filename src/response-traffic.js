const interval = 5 * 60 * 1000;

function responseGroup(path) {
  if (path === '/assets/mindanao-field.mp4') return 'homepage video';
  if (/^\/assets\/mindanao-field(?:-small|-1440)?\.webp$/.test(path)) return 'field posters';
  if (path.startsWith('/assets/geography/')) return 'map data';
  if (path.startsWith('/assets/')) return 'other public assets';
  if (/^\/api\/(?:mobile\/)?(?:incidents\/[^/]+\/(?:media|photos)\/|media\/stage\/[^/]+\/)/.test(path)) return 'private report attachments';
  if (/^\/api\/(?:mobile\/)?profiles\/[^/]+\/avatar\/?$/.test(path)) return 'private profile pictures';
  if (path.startsWith('/api/')) return 'other API responses';
  return 'pages and other responses';
}

function byteLength(chunk, encoding) {
  if (typeof chunk === 'string') return Buffer.byteLength(chunk, typeof encoding === 'string' ? encoding : undefined);
  return chunk instanceof Uint8Array ? chunk.byteLength : 0;
}

export function trackResponseTraffic() {
  const totals = new Map();
  let windowStart = new Date();
  setInterval(() => {
    const end = new Date();
    if (totals.size) {
      console.info('CropWatch response bytes', JSON.stringify({ from: windowStart, to: end,
        groups: Object.fromEntries(totals) }));
      totals.clear();
    }
    windowStart = end;
  }, interval).unref();

  return (req, res, next) => {
    const group = responseGroup(req.path);
    let bytes = 0;
    // Installed before compression so the counts reflect the encoded response body.
    for (const method of ['write', 'end']) {
      const original = res[method];
      res[method] = function (chunk, encoding) {
        bytes += byteLength(chunk, encoding);
        return original.apply(this, arguments);
      };
    }
    res.once('close', () => {
      if (req.method === 'HEAD' || !bytes || [204, 205, 304].includes(res.statusCode)) return;
      const total = totals.get(group) || { bytes: 0, responses: 0 };
      total.bytes += bytes;
      total.responses++;
      totals.set(group, total);
    });
    next();
  };
}
