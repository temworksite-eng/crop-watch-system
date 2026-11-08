import { escapeHtml, roleLabels } from './ui.js';
export function avatar(person, className = '') {
  const name = person.full_name || 'CropWatch participant';
  const initials = name.trim().split(/\s+/).slice(0,2).map(word=>Array.from(word)[0]).join('');
  return `<span class="person-avatar ${className}" aria-hidden="true"><span>${escapeHtml(initials)}</span>${person.avatar_updated_at ? `<img src="/api/profiles/${encodeURIComponent(person.id)}/avatar?v=${encodeURIComponent(person.avatar_updated_at)}" alt="" loading="lazy">` : ''}</span>`;
}
export function personLink(person, fallback = 'Contact information unavailable') {
  if (!person) return `<span class="muted">${fallback}</span>`;
  return `<a class="person-link" href="/profiles/${encodeURIComponent(person.id)}">${avatar(person)}<span data-user-content>${escapeHtml(person.full_name)}</span></a>`;
}
export function phoneLinks(phone) {
  return phone ? `<span class="inline-contact"><a href="tel:${escapeHtml(phone)}" data-user-content>${escapeHtml(phone)}</a><a class="text-link sms-link" href="sms:${escapeHtml(phone)}">Text</a></span>` : '<span class="hint">Contact number unavailable</span>';
}
export function profileHeader(person, owner = false) {
  return `<section class="panel profile-header"><div class="profile-cover" aria-hidden="true"></div><div class="profile-identity">${avatar(person,'profile-avatar')}<div><p class="eyebrow">Profile</p><h1 data-user-content>${escapeHtml(person.full_name)}</h1><p>${escapeHtml(roleLabels[person.role])}</p></div>${owner ? '<a class="button primary" href="#profile-form" id="edit-profile">Edit profile</a>' : ''}</div></section>`;
}
