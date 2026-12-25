/**
 * @vitest-environment jsdom
 */
// DOMPurify explicitly excludes happy-dom as a safe sanitizer host; use jsdom.
import { beforeAll, describe, it, expect, vi } from 'vitest'
import { detectRawMarkdownDocument, isMarkdownMime, isMarkdownUrl } from './detect'

beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
import {
  DEFAULT_PREFERENCES,
  hostKeyForUrl,
  isHostDisabled,
  normalizePreferences,
  resolveColorScheme,
  toggleHostDisabled,
} from './preferences'
import { convertDarkMediaToAttribute, scopeCssRules, stripUnsafeCssDirectives } from './custom-css'
import { buildReaderStylesheet, rewriteKatexCss } from './themes'
import { renderMarkdownDocument, splitFrontmatter } from './render'

function makeRawDoc(text: string, contentType = 'text/plain'): Document {
  const doc = document.implementation.createHTMLDocument('')
  Object.defineProperty(doc, 'contentType', { value: contentType, configurable: true })
  const pre = doc.createElement('pre')
  pre.textContent = text
  doc.body.append(pre)
  return doc
}

describe('raw Markdown detection', () => {
  it('matches text/markdown regardless of URL extension', () => {
    const doc = makeRawDoc('# Hello', 'text/markdown; charset=utf-8')
    const res = detectRawMarkdownDocument(doc, 'https://example.com/raw/doc-without-ext')
    expect(res.matched).toBe(true)
    expect(res.reason).toBe('mime')
    expect(res.source).toBe('# Hello')
  })

  it('matches text/plain when URL ends with a markdown extension', () => {
    const doc = makeRawDoc('# README', 'text/plain')
    const res = detectRawMarkdownDocument(doc, 'https://raw.githubusercontent.com/org/repo/main/README.md')
    expect(res.matched).toBe(true)
    expect(res.reason).toBe('extension')
    expect(res.isLocalFile).toBe(false)
  })

  it('matches local file:///*.md documents', () => {
    const doc = makeRawDoc('# Local Note', 'text/plain')
    const res = detectRawMarkdownDocument(doc, 'file:///Users/bruce/notes/%E6%B5%8B%E8%AF%95.md')
    expect(res.matched).toBe(true)
    expect(res.isLocalFile).toBe(true)
  })

  it('rejects rich HTML pages even when URL ends with .md', () => {
    const doc = document.implementation.createHTMLDocument('')
    Object.defineProperty(doc, 'contentType', { value: 'text/html', configurable: true })
    doc.body.innerHTML = '<main><h1>GitHub UI</h1></main>'
    const res = detectRawMarkdownDocument(doc, 'https://github.com/org/repo/blob/main/README.md')
    expect(res.matched).toBe(false)
    expect(res.reason).toBe('unsupported-content-type')
  })

  it('rejects plain text non-markdown URLs and JSON formatter views', () => {
    const txtDoc = makeRawDoc('plain log', 'text/plain')
    expect(detectRawMarkdownDocument(txtDoc, 'https://example.com/app.log').matched).toBe(false)

    const jsonDoc = makeRawDoc('{"a":1}', 'text/markdown')
    const jf = jsonDoc.createElement('div')
    jf.className = 'json-formatter-container'
    jsonDoc.body.append(jf)
    expect(detectRawMarkdownDocument(jsonDoc, 'https://example.com/a.md').matched).toBe(false)
  })

  it('validates MIME and URL helpers', () => {
    expect(isMarkdownMime('text/x-markdown; charset=UTF-8')).toBe(true)
    expect(isMarkdownMime('text/html')).toBe(false)
    expect(isMarkdownUrl('https://a.test/doc.markdown?raw=1#top')).toBe(true)
    expect(isMarkdownUrl('chrome://extensions/readme.md')).toBe(false)
  })
})

describe('preferences & host toggling', () => {
  it('clamps and normalizes persisted preferences safely', () => {
    const prefs = normalizePreferences({
      theme: 'effie',
      appearance: 'dark',
      fontSize: 99,
      lineHeight: 0.5,
      headingLineHeight: 9,
      tableFontSize: 5,
      maxWidth: 0,
      disabledHosts: [' Raw.GitHubUserContent.com ', '', 'raw.githubusercontent.com'],
    })
    expect(prefs.theme).toBe('effie')
    expect(prefs.appearance).toBe('dark')
    expect(prefs.fontSize).toBe(22)
    expect(prefs.lineHeight).toBe(1.3)
    expect(prefs.headingLineHeight).toBe(1.6)
    expect(prefs.tableFontSize).toBe(12)
    expect(prefs.maxWidth).toBe(0)
    expect(prefs.disabledHosts).toEqual(['raw.githubusercontent.com'])
  })

  it('resolves color scheme and per-site disable rules', () => {
    expect(resolveColorScheme('system', true)).toBe('dark')
    expect(resolveColorScheme('system', false)).toBe('light')
    expect(resolveColorScheme('light', true)).toBe('light')
    expect(resolveColorScheme('dark', false)).toBe('dark')

    expect(hostKeyForUrl('file:///Users/a/b.md')).toBe('file://')
    expect(hostKeyForUrl('https://Gist.GitHubUserContent.com/a.md')).toBe('gist.githubusercontent.com')

    const toggled = toggleHostDisabled(DEFAULT_PREFERENCES, 'https://example.com/a.md')
    expect(isHostDisabled(toggled, 'https://example.com/b.md')).toBe(true)
    expect(isHostDisabled(toggled, 'https://other.com/b.md')).toBe(false)
    const restored = toggleHostDisabled(toggled, 'https://example.com/b.md')
    expect(isHostDisabled(restored, 'https://example.com/b.md')).toBe(false)
  })
})

