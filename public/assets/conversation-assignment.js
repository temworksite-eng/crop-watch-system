import { newKey } from './ids.js';
import { api, busy, notice } from './ui.js';

export function mountAssignment(container, endpoint, onSaved) {
  const dialog = document.createElement('dialog');
  dialog.className = 'app-dialog';
  dialog.setAttribute('aria-labelledby', 'assign-report-heading');
  dialog.innerHTML = `<h2 id="assign-report-heading">Assign a technician</h2>
    <form data-find class="field">
      <label for="assign-reference">Find a report by reference</label>
      <div class="button-row">
        <input id="assign-reference" name="reference" placeholder="CW-1023" maxlength="15" pattern="[Cc][Ww]-[0-9]{1,12}">
        <button class="button outline">Find report</button>
      </div>
    </form>
    <form data-choose>
      <label class="field">Report<select name="report" required></select></label>
      <label class="field">Technician<select name="technician" required></select></label>
      <label class="field" data-note hidden>Reason for reassignment<textarea name="note" maxlength="1000"></textarea></label>
      <p data-status class="notice" role="status" hidden></p>
      <div class="button-row">
        <button type="button" data-close class="button outline">Close</button>
        <button type="submit" class="button primary">Assign technician</button>
      </div>
    </form>`;
  container.append(dialog);
  const find = dialog.querySelector('[data-find]');
  const form = dialog.querySelector('[data-choose]');
  const status = dialog.querySelector('[data-status]');
  const submit = form.querySelector('[type="submit"]');
  const note = form.querySelector('[data-note]');
  let cases = [];
  let key;
  let saving = false;
  let generation = 0;

  function update() {
    key = newKey();
    const report = cases.find(row => row.id === form.elements.report.value);
    const transfer = Boolean(report?.technician_id);
    note.hidden = !transfer;
    form.elements.note.required = transfer;
    submit.textContent = transfer ? 'Reassign technician' : report?.status === 'Submitted' ? 'Review and assign' : 'Assign technician';
    submit.disabled = !report?.assignable || !form.elements.technician.value;
  }

  async function fetchReports(reference = '') {
    const request = ++generation;
    cases = [];
    form.elements.report.disabled = true;
    form.elements.technician.disabled = true;
    notice(status, 'Checking reports and technicians…');
    submit.disabled = true;
    const findButton = find.querySelector('button');
    findButton.disabled = true;
    try {
      const query = reference ? '?reference=' + encodeURIComponent(reference) : '';
      const [result, directory] = await Promise.all([api(endpoint + '/cases' + query), api('/api/technicians')]);
      if (generation !== request || !dialog.open) return;
      cases = result.cases;
      form.elements.report.replaceChildren(new Option('Choose a report', ''), ...cases.map(item => {
        const option = new Option([item.reference_number,item.crop,item.status,item.technician_name].filter(Boolean).join(' · '), item.id);
        option.disabled = !item.assignable;
        return option;
      }));
      form.elements.technician.replaceChildren(new Option('Choose a technician', ''),
        ...directory.technicians.map(person => new Option(person.full_name,person.id)));
      form.elements.report.disabled = false;
      form.elements.technician.disabled = false;
      if (cases.filter(item=>item.assignable).length === 1) form.elements.report.value = cases.find(item=>item.assignable).id;
      notice(status, !cases.some(item=>item.assignable) ? 'No assignable report was found for this conversation participant.' : '');
      update();
    } catch (error) {
      if (generation === request && dialog.open) notice(status,error.message,'error');
    } finally { if (generation === request) findButton.disabled = false; }
  }

  find.onsubmit = event => {
    event.preventDefault();
    if (!saving) void fetchReports(find.elements.reference.value.trim());
  };
  form.oninput = update;
  dialog.querySelector('[data-close]').onclick = () => { if (!saving) dialog.close(); };
  dialog.addEventListener('cancel', event => { if (saving) event.preventDefault(); });
  form.onsubmit = async event => {
    event.preventDefault();
    if (saving || submit.disabled) return;
    const report = cases.find(item => item.id === form.elements.report.value);
    if (!report?.assignable) return;
    const body = { case_id: report.id, technician_id: form.elements.technician.value, expected: report.technician_id,
      key, review: report.status === 'Submitted', note: report.technician_id ? form.elements.note.value.trim() : '' };
    saving = true;
    const controls = [form.elements.report,form.elements.technician,form.elements.note,find.querySelector('button')];
    controls.forEach(control=>{control.disabled=true;});
    busy(submit,true,'Saving…');
    try {
      await api(endpoint + '/assign-case',{ method:'POST', body });
      dialog.close();
      onSaved('Technician assigned to ' + report.reference_number + '.');
    } catch (error) { notice(status,error.message,'error'); }
    finally {
      saving = false;
      controls.forEach(control=>{control.disabled=false;});
      busy(submit,false);
    }
  };
  return (reference = '') => {
    if (dialog.open) return;
    find.reset();
    form.reset();
    form.elements.report.replaceChildren(new Option('Choose a report',''));
    form.elements.technician.replaceChildren(new Option('Choose a technician',''));
    find.elements.reference.value = reference;
    dialog.showModal();
    void fetchReports(reference);
  };
}
