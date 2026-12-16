// One isolated CPU worker. Never send model inputs, paths or vectors to an external provider.
import { parentPort } from 'node:worker_threads';
import { readFile } from 'node:fs/promises';
import * as ort from 'onnxruntime-web';
import sharp from 'sharp';
import { photoHint } from '../../public/assets/fieldlens.js';

ort.env.wasm.numThreads = 1;
const model = await readFile(new URL('./model/mobile-v3.onnx', import.meta.url));
const session = await ort.InferenceSession.create(model, { executionProviders:['wasm'] });
const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
const plane = 224 * 224;

async function describe(bytes) {
  const data = await sharp(bytes, {limitInputPixels:24_000_000, failOn:'warning'})
    .rotate().resize(256,256,{fit:'cover',kernel:'cubic'}).extract({left:16,top:16,width:224,height:224})
    .toColourspace('srgb').ensureAlpha().raw().toBuffer();
  const hint = photoHint({width:224,height:224,data});
  if (hint !== 'Check that the affected area is in focus.') return {hint};
  const pixels = new Float32Array(plane * 3);
  for (let c=0; c<3; c++) {
    for (let i=0; i<plane; i++) pixels[c*plane+i] = (data[4*i+c]/255 - mean[c]) / std[c];
  }
  const {features} = await session.run({pixel_values:new ort.Tensor('float32', pixels, [1,3,224,224])});
  const vector = features.data;
  const norm = Math.hypot(...vector);
  if (vector.length !== 576 || !Number.isFinite(norm) || norm === 0) throw new Error('Invalid embedding');
  return {vector:vector.map(x=>x/norm)};
}

parentPort.on('message', async ({key,bytes}) => {
  try { parentPort.postMessage({key, result:await describe(bytes)}); }
  catch { parentPort.postMessage({key, result:null}); }
});
