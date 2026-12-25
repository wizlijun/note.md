import { Marked, type TokenizerAndRendererExtension } from 'marked'
import markedKatex from 'marked-katex-extension'
import { markedHighlight } from 'marked-highlight'
import hljs from 'highlight.js'
import DOMPurify from 'dompurify'
import { parseDocument, isMap } from 'yaml'
import { segmentFrontmatter } from '../../../src/lib/frontmatter-segment'
import { frontmatterInlineParts } from '../../../src/lib/frontmatter-inline'
import { renderPeleSvg } from '../../../src/lib/diagrams/pele-renderer'
import type { ColorScheme } from './preferences'

export interface TocItem {
  id: string
  level: number
  text: string
}

export interface RenderOptions {
  scheme: ColorScheme
  baseUrl?: string
  renderMermaid?: boolean
  metadataLabel?: string
}

export interface RenderedMarkdown {
  html: string
  title: string | null
  toc: TocItem[]
  hasMath: boolean
  diagramCount: number
}

const SAFE_LINK_SCHEME_RE = /^(?:https?|mailto|tel):/i
const ANY_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i

export function htmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function splitFrontmatter(md: string): { frontmatter: string | null; body: string } {
  const normalized = md.replace(/^\uFEFF/, '')
  if (!/^---[ \t]*\r?(\n|$)/.test(normalized)) return { frontmatter: null, body: normalized }
  const lines = normalized.split('\n')
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].replace(/\r$/, '').trimEnd() !== '---') continue
    const fm = lines.slice(1, i).map(l => l.replace(/\r$/, '')).join('\n')
    return { frontmatter: fm, body: lines.slice(i + 1).join('\n') }
  }
  return { frontmatter: null, body: normalized }
}

export function hasMathContent(md: string): boolean {
  return /\$[^$\n]+\$|\$\$[\s\S]+?\$\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]/.test(md)
}

function renderInlineScalar(s: string): string {
  return frontmatterInlineParts(s)
    .map(part => {
      if (part.kind === 'text') return htmlEscape(part.text)
      if (part.kind === 'wikilink') return htmlEscape(part.label)
      if (SAFE_LINK_SCHEME_RE.test(part.href) || !ANY_SCHEME_RE.test(part.href)) {
        return `<a class="fm-inline-link" href="${htmlEscape(part.href)}">${htmlEscape(part.label)}</a>`
      }
      return htmlEscape(part.label)
    })
    .join('')
}

function renderFmValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return renderInlineScalar(value)
  if (typeof value === 'number' || typeof value === 'boolean') return htmlEscape(String(value))
  if (Array.isArray(value)) {
    const allScalars = value.every(v => v == null || ['string', 'number', 'boolean'].includes(typeof v))
    if (allScalars) {
      return `<ul class="fm-list fm-chips">${value.map(v => `<li>${renderFmValue(v)}</li>`).join('')}</ul>`
    }
    return `<ul class="fm-list">${value.map(v => `<li>${renderFmValue(v)}</li>`).join('')}</ul>`
  }
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([k, v]) => `<div class="fm-nested-line"><span class="fm-nested-key">${htmlEscape(k)}:</span> ${renderFmValue(v)}</div>`)
      .join('')
  }
  return htmlEscape(String(value))
}

function renderFrontmatterHtml(fm: string, metadataLabel: string): string {
  if (!fm.trim()) return ''
  const parts: string[] = []
  const keys: string[] = []
  for (const seg of segmentFrontmatter(fm)) {
    if (seg.kind === 'kv') {
      try {
        const doc = parseDocument(seg.text)
        if (doc.errors.length === 0 && isMap(doc.contents)) {
          const rows: string[] = []
          for (const pair of doc.contents.items) {
            const key = String((pair.key as { value?: unknown })?.value ?? pair.key)
            keys.push(key)
            const val = (pair.value as { toJSON?: () => unknown } | null)?.toJSON?.() ?? null
            rows.push(`<div class="fm-property"><div class="fm-key">${htmlEscape(key)}</div><div class="fm-val">${renderFmValue(val)}</div></div>`)
          }
          parts.push(`<div class="frontmatter-properties">${rows.join('')}</div>`)
          continue
        }
      } catch {
        // fall through to raw display
      }
      parts.push(`<div class="frontmatter-raw">${htmlEscape(seg.text)}</div>`)
    } else if (seg.text.trim()) {
      parts.push(`<div class="frontmatter-raw">${htmlEscape(seg.text)}</div>`)
    }
  }
  if (!parts.length) return ''
  const summaryKeys = keys.length ? keys.join(', ') : 'frontmatter'
  return (
    `<details class="frontmatter-details">` +
    `<summary class="frontmatter-summary"><span class="frontmatter-summary-title">${htmlEscape(metadataLabel)}</span>` +
    `<span class="frontmatter-summary-keys">${htmlEscape(summaryKeys)}</span></summary>` +
    `<div class="frontmatter-segments">${parts.join('')}</div>` +
    `</details>`
  )
}

