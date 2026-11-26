import { createContext, useContext } from 'react';
import entries from '../assets/copy.json';

export type Language = 'en' | 'fil' | 'ceb';
export const CopyLanguage = createContext<Language>('en');
const copy = new Map(entries.map(([en, fil, ceb]) => [en, { en, fil, ceb }]));
export function useCopy() {
  const language = useContext(CopyLanguage);
  return (label: string) => copy.get(label)?.[language] || label;
}
