import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'

const DIR_WHERE_RE = /:where\(\s*\[dir=['"]?(ltr|rtl)['"]?\]\s*,\s*\[dir=['"]?\1['"]?\]\s*\*\s*\)/

/** Split a CSS selector list by top-level commas (ignoring commas inside parentheses/brackets). */
function splitSelectorList(selector) {
  const parts = []
  let depth = 0
  let current = ''
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i]
    if (ch === '(' || ch === '[') depth++
    else if ((ch === ')' || ch === ']') && depth > 0) depth--
    else if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
      continue
    }
    current += ch
  }
  if (current.trim()) parts.push(current.trim())
  return parts
}

/**
 * Ensures compatibility with Android 10 WebViews (Chrome 74-98):
 * 1. Rewrites Tailwind's `:where(...)` selectors in Preflight and `ltr:`/`rtl:`
 *    variants into plain selectors supported before Chrome 88.
 * 2. Adds a `vh` fallback before any `dvh` declaration for Chrome < 108.
 */
const androidWebViewCompatPlugin = () => ({
  postcssPlugin: 'koma-android-webview-compat',
  Declaration(decl) {
    if (!decl.value || !/\bdvh\b/.test(decl.value)) return
    const fallbackValue = decl.value.replace(/\bdvh\b/g, 'vh')
    const prev = decl.prev()
    if (prev && prev.type === 'decl' && prev.prop === decl.prop && prev.value === fallbackValue) {
      return
    }
    decl.cloneBefore({ value: fallbackValue })
  },
  Rule(rule) {
    if (!rule.selector || !rule.selector.includes(':where(')) return
    const next = rule.selector
      .replace(/input:where\(\[type=['"]?(button|reset|submit)['"]?\]\)/g, "[type='$1']")
      .replace(/abbr:where\(\[title\]\)/g, 'abbr[title]')
      .replace(/\[hidden\]:where\(:not\(\[hidden=['"]?until-found['"]?\]\)\)/g, '[hidden]')

    if (!DIR_WHERE_RE.test(next)) {
      rule.selector = next
      return
    }

    rule.selector = splitSelectorList(next)
      .map((part) => {
        const match = DIR_WHERE_RE.exec(part)
        if (!match) return part
        const dir = match[1]
        const clean = part.replace(DIR_WHERE_RE, '')
        return clean.includes(' ')
          ? `[dir="${dir}"] ${clean}`
          : `[dir="${dir}"] ${clean}, ${clean}[dir="${dir}"]`
      })
      .join(', ')
  },
})
androidWebViewCompatPlugin.postcss = true

export default {
  plugins: [tailwindcss(), autoprefixer(), androidWebViewCompatPlugin()],
}
