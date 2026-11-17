import { api, busy, confirmAction, dateText, escapeHtml, notice } from './ui.js';
import { tr } from './i18n.js';

export const sensorNames = {
  soil_moisture: 'Soil moisture', air_temperature: 'Air temperature', relative_humidity: 'Relative humidity',
  rainfall: 'Rainfall', soil_ph: 'Soil pH', soil_temperature: 'Soil temperature', leaf_wetness: 'Leaf wetness',
  light: 'Light intensity', battery: 'Battery level', signal: 'Signal strength',
};
const safe = escapeHtml;
const label = key => safe(tr(key));
const translatedSensor = key => label(sensorNames[key] || 'Sensor');
const readingOptions = () => Object.keys(sensorNames).map(key => `<option value="${key}">${translatedSensor(key)}</option>`).join('');

export function stationOperationsMarkup(station, admin) {
  const alerts = station.alerts || [];
  const thresholds = station.thresholds || [];
  const maintenance = station.maintenance_history || [];
  const range = thresholds.map(row => `<li>${translatedSensor(row.sensor_type)} · ${row.low}–${row.high}</li>`).join('');
  return `<section class="field-research-entry"><h3>${label('Station alerts')}</h3>
    ${alerts.length ? alerts.map(row => `<div class="field-research-entry">
      <strong>${row.kind === 'offline' ? label('Gateway offline') : translatedSensor(row.sensor_type) + ' · ' + label(row.direction === 'above'?'Above threshold':'Below threshold')}</strong>
      <p>${row.resolved_at ? label('Resolved') : label(row.acknowledged_at ? 'Acknowledged' : 'Open alert')} · ${dateText(row.opened_at,true)}
      ${row.last_value == null ? '' : ' · ' + row.last_value}</p>
      ${row.resolved_at ? '' : `<div class="button-row">
        ${row.acknowledged_at ? '' : `<button class="button outline" type="button" data-alert-action="acknowledge" data-alert-id="${safe(row.id)}">${label('Acknowledge')}</button>`}
        <button class="button quiet" type="button" data-alert-action="resolve" data-alert-id="${safe(row.id)}">${label('Resolve alert')}</button></div>`}
      </div>`).join('') : `<p>${label('No station alerts recorded.')}</p>`}
    <h3>${label('Reading thresholds')}</h3>${range ? '<ul>'+range+'</ul>' : `<p>${label('No thresholds configured.')}</p>`}
    <h3>${label('Maintenance history')}</h3>
    ${maintenance.length ? '<ul>' + maintenance.map(row => `<li>${dateText(row.created_at,true)}
      · ${label(row.paused ? 'Maintenance started' : 'Maintenance ended')} · <span data-user-content>${safe(row.note)}</span></li>`).join('') + '</ul>'
      : `<p>${label('No maintenance recorded.')}</p>`}
    ${admin ? `<details><summary>${label('Station settings')}</summary>
      <p>${label('Provision or rotate the gateway key from the secure server console.')}</p>
      <p>${label('Station ID')} <code>${safe(station.id)}</code></p>
      <form data-station-form="threshold" class="field-form">
        <div class="field"><label for="threshold-sensor">${label('Sensor')}</label><select id="threshold-sensor" name="sensor_type">${readingOptions()}</select></div>
        <div class="field"><label for="threshold-low">${label('Lower threshold')}</label><input id="threshold-low" name="low" type="number" step="any" required></div>
        <div class="field"><label for="threshold-high">${label('Upper threshold')}</label><input id="threshold-high" name="high" type="number" step="any" required></div>
        <button class="button outline">${label('Save threshold')}</button></form>
      <form data-station-form="maintenance" class="field-form">
        <div class="field"><label for="maintenance-note">${label('Maintenance note')}</label><textarea id="maintenance-note" name="note" rows="2" minlength="3" maxlength="300" required></textarea></div>
        <button class="button outline" name="paused" value="${!station.maintenance}">${label(station.maintenance?'End maintenance':'Start maintenance')}</button></form>
      <form data-station-form="configure" class="field-form"><fieldset><legend>${label('Sensors installed')}</legend>
        ${Object.keys(sensorNames).map(key => `<label><input type="checkbox" name="sensor_types" value="${key}"
          ${station.sensor_types?.includes(key)?'checked':''}> ${translatedSensor(key)}</label> `).join('')}</fieldset>
        <button class="button outline">${label('Save installed sensors')}</button></form>
      </details>` : ''}
    </section>`;
}

export function mountStationOperations(root, station, feedback, refresh) {
  async function send(button, payload) {
    if (!await confirmAction(tr('Confirm station change'), button.textContent.trim())) return;
    busy(button,true,tr('Saving…'));
    try {
      await api('/api/stations/' + encodeURIComponent(station.id) + '/operations', { method:'POST', body:{ ...payload, confirmed:true } });
      notice(feedback,tr('Station updated.')); await refresh();
    } catch (error) { notice(feedback,error.message,'error'); } finally { busy(button,false); }
  }
  root.querySelectorAll('[data-alert-action]').forEach(button => button.addEventListener('click', () => {
    void send(button,{ action:button.dataset.alertAction, alert_id:button.dataset.alertId });
  }));
  root.querySelectorAll('form[data-station-form]').forEach(form => form.addEventListener('submit', event => {
    event.preventDefault();
    const data = new FormData(form);
    const action = form.dataset.stationForm;
    const payload = action === 'configure' ? { sensor_types:data.getAll('sensor_types') } : action === 'maintenance'
      ? { paused:event.submitter.value === 'true', note:data.get('note') }
      : { sensor_type:data.get('sensor_type'), low:Number(data.get('low')), high:Number(data.get('high')) };
    void send(event.submitter || form.querySelector('button'), { action,...payload });
  }));
}
