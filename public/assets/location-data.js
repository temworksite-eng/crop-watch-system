let request;

export function loadCaraga() {
  request ??= fetch('/assets/geography/caraga.json', { signal: AbortSignal.timeout(15000) }).then((response) => {
    if (!response.ok) throw new Error('The Caraga location directory could not load.');
    return response.json();
  }).catch((error) => { request = null; throw error; });
  return request;
}

export function normalizePlace(name) {
  return String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/^\s*(?:barangay|brgy\.?|bgy\.?)\s+/u, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const barangayNamePattern = /^[\p{L}\p{M}\p{N} .,\p{Pd}’'()]{2,120}$/u;

export function resolveBarangay(entries, name) {
  const term = normalizePlace(name);
  if (!term) return null;
  const candidates = entries.filter((entry) => normalizePlace(entry.name) === term);
  return candidates.length === 1 ? candidates[0] : null;
}

export const barangayNameRequired = 'Enter the barangay name or choose it from the list.';

export function inspectBarangay(entries, value, code = '') {
  const name = String(value ?? '').trim().replace(/\s+/gu, ' ');
  const term = normalizePlace(name);
  if (!barangayNamePattern.test(name) || !term) {
    return { name, match: null, error: 'Enter a barangay name using 2 to 120 characters.', incomplete: false };
  }
  const match = code ? entries.find(entry => entry.code === code && normalizePlace(entry.name) === term)
    : resolveBarangay(entries, name);
  if (code && !match) {
    return { name, match: null, error: 'Choose a barangay suggestion for the selected city, or clear the selection and type its name.', incomplete: false };
  }
  return { name: match?.name ?? name, match: match ?? null, error: '', incomplete: !match && !isUnmatchedBarangayName(name) };
}

export function isUnmatchedBarangayName(name) {
  const term = normalizePlace(name);
  // A numbered barangay is meaningful when its label is included. A bare number is not a name.
  if (/^(?:barangay|brgy|bgy)$/u.test(term)) return false;
  return /\p{L}/u.test(term) || /^(?:barangay|brgy\.?|bgy\.?)\s+\p{Nd}+$/iu.test(name);
}

export function barangayVerificationNote(directory, municipalityCode, name) {
  const term = normalizePlace(name);
  return directory.some(entry => entry.municipalityCode !== municipalityCode && normalizePlace(entry.name) === term)
    ? 'This barangay name appears in another municipality. Check the selected city or municipality before sending it for verification.'
    : 'This name will be sent for location verification.';
}

export function locationGroups(catalog) {
  return [
    ...catalog.provinces,
    ...catalog.municipalities.filter(({ provinceCode }) => !provinceCode)
      .map(({ code, name }) => ({ code, name: name + ' (independent city)' })),
  ];
}

export function municipalityOptions(catalog, groupCode) {
  return catalog.municipalities.filter((entry) => entry.provinceCode === groupCode
    || (!entry.provinceCode && entry.code === groupCode));
}
