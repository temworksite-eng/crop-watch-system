import { readFile, writeFile } from 'node:fs/promises';
import { resources } from '../public/assets/resource-catalog.js';

const legal = {};
for (const name of ['privacy', 'terms']) {
  const html = await readFile(new URL('../public/' + name + '.html', import.meta.url), 'utf8');
  const article = html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/)?.[1];
  if (!article) throw new Error('Cannot find the published ' + name + ' article.');
  legal[name] = [...article.matchAll(/<(h1|h2|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(([, type, body]) => ({
    type, text: body.replace(/<[^>]*>/g, '').trim(),
  }));
}
await writeFile(new URL('../mobile/assets/content.json', import.meta.url), JSON.stringify({ resources, legal }, null, 2) + '\n');
