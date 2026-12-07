import type { ProjectFile, ProjectSnapshot } from './types'
import { decodeDataUrlText, isHtmlPath, parseSrcset, resolveReference } from './references'

const MAX_HTML_BUNDLE_BYTES = 25 * 1024 * 1024
const SKIP_SCHEME = /^(?:javascript|blob|about):/i

function encodeUtf8Base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

function escapeStyleClose(css: string): string {
  return css.replace(/<\/(style)/gi, '<\\/$1')
}

function escapeScriptClose(js: string): string {
  return js.replace(/<\/(script)/gi, '<\\/$1')
}

function serializeDoctype(doc: Document): string {
  const dt = doc.doctype
  if (!dt) return ''
  let out = `<!DOCTYPE ${dt.name}`
  if (dt.publicId) out += ` PUBLIC "${dt.publicId}"`
  if (dt.systemId) out += `${dt.publicId ? '' : ' SYSTEM'} "${dt.systemId}"`
  return `${out}>\n`
}

function resolveSnapshotFile(
  from: string,
  target: string | null | undefined,
  files: Map<string, ProjectFile>,
): { file: ProjectFile; fragment: string } | null {
  const trimmed = target?.trim() ?? ''
  if (!trimmed || SKIP_SCHEME.test(trimmed)) return null
  const resolved = resolveReference(from, trimmed)
  if (resolved.kind !== 'path') return null
  const file = files.get(resolved.path)
  if (!file) return null
  return { file, fragment: resolved.fragment }
}

function inlineCss(
  css: string,
  from: string,
  files: Map<string, ProjectFile>,
  seen: Set<string>,
): string {
  // Single pass preserving comments while resolving @import and url(...).
  const withImports = css.replace(
    /(\/\*[\s\S]*?\*\/)|@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)|"([^"]*)"|'([^']*)')([^;]*);/gi,
    (full, comment, u1, u2, u3, s1, s2, media = '') => {
      if (comment) return full
      const target = (u1 ?? u2 ?? u3 ?? s1 ?? s2 ?? '').trim()
      const hit = resolveSnapshotFile(from, target, files)
      if (!hit?.file.dataUrl || seen.has(hit.file.path)) return full
      const nextSeen = new Set(seen)
      nextSeen.add(hit.file.path)
      const imported = inlineCss(decodeDataUrlText(hit.file.dataUrl), hit.file.path, files, nextSeen)
      const query = String(media).trim()
      return query ? `@media ${query} {\n${imported}\n}` : imported
    },
  )
  return withImports.replace(
    /(\/\*[\s\S]*?\*\/)|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s'"]+))\s*\)/gi,
    (full, comment, u1, u2, u3) => {
      if (comment) return full
      const target = (u1 ?? u2 ?? u3 ?? '').trim()
      const hit = resolveSnapshotFile(from, target, files)
      if (!hit?.file.dataUrl) return full
      return `url("${hit.file.dataUrl}")`
    },
  )
}

const BLOB_LINK_HELPER = `(()=>{document.addEventListener('click',e=>{const a=e.target&&e.target.closest?e.target.closest('a[data-notemd-blob],area[data-notemd-blob]'):null;if(!a||a.hasAttribute('download'))return;const h=a.getAttribute('href')||'';if(!h.startsWith('data:'))return;e.preventDefault();const c=h.indexOf(',');if(c<0)return;const m=h.slice(5,c),b64=/;base64$/i.test(m),mime=m.replace(/;base64$/i,'')||'application/octet-stream',raw=h.slice(c+1),bytes=b64?Uint8Array.from(atob(raw),ch=>ch.charCodeAt(0)):new TextEncoder().encode(decodeURIComponent(raw));const frag=a.getAttribute('data-notemd-fragment');const u=URL.createObjectURL(new Blob([bytes],{type:mime}))+(frag?'#'+frag:'');const w=window.open(u,a.getAttribute('target')||'_blank','noopener');if(!w){const l=document.createElement('a');l.href=u;l.target='_blank';l.rel='noopener';l.click()}setTimeout(()=>URL.revokeObjectURL(u),60000)})})();`

