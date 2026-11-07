const messages = {
  en: { menu: 'Menu', reportShort: 'Report', review: 'Review Reports', queue: 'Queue', map: 'Monitoring Map', users: 'Manage Users', audit: 'Audit Log', areas: 'Reporting Areas', moreOptions: 'More options', primaryNavigation: 'Primary workspace actions', home: 'Home', dashboard: 'Dashboard', report: 'Report an incident', reports: 'My Reports', notifications: 'Notifications',
    account: 'Account settings', knowledge: 'Knowledge Center', how: 'How It Works', signIn: 'Sign In', signOut: 'Sign out', register: 'Create Account', explore: 'Explore' },
  fil: { menu: 'Menu', reportShort: 'Mag-ulat', review: 'Suriin ang mga Ulat', queue: 'Mga Ulat', map: 'Mapa ng mga Ulat', users: 'Mga Account', audit: 'Tala ng mga Pagbabago', areas: 'Mga Lugar', moreOptions: 'Iba pang pagpipilian', primaryNavigation: 'Pangunahing gawain', home: 'Panimula', dashboard: 'Buod', report: 'Mag-ulat ng insidente', reports: 'Mga Ulat Ko', notifications: 'Mga Abiso',
    account: 'Mga setting ng account', knowledge: 'Sentro ng Kaalaman', how: 'Paano Ito Gumagana', signIn: 'Mag-sign in', signOut: 'Mag-sign out', register: 'Gumawa ng account', explore: 'Tuklasin' },
  ceb: { menu: 'Menu', reportShort: 'Ireport', review: 'Susihon ang mga Report', queue: 'Mga Report', map: 'Mapa sa mga Report', users: 'Mga Account', audit: 'Talaan sa mga Kausaban', areas: 'Mga Dapit', moreOptions: 'Ubang kapilian', primaryNavigation: 'Pangunang mga buluhaton', home: 'Pasiuna', dashboard: 'Kinatibuk-ang tan-aw', report: 'Ireport ang insidente', reports: 'Akong mga Report', notifications: 'Mga Pahibalo',
    account: 'Mga setting sa account', knowledge: 'Sentro sa Kahibalo', how: 'Giunsa Kini Paggamit', signIn: 'Pag-sign in', signOut: 'Pag-sign out', register: 'Paghimo og account', explore: 'Susiha' },
};

export function label(key, language = 'en') {
  return messages[language]?.[key] ?? messages.en[key] ?? key;
}
