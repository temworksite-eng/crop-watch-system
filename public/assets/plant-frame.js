// Inspect a small RGBA frame locally. The box describes color, not a species or condition.
export function inspectPlantFrame(pixels, width, height) {
  if (width < 8 || height < 8 || pixels.length !== width * height * 4) throw new RangeError('Invalid camera frame.');
  const total = width * height, lightness = new Float32Array(total), mask = new Uint8Array(total);
  let bright = 0, sum = 0;
  for (let i = 0; i < total; i++) {
    const r = pixels[i * 4], g = pixels[i * 4 + 1], b = pixels[i * 4 + 2];
    const light = r * 0.2126 + g * 0.7152 + b * 0.0722;
    lightness[i] = light; sum += light;
    if (light >= 248) bright++;
    if (g >= 42 && g - r >= 8 && g - b >= 17) mask[i] = 1;
  }
  let most = 0, bounds = null;
  const stack = new Int32Array(total);
  for (let i = 0; i < total; i++) {
    if (!mask[i]) continue;
    let length = 1, count = 0, left = width, right = 0, top = height, bottom = 0;
    stack[0] = i; mask[i] = 0;
    while (length) {
      const point = stack[--length], x = point % width, y = Math.floor(point / width);
      count++;
      left = Math.min(x, left); right = Math.max(x, right); top = Math.min(y, top); bottom = Math.max(y, bottom);
      const neighbors = [x > 0 ? point - 1 : -1, x < width - 1 ? point + 1 : -1,
        y > 0 ? point - width : -1, y < height - 1 ? point + width : -1];
      for (const neighbor of neighbors) if (neighbor >= 0 && mask[neighbor]) {
        stack[length++] = neighbor; mask[neighbor] = 0;
      }
    }
    if (count > most) { most = count; bounds = { left, right, top, bottom }; }
  }
  let energy = 0, samples = 0;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      energy += (lightness[i - 1] + lightness[i + 1] + lightness[i - width] + lightness[i + width] - 4 * lightness[i]) ** 2;
      samples++;
    }
  }
  const quality = [];
  if (sum / total < 55) quality.push('dark');
  if (bright / total > 0.40) quality.push('glare');
  if (!quality.length && energy / samples < 16) quality.push('blur');
  const box = bounds && most / total > 0.027 ? {
    x: bounds.left / width, y: bounds.top / height,
    width: (bounds.right - bounds.left + 1) / width, height: (bounds.bottom - bounds.top + 1) / height,
  } : null;
  const alignment = !box ? 'center' : most / total < 0.075 ? 'closer' :
    box.x < 0.04 || box.y < 0.04 || box.x + box.width > 0.96 || box.y + box.height > 0.96 ? 'edge' : 'ready';
  return { quality, alignment, box };
}

export const qualityLabels = {
  dark: 'Use more indirect light.',
  glare: 'Tilt the camera to reduce glare.',
  blur: 'Hold the camera steady and check focus.',
  framing: 'Fill the frame with the leaf.',
  background: 'Use a plain light background for research analysis.',
  small: 'Choose a larger, clear photo.',
};
export const alignmentLabels = {
  center: 'Center the leaf in the outline.',
  closer: 'Move closer until the leaf fills the frame.',
  edge: 'Move back slightly to keep the leaf inside the frame.',
  ready: 'Check that the symptoms are in focus.',
};
