import { Fragment, createElement, useSyncExternalStore } from 'react'

/* Language and time zone for the whole interface.
 *
 * Screens are written in English. The build step in i18n/plugin.js wraps their text in _tx and _ts below,
 * which look it up in src/locales/<language>.json. Text without a translation stays in English;
 * `npm run i18n` lists what is missing. The keyed dictionaries in this file hold the navigation and
 * public pages.
 */

// Offer a language only when its file in src/locales is complete (`npm run i18n` checks it).
export const LANGUAGES = [
  { key: 'en', label: 'English' },
  { key: 'hi', label: 'हिन्दी' },
  { key: 'ta', label: 'தமிழ்' },
]

const en = {
  'nav.dashboard': 'Dashboard',
  'nav.projects': 'Projects',
  'nav.roadmap': 'Roadmap',
  'nav.calendar': 'Calendar',
  'nav.myIssues': 'My issues',
  'nav.portfolio': 'Portfolio',
  'nav.workload': 'Workload',
  'nav.timesheet': 'Timesheet',
  'nav.chat': 'Chat',
  'nav.users': 'Users',
  'nav.billing': 'Billing',
  'nav.settings': 'Workspace settings',
  'nav.support': 'Help and support',
  'nav.owner': 'Owner console',
  'nav.trash': 'Recycle bin',
  'nav.collapse': 'Collapse',
  'nav.signOut': 'Sign out',
  'nav.groupInsight': 'Insight',
  'nav.groupManage': 'Manage',
  'top.search': 'Search projects and issues…',
  'top.commands': 'Commands',
  'auth.welcome': 'Welcome back',
  'auth.welcomeSub': 'Sign in to keep your projects moving.',
  'auth.username': 'Username or email',
  'auth.password': 'Password',
  'auth.signIn': 'Sign in',
  'auth.forgot': 'Forgot your password?',
  'auth.workspace': 'Workspace ID',
  'auth.findWorkspace': 'Forgot your workspace ID?',
  'auth.new': 'New here?',
  'auth.create': 'Create a workspace',
  'auth.createTitle': 'Create your workspace',
  'auth.company': 'Company or team name',
  'auth.yourName': 'Your name',
  'auth.email': 'Work email',
  'auth.usernameOnly': 'Username',
  'auth.start': 'Start free trial',
  'auth.have': 'Already have an account?',
  'auth.agree': 'I agree to the',
  'auth.terms': 'terms of service',
  'auth.and': 'and the',
  'auth.privacy': 'privacy policy',
  'land.signIn': 'Sign in',
  'land.start': 'Start free trial',
  'land.pricing': 'Pricing',
  'land.features': 'Features',
  'land.noCard': 'No payment details needed.',
  'land.everything': 'Everything a team needs to deliver',
  'land.plansTitle': 'Simple pricing, per user',
  'land.perUserMonth': 'per user / month',
  'land.ready': 'Ready to try it with your team?',
  'common.language': 'Language',
  'common.timezone': 'Time zone',
}