const highlightCaretExt: TokenizerAndRendererExtension = {
  name: 'highlightCaret',
  level: 'inline',
  start(src: string) { return src.indexOf('^^') },
  tokenizer(src: string) {
    const m = /^\^\^([^^]+)\^\^/.exec(src)
    return m ? { type: 'highlightCaret', raw: m[0], text: m[1] } : undefined
  },
  renderer(token: any) {
    return `<mark>${htmlEscape(String(token.text))}</mark>`
  },
}

const highlightEqExt: TokenizerAndRendererExtension = {
  name: 'highlightEq',
  level: 'inline',
  start(src: string) { return src.indexOf('==') },
  tokenizer(src: string) {
    const m = /^==([^=\n]+)==/.exec(src)
    return m ? { type: 'highlightEq', raw: m[0], text: m[1] } : undefined
  },
  renderer(token: any) {
    return `<mark>${htmlEscape(String(token.text))}</mark>`
  },
}

const criticAnnotationExt: TokenizerAndRendererExtension = {
  name: 'criticAnnotation',
  level: 'inline',
  start(src: string) {
    const a = src.indexOf('{==')
    const b = src.indexOf('{>>')
    if (a < 0) return b
    if (b < 0) return a
    return Math.min(a, b)
  },
  tokenizer(src: string) {
    let m = /^\{==([^\n]+?)==\}\{>>([^\n]*?)<<\}/.exec(src)
    if (m) {
      const token = { type: 'criticAnnotation', raw: m[0], note: m[2], tokens: [] } as any
      this.lexer.inline(m[1], token.tokens)
      return token
    }
    m = /^\{>>([^\n]*?)<<\}/.exec(src)
    if (m) return { type: 'criticAnnotation', raw: m[0], note: m[1], tokens: [] } as any
    return undefined
  },
  renderer(token: any) {
    const note = htmlEscape(String(token.note ?? ''))
    const badge = `<span class="note-badge" role="button" tabindex="0" data-note="${note}" title="${note}" aria-label="批注"></span>`
    if (token.tokens && token.tokens.length > 0) {
      const inner = this.parser.parseInline(token.tokens)
      return `<span class="moraya-annotation">${inner}</span>${badge}`
    }
    return badge
  },
}

function createMarkedInstance(withMath: boolean): Marked {
  const m = new Marked(
    markedHighlight({
      langPrefix: 'hljs language-',
      highlight(code: string, lang: string) {
        const cleanLang = (lang || '').trim().toLowerCase()
        if (cleanLang === 'mermaid') return htmlEscape(code)
        if (cleanLang && hljs.getLanguage(cleanLang)) {
          return hljs.highlight(code, { language: cleanLang, ignoreIllegals: true }).value
        }
        return hljs.highlightAuto(code).value
      },
    }),
  )
  m.setOptions({ gfm: true, breaks: false })
  if (withMath) {
    m.use(markedKatex({ throwOnError: false, nonStandard: true }))
  }
  m.use({ extensions: [criticAnnotationExt, highlightCaretExt, highlightEqExt] })
  return m
}

function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-') || 'section'
}

function sanitizeRenderedHtml(rawHtml: string): string {
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true, mathMl: true, svg: true },
    ADD_TAGS: ['details', 'summary', 'input'],
    ADD_ATTR: ['open', 'data-note', 'role', 'tabindex', 'aria-label', 'aria-hidden', 'type', 'checked', 'disabled', 'target', 'rel'],
    FORBID_TAGS: [
      'script', 'style', 'iframe', 'object', 'embed', 'form', 'textarea', 'select', 'button',
      'meta', 'link', 'base', 'foreignObject', 'image', 'animate', 'animateMotion', 'animateTransform', 'set',
    ],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur', 'formaction'],
    ALLOW_UNKNOWN_PROTOCOLS: false,
  })
}

