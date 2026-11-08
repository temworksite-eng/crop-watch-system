// Normalize Philippine mobile numbers for contact through the phone/SMS apps.
// Validation is contact-format validation, not proof that the number is owned.
export function normalizePhone(value) {
  if (typeof value !== 'string') return null;
  const compact = value.replace(/[\s()-]/g, '');
  if (/^09\d{9}$/.test(compact)) return '+63' + compact.slice(1);
  if (/^639\d{9}$/.test(compact)) return '+' + compact;
  return /^\+639\d{9}$/.test(compact) ? compact : null;
}
