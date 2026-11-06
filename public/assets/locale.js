const messages = {
  en: { home: 'Home', dashboard: 'Dashboard', report: 'Report an incident', reports: 'My Reports', notifications: 'Notifications',
    account: 'Account settings', knowledge: 'Knowledge Center', how: 'How It Works', signIn: 'Sign In', signOut: 'Sign out', register: 'Create Account', explore: 'Explore' },
  fil: { home: 'Panimula', dashboard: 'Buod', report: 'Mag-ulat ng insidente', reports: 'Mga Ulat Ko', notifications: 'Mga Abiso',
    account: 'Mga setting ng account', knowledge: 'Sentro ng Kaalaman', how: 'Paano Ito Gumagana', signIn: 'Mag-sign in', signOut: 'Mag-sign out', register: 'Gumawa ng account', explore: 'Tuklasin' },
  ceb: { home: 'Pasiuna', dashboard: 'Kinatibuk-ang tan-aw', report: 'Ireport ang insidente', reports: 'Akong mga Report', notifications: 'Mga Pahibalo',
    account: 'Mga setting sa account', knowledge: 'Sentro sa Kahibalo', how: 'Giunsa Kini Paggamit', signIn: 'Pag-sign in', signOut: 'Pag-sign out', register: 'Paghimo og account', explore: 'Susiha' },
};

export function label(key, language = 'en') {
  return messages[language]?.[key] ?? messages.en[key] ?? key;
}