const dictionaries = {
  en,
  hi: {
    'nav.dashboard': 'डैशबोर्ड', 'nav.projects': 'प्रोजेक्ट', 'nav.roadmap': 'रोडमैप', 'nav.calendar': 'कैलेंडर',
    'nav.myIssues': 'मेरे इश्यू', 'nav.portfolio': 'पोर्टफ़ोलियो', 'nav.workload': 'वर्कलोड', 'nav.timesheet': 'टाइमशीट',
    'nav.chat': 'चैट', 'nav.users': 'उपयोगकर्ता', 'nav.billing': 'बिलिंग', 'nav.settings': 'वर्कस्पेस सेटिंग', 'nav.support': 'सहायता', 'nav.owner': 'ओनर कंसोल',
    'nav.trash': 'रीसायकल बिन', 'nav.collapse': 'छोटा करें', 'nav.signOut': 'साइन आउट', 'nav.groupInsight': 'विश्लेषण', 'nav.groupManage': 'प्रबंधन',
    'top.search': 'प्रोजेक्ट और इश्यू खोजें…', 'top.commands': 'कमांड',
    'auth.welcome': 'वापसी पर स्वागत है', 'auth.welcomeSub': 'अपने प्रोजेक्ट आगे बढ़ाने के लिए साइन इन करें।',
    'auth.username': 'उपयोगकर्ता नाम या ईमेल', 'auth.password': 'पासवर्ड', 'auth.signIn': 'साइन इन', 'auth.forgot': 'पासवर्ड भूल गए?',
    'auth.workspace': 'वर्कस्पेस आईडी', 'auth.findWorkspace': 'वर्कस्पेस आईडी भूल गए?',
    'auth.new': 'नए हैं?', 'auth.create': 'वर्कस्पेस बनाएँ', 'auth.createTitle': 'अपना वर्कस्पेस बनाएँ',
    'auth.company': 'कंपनी या टीम का नाम', 'auth.yourName': 'आपका नाम', 'auth.email': 'कार्य ईमेल', 'auth.usernameOnly': 'उपयोगकर्ता नाम',
    'auth.start': 'मुफ़्त ट्रायल शुरू करें', 'auth.have': 'पहले से खाता है?', 'auth.agree': 'मैं सहमत हूँ:',
    'auth.terms': 'सेवा की शर्तें', 'auth.and': 'और', 'auth.privacy': 'गोपनीयता नीति',
    'land.signIn': 'साइन इन', 'land.start': 'मुफ़्त ट्रायल शुरू करें', 'land.pricing': 'मूल्य', 'land.features': 'सुविधाएँ',
    'land.noCard': 'भुगतान विवरण की ज़रूरत नहीं।', 'land.everything': 'टीम को काम पूरा करने के लिए जो कुछ चाहिए',
    'land.plansTitle': 'सरल मूल्य, प्रति उपयोगकर्ता', 'land.perUserMonth': 'प्रति उपयोगकर्ता / माह', 'land.ready': 'अपनी टीम के साथ आज़माने के लिए तैयार?',
    'common.language': 'भाषा', 'common.timezone': 'समय क्षेत्र',
  },
  ta: {
    'nav.dashboard': 'முகப்புப் பலகை', 'nav.projects': 'திட்டங்கள்', 'nav.roadmap': 'வழித்திட்டம்', 'nav.calendar': 'நாட்காட்டி',
    'nav.myIssues': 'என் சிக்கல்கள்', 'nav.portfolio': 'தொகுப்பு', 'nav.workload': 'பணிச்சுமை', 'nav.timesheet': 'நேரத்தாள்',
    'nav.chat': 'அரட்டை', 'nav.users': 'பயனர்கள்', 'nav.billing': 'கட்டணம்', 'nav.settings': 'பணியிட அமைப்புகள்', 'nav.support': 'உதவி', 'nav.owner': 'உரிமையாளர் பலகம்',
    'nav.trash': 'மறுசுழற்சித் தொட்டி', 'nav.collapse': 'சுருக்கு', 'nav.signOut': 'வெளியேறு', 'nav.groupInsight': 'பகுப்பாய்வு', 'nav.groupManage': 'நிர்வாகம்',
    'top.search': 'திட்டங்கள், சிக்கல்களைத் தேடு…', 'top.commands': 'கட்டளைகள்',
    'auth.welcome': 'மீண்டும் வரவேற்கிறோம்', 'auth.welcomeSub': 'உங்கள் திட்டங்களைத் தொடர உள்நுழையவும்.',
    'auth.username': 'பயனர்பெயர் அல்லது மின்னஞ்சல்', 'auth.password': 'கடவுச்சொல்', 'auth.signIn': 'உள்நுழை', 'auth.forgot': 'கடவுச்சொல் மறந்துவிட்டதா?',
    'auth.workspace': 'பணியிட ஐடி', 'auth.findWorkspace': 'பணியிட ஐடி மறந்துவிட்டதா?',
    'auth.new': 'புதியவரா?', 'auth.create': 'பணியிடம் உருவாக்கு', 'auth.createTitle': 'உங்கள் பணியிடத்தை உருவாக்குங்கள்',
    'auth.company': 'நிறுவனம் அல்லது குழுவின் பெயர்', 'auth.yourName': 'உங்கள் பெயர்', 'auth.email': 'பணி மின்னஞ்சல்', 'auth.usernameOnly': 'பயனர்பெயர்',
    'auth.start': 'இலவச சோதனையைத் தொடங்கு', 'auth.have': 'ஏற்கனவே கணக்கு உள்ளதா?', 'auth.agree': 'நான் ஒப்புக்கொள்கிறேன்:',
    'auth.terms': 'சேவை விதிமுறைகள்', 'auth.and': 'மற்றும்', 'auth.privacy': 'தனியுரிமைக் கொள்கை',
    'land.signIn': 'உள்நுழை', 'land.start': 'இலவச சோதனையைத் தொடங்கு', 'land.pricing': 'விலை', 'land.features': 'அம்சங்கள்',
    'land.noCard': 'கட்டண விவரங்கள் தேவையில்லை.', 'land.everything': 'ஒரு குழு பணியை முடிக்கத் தேவையான அனைத்தும்',
    'land.plansTitle': 'எளிய விலை, ஒரு பயனருக்கு', 'land.perUserMonth': 'ஒரு பயனருக்கு / மாதம்', 'land.ready': 'உங்கள் குழுவுடன் முயற்சிக்கத் தயாரா?',
    'common.language': 'மொழி', 'common.timezone': 'நேர மண்டலம்',
  },
}

