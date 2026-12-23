import { translations } from './translations.js';

const languages = ['en', 'fil', 'ceb'];
const localeCodes = { en: 'en-PH', fil: 'fil-PH', ceb: 'ceb-PH' };
const languageTags = { en: 'EN', fil: 'FIL', ceb: 'CEB' };
const languageKey = 'cropwatch:language';
let selected = 'en';
try {
  const saved = localStorage.getItem(languageKey);
  if (languages.includes(saved)) selected = saved;
} catch { /* unavailable storage */ }

const entries = new Map(translations.map(([source, fil, ceb]) => [source, { en: source, fil, ceb }]));
const normalize = (text) => text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const normalized = new Map();
const reverse = new Map();
for (const [source, { fil, ceb }] of entries) {
  if (!normalized.has(normalize(source))) normalized.set(normalize(source), source);
  for (const value of [fil, ceb]) if (!reverse.has(value)) reverse.set(value, source);
}

const patterns = [
  [/^(\d+) reports · Page (\d+) of (\d+)$/, '{1} ulat · Pahina {2} sa {3}', '{1} ka report · Panid {2} sa {3}'],
  [/^(\d+) records · Page (\d+) of (\d+)$/, '{1} tala · Pahina {2} sa {3}', '{1} ka tala · Panid {2} sa {3}'],
  [/^Uploading file (\d+) of (\d+)… (\d+)%$/, 'Ina-upload ang file {1} sa {2}… {3}%', 'Gi-upload ang file {1} sa {2}… {3}%'],
  [/^Enter 3 to ([\d,]+) characters\.$/, 'Gumamit ng 3 hanggang {1} character.', 'Paggamit og 3 hangtod {1} ka karakter.'],
  [/^Use ([\d,]+) characters or fewer\.$/, 'Gumamit ng hindi hihigit sa {1} character.', 'Paggamit og {1} ka karakter o mas gamay.'],
  [/^Notifications, (\d+) unread$/, 'Mga abiso, {1} hindi pa nababasa', 'Mga pahibalo, {1} wala pa mabasa'],
  [/^(\d+) resources? found$/, '{1} gabay ang natagpuan', '{1} ka giya ang nakit-an'],
  [/^(\d+) guides?$/, '{1} gabay', '{1} ka giya'],
  [/^Step (\d+) of (\d+)$/, 'Hakbang {1} sa {2}', 'Lakang {1} sa {2}'],
  [/^\((\d+) applied\)$/, '({1} ang inilapat)', '({1} ang gigamit)'],
  [/^([\d,]+) mapped$/, '{1} nasa mapa', '{1} ang naa sa mapa'],
  [/^([\d,]+) first staff status changes · ([\d,]+) cases? reached Resolved$/, '{1} unang pagbabago ng kawani sa katayuan · {2} kasong nalutas', '{1} ka unang kausaban sa kahimtang sa kawani · {2} ka kasong nasulbad'],
  [/^(\d+) days?$/, '{1} araw', '{1} ka adlaw'],
  [/^(\d+) accounts?$/, '{1} account', '{1} ka account'],
  [/^([\d,]+) reports?$/, '{1} ulat', '{1} ka report'],
  [/^([\d,]+) areas?$/, '{1} lugar', '{1} ka dapit'],
  [/^([\d,]+) results?$/, '{1} resulta', '{1} ka resulta'],
  [/^(.*) \(independent city\)$/, '{1} (malayang lungsod)', '{1} (independenteng dakbayan)'],
  [/^PSGC match: (.+)\. The map uses the approximate barangay area\.$/, 'Tugma sa PSGC: {1}. Tinatayang lugar ng barangay ang ginagamit sa mapa.', 'Tugma sa PSGC: {1}. Gibanabanang lugar sa barangay ang gigamit sa mapa.'],
  [/^Use “(.+)” for verification$/, 'Gamitin ang “{1}” para sa beripikasyon', 'Gamita ang “{1}” alang sa pagberipika'],
  [/^Welcome, (.+)\.$/, 'Maligayang pagdating, {1}.', 'Maayong pag-abot, {1}.'],
  [/^View resource: (.+)$/, 'Tingnan ang gabay: {t1}', 'Tan-awa ang giya: {t1}'],
  [/^Remove (search|crop|topic) filter: (.*)$/, 'Alisin ang salaan para sa {t1}: {2}', 'Tangtanga ang salaan para sa {t1}: {2}'],
  [/^(Search|Crop|Topic): (.*)$/, '{t1}: {2}', '{t1}: {2}'],
  [/^Clear (province or independent city|city or municipality|barangay)$/, 'I-clear ang {t1}', 'Hawani ang {t1}'],
  [/^(Province or independent city|City or municipality|Barangay) suggestions$/, 'Mga mungkahing {t1}', 'Mga sugyot sa {t1}'],
  [/^Manage (.+)$/, 'Pamahalaan si {1}', 'Dumalaa si {1}'],
  [/^Edit (.+)$/, 'I-edit ang {1}', 'Usba ang {1}'],
  [/^Download (.+)$/, 'I-download ang {1}', 'I-download ang {1}'],
  [/^Return to (case queue|my assignments|my reports)$/i, 'Bumalik sa {t1}', 'Balik sa {t1}'],
  [/^Reply to MAO (.+)$/, 'Sumagot sa MAO {1}', 'Tubag sa MAO {1}'],
  [/^No saved copy was found for (.+)\.$/, 'Walang nakitang naka-save na kopya ng {1}.', 'Walay nakitang natipig nga kopya sa {1}.'],
  [/^(CW-\d+) has an update\.$/, 'May bagong update ang {1}.', 'Adunay bag-ong update ang {1}.'],
  [/^(CW-\d+) was reassigned to you\.$/, 'Muling itinalaga sa iyo ang {1}.', 'Gi-assign pag-usab kanimo ang {1}.'],
  [/^(Farmers|Technicians|Administrators): (\d+)$/, '{t1}: {2}', '{t1}: {2}'],
  [/^Review note · (.+)$/, 'Tala ng pagsusuri · {1}', 'Nota sa pagsusi · {1}'],
  [/^Inactive technician · (.+)$/, 'Hindi aktibong tekniko · {1}', 'Dili aktibong teknisyan · {1}'],
  [/^Expires (.+)$/, 'Mag-e-expire sa {1}', 'Mo-expire sa {1}'],
];

