/* Marks every piece of interface text for translation while the app is being built.
 *
 * Screens are written in plain English. This Babel plugin finds text between tags, text attributes and
 * text literals, and wraps them in a lookup: <b>Save {name}</b> becomes <b>{_tx("Save {0}", [name])}</b>.
 * Only text written in the code is ever looked up, so names, titles and messages people type are never
 * touched. Text without a translation simply stays in English.
 *
 * To keep something in English: translate="no" on an element, or a "i18n-ignore" comment at the top of a file.
 */
import path from 'node:path'

const LETTERS = /\p{L}{2,}/u
const PLAIN_ATTRS = new Set('className style type key to href src role name id htmlFor rel target method d viewBox pattern autoComplete inputMode accept fill stroke transform points markerEnd translate lang section size variant kind tab as mode color field align step refX orient loading'.split(' '))
const PLAIN_KEYS = new Set('key type icon method color className style id role kind path to href field code variant behavior block fontFamily value tab section'.split(' '))
const PLAIN_CALLS = new Set('inContext api apiAll fetch includes startsWith endsWith indexOf split replace replaceAll test match get set has delete append addEventListener removeEventListener querySelector querySelectorAll closest getItem setItem removeItem matchMedia createElement getContext setProperty getPropertyValue import readPref setAttribute getAttribute toLocaleString toLocaleDateString toLocaleTimeString localeCompare warn error'.split(' '))
// Single words are usually keys. These are shown when they stand inside a longer text.
const WORDS = new Set('issue issues row rows user users day days month year session sessions feature features milestone milestones mention mentions is are today tomorrow remaining hidden shown on off'.split(' '))
const COMPARE = new Set(['===', '!==', '==', '!=', 'in', 'instanceof'])

const cleanJsxText = (value) => {
  const lines = value.split(/\r\n|\n|\r/)
  let last = 0
  lines.forEach((line, n) => { if (/[^ \t]/.test(line)) last = n })
  let out = ''
  lines.forEach((line, n) => {
    let text = line.replace(/\t/g, ' ')
    if (n > 0) text = text.replace(/^ +/, '')
    if (n < lines.length - 1) text = text.replace(/ +$/, '')
    if (text) out += n === last ? text : `${text} `
  })
  return out
}

