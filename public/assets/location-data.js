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