export const getLanguage = () => selected;

export function languageRadios(profile = false) {
  const name = profile ? 'language' : 'interface-language';
  return '<fieldset class="language-choices"><legend>Interface language</legend>' +
    [['en','English'],['fil','Tagalog'],['ceb','Bisaya']].map(([value,label]) =>
      `<label><input type="radio" name="${name}" data-interface-language value="${value}" ${selected === value ? 'checked' : ''}><span translate="no">${label}</span></label>`
    ).join('') + '</fieldset>';
}

export function tr(text, language = selected) {
  const value = String(text);
  const compact = value.replace(/\s+/g, ' ').trim();
  const direct = entries.get(value) || entries.get(compact);
  if (direct) return direct[language] || value;
  const original = normalized.get(normalize(value)) || reverse.get(value);
  if (original) {
    if (language === 'en' && !reverse.has(value)) return value;
    return entries.get(original)[language] || value;
  }
  if (language === 'en') return value;

  for (const [pattern, fil, ceb] of patterns) {
    const match = compact.match(pattern);
    if (match) return (language === 'fil' ? fil : ceb).replace(/\{(t?)(\d+)\}/g, (_, localize, n) =>
      localize ? tr(match[Number(n)], language) : match[Number(n)]);
  }
  for (const ending of ['Your text and uploaded attachments are kept for retry in this browser.', 'Your entries are still here. Retry from this form with the same draft. If you reopen a saved draft, reattach your unuploaded files when asked. Check My Reports if you are unsure whether it was sent.']) {
    if (compact.endsWith(' ' + ending)) return tr(compact.slice(0, -ending.length - 1), language) + ' ' + tr(ending, language);
  }
  const prefix = compact.match(/^(← |\d+ (?:\/|·) )(.+)$/);
  if (prefix) return prefix[1] + tr(prefix[2], language);
  for (const separator of [' · ', ' | ', ' — ']) {
    if (compact.includes(separator)) return compact.split(separator).map(part => tr(part, language)).join(separator);
  }
  return value;
}

// Some browsers ship English and Filipino locale data without Cebuano.
const supportedDateLocales = new Set(Intl.DateTimeFormat.supportedLocalesOf(Object.values(localeCodes)));
const englishMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortMonths = {
  fil: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis'],
  ceb: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Sep', 'Okt', 'Nob', 'Dis'],
};
const dateFormats = Object.fromEntries(languages.map(language => [
  language,
  {
    date: new Intl.DateTimeFormat(localeCodes[language], { dateStyle: 'medium', timeZone: 'Asia/Manila' }),
    time: new Intl.DateTimeFormat(localeCodes[language], { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }),
    month: new Intl.DateTimeFormat(localeCodes[language], { month: 'short', year: 'numeric', timeZone: 'Asia/Manila' }),
  },
]));

