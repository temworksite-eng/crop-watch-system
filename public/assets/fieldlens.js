// Shared by the web report and Expo. Only choose an optional question.
// Authored examples, never farmer records. Do not use these votes for diagnosis.
const questions = {
  spots: ['Where on the leaf do you see the marks?', 'Saang bahagi ng dahon ang mga batik?', 'Asa dapit sa dahon ang mga mantsa?'],
  holes: ['Are the holes in the middle or along the edges?', 'Nasa gitna ba o nasa gilid ang mga butas?', 'Naa ba sa tunga o sa daplin ang mga buslot?'],
  yellow: ['Which leaves turned yellow first, young or older ones?', 'Aling mga dahon ang unang nanilaw, bata o matanda?', 'Asang mga dahon ang unang nanilaw, ang bag-o o ang daan?'],
  wilt: ['When did the plants first start drooping?', 'Kailan unang nalanta ang mga halaman?', 'Kanus-a unang nalaya ang mga tanom?'],
  other: ['Which part of the plant looks different?', 'Aling bahagi ng halaman ang nagbago?', 'Unsang bahin sa tanom ang nausab?']
};
const training = {
  spots: ['small brown spots', 'spotted leaves', 'round brown dots', 'black marks on rice leaves', 'dark streaks', 'leaf spots', 'may mga batik', 'may batik sa dahon', 'maitim na tuldok', 'mga mantsa', 'may mga guhit', 'naay mantsa', 'adunay mga tuldok', 'itom nga mantsa', 'mga lama sa dahon', 'brown nga mga spots', 'may mga patse', 'murag may mga mantsa'],
  holes: ['round holes', 'holes on the leaves', 'ragged edges', 'chewed tips', 'torn leaf edges', 'missing pieces', 'butas ang dahon', 'mga butas', 'butas-butas', 'may punit', 'kinain ang gilid', 'punit na dahon', 'daghang buslot', 'naay mga buslot', 'nagkabuslot ang dahon', 'gikaon ang daplin', 'naay lungag', 'buslot-buslot'],
  yellow: ['leaves turning yellow', 'yellowing', 'pale leaves', 'fading color', 'turned yellow', 'yellow tips', 'naninilaw ang dahon', 'kulay dilaw', 'madilaw', 'mga dilaw na dahon', 'nanilaw ang palay', 'maputla', 'nagdilaw', 'dalag ang dahon', 'nanilaw ang humay', 'nagkadalag', 'nagkadalag ang dahon', 'luspad ang dahon'],
  wilt: ['plants wilting', 'drooping leaves', 'limp leaves', 'the plant is wilting', 'wilted', 'leaves droop', 'nalanta ang palay', 'malanta', 'nalalanta', 'nakalaylay ang dahon', 'lanta ang halaman', 'lumalaylay', 'nalaya ang humay', 'nangalaya ang mga tanom', 'naglaylay ang dahon', 'nangaluya', 'nagkalaya', 'laylay ang tanom']
};
const words = text => text.toLowerCase().normalize('NFC').match(/[a-zñ]+/gu) || [];
const stop = new Set(words('small round are is on in of the a my and at to some there has have rice leaf leaves plant plants field crop may na ng sa po itong ko palay tanim halaman mga ang dahon humay akong nga tanom ug kay si usa nakita naay adunay'));
const negation = new Set(words('no none not without hindi walang wala walay dili di'));
const prompts = Object.values(questions).flat();
export function questionForSign(sign, language = 'en') {
  const topic = Object.hasOwn(questions, sign) ? sign : 'other';
  return questions[topic][['en', 'fil', 'ceb'].indexOf(language)] || questions[topic][0];
}

// Binary TF-IDF over words and character n-grams tolerates some spelling variations.
function features(text) {
  const tokens = new Set();
  for (const word of words(text)) {
    if (word.length < 3 || stop.has(word)) continue;
    const padded = '^' + word + '$';
    for (const n of [3, 4]) {
      for (let i = 0; i + n <= padded.length; i++) tokens.add(padded.slice(i, i + n));
    }
    tokens.add('word:' + word);
  }
  return [...tokens];
}

const examples = Object.entries(training).flatMap(([label, phrases]) =>
  phrases.map(phrase => ({ label, tokens: features(phrase) })));
