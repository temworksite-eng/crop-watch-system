import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareAnalysisImage } from '../../src/analysis-image.js';

const [root, output] = process.argv.slice(2);
if (!root || !output) throw new Error('Usage: node pilots/ai/extract-rice.mjs DATASET_DIRECTORY FEATURES_JSON');
const labels = ['Bacterial leaf blight', 'Brown spot', 'Leaf smut'];
const samples = [];
const seen = new Set();
for (const label of labels) {
  const files = (await readdir(join(root, label))).filter(file => /\.jpe?g$/i.test(file)).sort();
  if (files.length !== 40) throw new Error('Expected the original 40 UCI images per class.');
  for (const [index, file] of files.entries()) {
    const bytes = await readFile(join(root, label, file));
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (seen.has(sha256)) throw new Error('Duplicate image bytes. Resolve the dataset before evaluating.');
    seen.add(sha256);
    const { features, defects } = await prepareAnalysisImage(bytes);
    samples.push({ file: label + '/' + file, sha256, label, features, defects,
      split: index < 24 ? 'train' : index < 32 ? 'validation' : 'test' });
  }
}
await writeFile(output, JSON.stringify({ labels, samples }));
