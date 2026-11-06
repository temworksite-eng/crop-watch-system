import { readFileSync } from 'node:fs';
import { barangayNamePattern, normalizePlace, resolveBarangay } from '../public/assets/location-data.js';

const catalog = JSON.parse(readFileSync(new URL('../public/assets/geography/caraga.json', import.meta.url), 'utf8'));
export const provinces = new Map(catalog.provinces.map((item) => [item.code, item]));
export const municipalities = new Map(catalog.municipalities.map((item) => [item.code, item]));
export const barangays = new Map(catalog.barangays.map((item) => [item.code, item]));
const localBarangays = Map.groupBy(catalog.barangays, (item) => item.municipalityCode);
export const validRegionGroup = (code) => provinces.has(code) || municipalities.get(code)?.provinceCode === null;

export function validateLocation(body, input, fields) {
  const text = (key) => typeof body[key] === 'string' ? body[key].trim() : '';
  const provinceGroup = text('province_code');
  const cityCode = text('municipality_code');
  const code = text('barangay_code');
  const name = text('barangay_name').replace(/\s+/gu, ' ');
  const legacy = text('barangay_id');
  if (legacy && !provinceGroup && !cityCode && !code && !name) {
    if (!/^[1-9][0-9]{0,4}$/.test(legacy) || input.barangay_id > 32767) {
      fields.barangay_name = 'Choose a valid reporting area.';
    }
    return;
  }

  input.barangay_id = null;
  const city = municipalities.get(cityCode);
  if (!validRegionGroup(provinceGroup)) fields.province_search = 'Choose a Caraga province or the City of Butuan.';
  if (!city || (city.provinceCode ?? city.code) !== provinceGroup) {
    fields.municipality_search = 'Choose a city or municipality in the selected area.';
  }
  if (!barangayNamePattern.test(name) || !normalizePlace(name)) {
    fields.barangay_name = 'Enter a barangay name using 2 to 120 characters.';
  }
  if (Object.keys(fields).length) return;
  const selected = code ? barangays.get(code) : resolveBarangay(localBarangays.get(cityCode) || [], name);
  if (code && (!selected || selected.municipalityCode !== cityCode || normalizePlace(selected.name) !== normalizePlace(name))) {
    fields.barangay_name = 'Choose a barangay suggestion for the selected city, or clear the selection and type its name.';
    return;
  }
  Object.assign(input, {
    province_code: city.provinceCode,
    municipality_code: city.code,
    barangay_code: selected?.code ?? null,
    barangay_name: selected?.name ?? name,
  });
}

export function reportLocation(row) {
  const municipality = municipalities.get(row.municipality_code);
  const province = provinces.get(row.province_code);
  const known = barangays.get(row.barangay_code);
  const barangay = row.barangay_name || row.barangay?.name || row.name || 'Reporting area unavailable';
  return {
    barangay, barangayCode: row.barangay_code, municipality: municipality?.name, province: province?.name,
    municipalityCode: row.municipality_code, provinceCode: row.province_code,
    label: [barangay, municipality?.name, province?.name].filter(Boolean).join(' · '),
    match: !row.municipality_code ? 'legacy' : !row.barangay_code ? 'pending' : 'catalog',
    latitude: known?.latitude ?? null, longitude: known?.longitude ?? null,
  };
}
