import { HttpError } from '../errors.js';
import { isCalendarDate, statuses, suspectedTypes } from '../validation.js';
import { barangayNamePattern } from '../../public/assets/location-data.js';
import { barangays, municipalities, provinces, reportLocation, validRegionGroup } from '../geography.js';

const termPattern = /^[\p{L}\p{N} .-]{0,60}$/u;
const sortOptions = {
  updated: ['updated_at', false], newest: ['created_at', false],
  oldest: ['created_at', true], crop: ['crop', true],
};

// Keep these categories aligned with the counts in cw_dashboard_summary.
const categoryFilters = {
  awaiting: query => query.in('status', ['Submitted', 'Under Review']),
  queued: query => query.eq('status', 'Assigned'),
  more_info: query => query.eq('status', 'Needs More Information'),
  verified: query => query.not('verified_at', 'is', null),
  closed: query => query.in('status', ['Rejected', 'Resolved', 'Closed']),
};

export function reportFilters(query) {
  const { q = '', crop = '', status = '', category = '', suspected = '', barangay = '', province = '', municipality = '',
    manual = '', from = '', to = '', sort = 'updated', work = '', page = '1' } = query;
  const strings = [q, crop, status, category, suspected, barangay, province, municipality, manual, from, to, sort, work, page];
  const legacy = /^[1-9]\d{0,4}$/.test(barangay) && +barangay <= 32767;
  const city = municipalities.get(municipality);
  const place = barangays.get(barangay);
  if (!strings.every((value) => typeof value === 'string')
      || !termPattern.test(q) || !termPattern.test(crop) || (status && !statuses.includes(status))
      || (category && !Object.hasOwn(categoryFilters, category))
      || (suspected && !suspectedTypes.includes(suspected)) || (barangay && !legacy && !place)
      || (province && !validRegionGroup(province))
      || (municipality && (!city || (province && (city.provinceCode ?? city.code) !== province)))
      || (place && municipality && place.municipalityCode !== municipality)
      || (manual && (!city || barangay || !barangayNamePattern.test(manual)))
      || (from && !isCalendarDate(from)) || (to && !isCalendarDate(to)) || (from && to && from > to)
      || !['', 'action', 'needs-info', 'unassigned', 'unmatched', 'follow-up'].includes(work)
      || !Object.hasOwn(sortOptions, sort) || !/^[1-9]\d{0,5}$/.test(page)) {
    throw new HttpError(422, 'Check the search text, filters, and date range.');
  }
  return { q: q.trim(), crop: crop.trim(), status, category, suspected, barangay, province, municipality, manual, from, to, sort, work, page: Number(page) };
}

export function filteredReports(query, filters, role) {
  const { q, crop, status, category, suspected, barangay, province, municipality, manual, from, to, sort, work } = filters;
  if (category) query = categoryFilters[category](query);
  if (work === 'needs-info') query = query.eq('status', 'Needs More Information');
  if (work === 'unassigned') query = query.in('status', ['Submitted', 'Under Review']);
  if (work === 'unmatched') query = query.is('barangay_code', null);
  if (work === 'action') query = query.in('status', role === 'technician'
    ? ['Assigned', 'Under Investigation', 'Verified'] : ['Submitted', 'Under Review', 'Resolved']);
  if (work === 'follow-up') query = query.in('status', ['Submitted', 'Under Review', 'Assigned', 'Under Investigation', 'Verified'])
    .lte('updated_at', new Date(Date.now() - 7 * 86400000).toISOString());
  if (q) query = query.or('reference_number.ilike.*' + q + '*,crop.ilike.*' + q + '*,barangay_name.ilike.*' + q + '*');
  if (crop) query = query.ilike('crop', '%' + crop + '%');
  if (status) query = query.eq('status', status);
  if (suspected) query = query.eq('suspected_type', suspected);
  if (province) query = query.eq(provinces.has(province) ? 'province_code' : 'municipality_code', province);
  if (municipality) query = query.eq('municipality_code', municipality);
  if (barangay) query = barangays.has(barangay) ? query.eq('barangay_code', barangay) : query.eq('barangay_id', Number(barangay));
  if (manual) query = query.is('barangay_code', null).ilike('barangay_name', manual);
  if (from) query = query.gte('created_at', from + 'T00:00:00+08:00');
  if (to) query = query.lte('created_at', to + 'T23:59:59.999999+08:00');
  const [column, ascending] = sortOptions[sort];
  return query.order(column, { ascending }).order('id');
}

export function csvRows(rows) {
  const cell = (value) => {
    let text = String(value ?? '');
    if (/^[\s]*[=+@-]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return rows.map((row) => row.map(cell).join(',')).join('\r\n');
}

export function reportCsv(incidents) {
  return csvRows([
    ['Reference', 'Crop', 'Barangay', 'City or municipality', 'Province',
      'Location match', 'Observed date', 'Case status', 'Verified date', 'Submitted timestamp'],
    ...incidents.map((i) => {
      const area = reportLocation(i);
      return [i.reference_number, i.crop, area.barangay, area.municipality, area.province,
        { catalog: 'PSGC barangay', pending: 'Needs location verification', legacy: 'Earlier reporting area' }[area.match],
        i.observed_on, i.status, i.verified_at, i.created_at];
    }),
  ]);
}
