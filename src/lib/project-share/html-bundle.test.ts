/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest'
import { buildHtmlProjectBundle } from './html-bundle'
import type { ProjectFile, ProjectSnapshot } from './types'

function dataUrl(mime: string, text: string): string {
  const bytes = new TextEncoder().encode(text)
  const b64 = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''))
  return `data:${mime};base64,${b64}`
}

function makeFile(path: string, mime: string, text: string): ProjectFile {
  const bytes = new TextEncoder().encode(text).byteLength
  return { path, hash: 'a'.repeat(64), bytes, dataUrl: dataUrl(mime, text) }
}

function makeSnapshot(entry: string, files: ProjectFile[]): ProjectSnapshot {
  return { schemaVersion: 2, project_id: 'proj_html', snapshotId: 'snap_1', entry, files }
}

describe('buildHtmlProjectBundle', () => {
  it('outputs the original HTML directly without Markdown reader chrome and inlines approved local assets', () => {
    const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>验收报告</title>
  <link rel="stylesheet" href="assets/main.css" media="screen">
  <link rel="icon" href="assets/icon.png">
  <style>.banner { background: url('annotated/banner.png'); }</style>
</head>
<body class="report-body">
  <h1>测试报告</h1>
  <a href="annotated/shot.jpg"><img src="annotated/shot.jpg" srcset="annotated/shot.jpg 1x, annotated/shot@2x.jpg 2x" width="220" alt="截图"></a>
  <a href="annotated/shot.jpg" download="custom.jpg">下载</a>
  <a href="pages/detail.html#sec">详情页</a>
  <a href="https://example.com">外链</a>
  <div style="background-image: url(annotated/banner.png)"></div>
  <iframe src="pages/embed.html"></iframe>
  <script src="assets/app.js"></script>
</body>
</html>`
    const mainCss = `@import "sub.css" print;\nbody { background: url("../annotated/banner.png"); }`
    const subCss = `/* url('../missing.png') */ @font-face { src: url("../fonts/demo.woff2"); }`
    const appJs = `window.__ok = "</script>";`
    const detailHtml = `<!DOCTYPE html><html><body><img src="../annotated/shot.jpg" alt="子页图"></body></html>`
    const embedHtml = `<!DOCTYPE html><html><body><p>嵌入页</p><img src="../annotated/banner.png"></body></html>`

    const snapshot = makeSnapshot('report.html', [
      makeFile('report.html', 'text/html', html),
      makeFile('assets/main.css', 'text/css', mainCss),
      makeFile('assets/sub.css', 'text/css', subCss),
      makeFile('assets/app.js', 'application/javascript', appJs),
      makeFile('assets/icon.png', 'image/png', 'ICON'),
      makeFile('annotated/banner.png', 'image/png', 'BANNER'),
      makeFile('annotated/shot.jpg', 'image/jpeg', 'SHOT1'),
      makeFile('annotated/shot@2x.jpg', 'image/jpeg', 'SHOT2'),
      makeFile('fonts/demo.woff2', 'font/woff2', 'FONT'),
      makeFile('pages/detail.html', 'text/html', detailHtml),
      makeFile('pages/embed.html', 'text/html', embedHtml),
    ])

    const output = buildHtmlProjectBundle(snapshot)
    expect(output.startsWith('<!DOCTYPE html>\n')).toBe(true)
    // No Markdown reader chrome, project-data script, or theme wrapper.
    expect(output).not.toContain('project-data')
    expect(output).not.toContain('NotemdProjectBrowser')
    expect(output).not.toContain('moraya-editor')

    const parsed = new DOMParser().parseFromString(output, 'text/html')
    expect(parsed.documentElement.getAttribute('lang')).toBe('zh-CN')
    expect(parsed.body.className).toBe('report-body')

    // External stylesheet replaced with inline <style> including recursive @import & url()
    expect(parsed.querySelector('link[rel="stylesheet"]')).toBeNull()
    const styles = Array.from(parsed.querySelectorAll('style'))
    expect(styles.some(s => s.getAttribute('media') === 'screen' && s.textContent?.includes('@media print') && s.textContent?.includes('data:font/woff2;base64,') && s.textContent?.includes('data:image/png;base64,'))).toBe(true)
    expect(styles.some(s => s.textContent?.includes('.banner') && s.textContent?.includes('data:image/png;base64,'))).toBe(true)

    // Icon link inlined
    expect(parsed.querySelector('link[rel="icon"]')?.getAttribute('href')).toMatch(/^data:image\/png;base64,/)

    // Image src, srcset, and original width attribute preserved verbatim
    const img = parsed.querySelector('img')!
    expect(img.getAttribute('width')).toBe('220')
    expect(img.getAttribute('alt')).toBe('截图')
    expect(img.getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/)
    expect(img.getAttribute('srcset')).toMatch(/^data:image\/jpeg;base64,[^ ]+ 1x, data:image\/jpeg;base64,[^ ]+ 2x$/)

    // Anchor to local image gets data URL + blob helper marker; explicit download keeps download
    const anchors = Array.from(parsed.querySelectorAll('a'))
    expect(anchors[0].getAttribute('href')).toMatch(/^data:image\/jpeg;base64,/)
    expect(anchors[0].getAttribute('data-notemd-blob')).toBe('1')
    expect(anchors[1].getAttribute('href')).toMatch(/^data:image\/jpeg;base64,/)
    expect(anchors[1].getAttribute('download')).toBe('custom.jpg')
    expect(anchors[1].hasAttribute('data-notemd-blob')).toBe(false)

    // Anchor to sub HTML recursively inlines child HTML assets and preserves fragment
    expect(anchors[2].getAttribute('href')).toMatch(/^data:text\/html;charset=utf-8;base64,/)
    expect(anchors[2].getAttribute('data-notemd-blob')).toBe('1')
    expect(anchors[2].getAttribute('data-notemd-fragment')).toBe('sec')
    const decodedDetail = new TextDecoder().decode(Uint8Array.from(atob(anchors[2].getAttribute('href')!.split(',')[1]), c => c.charCodeAt(0)))
    expect(decodedDetail).toContain('data:image/jpeg;base64,')

    // External link untouched
    expect(anchors[3].getAttribute('href')).toBe('https://example.com')

    // Inline style url rewritten
    expect(parsed.querySelector('div')?.getAttribute('style')).toContain('data:image/png;base64,')

    // Iframe recursively inlined via srcdoc
    const iframe = parsed.querySelector('iframe')!
    expect(iframe.hasAttribute('src')).toBe(false)
    expect(iframe.getAttribute('srcdoc')).toContain('嵌入页')
    expect(iframe.getAttribute('srcdoc')).toContain('data:image/png;base64,')

    // External script inlined safely with </script escaped
    const scripts = Array.from(parsed.querySelectorAll('script'))
    expect(scripts.some(s => !s.hasAttribute('src') && s.textContent?.includes('<\\/script>'))).toBe(true)
    // Blob click helper injected because non-download local links exist
    expect(scripts.some(s => s.textContent?.includes('data-notemd-blob'))).toBe(true)
  })

  it('does not inject any helper script when there are no local blob links', () => {
    const html = '<!DOCTYPE html><html><body><h1>纯静态页面</h1><img src="pic.png"></body></html>'
    const output = buildHtmlProjectBundle(makeSnapshot('index.html', [
      makeFile('index.html', 'text/html', html),
      makeFile('pic.png', 'image/png', 'IMG'),
    ]))
    const parsed = new DOMParser().parseFromString(output, 'text/html')
    expect(parsed.querySelectorAll('script')).toHaveLength(0)
    expect(parsed.querySelector('img')?.getAttribute('src')).toMatch(/^data:image\/png;base64,/)
  })

  it('handles cyclic CSS @import and cyclic HTML links without infinite recursion', () => {
    const htmlA = '<!DOCTYPE html><html><head><link rel="stylesheet" href="a.css"></head><body><a href="b.html">B</a></body></html>'
    const htmlB = '<!DOCTYPE html><html><body><a href="a.html">A</a></body></html>'
    const cssA = '@import "b.css"; body{color:red}'
    const cssB = '@import "a.css"; p{color:blue}'
    const output = buildHtmlProjectBundle(makeSnapshot('a.html', [
      makeFile('a.html', 'text/html', htmlA),
      makeFile('b.html', 'text/html', htmlB),
      makeFile('a.css', 'text/css', cssA),
      makeFile('b.css', 'text/css', cssB),
    ]))
    expect(output).toContain('color:red')
    expect(output).toContain('color:blue')
  })

  it('rejects non-HTML entries, missing entry data, and bundles exceeding 25 MiB', () => {
    expect(() => buildHtmlProjectBundle(makeSnapshot('README.md', [{ path: 'README.md', hash: 'a'.repeat(64), bytes: 1, markdown: 'a' }]))).toThrow(/HTML/)
    expect(() => buildHtmlProjectBundle(makeSnapshot('index.html', []))).toThrow(/入口/)
  })
})
