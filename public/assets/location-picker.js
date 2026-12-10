import { escapeHtml, icon } from './ui.js';
import { barangayNameRequired, barangayVerificationNote, inspectBarangay, locationGroups,
  municipalityOptions, normalizePlace, resolveBarangay } from './location-data.js';

function field(name, label, placeholder, hint = '') {
  return `<div class="field location-field">
    <label for="${name}">${label}</label>
    <div class="location-input">
      <input id="${name}" name="${name}" type="text" role="combobox" aria-autocomplete="list" aria-required="true"
        aria-expanded="false" aria-controls="${name}-suggestions" autocomplete="off"
        ${hint ? 'aria-describedby="' + name + '-hint"' : ''} maxlength="120" placeholder="${placeholder}">
      <button type="button" class="location-clear" data-clear="${name}" aria-label="Clear ${label.toLowerCase()}" hidden>${icon('close')}</button>
      <ul id="${name}-suggestions" class="location-suggestions" role="listbox" aria-label="${label} suggestions" hidden></ul>
    </div>
    ${hint ? `<p class="hint" id="${name}-hint">${hint}</p>` : ''}
    <p class="field-error" data-error="${name}" id="${name}-error" hidden></p>
  </div>`;
}

export function locationFields(legacy) {
  return `${legacy ? `<div class="saved-location" id="legacy-location"><div><span class="eyebrow">Saved reporting area</span>
      <strong>${escapeHtml(legacy.name)}</strong></div><button class="button outline" type="button">Choose a Caraga location</button></div>` : ''}
    <div id="caraga-location" ${legacy ? 'hidden' : ''}>
      <div class="two-fields">
        ${field('province_search', 'Province or independent city', 'Search Caraga provinces or Butuan')}
        ${field('municipality_search', 'City or municipality', 'Search within the selected area')}
      </div>
      ${field('barangay_name', 'Barangay', 'Type the barangay name', 'Select a suggestion or enter a name for location verification.')}
      <p class="location-result hint" id="location-result" aria-live="polite" hidden></p>
    </div>`;
}

