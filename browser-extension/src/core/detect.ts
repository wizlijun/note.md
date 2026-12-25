const MARKDOWN_MIME_TYPES = new Set([
  'text/markdown',
  'text/x-markdown',
  'text/md',
])

const PLAIN_TEXT_MIME_TYPES = new Set([
  'text/plain',
  '',
])

const MARKDOWN_EXT_RE = /\.(?:md|markdown|mdown|mkd|mkdn|mdx)$/i

export interface RawMarkdownDetection {
  matched: boolean
  reason: 'mime' | 'extension' | 'not-raw-dom' | 'unsupported-content-type' | 'unsupported-url' | 'json-formatter' | 'empty'
  source: string
  preElement: HTMLPreElement | null
  isLocalFile: boolean
}

export function normalizeContentType(raw: string | null | undefined): string {
  return (raw ?? '').split(';')[0].trim().toLowerCase()
}

export function isMarkdownMime(contentType: string | null | undefined): boolean {
  return MARKDOWN_MIME_TYPES.has(normalizeContentType(contentType))
}

export function isMarkdownUrl(href: string): boolean {
  try {
    const url = new URL(href)
    if (!['http:', 'https:', 'file:'].includes(url.protocol)) return false
    let decoded = url.pathname
    try {
      decoded = decodeURIComponent(url.pathname)
    } catch {
      // Keep raw pathname if percent-encoding is malformed.
    }
    return MARKDOWN_EXT_RE.test(decoded)
  } catch {
    return false
  }
}

/**
 * Inspect whether the current document is Chromium's native plain-text wrapper
 * around a raw Markdown file (`<body><pre>...</pre></body>`).
 *
 * Never triggers on rich HTML pages (GitHub UI, docs sites, etc.) or Chrome's
 * built-in JSON formatter.
 */
export function detectRawMarkdownDocument(doc: Document, href: string): RawMarkdownDetection {
  const empty: RawMarkdownDetection = {
    matched: false,
    reason: 'not-raw-dom',
    source: '',
    preElement: null,
    isLocalFile: href.startsWith('file:'),
  }

  let protocol = ''
  try {
    protocol = new URL(href).protocol
  } catch {
    return { ...empty, reason: 'unsupported-url' }
  }
  if (!['http:', 'https:', 'file:'].includes(protocol)) {
    return { ...empty, reason: 'unsupported-url' }
  }

  const isLocalFile = protocol === 'file:'
  const mime = normalizeContentType(doc.contentType)
  const byMime = MARKDOWN_MIME_TYPES.has(mime)
  const byExt = PLAIN_TEXT_MIME_TYPES.has(mime) && isMarkdownUrl(href)
  if (!byMime && !byExt) {
    return { ...empty, isLocalFile, reason: 'unsupported-content-type' }
  }

  const body = doc.body
  if (!body) return { ...empty, isLocalFile, reason: 'not-raw-dom' }

  // Reject Chrome's built-in pretty-printed JSON viewer.
  if (body.querySelector('.json-formatter-container')) {
    return { ...empty, isLocalFile, reason: 'json-formatter' }
  }

  // Chromium wraps raw text files in a single <pre> inside <body>.
  // Allow extension's own host element if re-checking an already-mounted page.
  const elementChildren = Array.from(body.children).filter(
    el => el.id !== 'notemd-reader-host' && el.id !== 'notemd-selection-host',
  )
  if (elementChildren.length !== 1 || elementChildren[0].tagName.toLowerCase() !== 'pre') {
    return { ...empty, isLocalFile, reason: 'not-raw-dom' }
  }

  const pre = elementChildren[0] as HTMLPreElement
  const source = pre.textContent ?? ''
  return {
    matched: true,
    reason: byMime ? 'mime' : 'extension',
    source,
    preElement: pre,
    isLocalFile,
  }
}