const frequencies = new Map();
for (const { tokens } of examples) {
  for (const token of tokens) frequencies.set(token, (frequencies.get(token) || 0) + 1);
}
function unitVector(tokens) {
  const weights = tokens.map(t => 1 + Math.log((1 + examples.length) / (1 + (frequencies.get(t) || 0))));
  const norm = Math.sqrt(weights.reduce((sum, weight) => sum + weight * weight, 0)) || 1;
  return new Map(tokens.map((token, i) => [token, weights[i] / norm]));
}
const model = examples.map(({ label, tokens }) => ({ label, vector: unitVector(tokens) }));

export function suggestQuestion(text, language = 'en') {
  if (text.trim().length < 10 || prompts.some(q => text.includes(q))) return null;
  const query = unitVector(features(text.slice(0, 2000)));
  const hits = model.map(({ label, vector }) => {
    let score = 0;
    for (const [token, weight] of vector) score += weight * (query.get(token) || 0);
    return { label, score };
  }).sort((a, b) => b.score - a.score);

  const votes = {};
  for (const { label, score } of hits.slice(0, 5)) votes[label] = (votes[label] || 0) + score * score;
  const best = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];
  const alternative = hits.find(hit => hit.label !== best);
  // Heuristic margins, not probabilities. Ask a neutral question on ambiguous input.
  const weak = hits[0].label !== best || hits[0].score < 0.29 || alternative.score > 0.68 * hits[0].score ||
    words(text).some(word => negation.has(word));
  const topic = weak ? 'other' : best;
  return questionForSign(topic, language);
}

export function withAnswer(description, question, answer) {
  if (!answer.trim() || !question || description.includes(question)) return null;
  const next = description + '\n' + question + ' ' + answer.trim();
  return next.length <= 2000 ? next : null;
}

// Phase 1 stores editable text. Only highlight an exact prompt line that is still in the report.
export function reportedAnswer(description = '') {
  for (const line of description.split(/\r?\n/).slice(1)) {
    const question = prompts.find(value => line.startsWith(value + ' '));
    if (question && line.slice(question.length).trim()) {
      return { question, answer: line.slice(question.length).trim() };
    }
  }
  return null;
}

// Analyze the final local preview at a consistent resolution, before any overlays.
// Warnings are optional. Edge contrast can be low on perfectly focused, smooth surfaces.
export const photoEdge = 256;
export const photoTips = Object.freeze({
  dark: 'Very dark photo. Try more light.',
  glare: 'Very bright photo. Try reducing glare.',
  detail: 'Little detail visible. Check focus or move closer.',
  focus: 'Check that the affected area is in focus.',
});
export function photoHint({ width, height, data }) {
  if (width < 3 || height < 3 || data.length !== width * height * 4) return '';
  const luma = i => (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) / 256;
  let total = 0, detail = 0, count = 0;
  for (let y = 2; y < height; y += 2) {
    for (let x = 2; x < width; x += 2) {
      const i = (y * width + x) * 4;
      const v = luma(i);
      total += v;
      detail += Math.abs(v - luma(i - 8)) + Math.abs(v - luma(i - 8 * width));
      count++;
    }
  }
  if (total / count < 45) return photoTips.dark;
  if (total / count > 220) return photoTips.glare;
  if (detail / count < 6) return photoTips.detail;
  return photoTips.focus;
}

// Resolve a bundled Knowledge Center article, never a diagnosis. A saved review
// takes precedence over the optional question. Unknown crops get general guidance.
export function guideSlug(crop = '', question = '', sign = '') {
  const name = crop.trim().toLowerCase().normalize('NFC');
  if (/^(rice|palay|humay|bigas)$/.test(name)) {
    const leaf = sign ? ['spots','yellow'].includes(sign)
      : questions.spots.includes(question) || questions.yellow.includes(question);
    return leaf ? 'rice-leaf-symptoms' : 'rice-field-scouting';
  }
  if (/^(corn|maize|mais|maize corn)$/.test(name)) return 'corn-fall-armyworm';
  if (/^(banana|saging)$/.test(name)) return 'banana-plant-symptoms';
  if (/^(coconut|niyog|lubi)$/.test(name)) return 'coconut-palm-observations';
  if (/^(cacao|cocoa|kakaw)$/.test(name)) return 'cacao-pod-changes';
  if (/^(vegetables?|gulay|utan|eggplant|talong|tomato|kamatis|okra|ampalaya|pechay)$/.test(name)) return 'vegetable-crop-symptoms';
  if (/^(sweet[ -]?potato|kamote|camote)$/.test(name)) return 'sweetpotato-feeding-signs';
  return 'prepare-a-field-report';
}
