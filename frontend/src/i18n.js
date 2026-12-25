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
  { key: 'de', label: 'Deutsch' },
  { key: 'zh', label: '简体中文' },
  { key: 'ja', label: '日本語' },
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
  de: {
    'nav.dashboard': 'Dashboard',
    'nav.projects': 'Projekte',
    'nav.roadmap': 'Roadmap',
    'nav.calendar': 'Kalender',
    'nav.myIssues': 'Meine Vorgänge',
    'nav.portfolio': 'Portfolio',
    'nav.workload': 'Auslastung',
    'nav.timesheet': 'Zeiterfassung',
    'nav.chat': 'Chat',
    'nav.users': 'Benutzer',
    'nav.billing': 'Abrechnung',
    'nav.settings': 'Arbeitsbereich-Einstellungen',
    'nav.support': 'Hilfe und Support',
    'nav.owner': 'Inhaber-Konsole',
    'nav.trash': 'Papierkorb',
    'nav.collapse': 'Einklappen',
    'nav.signOut': 'Abmelden',
    'nav.groupInsight': 'Einblicke',
    'nav.groupManage': 'Verwalten',
    'top.search': 'Projekte und Vorgänge suchen…',
    'top.commands': 'Befehle',
    'auth.welcome': 'Willkommen zurück',
    'auth.welcomeSub': 'Melden Sie sich an, um Ihre Projekte voranzubringen.',
    'auth.username': 'Benutzername oder E-Mail',
    'auth.password': 'Passwort',
    'auth.signIn': 'Anmelden',
    'auth.forgot': 'Passwort vergessen?',
    'auth.workspace': 'Arbeitsbereichs-ID',
    'auth.findWorkspace': 'Arbeitsbereichs-ID vergessen?',
    'auth.new': 'Neu hier?',
    'auth.create': 'Arbeitsbereich erstellen',
    'auth.createTitle': 'Erstellen Sie Ihren Arbeitsbereich',
    'auth.company': 'Name von Firma oder Team',
    'auth.yourName': 'Ihr Name',
    'auth.email': 'Geschäftliche E-Mail',
    'auth.usernameOnly': 'Benutzername',
    'auth.start': 'Kostenlos testen',
    'auth.have': 'Sie haben bereits ein Konto?',
    'auth.agree': 'Ich akzeptiere die',
    'auth.terms': 'Nutzungsbedingungen',
    'auth.and': 'und die',
    'auth.privacy': 'Datenschutzerklärung',
    'land.signIn': 'Anmelden',
    'land.start': 'Kostenlos testen',
    'land.pricing': 'Preise',
    'land.features': 'Funktionen',
    'land.noCard': 'Keine Zahlungsdaten nötig.',
    'land.everything': 'Alles, was ein Team zum Liefern braucht',
    'land.plansTitle': 'Einfache Preise pro Benutzer',
    'land.perUserMonth': 'pro Benutzer / Monat',
    'land.ready': 'Bereit, es mit Ihrem Team zu testen?',
    'common.language': 'Sprache',
    'common.timezone': 'Zeitzone',
  },
  zh: {
    'nav.dashboard': '仪表盘',
    'nav.projects': '项目',
    'nav.roadmap': '路线图',
    'nav.calendar': '日历',
    'nav.myIssues': '我的事项',
    'nav.portfolio': '项目组合',
    'nav.workload': '工作负载',
    'nav.timesheet': '工时表',
    'nav.chat': '聊天',
    'nav.users': '用户',
    'nav.billing': '账单',
    'nav.settings': '工作区设置',
    'nav.support': '帮助与支持',
    'nav.owner': '所有者控制台',
    'nav.trash': '回收站',
    'nav.collapse': '收起',
    'nav.signOut': '登出',
    'nav.groupInsight': '洞察',
    'nav.groupManage': '管理',
    'top.search': '搜索项目和事项…',
    'top.commands': '命令',
    'auth.welcome': '欢迎回来',
    'auth.welcomeSub': '登录以继续推进你的项目。',
    'auth.username': '用户名或邮箱',
    'auth.password': '密码',
    'auth.signIn': '登录',
    'auth.forgot': '忘记密码？',
    'auth.workspace': '工作区 ID',
    'auth.findWorkspace': '忘记工作区 ID？',
    'auth.new': '新用户？',
    'auth.create': '创建工作区',
    'auth.createTitle': '创建你的工作区',
    'auth.company': '公司或团队名称',
    'auth.yourName': '你的姓名',
    'auth.email': '工作邮箱',
    'auth.usernameOnly': '用户名',
    'auth.start': '开始免费试用',
    'auth.have': '已有账户？',
    'auth.agree': '我同意',
    'auth.terms': '服务条款',
    'auth.and': '和',
    'auth.privacy': '隐私政策',
    'land.signIn': '登录',
    'land.start': '开始免费试用',
    'land.pricing': '价格',
    'land.features': '功能',
    'land.noCard': '无需付款信息。',
    'land.everything': '团队交付所需的一切',
    'land.plansTitle': '简单定价，按用户计费',
    'land.perUserMonth': '每用户 / 月',
    'land.ready': '准备好与团队一起试用了吗？',
    'common.language': '语言',
    'common.timezone': '时区',
  },
  ja: {
    'nav.dashboard': 'ダッシュボード',
    'nav.projects': 'プロジェクト',
    'nav.roadmap': 'ロードマップ',
    'nav.calendar': 'カレンダー',
    'nav.myIssues': '自分の課題',
    'nav.portfolio': 'ポートフォリオ',
    'nav.workload': 'ワークロード',
    'nav.timesheet': 'タイムシート',
    'nav.chat': 'チャット',
    'nav.users': 'ユーザー',
    'nav.billing': '請求',
    'nav.settings': 'ワークスペース設定',
    'nav.support': 'ヘルプとサポート',
    'nav.owner': 'オーナーコンソール',
    'nav.trash': 'ごみ箱',
    'nav.collapse': '折りたたむ',
    'nav.signOut': 'サインアウト',
    'nav.groupInsight': '分析',
    'nav.groupManage': '管理',
    'top.search': 'プロジェクトと課題を検索…',
    'top.commands': 'コマンド',
    'auth.welcome': 'おかえりなさい',
    'auth.welcomeSub': 'サインインしてプロジェクトを進めましょう。',
    'auth.username': 'ユーザー名またはメール',
    'auth.password': 'パスワード',
    'auth.signIn': 'サインイン',
    'auth.forgot': 'パスワードをお忘れですか？',
    'auth.workspace': 'ワークスペース ID',
    'auth.findWorkspace': 'ワークスペース ID をお忘れですか？',
    'auth.new': '初めてご利用ですか？',
    'auth.create': 'ワークスペースを作成',
    'auth.createTitle': 'ワークスペースを作成',
    'auth.company': '会社名またはチーム名',
    'auth.yourName': 'お名前',
    'auth.email': '仕事用メール',
    'auth.usernameOnly': 'ユーザー名',
    'auth.start': '無料トライアルを始める',
    'auth.have': 'すでにアカウントをお持ちですか？',
    'auth.agree': '同意します：',
    'auth.terms': '利用規約',
    'auth.and': '、',
    'auth.privacy': 'プライバシーポリシー',
    'land.signIn': 'サインイン',
    'land.start': '無料トライアルを始める',
    'land.pricing': '料金',
    'land.features': '機能',
    'land.noCard': '支払い情報は不要です。',
    'land.everything': 'チームの成果に必要なすべて',
    'land.plansTitle': 'ユーザー単位のシンプルな料金',
    'land.perUserMonth': 'ユーザー／月',
    'land.ready': 'チームで試してみませんか？',
    'common.language': '言語',
    'common.timezone': 'タイムゾーン',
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
/** "Dec 2026", in the order the chosen language uses (2026年12月). `month` counts from 0. */
export const monthYear = (year, month, style = 'short') =>
  new Date(Date.UTC(year, month, 1)).toLocaleDateString(language === 'en' ? 'en-GB' : language, { month: style, year: 'numeric', timeZone: 'UTC' })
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
  document.documentElement.lang = language === 'zh' ? 'zh-Hans' : language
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

/** One English word with two meanings: inContext('Open', 'status') uses the translation of "Open (status)". */
export const inContext = (text, context) => ui[`${text} (${context})`] || ui[text] || text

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