function peleAppearanceFor(scheme: ColorScheme) {
  if (scheme === 'dark') {
    return {
      theme: 'dark' as const,
      themeVariables: {
        background: '#181a1f',
        primaryColor: '#79c0ff',
        primaryTextColor: '#e2e4e9',
        primaryBorderColor: '#667085',
        lineColor: '#98a2b3',
        secondaryColor: '#252932',
        tertiaryColor: '#2f3542',
      },
    }
  }
  return {
    theme: 'default' as const,
    themeVariables: {
      background: '#ffffff',
      primaryColor: '#0969da',
      primaryTextColor: '#1a1a1a',
      primaryBorderColor: '#8a8a8a',
      lineColor: '#333333',
      secondaryColor: '#f3f4f6',
      tertiaryColor: '#e5e7eb',
    },
  }
}

export function renderMarkdownDocument(rawMarkdown: string, options: RenderOptions): RenderedMarkdown {
  const { frontmatter, body } = splitFrontmatter(rawMarkdown)
  const hasMath = hasMathContent(body)
  const fmHtml = frontmatter ? renderFrontmatterHtml(frontmatter, options.metadataLabel ?? '元数据') : ''

  const marked = createMarkedInstance(hasMath)
  const bodyHtml = marked.parse(body) as string
  const sanitized = sanitizeRenderedHtml(fmHtml + bodyHtml)

  const container = document.createElement('div')
  container.innerHTML = sanitized

  // Enforce safe checkboxes for GFM task lists and safe external links.
  for (const input of Array.from(container.querySelectorAll('input'))) {
    if (input.getAttribute('type')?.toLowerCase() !== 'checkbox') {
      input.remove()
      continue
    }
    input.setAttribute('disabled', '')
  }

  // Extract headings, assign deterministic IDs, and build TOC.
  const toc: TocItem[] = []
  const usedIds = new Map<string, number>()
  let firstH1: string | null = null
  for (const heading of Array.from(container.querySelectorAll('h1, h2, h3, h4, h5, h6'))) {
    const level = Number(heading.tagName.slice(1))
    const text = (heading.textContent ?? '').trim()
    if (level === 1 && firstH1 === null && text) firstH1 = text
    const base = slugifyHeading(text)
    const count = usedIds.get(base) ?? 0
    const id = count === 0 ? base : `${base}-${count}`
    usedIds.set(base, count + 1)
    heading.id = id
    if (level <= 4 && text) {
      toc.push({ id, level, text })
    }
  }

  // Render Mermaid code blocks offline using note.md's shared Pele renderer
  // AFTER DOMPurify HTML sanitization (renderPeleSvg performs its own strict SVG DOMPurify).
  let diagramCount = 0
  if (options.renderMermaid !== false) {
    const mermaidCodes = Array.from(container.querySelectorAll('pre > code.language-mermaid'))
    const appearance = peleAppearanceFor(options.scheme)
    for (const codeEl of mermaidCodes) {
      const pre = codeEl.parentElement
      if (!pre) continue
      const source = codeEl.textContent ?? ''
      if (!source.trim()) continue
      try {
        const svgMarkup = renderPeleSvg(source, { appearance, links: false })
        const wrapper = document.createElement('div')
        wrapper.className = 'notemd-diagram'
        wrapper.innerHTML = svgMarkup
        pre.replaceWith(wrapper)
        diagramCount++
      } catch (err) {
        const note = document.createElement('p')
        note.className = 'notemd-diagram-error'
        note.textContent = `Mermaid 图表渲染失败：${err instanceof Error ? err.message : String(err)}`
        pre.after(note)
      }
    }
  }

  // Resolve relative links/images against baseUrl if provided (useful for selection preview or custom base).
  if (options.baseUrl) {
    for (const el of Array.from(container.querySelectorAll('a[href], img[src]'))) {
      const attr = el.tagName.toLowerCase() === 'a' ? 'href' : 'src'
      const raw = el.getAttribute(attr) ?? ''
      if (!raw || raw.startsWith('#') || raw.startsWith('data:')) continue
      try {
        const resolved = new URL(raw, options.baseUrl)
        if (['http:', 'https:', 'file:', 'mailto:', 'tel:'].includes(resolved.protocol)) {
          el.setAttribute(attr, resolved.href)
        } else {
          el.removeAttribute(attr)
        }
      } catch {
        // Leave malformed relative ref stripped if unsafe
      }
    }
  }

  return {
    html: container.innerHTML,
    title: firstH1,
    toc,
    hasMath,
    diagramCount,
  }
}
