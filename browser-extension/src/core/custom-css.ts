/**
 * Lightweight, safe CSS scoping helper for built-in note.md themes and user
 * custom CSS inside the Shadow DOM reader surface.
 *
 * - Strips `@import` rules (no hidden remote stylesheet/font fetches).
 * - Neutralizes `</style>` / `<script` breakouts and legacy active CSS.
 * - Rewrites Typora / note.md root targets (`#write`, `:root`, `html`, `body`)
 *   to the reader's scoped container selector so Typora-style CSS works out of
 *   the box without leaking into the floating toolbar or TOC.
 */

const UNSAFE_CSS_RE = /(?:expression\s*\(|-moz-binding\s*:|behavior\s*:|<\s*\/\s*style|<\s*script)/i

export function stripUnsafeCssDirectives(css: string): string {
  if (!css) return ''
  let cleaned = css
    // Remove @import directives (remote fonts/stylesheets violate offline/CSP safety).
    .replace(/@import\b[^;{}]*(?:;|$)/gi, '')
    // Neutralize any HTML tag breakout attempts.
    .replace(/<\s*\/\s*style/gi, '/* blocked */')
    .replace(/<\s*script/gi, '/* blocked */')
  if (UNSAFE_CSS_RE.test(cleaned)) {
    cleaned = cleaned.replace(/(?:expression\s*\(|-moz-binding\s*:|behavior\s*:)/gi, '/* blocked */')
  }
  return cleaned
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (ch === '(' || ch === '[') depth++
    else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1)
    else if (ch === ',' && depth === 0) {
      parts.push(input.slice(start, i))
      start = i + 1
    }
  }
  parts.push(input.slice(start))
  return parts
}

function rewriteSelector(selector: string, editorScope: string, pageScope: string): string {
  const trimmed = selector.trim()
  if (!trimmed) return ''
  if (/^(?:from|to|\d+%)$/i.test(trimmed)) return trimmed

  // Exact root/page selector maps to the page surface (so `:root { background: #e8f0ea }` tints the whole page).
  if (/^(?::root|html|body)$/i.test(trimmed)) return pageScope
  if (trimmed === '#write') return editorScope

  // `#write ...` → `<editorScope> ...`
  if (/^#write(?=[\s>+~:.\[]|$)/.test(trimmed)) {
    return trimmed.replace(/^#write\b/, editorScope)
  }

  // `body ...` / `html ...` / `:root ...` → `<pageScope> ...`
  if (/^(?::root|html|body)(?=[\s>+~])/.test(trimmed)) {
    return trimmed.replace(/^(?::root|html|body)\b/, pageScope)
  }

  // Already scoped to our editor classes
  if (trimmed.startsWith(editorScope) || trimmed.startsWith(pageScope)) {
    return trimmed
  }

  return `${editorScope} ${trimmed}`
}

/**
 * Walk CSS blocks (preserving comments, strings, nested `@media` / `@supports`)
 * and rewrite every selector list cleanly.
 */
export function scopeCssRules(
  rawCss: string,
  editorScope = '.notemd-reader-root .moraya-editor',
  pageScope = '.notemd-reader-root',
): string {
  const css = stripUnsafeCssDirectives(rawCss)
  return rewriteBlock(css, editorScope, pageScope)
}

function rewriteBlock(css: string, editorScope: string, pageScope: string): string {
  let out = ''
  let i = 0
  const len = css.length

  while (i < len) {
    // Copy whitespace verbatim
    if (/\s/.test(css[i])) {
      out += css[i++]
      continue
    }
    // Preserve comments verbatim
    if (css[i] === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2)
      if (end === -1) {
        out += css.slice(i)
        break
      }
      out += css.slice(i, end + 2)
      i = end + 2
      continue
    }

    // Read prelude up to `{` or `;`
    const preludeStart = i
    let inString: string | null = null
    while (i < len) {
      const ch = css[i]
      if (inString) {
        if (ch === '\\') i += 2
        else if (ch === inString) { inString = null; i++ }
        else i++
        continue
      }
      if (ch === '"' || ch === "'") { inString = ch; i++; continue }
      if (ch === '/' && css[i + 1] === '*') {
        const end = css.indexOf('*/', i + 2)
        i = end === -1 ? len : end + 2
        continue
      }
      if (ch === '{' || ch === ';') break
      i++
    }

    if (i >= len) {
      out += css.slice(preludeStart)
      break
    }

    const prelude = css.slice(preludeStart, i)
    if (css[i] === ';') {
      out += prelude + ';'
      i++
      continue
    }

    // Find matching closing `}` for this `{`
    const bodyStart = i + 1
    let depth = 1
    i = bodyStart
    inString = null
    while (i < len && depth > 0) {
      const ch = css[i]
      if (inString) {
        if (ch === '\\') i += 2
        else if (ch === inString) { inString = null; i++ }
        else i++
        continue
      }
      if (ch === '"' || ch === "'") { inString = ch; i++; continue }
      if (ch === '/' && css[i + 1] === '*') {
        const end = css.indexOf('*/', i + 2)
        i = end === -1 ? len : end + 2
        continue
      }
      if (ch === '{') depth++
      else if (ch === '}') depth--
      i++
    }
    const bodyEnd = depth === 0 ? i - 1 : len
    const body = css.slice(bodyStart, bodyEnd)
    const trimmedPrelude = prelude.trim()

    if (trimmedPrelude.startsWith('@')) {
      const lower = trimmedPrelude.toLowerCase()
      if (lower.startsWith('@media') || lower.startsWith('@supports') || lower.startsWith('@layer') || lower.startsWith('@container')) {
        out += `${trimmedPrelude} {${rewriteBlock(body, editorScope, pageScope)}}`
      } else {
        // @keyframes, @font-face, @page — keep body untouched
        out += `${trimmedPrelude} {${body}}`
      }
    } else {
      const rewritten = splitTopLevelComma(trimmedPrelude)
        .map(sel => rewriteSelector(sel, editorScope, pageScope))
        .filter(Boolean)
        .join(', ')
      out += `${rewritten} {${body}}`
    }
  }

  return out
}

/**
 * Convert `@media (prefers-color-scheme: dark) { ... }` blocks into explicit
 * `[data-color-scheme="dark"]` scoped rules so users can toggle Light / Dark /
 * System independently of OS appearance.
 */
export function convertDarkMediaToAttribute(
  rawCss: string,
  editorScope = '.notemd-reader-root .moraya-editor',
  pageScope = '.notemd-reader-root',
): string {
  const css = stripUnsafeCssDirectives(rawCss)
  const darkEditorScope = `.notemd-reader-root[data-color-scheme="dark"] .moraya-editor`
  const darkPageScope = `.notemd-reader-root[data-color-scheme="dark"]`

  let out = ''
  let i = 0
  const len = css.length

  while (i < len) {
    const matchIdx = css.slice(i).search(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)\s*\{/i)
    if (matchIdx === -1) {
      out += rewriteBlock(css.slice(i), editorScope, pageScope)
      break
    }
    const absStart = i + matchIdx
    out += rewriteBlock(css.slice(i, absStart), editorScope, pageScope)

    const braceOpen = css.indexOf('{', absStart)
    let depth = 1
    let j = braceOpen + 1
    while (j < len && depth > 0) {
      if (css[j] === '{') depth++
      else if (css[j] === '}') depth--
      j++
    }
    const inner = css.slice(braceOpen + 1, depth === 0 ? j - 1 : len)
    out += rewriteBlock(inner, darkEditorScope, darkPageScope)
    i = j
  }
  return out
}