export function formatInterfaceDate(value, style = 'date') {
  if (!value) return '—';
  const date = new Date(value.length === 10 ? `${value}T00:00:00+08:00` : value);
  if (Number.isNaN(date.valueOf())) return '—';
  const key = style === true ? 'time' : style || 'date';
  const format = dateFormats[selected][key];
  if (selected === 'en' || supportedDateLocales.has(localeCodes[selected])) return format.format(date);
  return dateFormats.en[key].formatToParts(date).map(({ type, value: part }) =>
    type === 'month' ? shortMonths[selected][englishMonths.indexOf(part)] || part : part).join('');
}

const protectedContent = 'script,style,code,pre,[data-user-content],[data-no-translate],[translate="no"]';
const textSources = new WeakMap();
const attributeSources = new WeakMap();
const textAttributes = ['aria-label', 'aria-description', 'aria-valuetext', 'placeholder', 'title', 'alt', 'data-label', 'label'];

function translateText(node) {
  const parent = node.parentElement;
  const value = node.nodeValue;
  if (!value.trim() || parent?.closest(protectedContent + ',textarea')) return;
  if (parent?.hasAttribute('data-interface-date')) {
    const result = formatInterfaceDate(parent.getAttribute('datetime'), parent.dataset.interfaceDate);
    if (result !== value) node.nodeValue = result;
    return;
  }
  const previous = textSources.get(node);
  const source = previous && value === previous.result ? previous.source : value;
  // An implicit option value would otherwise change along with its caption.
  if (parent?.tagName === 'OPTION' && !parent.hasAttribute('value')) parent.setAttribute('value', parent.value);
  const content = source.trim();
  const index = source.indexOf(content);
  const result = source.slice(0, index) + tr(content) + source.slice(index + content.length);
  textSources.set(node, { source, result });
  if (result !== value) node.nodeValue = result;
}

function translateAttributes(element) {
  if (element.closest(protectedContent)) return;
  const names = [...textAttributes];
  if (element.matches('input:is([type="submit"],[type="reset"],[type="button"])')) names.push('value');
  if (element.matches('meta[name="description"],meta[property^="og:"],meta[name^="twitter:"]')) names.push('content');
  const old = attributeSources.get(element) || {};
  for (const name of names) {
    if (!element.hasAttribute(name)) {
      delete old[name];
      continue;
    }
    const value = element.getAttribute(name);
    const previous = old[name];
    const source = previous && value === previous.result ? previous.source : value;
    const result = tr(source);
    old[name] = { source, result };
    if (result !== value) element.setAttribute(name, result);
  }
  if (Object.keys(old).length) attributeSources.set(element, old);
}

export function translateInterface(root) {
  if (typeof document === 'undefined' || !root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    translateText(root);
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE) translateAttributes(root);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  while (walker.nextNode()) {
    if (walker.currentNode.nodeType === Node.TEXT_NODE) translateText(walker.currentNode);
    else translateAttributes(walker.currentNode);
  }
}

export function setLanguage(language) {
  if (!languages.includes(language)) return;
  selected = language;
  try { localStorage.setItem(languageKey, language); } catch { /* unavailable storage */ }
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language;
  document.documentElement.dataset.language = language;
  translateInterface(document.head);
  translateInterface(document.body);
  for (const control of document.querySelectorAll('[data-interface-language]')) {
    if (control.type === 'radio') control.checked = control.value === language;
    else control.value = language;
  }
  for (const tag of document.querySelectorAll('[data-language-tag]')) tag.textContent = languageTags[language];
  dispatchEvent(new CustomEvent('cropwatch:language', { detail: language }));
}

export function initializeLanguage(context) {
  let language = languages.includes(context.language) ? context.language : selected;
  if (context.profile) {
    try {
      const saved = localStorage.getItem(languageKey + ':' + context.profile.id);
      if (languages.includes(saved)) language = saved;
    } catch { /* unavailable storage */ }
  } else {
    language = selected;
  }
  setLanguage(language);
}

export function applyLanguageLocally(language, profile) {
  if (!languages.includes(language)) return;
  setLanguage(language);
  if (profile) {
    try { localStorage.setItem(languageKey + ':' + profile.id, language); } catch { /* unavailable storage */ }
  }
}

export async function saveLanguage(language, profile) {
  applyLanguageLocally(language, profile);
  if (profile) {
    const response = await fetch('/api/account/language', {
      method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language }),
    });
    if (!response.ok) throw new Error('The language is saved on this device. Account language could not be updated.');
  }
}

if (typeof document !== 'undefined') {
  document.documentElement.lang = selected;
  document.documentElement.dataset.language = selected;
  const begin = () => {
    translateInterface(document.head);
    translateInterface(document.body);
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'characterData') translateText(record.target);
        else if (record.type === 'attributes') translateAttributes(record.target);
        else for (const node of record.addedNodes) translateInterface(node);
      }
    }).observe(document.documentElement, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...textAttributes, 'content', 'value'],
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true });
  else begin();
}