describe('custom CSS scoping & safety', () => {
  it('rewrites Typora #write and :root selectors cleanly and converts dark media queries', () => {
    const raw = `
@import url('https://evil.example/font.css');
:root { background: #e8f0ea; }
#write { color: #222; }
#write h1, #write h2 { line-height: 1.3; }
@media (prefers-color-scheme: dark) {
  :root { background: #1e2024; }
  #write { color: #ddd; }
}
`
    const out = convertDarkMediaToAttribute(raw)
    expect(out).not.toContain('@import')
    expect(out).toContain('.notemd-reader-root { background: #e8f0ea; }')
    expect(out).toContain('.notemd-reader-root .moraya-editor { color: #222; }')
    expect(out).toContain('.notemd-reader-root .moraya-editor h1, .notemd-reader-root .moraya-editor h2 { line-height: 1.3; }')
    expect(out).toContain('.notemd-reader-root[data-color-scheme="dark"] { background: #1e2024; }')
    expect(out).toContain('.notemd-reader-root[data-color-scheme="dark"] .moraya-editor { color: #ddd; }')
  })

  it('neutralizes style tag breakouts and legacy active CSS', () => {
    const malicious = `</style><script>alert(1)</script> #write { width: expression(alert(1)); }`
    const cleaned = stripUnsafeCssDirectives(malicious)
    expect(cleaned).not.toMatch(/<\/style>/i)
    expect(cleaned).not.toMatch(/<script/i)
    expect(cleaned).not.toMatch(/expression\s*\(/i)
    expect(scopeCssRules('p { color: red; }')).toContain('.notemd-reader-root .moraya-editor p { color: red; }')
  })
})

describe('theme stylesheet builder', () => {
  it('uses note.md Default v1.1.0 16px/1.7/1.3/14px baseline and rewrites KaTeX fonts', () => {
    const css = buildReaderStylesheet(DEFAULT_PREFERENCES, 'light', {
      katexFontBaseUrl: 'chrome-extension://abc123/assets/fonts',
      includeKatex: true,
    })
    expect(css).toContain('font-size: 16px;')
    expect(css).toContain('line-height: 1.7;')
    expect(css).toContain('line-height: 1.3;')
    expect(css).toContain('font-size: 14px;')
    expect(css).toContain('chrome-extension://abc123/assets/fonts/KaTeX_')
    expect(rewriteKatexCss('chrome-extension://id/assets/fonts/')).not.toContain('url(fonts/')
  })

  it('strips remote @import from Effie theme for offline rendering', () => {
    const css = buildReaderStylesheet({ ...DEFAULT_PREFERENCES, theme: 'effie' }, 'dark', { includeKatex: false })
    expect(css).not.toContain('@import')
    expect(css).toContain('#e8f0ea')
    expect(css).toContain('#1e2024')
  })
})

describe('Markdown rendering pipeline & XSS sanitization', () => {
  it('folds YAML frontmatter, extracts TOC, renders KaTeX, CriticMarkup, and Pele Mermaid SVG', () => {
    const md = `---
title: Architecture
tags:
  - core
  - web
---

# Main Title

Hello ==highlight== and ^^caret^^ and {==annotated==}{>>review note?<<}.

Math: $E = mc^2$ and $\\sqrt{\\pi}$.

## Section One

| Col A | Col B |
| --- | --- |
| 1 | 2 |

- [x] Done item
- [ ] Todo item

\`\`\`mermaid
flowchart LR
  A[Start] --> B[End]
\`\`\`
`
    expect(splitFrontmatter(md).frontmatter).toContain('title: Architecture')
    const result = renderMarkdownDocument(md, { scheme: 'light', renderMermaid: true })
    expect(result.title).toBe('Main Title')
    expect(result.hasMath).toBe(true)
    expect(result.diagramCount).toBe(1)
    expect(result.toc).toEqual([
      { id: 'main-title', level: 1, text: 'Main Title' },
      { id: 'section-one', level: 2, text: 'Section One' },
    ])
    expect(result.html).toContain('<details class="frontmatter-details">')
    expect(result.html).toContain('<mark>highlight</mark>')
    expect(result.html).toContain('<mark>caret</mark>')
    expect(result.html).toContain('class="moraya-annotation"')
    expect(result.html).toContain('data-note="review note?"')
    expect(result.html).toContain('class="katex"')
    expect(result.html).toContain('class="notemd-diagram"')
    expect(result.html).toContain('<svg')
    expect(result.html).toContain('disabled=""')
  })

  it('strips dangerous HTML/JS payloads from untrusted Markdown documents', () => {
    const hostile = `# Safe Title

<script>window.__xss = 1</script>
<img src="x" onerror="alert(1)">
<iframe src="https://evil.example"></iframe>
<a href="javascript:alert(2)">Click</a>
<div onclick="alert(3)">Hi</div>
`
    const result = renderMarkdownDocument(hostile, { scheme: 'dark', renderMermaid: false })
    expect(result.html).not.toContain('<script')
    expect(result.html).not.toContain('onerror')
    expect(result.html).not.toContain('<iframe')
    expect(result.html).not.toContain('javascript:')
    expect(result.html).not.toContain('onclick')
    expect(result.html).toContain('Safe Title')
  })
})
