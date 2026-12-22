import { AR, CV } from './vendor/fieldlens-aruco.js';

// Marker coordinates in units of the black square. No distance or severity estimates.
export function guideLines(markers, width, height) {
  return markerFrame(markers, width, height).lines ?? null;
}

export function markerFrame(markers, width, height) {
  const tags = markers.filter(tag => tag.id === 23);
  if (!tags.length) return { state: 'searching' };
  if (tags.length > 1) return { state: 'multiple' };
  const { corners } = tags[0];
  if (corners?.length !== 4 || !corners.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)
      && p.x >= 0 && p.y >= 0 && p.x < width && p.y < height)) return { state: 'cropped' };
  const edges = corners.map((p, i) => {
    const q = corners[(i + 1) % 4];
    return { x: q.x - p.x, y: q.y - p.y };
  });
  // Reject collapsed or folded quadrilaterals before projecting beyond the marker.
  if (edges.some(({x,y}, i) => {
    const next = edges[(i + 1) % 4];
    return x * next.y - y * next.x <= 0;
  })) return { state: 'tilted' };
  const lengths = edges.map(({x,y}) => Math.hypot(x,y));
  if (Math.min(...lengths) < Math.max(...lengths) * 0.55) return { state: 'tilted' };
  if (Math.min(...lengths) < 36) return { state: 'small' };
  const a = CV.square2quad(corners);
  function project(x, y) {
    const z = a[6] * x + a[7] * y + 1;
    if (z < 0.15) return [NaN, NaN];
    return [(a[0] * x + a[1] * y + a[2]) / z, (a[3] * x + a[4] * y + a[5]) / z];
  }
  const point = (x, y) => project(1.37 + x * 2.54, -0.29 + y * 1.58);
  const box = [point(0, 0), point(1, 0), point(1, 1), point(0, 1)];
  if (box.flat().some(n => !Number.isFinite(n))) return { state: 'tilted' };
  if (!box.every(([x, y]) => x >= 0 && y >= 0 && x < width && y < height)) return { state: 'cropped' };
  const grid = [1/3, 2/3].flatMap(n => [[point(n, 0), point(n, 1)], [point(0, n), point(1, n)]]);
  return { state: 'aligned', lines: { box, grid } };
}

// Sample a small frame at most 6 times per second. The separate overlay never
// enters the photo, and losing the marker clears it on the next sample.
export function trackMarker(video, overlay, status) {
  const detector = new AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 3 });
  const sample = document.createElement('canvas');
  const pixels = sample.getContext('2d', { willReadFrequently: true });
  const pen = overlay.getContext('2d');
  let timer, prior, lastState;
  function announce(state) {
    if (state !== lastState) status(state);
    lastState = state;
  }
  function stop() {
    clearTimeout(timer);
    pen.clearRect(0, 0, overlay.width, overlay.height);
  }
  function tick() {
    try {
      pen.clearRect(0, 0, overlay.width, overlay.height);
      if (!video.paused && video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.round(video.videoWidth * k), h = Math.round(video.videoHeight * k);
        if (sample.width !== w || sample.height !== h || overlay.width !== w || overlay.height !== h) {
          sample.width = overlay.width = w;
          sample.height = overlay.height = h;
        }
        pixels.drawImage(video, 0, 0, w, h);
        const markers = detector.detect(pixels.getImageData(0, 0, w, h));
        const { lines, state } = markerFrame(markers, w, h);
        // Show the actual geometry immediately. Only confirm after two steady frames.
        const steady = lines && prior && lines.box.every(([x,y], i) =>
          Math.hypot(x - prior[i][0], y - prior[i][1]) <= 0.015 * Math.max(w, h));
        prior = lines?.box;
        if (lines) {
          pen.beginPath();
          for (const [x, y] of lines.box) pen.lineTo(x, y);
          pen.closePath();
          pen.strokeStyle = '#193629';
          pen.lineWidth = 5;
          pen.stroke();
          pen.strokeStyle = steady ? '#e1ffa5' : '#ffd67c';
          pen.lineWidth = 3;
          pen.stroke();
          pen.beginPath();
          for (const [[x, y], [u, v]] of lines.grid) {
            pen.moveTo(x, y); pen.lineTo(u, v);
          }
          pen.strokeStyle = '#ffffffcc';
          pen.lineWidth = 1.5;
          pen.stroke();
        }
        announce(lines && !steady ? 'steady' : state);
      } else {
        prior = undefined;
        announce('searching');
      }
      timer = setTimeout(tick, 170);
    } catch {
      stop();
      status('unavailable');
    }
  }
  tick();
  return stop;
}
