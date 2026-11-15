export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 40 || /[^+\d ()-]/.test(value)) return null;
  let phone=value.replace(/[ ()-]/g,'');
  if (/^09\d{9}$/.test(phone)) phone='+63'+phone.slice(1);
  else if (/^639\d{9}$/.test(phone)) phone='+'+phone;
  return /^\+[1-9]\d{7,14}$/.test(phone)?phone:null;
}