function inlineHtmlDocument(
  html: string,
  from: string,
  files: Map<string, ProjectFile>,
  seen: Set<string>,
): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  let needsBlobHelper = false

  for (const link of Array.from(doc.querySelectorAll('link[href]'))) {
    const hit = resolveSnapshotFile(from, link.getAttribute('href'), files)
    if (!hit?.file.dataUrl) continue
    const rel = (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
    if (rel.includes('stylesheet')) {
      if (seen.has(hit.file.path)) continue
      const nextSeen = new Set(seen)
      nextSeen.add(hit.file.path)
      const css = inlineCss(decodeDataUrlText(hit.file.dataUrl), hit.file.path, files, nextSeen)
      const style = doc.createElement('style')
      const media = link.getAttribute('media')
      if (media) style.setAttribute('media', media)
      style.textContent = escapeStyleClose(css)
      link.replaceWith(style)
    } else {
      link.setAttribute('href', hit.file.dataUrl)
    }
  }

  for (const script of Array.from(doc.querySelectorAll('script[src]'))) {
    const hit = resolveSnapshotFile(from, script.getAttribute('src'), files)
    if (!hit?.file.dataUrl) continue
    const js = decodeDataUrlText(hit.file.dataUrl)
    script.removeAttribute('src')
    script.removeAttribute('integrity')
    script.textContent = escapeScriptClose(js)
  }

  for (const element of Array.from(doc.querySelectorAll('img[src], source[src], audio[src], video[src], embed[src], track[src]'))) {
    const hit = resolveSnapshotFile(from, element.getAttribute('src'), files)
    if (hit?.file.dataUrl) element.setAttribute('src', hit.file.dataUrl)
  }

  for (const video of Array.from(doc.querySelectorAll('video[poster]'))) {
    const hit = resolveSnapshotFile(from, video.getAttribute('poster'), files)
    if (hit?.file.dataUrl) video.setAttribute('poster', hit.file.dataUrl)
  }

  for (const objectEl of Array.from(doc.querySelectorAll('object[data]'))) {
    const hit = resolveSnapshotFile(from, objectEl.getAttribute('data'), files)
    if (hit?.file.dataUrl) objectEl.setAttribute('data', hit.file.dataUrl)
  }

  for (const element of Array.from(doc.querySelectorAll('img[srcset], source[srcset]'))) {
    const candidates = parseSrcset(element.getAttribute('srcset') ?? '')
    if (!candidates.length) continue
    let changed = false
    const rewritten = candidates.map(({ url, descriptor }) => {
      const hit = resolveSnapshotFile(from, url, files)
      if (!hit?.file.dataUrl) return descriptor ? `${url} ${descriptor}` : url
      changed = true
      return descriptor ? `${hit.file.dataUrl} ${descriptor}` : hit.file.dataUrl
    })
    if (changed) element.setAttribute('srcset', rewritten.join(', '))
  }

  for (const iframe of Array.from(doc.querySelectorAll('iframe[src]'))) {
    const hit = resolveSnapshotFile(from, iframe.getAttribute('src'), files)
    if (!hit?.file.dataUrl || !isHtmlPath(hit.file.path) || seen.has(hit.file.path)) continue
    const nextSeen = new Set(seen)
    nextSeen.add(hit.file.path)
    const childHtml = inlineHtmlDocument(decodeDataUrlText(hit.file.dataUrl), hit.file.path, files, nextSeen)
    iframe.setAttribute('srcdoc', childHtml)
    iframe.removeAttribute('src')
  }

  for (const anchor of Array.from(doc.querySelectorAll('a[href], area[href]'))) {
    const hit = resolveSnapshotFile(from, anchor.getAttribute('href'), files)
    if (!hit?.file.dataUrl) continue
    let dataUrl = hit.file.dataUrl
    if (isHtmlPath(hit.file.path) && !seen.has(hit.file.path)) {
      const nextSeen = new Set(seen)
      nextSeen.add(hit.file.path)
      const childHtml = inlineHtmlDocument(decodeDataUrlText(hit.file.dataUrl), hit.file.path, files, nextSeen)
      dataUrl = `data:text/html;charset=utf-8;base64,${encodeUtf8Base64(childHtml)}`
    }
    anchor.setAttribute('href', dataUrl)
    if (!anchor.hasAttribute('download')) {
      anchor.setAttribute('data-notemd-blob', '1')
      if (hit.fragment) anchor.setAttribute('data-notemd-fragment', hit.fragment)
      needsBlobHelper = true
    }
  }

  for (const style of Array.from(doc.querySelectorAll('style'))) {
    const text = style.textContent ?? ''
    if (!text) continue
    const rewritten = inlineCss(text, from, files, seen)
    if (rewritten !== text) style.textContent = escapeStyleClose(rewritten)
  }

  for (const element of Array.from(doc.querySelectorAll('[style]'))) {
    const value = element.getAttribute('style') ?? ''
    if (!value) continue
    const rewritten = inlineCss(value, from, files, seen)
    if (rewritten !== value) element.setAttribute('style', rewritten)
  }

  if (needsBlobHelper && doc.body) {
    const helper = doc.createElement('script')
    helper.textContent = BLOB_LINK_HELPER
    doc.body.append(helper)
  }

  return serializeDoctype(doc) + doc.documentElement.outerHTML
}

/** Output an HTML entry directly without any Markdown rendering or reader chrome,
 *  inlining approved local relative assets from the snapshot so the shared page
 *  renders standalone in the browser. */
export function buildHtmlProjectBundle(snapshot: ProjectSnapshot): string {
  if (!isHtmlPath(snapshot.entry)) throw new Error('HTML 分享仅支持 .html / .htm 入口文档')
  const files = new Map(snapshot.files.map(file => [file.path, file]))
  const entry = files.get(snapshot.entry)
  if (!entry?.dataUrl) throw new Error('分享包缺少入口 HTML 文档')
  const rawHtml = decodeDataUrlText(entry.dataUrl)
  const output = inlineHtmlDocument(rawHtml, entry.path, files, new Set([entry.path]))
  if (new TextEncoder().encode(output).byteLength > MAX_HTML_BUNDLE_BYTES) {
    throw new Error('分享包超过 25 MiB，请减少分享文件或资源')
  }
  return output
}
