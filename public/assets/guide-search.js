// Index only the authored catalog. The same ranking runs locally in the
// Knowledge Center, in the offline Android library and on Bantay's server.
const crops = {
  Rice: 'rice palay humay bigas',
  Corn: 'corn maize mais',
  Banana: 'banana bananas saging',
  Coconut: 'coconut coconuts niyog lubi',
  Cacao: 'cacao cocoa kakaw',
  Vegetables: 'vegetables vegetable gulay utan kamatis tomato tomatoes eggplant talong sitaw okra ampalaya pechay',
  'Root crops': 'sweetpotato sweetpotatoes kamote camote',
};
const families = new Map(Object.entries(crops).flatMap(([label, names]) =>
  names.split(' ').map(name => [name, label])));
const concepts = [
  'leaf leaves dahon', 'hole holes buslot lungag butas nagkabuslot punit',
  'spot spots batik mantsa lama tuldok marks lesions lesion patse',
  'yellow yellowing dilaw madilaw nanilaw naninilaw dalag nagdalag nagkadalag',
  'wilt wilted wilting droop drooping nalanta nalalanta lanta nalaya nangalaya laylay naglaylay',
  'rot rotting bulok nabulok nabubulok dunot nadunot', 'pod pods bunga',
  'pest pests peste pestehan', 'photo photos picture pictures litrato larawan hulagway',
  'report reporting ulat iulat taho magtaho', 'worm worms uod ulod caterpillar',
  'streak streaks guhit', 'damage damaged kadaot pinsala', 'disease diseases sakit',
  'root roots ugat', 'tunnel tunnels', 'curl curled curling kulot',
  'palm palms', 'insect insects insekto', 'field bukid uma taniman',
];
const canonical = new Map(concepts.flatMap(list => list.split(' ').map(term => [term, list.split(' ')[0]])));
const stop = new Set(('what are they there that these those have has how will why where when from which with and for the my its this your can you should about some see noticed help please plant plants crop crops '+
  'ang mga akong ako sa kay adunay naay usa og ug unsa unsay nganong ngano asa akoa tanom kini sila nga mao makita '+
  'may ano paano anong bakit saan aking ko po ng ito isang iyong gusto mayroong halaman mga tanim dapat').split(' '));
const terms = text => [...new Set((String(text ?? '').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'')
  .replace(/\bsweet[- ]+potato(es)?\b/g,'sweetpotato').match(/[\p{L}\p{N}]+/gu) || [])
  .filter(x => x.length > 1 && !stop.has(x)).map(x => canonical.get(x) || x))];
const specific = new Set('armyworm faw brontispa hopperburn planthopper deadheart whitehead whorl'.split(' '));
const topicHints = {
  'rice-field-scouting':'holes worm insect deadheart rice pest hopperburn',
  'rice-leaf-symptoms':'spot yellow leaf brown discoloration streak wilt',
  'corn-fall-armyworm':'holes worm frass feeding',
};
const unsupported = new Set('cassava gabi taro balanghoy kamotengkahoy mango mangga durian papaya abaca rubber coffee kape pineapple pinya sugarcane'.split(' '));

export const fromGuide = 'From the field guide';
// Existing saved answers are plain text. Separate the cited passage only for
// the structured guide format, leaving office and conversation text untouched.
export function guideAnswerParts(title, message) {
  if (!['AI guidance','CropWatch guide'].includes(title) || typeof message !== 'string') return null;
  const match = /^(?:From the field guide|Mula sa gabay sa bukid|Gikan sa giya sa uma) · [^\n]+\n([^\n]+)\n\n([\s\S]+)$/.exec(message);
  if (!match) return null;
  return { heading: message.split('\n',1)[0], passage: match[1], next: match[2] };
}

export const guideNote = 'Use these observations to ask a technician for an assessment.';

