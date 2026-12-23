// Let a numeric phone keyboard enter a date without requiring punctuation.
// Preserve partial dates during editing. The report validates the day before moving on.
export function observationInput(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 8);
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)].filter(Boolean).join('-');
}