function attachCombobox(form, name, { entries = [], selectedCode, value, manual = false, changed }) {
  const input = form.elements[name];
  const list = document.getElementById(input.getAttribute('aria-controls'));
  const clear = form.querySelector('[data-clear="' + name + '"]');
  let selected = entries.find((entry) => entry.code === selectedCode) || null;
  if (manual && value && normalizePlace(value) !== normalizePlace(selected?.name)) {
    selected = resolveBarangay(entries, value);
  }
  let shown = [];
  let active = -1;
  input.value = selected?.name || value || '';

  function close() {
    list.hidden = true;
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function paint() {
    if (input.disabled) return close();
    const query = normalizePlace(input.value);
    const terms = query ? query.split(' ') : [];
    shown = entries.filter(({ name }) => terms.every((term) => normalizePlace(name).includes(term))).slice(0, 10);
    if (manual && !selected && query) {
      const address = inspectBarangay(entries, input.value);
      if (!address.error && !address.incomplete) shown.push({ code: null, name: address.name, manual: true });
    }
    list.replaceChildren(...shown.map((entry, index) => {
      const option = document.createElement('li');
      option.id = list.id + '-' + index;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.dataset.index = String(index);
      option.textContent = entry.manual ? 'Use “' + entry.name + '” for verification' : entry.name;
      return option;
    }));
    if (!shown.length) {
      const empty = document.createElement('li');
      empty.setAttribute('role', 'presentation');
      empty.className = 'location-no-match';
      empty.textContent = 'No matching places. Check the spelling.';
      list.append(empty);
    }
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function updateClear() { clear.hidden = input.disabled || !input.value; }
  function choose(entry) {
    selected = entry.manual ? null : entry;
    input.value = entry.name;
    close();
    updateClear();
    changed();
  }

  input.addEventListener('focus', paint);
  input.addEventListener('input', () => {
    selected = resolveBarangay(entries, input.value);
    paint();
    updateClear();
    changed();
  });
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !list.hidden) { event.preventDefault(); event.stopPropagation(); close(); }
    if (event.key === 'Enter' && !list.hidden && active >= 0) { event.preventDefault(); choose(shown[active]); }
    if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    if (list.hidden) paint();
    if (!shown.length) return;
    if (active < 0) active = event.key === 'ArrowDown' ? 0 : shown.length - 1;
    else active = (active + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
    for (const [index, option] of [...list.children].entries()) option.setAttribute('aria-selected', String(index === active));
    const option = list.children[active];
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  });
  list.addEventListener('pointerdown', (event) => {
    if (event.target.closest('[data-index]')) event.preventDefault();
  });
  list.addEventListener('click', (event) => {
    const index = event.target.closest('[data-index]')?.dataset.index;
    if (index !== undefined) { choose(shown[Number(index)]); input.focus(); close(); }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  updateClear();

  return {
    input,
    get selected() { return selected; },
    replace(next, disabled) {
      entries = next;
      selected = null;
      input.value = '';
      input.disabled = disabled;
      updateClear();
      close();
    },
    enable(enabled) {
      input.disabled = !enabled;
      updateClear();
    },
  };
}

export function bindLocationPicker(form, catalog, values, legacy) {
  const groups = locationGroups(catalog);
  const result = form.querySelector('#location-result');
  const notify = () => form.dispatchEvent(new Event('locationchange'));
  let groupCode = groups.some((item) => item.code === values.province_code) ? values.province_code : '';
  let cities = municipalityOptions(catalog, groupCode);
  let cityCode = cities.some((item) => item.code === values.municipality_code) ? values.municipality_code : '';
  const inCity = (code) => catalog.barangays.filter((entry) => entry.municipalityCode === code);

  const address = () => inspectBarangay(inCity(cityCode), barangay.input.value, barangay.selected?.code);
  function verificationNote(place = address()) {
    if (!cityCode || place.error || place.incomplete || place.match) return '';
    return barangayVerificationNote(catalog.barangays, cityCode, place.name);
  }
  function updateStatus() {
    const place = address();
    const message = !cityCode || !place.name ? '' : place.error || (place.incomplete ? barangayNameRequired
      : place.match ? 'PSGC match: ' + place.name + '. The map uses the approximate barangay area.' : verificationNote(place));
    if (result.textContent !== message) result.textContent = message;
    result.hidden = !message;
  }

  const group = attachCombobox(form, 'province_search', {
    entries: groups, selectedCode: groupCode, value: values.province_search,
    changed() {
      const next = group.selected?.code || '';
      if (next !== groupCode) {
        groupCode = next;
        cities = municipalityOptions(catalog, groupCode);
        city.replace(cities, !groupCode);
        cityCode = '';
        barangay.replace([], true);
      }
      updateStatus();
      notify();
    },
  });
  const city = attachCombobox(form, 'municipality_search', {
    entries: cities, selectedCode: cityCode, value: values.municipality_search,
    changed() {
      const next = city.selected?.code || '';
      if (next !== cityCode) {
        cityCode = next;
        barangay.replace(inCity(cityCode), !cityCode);
      }
      updateStatus();
      notify();
    },
  });
  const barangay = attachCombobox(form, 'barangay_name', {
    entries: inCity(cityCode), selectedCode: values.barangay_code, value: values.barangay_name,
    manual: true, changed() { updateStatus(); notify(); },
  });
  city.enable(Boolean(groupCode));
  barangay.enable(Boolean(cityCode));
  updateStatus();
  const saved = form.querySelector('#legacy-location');
  saved?.querySelector('button').addEventListener('click', () => {
    legacy = null;
    saved.hidden = true;
    form.querySelector('#caraga-location').hidden = false;
    group.input.focus();
    notify();
  });

  return {
    verificationNote,
    error() {
      const place = address();
      return place.error || (place.incomplete ? barangayNameRequired : '');
    },
    values() {
      return {
        barangay_id: legacy ? String(legacy.id) : '',
        province_search: group.input.value, municipality_search: city.input.value,
        province_code: groupCode, municipality_code: cityCode,
        barangay_code: barangay.selected?.code || '', barangay_name: barangay.input.value.trim(),
      };
    },
    label() {
      if (legacy) return legacy.name + ' (earlier reporting area)';
      const place = barangay.selected?.name || barangay.input.value.trim();
      return [place, city.selected?.name, city.selected?.provinceCode ? group.selected?.name : null].filter(Boolean).join(' · ');
    },
  };
}