export function createGuideIndex(resources, translate) {
  const index = resources.map(guide => {
    const multilingual = values => new Set(terms(values.flatMap(value =>
      [value,translate(value,'fil'),translate(value,'ceb')]).join(' ')));
    const title = multilingual([guide.title,guide.description,guide.topic,guide.crop]);
    const tags = new Set(terms(guide.keywords + ' ' + (topicHints[guide.slug] || '')));
    const sections = guide.sections.map(section => multilingual(section));
    const all = new Set([...title,...tags,...sections.flatMap(section => [...section])]);
    return {guide,title,tags,sections,all};
  });
  // Inverse document frequency downweights words that occur in many guides.
  const weight = new Map();
  for (const {all} of index) for (const term of all) weight.set(term,(weight.get(term)||0)+1);
  for (const [term,n] of weight) weight.set(term,1+Math.log((index.length+1)/(n+1)));

  function search(text, {crop='',topic=''} = {}) {
    const query = terms(text);
    const named = new Set(query.map(word=>families.get(word)).filter(Boolean));
    const results = [];
    for (const {guide,title,tags,sections,all} of index) {
      if ((crop && guide.crop!==crop) || (topic && guide.topic!==topic)) continue;
      if (named.size && !named.has(guide.crop)) continue;
      let score = 0, matched = 0;
      const scores = sections.map(()=>0);
      for (const word of query) {
        if (families.get(word)===guide.crop) { score+=12; matched++; continue; }
        const term = all.has(word) ? word : word.length>=3 && [...all].find(value=>value.startsWith(word));
        if (!term) continue;
        const value = weight.get(term) * (term===word ? 1 : 0.45);
        score += value * (tags.has(term) ? 4 : title.has(term) ? 2 : 1);
        sections.forEach((section,i)=>{ if (section.has(term)) scores[i]+=value; });
        matched++;
      }
      if (String(text).trim() && !matched) continue;
      const section = scores.indexOf(Math.max(...scores));
      results.push({guide,section,score,matched});
    }
    return results.sort((a,b)=>b.matched-a.matched || b.score-a.score);
  }

  function passage(question, history=[]) {
    const query=terms(question);
    const named=new Set(query.map(word=>families.get(word)).filter(Boolean));
    if (named.size>1 || query.some(word=>unsupported.has(word)) ||
        /\bkamoteng[ -]kahoy\b/i.test(question)) return null;
    let crop=[...named][0];
    // Carry only a crop from a recent turn, never the contents of an answer.
    if (!crop && query.some(word=>canonical.has(word))) {
      for (const turn of history.slice(-2).reverse()) {
        const previous=terms(turn.question);
        const mentioned=new Set(previous.map(word=>families.get(word)).filter(Boolean));
        if (previous.some(word=>unsupported.has(word)) || mentioned.size>1) break;
        if (mentioned.size) { crop=[...mentioned][0]; break; }
      }
    }
    const results=search(question,{crop}).filter(hit=>hit.guide.crop!=='All crops');
    if (crop) return results[0] || null;
    // For an unnamed crop, require a specific catalog term unique to one crop.
    // Common symptoms alone cannot identify which crop the person is asking about.
    const precise=index.filter(row=>row.guide.crop!=='All crops' &&
      query.some(word=>specific.has(word) && row.tags.has(word)));
    if (new Set(precise.map(row=>row.guide.crop)).size!==1) return null;
    return results.find(row=>row.guide.crop===precise[0].guide.crop) || null;
  }
  return {search,passage};
}

// Source cards and chat share canonical terms. A crop alone can find a card,
// but cannot justify quoting a particular office note in a chat response.
export function sourceSearch(rows, text, {crop='',topic=''}={}) {
  const guides=rows.map(row=>({...row,slug:row.id,description:row.scope,
    keywords:row.publisher,sections:[[row.title,row.summary]]}));
  return createGuideIndex(guides,value=>value).search(text,{crop,topic}).map(hit=>hit.guide);
}

export function questionTopic(text,lang) {
  const query=terms(text);
  const named=new Set(query.map(x=>families.get(x)).filter(Boolean));
  const subjects='hole spot yellow wilt rot worm pest photo report damage disease root insect leaf'.split(' ');
  return {crop:named.size===1 ? [...named][0] : 'Other',lang,
    subject:subjects.find(word=>query.includes(word)) || 'other'};
}

export function sourcePassage(rows,text,lang,crop) {
  if (!crop) return null;
  const query=terms(text).filter(term=>!families.has(term));
  return sourceSearch(rows.filter(row=>row.language===lang),text,{crop}).find(row=>{
    const words=new Set(terms(row.title+' '+row.summary));
    return query.some(term=>(canonical.has(term) || specific.has(term)) && term!=='leaf' &&
      term!=='field' && words.has(term));
  });
}

// Keep bibliographic attribution even if the publisher cannot serve the file.
// Recheck these specific publications before each catalog release.
const unavailable = new Set([
  'https://www.pinoyrice.com/palaycheck/pest-management/',
  'https://www.philrice.gov.ph/wp-content/uploads/2023/02/Field-Guide_-Harmful-and-useful-organisms-in-Philippine-rice-fields-Insects-and-Non-insects.pdf',
  'https://www.knowledgebank.irri.org/images/docs/diagnostic-of-common-diseases-of-rice.pdf',
  'https://www.pca.gov.ph/images/cocotech/PNS_BAFS_238_2018_Code_of_Good_Agricultural_Practices_for_Coconut.pdf',
]);
export function referenceOnline(url) {
  return !unavailable.has(url);
}

export function investigationSource(rows,crop,sign,lang) {
  const topic={spots:'spot',holes:'hole',yellow:'yellow',wilt:'wilt'}[sign];
  if (!topic || !rows.length) return null;
  const family=questionTopic(crop,lang).crop;
  return sourcePassage(rows,topic,lang,family) || null;
}
