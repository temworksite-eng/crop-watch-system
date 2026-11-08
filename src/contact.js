import { dataOf, HttpError } from './errors.js';

export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 40 || /[^+\d ()-]/.test(value)) return null;
  let phone = value.replace(/[ ()-]/g, '');
  if (/^09\d{9}$/.test(phone)) phone = '+63' + phone.slice(1);
  else if (/^639\d{9}$/.test(phone)) phone = '+' + phone;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}

export const phoneHelp = 'Enter a Philippine mobile number such as 09XXXXXXXXX, or an international number beginning with +.';
export async function requireContact(req, res, next) {
  const preferences = dataOf(await req.db.from('account_preferences').select('phone').eq('profile_id', req.actor.id).maybeSingle());
  if (!normalizePhone(preferences?.phone)) throw new HttpError(422, 'Add your contact phone number in Account settings before continuing.', { contact_required: '/account?required=phone' });
  next();
}