const read = (key) => {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

let language = dictionaries[read('pm_lang')] ? read('pm_lang') : 'en'
let timeZone = read('pm_tz')
const listeners = new Set()

const validZone = (zone) => {
  if (!zone) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })
    return true
  } catch {
    return false
  }
}
if (!validZone(timeZone)) timeZone = ''

/** Apply a person's choices (or the workspace default for the time zone). */
export function setLocale({ language: nextLanguage, timeZone: nextZone }) {
  const lang = dictionaries[nextLanguage] ? nextLanguage : language
  const zone = nextZone === undefined ? timeZone : validZone(nextZone) ? nextZone : ''
  if (lang === language && zone === timeZone) return
  const changed = lang !== language
  const previous = language
  language = lang
  timeZone = zone
  try {
    localStorage.setItem('pm_lang', language)
    localStorage.setItem('pm_tz', timeZone)
  } catch {
    /* storage unavailable */
  }
  // Labels are read once when the app starts, so a new language starts it again.
  if (changed && read('pm_lang') === language) {
    window.location.reload()
    return
  }
  if (changed) language = previous // storage is blocked: the choice cannot be kept
  listeners.forEach((fn) => fn())
}

export const getLanguage = () => language
export const getTimeZone = () => timeZone

/** Options for toLocale*String so every instant is shown in the chosen language and zone. */
export const localeTag = () => (language === 'en' ? undefined : language)
export const withZone = (options = {}) => (timeZone ? { ...options, timeZone } : options)

export const t = (key) => dictionaries[language]?.[key] ?? en[key] ?? key

const subscribe = (fn) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** Re-renders the component when the language or time zone changes; returns the translate function. */
export function useT() {
  useSyncExternalStore(subscribe, () => `${language}|${timeZone}`)
  return t
}

export function timeZones() {
  try {
    return Intl.supportedValuesOf('timeZone')
  } catch {
    return ['UTC', 'Asia/Kolkata', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'Australia/Sydney']
  }
}

/* ───────────── Text of the screens ───────────── */

const files = import.meta.glob('./locales/*.json')
let ui = {}
let server = {}

/** Called once, before the app is loaded. */
export async function loadLanguage() {
  document.documentElement.lang = language
  if (language === 'en') return
  try {
    const { default: data } = await files[`./locales/${language}.json`]()
    ui = data.ui
    server = data.server
  } catch {
    /* offline or missing: stay in English */
  }
}

const SLOT = /\{(\d+)\}/
const shown = (value) => (value == null || typeof value === 'boolean' ? '' : value)

/** Text in code: returns a string. */
export function _ts(message, args) {
  const key = message.trim()
  const found = ui[key]
  const text = found ? message.replace(key, () => found) : message
  return args ? text.split(SLOT).map((part, n) => (n % 2 ? shown(args[part]) : part)).join('') : text
}

/** Text on a screen, with values or elements in it. */
export function _tx(message, args) {
  if (!args) return ui[message] || message
  if (args.every((a) => a == null || typeof a !== 'object')) return _ts(message, args)
  return createElement(Fragment, null, ...(ui[message] || message).split(SLOT).map((part, n) => (n % 2 ? args[part] : part)))
}

let patterns = null
// 'feature “Checkout”': only the first word is ours.
const named = (value) => server[value] || value.replace(/^(feature|module|milestone|release)(?= “)/, (word) => server[word] || word)

/** A message written by the server (an error, a notification, an activity line). */
export function fromServer(text) {
  if (!text || language === 'en') return text
  if (server[text]) return server[text]
  patterns ??= Object.keys(server).filter((k) => SLOT.test(k)).sort((a, b) => b.replace(/\{\d+\}/g, '').length - a.replace(/\{\d+\}/g, '').length)
    .map((k) => [new RegExp(`^${k.split(SLOT).map((p, n) => (n % 2 ? '([\\s\\S]*?)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`), k])
  for (const [pattern, key] of patterns) {
    const match = pattern.exec(text)
    // Values keep their own words, except the names of stages, roles and the like.
    if (match) return server[key].split(SLOT).map((part, n) => (n % 2 ? named(match[Number(part) + 1]) : part)).join('')
  }
  return text
}
