import { createContext, useContext, useMemo } from 'react';
import entries from '../assets/copy.json';

export type Language = 'en' | 'fil' | 'ceb';
export const CopyLanguage = createContext<Language>('en');
export const languageOptions = [
  { value: 'en', label: 'English' },
  { value: 'fil', label: 'Filipino' },
  { value: 'ceb', label: 'Cebuano' },
];
export const isLanguage = (value: unknown): value is Language => languageOptions.some(option => option.value === value);
const copy = new Map(entries.map(([en, fil, ceb]) => [en, { en, fil, ceb }]));
const normalizedCopy = new Map(entries.map(([en, fil, ceb]) => [en.trim().replace(/\s+/g, ' ').toLowerCase(), { en, fil, ceb }]));
const locale = { en: 'en-PH', fil: 'fil-PH', ceb: 'ceb-PH' } as const;
const months = {
  fil: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Set', 'Okt', 'Nob', 'Dis'],
  ceb: ['Ene', 'Peb', 'Mar', 'Abr', 'May', 'Hun', 'Hul', 'Ago', 'Sep', 'Okt', 'Nob', 'Dis'],
};

export function translate(label: string, language: Language, values: Record<string, string | number> = {}): string {
  const entry = copy.get(label) || normalizedCopy.get(label.trim().replace(/\s+/g, ' ').toLowerCase());
  if (!entry && label.includes('\n')) return label.split('\n').map(line => translate(line, language, values)).join('\n');
  if (!entry && !Object.keys(values).length) {
    const progress = /^Uploading (.+) · (\d+)%$/.exec(label);
    if (progress) return translate('Uploading {name} · {percent}%', language, { name: progress[1], percent: progress[2] });
  }
  const result = entry?.[language] || label;
  return result.replace(/\{(\w+)\}/g, (match, name) => Object.hasOwn(values, name) ? String(values[name]) : match);
}

export function useCopy() {
  const language = useContext(CopyLanguage);
  return useMemo(() => (label: string, values?: Record<string, string | number>) => translate(label, language, values), [language]);
}

type DateStyle = 'date' | 'time' | 'both';
const dateFormats = new Map<string, Intl.DateTimeFormat>();
const numericManilaMonth = new Intl.DateTimeFormat('en-PH', { month: 'numeric', timeZone: 'Asia/Manila' });

function dateFormatter(language: Language, style: DateStyle) {
  const key = language + '/' + style;
  const saved = dateFormats.get(key);
  if (saved) return saved;
  const formatter = new Intl.DateTimeFormat(locale[language], {
    timeZone: 'Asia/Manila',
    ...style !== 'time' && { year: 'numeric', month: 'short', day: 'numeric' },
    ...style !== 'date' && { hour: 'numeric', minute: '2-digit' },
  });
  dateFormats.set(key, formatter);
  return formatter;
}

export function formatDate(value: string | number | undefined, language: Language, style: DateStyle = 'date') {
  if (value === undefined || value === '') return '—';
  const date = new Date(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00+08:00' : value);
  if (!Number.isFinite(date.getTime())) return '—';
  const fmt = dateFormatter(language, style);
  if (style === 'time' || language === 'en' || fmt.resolvedOptions().locale.startsWith(language)) return fmt.format(date);
  const month = Number(numericManilaMonth.format(date));
  return fmt.formatToParts(date).map(part => part.type === 'month' ? months[language][month - 1] : part.value).join('');
}

export function useDates() {
  const language = useContext(CopyLanguage);
  return useMemo(() => (value: string | number | undefined, style?: DateStyle) => formatDate(value, language, style), [language]);
}
