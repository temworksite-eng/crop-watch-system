// WebView needs a literal local script even offline. Bundle the same source that
// runs on the website, with no link to a server or to the farmer's session.
import { readFile, writeFile } from 'node:fs/promises';

const read = async path => (await readFile(new URL('../public/assets/' + path, import.meta.url), 'utf8'))
  .replaceAll('\r\n', '\n').trim();
const detector = await read('vendor/fieldlens-aruco.js');
const photo = await read('fieldlens-photo.js');
const guide = await read('fieldlens-ar.js');
const script = (detector + '\n' + photo + '\n' + guide).replace(/^import .*;$/gm, '').replace(/^export /gm, '');
const content = JSON.stringify({ marker: await read('fieldlens-marker.svg'), script }) + '\n';
const destination = new URL('../mobile/assets/fieldlens-camera.json', import.meta.url);
if (process.argv.includes('--check')) {
  if ((await readFile(destination, 'utf8')).replaceAll('\r\n', '\n') !== content) {
    throw Error('Refresh the Android camera with node scripts/build-fieldlens-camera.js');
  }
} else await writeFile(destination, content);
