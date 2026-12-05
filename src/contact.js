import { normalizePhone } from '../public/assets/phone.js';
import { dataOf, HttpError } from './errors.js';

export { normalizePhone };

export const phoneHelp = 'Enter a Philippine mobile number such as 09XXXXXXXXX, or an international number beginning with +.';
export async function requireContact(req, res, next) {
  const preferences = dataOf(await req.db.from('account_preferences').select('phone').eq('profile_id', req.actor.id).maybeSingle());
  if (!normalizePhone(preferences?.phone)) throw new HttpError(422, 'Add your contact phone number in Profile before continuing.', { contact_required: '/profile?required=phone' });
  next();
}
