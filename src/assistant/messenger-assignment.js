import { randomUUID } from 'node:crypto';
import { mutationData } from '../errors.js';
import { isUuid } from '../validation.js';
import { reportReference } from '../../public/assets/conversation-actions.js';

const choice = (title, payload) => ({ content_type: 'text', title: Array.from(title).slice(0,20).join(''), payload });
const matchId = /^(?:tech|confirm_assign):([0-9a-f-]{36})$/i;

export function assignmentRequest(text, control) {
  return /^assign(?::\d{1,12})?$/i.test(control || '') || control === 'cancel_assign'
    || matchId.test(control || '') || /^assign(?: a)?(?: technician)?(?: to)?(?: CW-\d{1,12})?[ .!?]*$/i.test(text);
}

export async function messengerAssignment({ service, context, args, time, typed, control, session, apply }) {
  const { actor, role, state } = context;
  const previous = state?.assignCase;
  if (!actor || role !== 'administrator' || context.guest) {
    return apply({ state: session, message: 'Connect an administrator account to assign a technician.',
      choices: [choice('Connect account', 'link')] });
  }
  if (control === 'cancel_assign') return apply({ state: session, message: 'Assignment canceled.' });

  const picked = control?.match(matchId)?.[1]?.toLowerCase();
  if (picked && !isUuid(picked)) return apply({ state: session, message: 'This selection is unavailable. Open the report again.' });
  if (control?.startsWith('confirm_assign:') && picked) {
    const result = await service.rpc('cw_messenger_confirm_assignment', {
      ...args, p_at: time, p_challenge: picked,
    });
    if (!result.error) return result.data;
    if (['CW409','P0002','22023','42501'].includes(result.error.code)) {
      return apply({ state: session, message: result.error.message || 'This assignment is unavailable. Open the current report and try again.' });
    }
    return mutationData(result);
  }
  if (control?.startsWith('tech:') && picked) {
    const technician = previous?.technicians?.find(item => item.id === picked);
    if (!technician || previous.actor !== actor || Date.parse(previous.expires) <= Date.now()) {
      return apply({ state: session, message: 'This technician selection expired. Send “assign” with the report reference again.' });
    }
    const challenge = randomUUID();
    const needsReview = previous.status === 'Submitted';
    return apply({ state: { ...session, assignCase: {
      id: previous.id, actor, expires: previous.expires, challenge, review: needsReview, technician: picked,
    } }, message: (needsReview ? 'Start review and assign ' : 'Assign ') + previous.reference + ' to ' + technician.full_name + '?',
    cases: [previous.id], choices: [choice('Confirm assignment','confirm_assign:'+challenge), choice('Cancel','cancel_assign')] });
  }

  const reference = reportReference(typed) || (control?.startsWith('assign:') ? 'CW-' + control.slice(7) : null);
  if (!reference) return apply({ state: session, message: 'Send “assign” followed by the report reference, such as “assign CW-1023”.' });
  const item = mutationData(await service.rpc('cw_messenger_assignment_choices', { p_actor: actor, p_reference: reference }));
  if (!item) return apply({ state: session, message: 'This report is unavailable. Check the reference and try again.' });
  const path = '/incidents/' + item.id + '#case-actions';
  if (item.assigned || !['Submitted','Under Review'].includes(item.status)) {
    return apply({ state: session, message: item.assigned ? 'A technician is already assigned. Open the report to manage this assignment.'
      : 'Assignment is unavailable at this report status.', path, cases: [item.id] });
  }
  if (!item.technicians.length) return apply({ state: session, message: 'No active technicians are available.', path, cases: [item.id] });
  return apply({ state: { ...session, assignCase: { ...item, actor, expires: new Date(Date.now()+10*60_000).toISOString() } },
    message: 'Choose a technician for ' + item.reference + '.', path, cases: [item.id],
    choices: [...item.technicians.map(technician => choice(technician.full_name,'tech:'+technician.id)), choice('Cancel','cancel_assign')] });
}
