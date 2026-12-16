import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { municipalities } from '../geography.js';

// NASA GIBS MODIS Terra monthly NDVI. Legend bin midpoints in ten-thousandths.
// https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_L3_NDVI.xml
const legend = new Map(Object.entries(JSON.parse(readFileSync(new URL('./data/ndvi-legend.json', import.meta.url))))
  .map(([hex, value]) => [parseInt(hex.slice(1), 16), value]));
const width = 256, height = 384;
export const imageUrl = month => 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.1.1'
  + '&LAYERS=MODIS_Terra_L3_NDVI_Monthly&STYLES=&SRS=EPSG:4326&BBOX=124.75,7.75,126.75,10.75'
  + '&WIDTH=256&HEIGHT=384&FORMAT=image/png&TRANSPARENT=TRUE&TIME=' + month + '-01';

// Even-odd scan lines through pixel centres include interior holes and offshore islands.
function mask(geometry) {
  const pixels = new Set();
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const polygon of polygons) {
    const lines = new Map();
    for (const ring of polygon) {
      const points = ring.map(([lon, lat]) => [(lon - 124.75) * 128, (10.75 - lat) * 128]);
      for (let i = 1; i < points.length; i++) {
        const [ax, ay] = points[i - 1], [bx, by] = points[i];
        const start = Math.ceil(Math.min(ay, by) - 0.5);
        for (let y = start; y + 0.5 < Math.max(ay, by); y++) {
          if (!lines.has(y)) lines.set(y, []);
          lines.get(y).push(ax + (bx - ax) * (y + 0.5 - ay) / (by - ay));
        }
      }
    }
    for (const [y, xs] of lines) {
      xs.sort((a, b) => a - b);
      for (let i = 0; i < xs.length; i += 2) {
        for (let x = Math.ceil(xs[i] - 0.5); x + 0.5 < xs[i + 1]; x++) {
          if (x < 0 || y < 0 || x >= width || y >= height) throw new Error('Boundary outside Caraga grid');
          pixels.add(y * width + x);
        }
      }
    }
  }
  return [...pixels];
}

let masks;
function areaMasks() {
  if (!masks) {
    const { features } = JSON.parse(readFileSync(new URL('../../public/assets/geography/caraga-boundaries.geojson', import.meta.url)));
    masks = new Map(features.filter(f => municipalities.has(f.properties.code)).map(f => [f.properties.code, mask(f.geometry)]));
  }
  return masks;
}

export async function decodeImage(buffer) {
  if (buffer?.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw new Error('Expected GIBS PNG');
  const { data, info } = await sharp(buffer, { limitInputPixels: width * height }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== width || info.height !== height || info.channels !== 4) throw new Error('Unexpected GIBS grid');
  const grid = new Uint16Array(width * height);
  for (let i = 0; i < grid.length; i++) {
    if (data[i * 4 + 3] === 255) grid[i] = legend.get(data.readUIntBE(i * 4, 3)) || 0;
  }
  return grid;
}

export function measure(grid, code) {
  const pixels = areaMasks().get(code);
  let sum = 0, valid = 0;
  for (const i of pixels) {
    if (!grid[i]) continue;
    valid++;
    sum += grid[i];
  }
  const fraction = valid / pixels.length;
  return {
    coverage: Math.round(fraction * 100),
    mean: valid >= 8 && fraction >= 0.65 ? Math.round(sum / valid) / 10000 : null,
  };
}

// Identical crop and colour scale for both months. Transparent outside, grey for gaps.
export async function mapPng(grid, code) {
  const pixels = areaMasks().get(code);
  const xs = pixels.map(i => i % width), ys = pixels.map(i => Math.floor(i / width));
  const side = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 3;
  const left = Math.floor((Math.max(...xs) + Math.min(...xs) - side + 1) / 2);
  const top = Math.floor((Math.max(...ys) + Math.min(...ys) - side + 1) / 2);
  const buffer = Buffer.alloc(side * side * 4);
  for (const i of pixels) {
    const offset = ((Math.floor(i / width) - top) * side + (i % width) - left) * 4;
    const value = grid[i];
    const colour = !value ? 0xb5bec4 : value < 4000 ? 0xe3ae51 : value < 6000 ? 0xb6cd70 : value < 7500 ? 0x4c994e : 0x095944;
    buffer.writeUInt32BE(colour * 256 + 255, offset);
  }
  const png = await sharp(buffer, { raw: { width: side, height: side, channels: 4 } })
    .resize(192, 192, { kernel: 'nearest' }).png({ palette: true }).toBuffer();
  return 'data:image/png;base64,' + png.toString('base64');
}