export default function i18nPlugin({ types: t }, { onMessage } = {}) {
  const callee = (node) => (t.isMemberExpression(node.callee) ? node.callee.property.name : node.callee.name || (node.callee.type === 'Import' ? 'import' : ''))

  /** Is this literal shown to people, rather than being a key, a class name or a request? */
  const isPlain = (path) => {
    let child = path
    for (let p = path.parentPath; p; child = p, p = p.parentPath) {
      const n = p.node
      if (p.isJSXAttribute()) return PLAIN_ATTRS.has(n.name.name) || /^data-(?!label$)/.test(n.name.name || '')
      if (p.isJSXElement() || p.isFunction() || p.isProgram()) return false
      if (p.isImportDeclaration() || p.isExportNamedDeclaration() && n.source || p.isDirective()) return true
      if (p.isObjectProperty()) { if (child.key === 'key' && !n.computed) return true; if (PLAIN_KEYS.has(n.key.name)) return true }
      if (p.isMemberExpression() && child.key === 'property') return true
      if (p.isBinaryExpression() && COMPARE.has(n.operator)) return true
      if (p.isSwitchCase() && child.key === 'test') return true
      if (p.isTaggedTemplateExpression()) return true
      if (p.isNewExpression() && !/Error$/.test(n.callee.name || '')) return true
      if (p.isCallExpression() && child.key !== 'callee' && (PLAIN_CALLS.has(callee(n)) || /^_t[xs]$/.test(callee(n)))) return true
    }
    return false
  }
  const ignored = (path) => path.findParent((p) => p.isJSXElement() && (['code', 'kbd', 'pre', 'style', 'svg'].includes(p.node.openingElement.name.name) ||
    p.node.openingElement.attributes.some((a) => a.name?.name === 'translate' && a.value?.value === 'no')))
  const inJsxChild = (path) => {
    for (let p = path.parentPath; p; p = p.parentPath) {
      if (p.isJSXExpressionContainer()) return !p.parentPath.isJSXAttribute()
      if (!p.isConditionalExpression() && !p.isLogicalExpression()) return false
    }
    return false
  }
  const inTemplate = (path) => {
    for (let p = path.parentPath; p; p = p.parentPath) {
      if (p.isTemplateLiteral()) return true
      if (!p.isConditionalExpression() && !p.isLogicalExpression()) return false
    }
    return false
  }
  const looksLikeText = (s) => /^e\.g\. /.test(s) || LETTERS.test(s) && !/[{}]|^[/#.]|^https?:|^\w+\/\w+$|^var\(/.test(s) && (/^[^\p{L}]*\p{Lu}.*\p{Ll}/su.test(s) || /\p{L}{2,}[,.:;!?…]* \S/u.test(s))

  const use = (state, name, message, args) => {
    state.used.add(name)
    onMessage?.(message, state.file.opts.filename)
    return t.callExpression(t.identifier(name), [t.stringLiteral(message), ...(args?.length ? [t.arrayExpression(args)] : [])])
  }

  const translateChildren = (path, state) => {
    const { children } = path.node
    if (!children.some((c) => t.isJSXText(c) && LETTERS.test(c.value))) return
    if (ignored(path) || path.isJSXElement() && ignored(path.get('openingElement'))) return
    // Text, and everything between it, in order.
    const parts = []
    const text = (s) => { const last = parts[parts.length - 1]; if (typeof last === 'string') parts[parts.length - 1] += s; else if (s) parts.push(s) }
    for (const c of children) {
      if (t.isJSXText(c)) text(cleanJsxText(c.value))
      else if (t.isJSXExpressionContainer(c) && t.isStringLiteral(c.expression)) text(c.expression.value)
      else if (!(t.isJSXExpressionContainer(c) && t.isJSXEmptyExpression(c.expression))) parts.push(c)
    }
    // "3 open · 2 done" is two messages; the dot is only a separator.
    const segments = [[]]
    for (const part of parts) {
      if (typeof part !== 'string') { segments[segments.length - 1].push(part); continue }
      part.split(/(\s*[·•]\s*)/).forEach((piece, n) => {
        if (n % 2) { segments.push(piece, []) } else if (piece) segments[segments.length - 1].push(piece)
      })
    }
    const isElement = (c) => t.isJSXElement(c) || t.isJSXFragment(c) || (t.isJSXExpressionContainer(c) && (t.isLogicalExpression(c.expression, { operator: '&&' }) || (t.isConditionalExpression(c.expression) && [c.expression.consequent, c.expression.alternate].some((x) => t.isJSXElement(x) || t.isJSXFragment(x)))))
    const plain = (s) => t.jsxExpressionContainer(t.stringLiteral(s))
    const out = []
    for (const segment of segments) {
      if (typeof segment === 'string') { out.push(plain(segment)); continue }
      if (!segment.some((p) => typeof p === 'string' && LETTERS.test(p))) { out.push(...segment.map((p) => (typeof p === 'string' ? plain(p) : p))); continue }
      const isEdge = (p) => (typeof p === 'string' ? !p.trim() : isElement(p))
      let from = 0
      let to = segment.length
      while (isEdge(segment[from])) from += 1
      while (isEdge(segment[to - 1])) to -= 1
      const middle = segment.slice(from, to)
      const lead = typeof middle[0] === 'string' ? middle[0].match(/^\s*/)[0] : ''
      const lastPart = middle[middle.length - 1]
      const tail = typeof lastPart === 'string' ? lastPart.match(/\s*$/)[0] : ''
      const args = []
      const message = middle.map((p) => (typeof p === 'string' ? p : `{${args.push(t.isJSXExpressionContainer(p) ? p.expression : p) - 1}}`)).join('').trim()
      out.push(...segment.slice(0, from).map((p) => (typeof p === 'string' ? plain(p) : p)))
      if (lead) out.push(plain(lead))
      out.push(t.jsxExpressionContainer(use(state, '_tx', message, args)))
      if (tail) out.push(plain(tail))
      out.push(...segment.slice(to).map((p) => (typeof p === 'string' ? plain(p) : p)))
    }
    path.node.children = out
  }

  return {
    name: 'trackly-i18n',
    visitor: {
      Program: {
        enter(path, state) {
          state.used = new Set()
          const file = state.file.opts.filename || ''
          if (/node_modules|i18n\.js$|main\.jsx$/.test(file) || path.parent.comments?.slice(0, 2).some((c) => /i18n-ignore/.test(c.value))) { path.skip(); return }
          // Before React's own transforms see the tree.
          path.traverse({
            CallExpression(p) {
              const [text, context] = p.node.arguments
              if (callee(p.node) === 'inContext' && t.isStringLiteral(text) && t.isStringLiteral(context)) onMessage?.(`${text.value} (${context.value})`, state.file.opts.filename)
            },
            StringLiteral(p) {
              const s = p.node.value
              if (p.node.done || isPlain(p) || ignored(p)) return
              if (!(looksLikeText(s) || (inJsxChild(p) && /^\p{L}{2,}/u.test(s)) || (WORDS.has(s) && inTemplate(p)))) return
              if (p.parentPath.isJSXExpressionContainer() && !p.parentPath.parentPath.isJSXAttribute()) return // joined with the text around it
              const call = use(state, '_ts', s.trim())
              if (s !== s.trim()) call.arguments[0] = t.stringLiteral(s)
              p.replaceWith(p.parentPath.isJSXAttribute() ? t.jsxExpressionContainer(call) : call)
              p.skip()
            },
            TemplateLiteral: {
              exit(p) {
                const parts = p.node.quasis.map((q) => q.value.cooked)
                const all = parts.join(' ')
                if (!p.node.expressions.length || isPlain(p) || ignored(p) || /[{}]/.test(all) || /^[/#.]|^https?:|^\w+\/|=|\/api\//.test(parts[0]) || !/\p{L}{3,} |\p{Lu}\p{Ll}| \p{L}{2,}/u.test(all)) return
                const message = parts.map((s, n) => (n ? `{${n - 1}}${s}` : s)).join('')
                const call = use(state, '_ts', message.trim(), p.node.expressions)
                call.arguments[0] = t.stringLiteral(message)
                p.replaceWith(call)
                p.skip()
              },
            },
            JSXElement: { exit: (p) => translateChildren(p, state) },
            JSXFragment: { exit: (p) => translateChildren(p, state) },
          })
          if (state.used.size) {
            const src = file.slice(0, file.lastIndexOf(`${path_sep}src${path_sep}`) + 5)
            let from = path_relative(file, `${src}i18n.js`)
            if (!from.startsWith('.')) from = `./${from}`
            path.unshiftContainer('body', t.importDeclaration([...state.used].map((n) => t.importSpecifier(t.identifier(n), t.identifier(n))), t.stringLiteral(from)))
          }
        },
      },
    },
  }
}

const path_sep = path.sep
const path_relative = (file, target) => path.relative(path.dirname(file), target).split(path.sep).join('/')
