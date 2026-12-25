/* Lists the text the app can show, and what is still missing in each language:  npm run i18n */
import { transformSync } from '@babel/core'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import plugin from './plugin.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []))

export function messages() {
  const found = new Map()
  for (const filename of walk(path.join(root, 'src'))) {
    transformSync(fs.readFileSync(filename, 'utf8'), {
      filename, configFile: false, babelrc: false, code: false, parserOpts: { plugins: ['jsx'] },
      plugins: [[plugin, { onMessage: (m) => found.has(m) || found.set(m, path.relative(root, filename)) }]],
    })
  }
  return found
}

// Text that is not words, is the same in every language, or only builds English grammar.
const NOT_WORDS = new Set(['Bearer {0}', '{0} KB', '{0} MB', 'Ctrl', 'Esc', 'nav-item {0}', 'Trackly', '(prefers-color-scheme: dark)', '{0}px', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'on is'])
const slots = (text) => new Set(text.match(/\{\d+\}/g) || [])

/** Problems per language: text with no translation, and translations with a value the English does not have. */
export function check() {
  const wanted = [...messages()].filter(([m]) => !NOT_WORDS.has(m) && !m.startsWith('color-mix('))
  const problems = []
  for (const file of fs.readdirSync(path.join(root, 'src/locales'))) {
    const { ui, server } = JSON.parse(fs.readFileSync(path.join(root, 'src/locales', file), 'utf8'))
    for (const [message, where] of wanted) if (!ui[message]) problems.push(`${file}  missing (${where}): ${message}`)
    for (const [key, text] of [...Object.entries(ui), ...Object.entries(server)]) {
      for (const slot of slots(text)) if (!slots(key).has(slot)) problems.push(`${file}  unknown ${slot}: ${key}`)
    }
  }
  return { count: wanted.length, problems }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { count, problems } = check()
  console.log(problems.length ? problems.join('\n') : `All ${count} texts are translated in every language.`)
  if (problems.length) process.exitCode = 1
}
