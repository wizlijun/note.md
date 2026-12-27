/** @vitest-environment happy-dom */
import { describe, it, expect } from 'vitest'
import { writeFileSync } from 'node:fs'
import { performance } from 'node:perf_hooks'
import { createEditor, createDocCache, type MermaidApi } from '@moraya/core'
import { BrowserMediaResolver } from '@moraya/core/adapters/browser-media-resolver'
import { mountFileEditor } from '../../src/editor-kit-v2/file-main'
import { renderSourceHtml, type HitRange } from '../../src/lib/source-highlight'

function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b)
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p))] ?? 0
  const mean = sorted.reduce((s, v) => s + v, 0) / Math.max(1, sorted.length)
  return {
    samples: sorted.length,
    p50_ms: Number(pct(0.5).toFixed(3)),
    p95_ms: Number(pct(0.95).toFixed(3)),
    mean_ms: Number(mean.toFixed(3)),
    max_ms: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
  }
}

function makeMarkdownDoc(targetBytes: number, seed = 0): string {
  const parts: string[] = [`# Performance Benchmark Document ${seed}\n\n`]
  let idx = 0
  while (parts.join('').length < targetBytes) {
    parts.push(
      `## Section ${idx} — 性能测试段落 ${seed}-${idx}\n\n` +
      `This paragraph exercises **bold**, *italic*, \`inline_code_${idx}\`, and [link text](https://example.com/${idx}) ` +
      `as well as Chinese text 用于测试富文本与源码高亮的性能表现与缓存命中率。\n\n` +
      `- Bullet item ${idx}.1 with **strong** emphasis\n` +
      `- Bullet item ${idx}.2 with \`code_token_${seed}_${idx}\`\n\n`,
    )
    idx++
  }
  return parts.join('')
}

function makeSourceLines(lineCount: number): { text: string; hits: HitRange[] } {
  const lines: string[] = []
  for (let i = 0; i < lineCount; i++) {
    if (i % 40 === 0) lines.push(`## Heading ${i} — 性能测试章节`)
    else if (i % 13 === 0) lines.push(`- Task item ${i}: verify **highlight** and \`token_${i}\` latency`)
    else if (i % 19 === 0) lines.push(`> Blockquote line ${i} discussing searchidx and viewport rendering`)
    else lines.push(`Line ${i}: The quick brown fox jumps over the lazy dog; 笔记内容用于 5000 行高亮基准测试 match_target_${i % 10}.`)
  }
  const text = lines.join('\n')
  const hits: HitRange[] = []
  let pos = 0
  const needle = 'match_target_0'
  while (hits.length < 500) {
    const found = text.indexOf(needle, pos)
    if (found < 0) break
    hits.push({ start: found, end: found + needle.length })
    pos = found + needle.length
  }
  return { text, hits }
}

function makeMermaidDoc(diagramCount: number): string {
  const parts = ['# Architecture Diagrams\n']
  for (let i = 0; i < diagramCount; i++) {
    parts.push(
      `\n## Diagram ${i + 1}\n\n` +
      `Context paragraph for diagram ${i + 1}.\n\n` +
      '```mermaid\n' +
      `graph LR\n  A${i}[Start ${i}] --> B${i}[Process ${i}]\n  B${i} --> C${i}[End ${i}]\n` +
      '```\n',
    )
  }
  return parts.join('\n')
}

describe('P0-5 frontend performance baseline', () => {
  it('captures editor typing, source highlight, docCache, and Mermaid lazy-render metrics', async () => {
    const results: Record<string, unknown> = {}

    // 1. editor-kit-v2 + moraya-core typing p95 on 10 KB and 100 KB Markdown
    for (const [label, bytes, iterations] of [
      ['typing_10kb', 10_000, 50],
      ['typing_100kb', 100_000, 30],
    ] as const) {
      const target = document.createElement('div')
      document.body.append(target)
      const raw = makeMarkdownDoc(bytes, bytes)
      const session = await mountFileEditor(
        target,
        {
          file: { documentId: `${label}.md`, authority: 'bench', raw },
          adapters: { mediaResolver: new BrowserMediaResolver() },
          render: { enableMath: false, enableMermaid: false, enableImageSelection: false },
        },
        { styles: 'host', strictValidate: false },
      )
      const insertPos = Math.min(40, Math.max(2, session.view.state.doc.content.size - 2))
      // Warmup
      for (let w = 0; w < 5; w++) {
        session.view.dispatch(session.view.state.tr.insertText('x', insertPos + w))
      }
      const samples: number[] = []
      for (let i = 0; i < iterations; i++) {
        const pos = insertPos + 5 + i
        const tr = session.view.state.tr.insertText('a', pos)
        const t0 = performance.now()
        session.view.dispatch(tr)
        samples.push(performance.now() - t0)
      }
      results[label] = {
        doc_bytes: Buffer.byteLength(raw, 'utf8'),
        ...stats(samples),
      }
      await session.owner.close()
      target.remove()
    }

    // 2. SourceView 5,000-line highlight (plain + 500 search hits)
    const { text: src5k, hits: hits500 } = makeSourceLines(5000)
    // Warmup
    renderSourceHtml(src5k)
    renderSourceHtml(src5k, hits500, 0)
    const plainSamples: number[] = []
    const hitsSamples: number[] = []
    for (let i = 0; i < 25; i++) {
      const t0 = performance.now()
      const html1 = renderSourceHtml(src5k)
      plainSamples.push(performance.now() - t0)
      expect(html1.length).toBeGreaterThan(0)

      const t1 = performance.now()
      const html2 = renderSourceHtml(src5k, hits500, i % hits500.length)
      hitsSamples.push(performance.now() - t1)
      expect(html2.length).toBeGreaterThan(0)
    }
    results.source_highlight_5000_plain = { lines: 5000, ...stats(plainSamples) }
    results.source_highlight_5000_hits = { lines: 5000, hit_count: hits500.length, ...stats(hitsSamples) }

    // 3. P0-4 docCache tab-switch benchmark (5 x 50 KB docs, shared resolver + docCache)
    const sharedResolver = new BrowserMediaResolver()
    const docCache = createDocCache(20)
    const tabDocs = Array.from({ length: 5 }, (_, i) => makeMarkdownDoc(50_000, i + 10))
    const coldTabSamples: number[] = []
    const warmTabSamples: number[] = []
    for (let pass = 0; pass < 3; pass++) {
      for (const md of tabDocs) {
        const el = document.createElement('div')
        document.body.append(el)
        const t0 = performance.now()
        const ed = await createEditor({
          container: el,
          initialContent: md,
          mediaResolver: sharedResolver,
          docCache,
          enableMath: false,
          enableMermaid: false,
        })
        const dt = performance.now() - t0
        if (pass === 0) coldTabSamples.push(dt)
        else warmTabSamples.push(dt)
        ed.destroy()
        el.remove()
      }
    }
    results.doc_cache_50kb_cold = stats(coldTabSamples)
    results.doc_cache_50kb_warm = stats(warmTabSamples)

    // 4. P0-4 Mermaid 15-diagram document mount & theme switch (2 visible, 13 offscreen)
    const origIO = globalThis.IntersectionObserver
    const observed = new Map<Element, IntersectionObserverCallback>()
    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null
      readonly rootMargin = '400px 0px'
      readonly thresholds = [0]
      private cb: IntersectionObserverCallback
      constructor(cb: IntersectionObserverCallback) { this.cb = cb }
      observe(target: Element) {
        const index = observed.size
        observed.set(target, this.cb)
        // First 2 diagram blocks are in the initial viewport; remaining 13 are offscreen.
        const isIntersecting = index < 2
        queueMicrotask(() => {
          this.cb(
            [{ target, isIntersecting, intersectionRatio: isIntersecting ? 1 : 0 } as IntersectionObserverEntry],
            this,
          )
        })
      }
      unobserve(target: Element) { observed.delete(target) }
      disconnect() { observed.clear() }
      takeRecords(): IntersectionObserverEntry[] { return [] }
    }
    globalThis.IntersectionObserver = MockIntersectionObserver as unknown as typeof IntersectionObserver

    let renderCalls = 0
    const mockMermaidApi: MermaidApi = {
      async renderMermaid(code: string) {
        renderCalls++
        // Simulate deterministic 12ms diagram render work
        await new Promise(resolve => setTimeout(resolve, 12))
        return { svg: `<svg id="m-${renderCalls}" viewBox="0 0 100 40"><text>${code.slice(0, 12)}</text></svg>` }
      },
      updateMermaidTheme() {},
    }

    const sharedMermaidLoader = async () => mockMermaidApi

    try {
      const mermaidMd = makeMermaidDoc(15)
      const host = document.createElement('div')
      document.body.append(host)
      const mountStart = performance.now()
      const ed = await createEditor({
        container: host,
        initialContent: mermaidMd,
        mediaResolver: sharedResolver,
        enableMath: false,
        enableMermaid: true,
        mermaidLoader: sharedMermaidLoader,
      })
      // Wait for rAF + 150ms debounce + queued renders to settle
      await new Promise(resolve => setTimeout(resolve, 600))
      const mountCalls = renderCalls
      const mountSettledMs = Number((performance.now() - mountStart).toFixed(2))

      // Trigger theme change on <html data-theme>
      renderCalls = 0
      const themeStart = performance.now()
      document.documentElement.setAttribute('data-theme', 'dark')
      await new Promise(resolve => setTimeout(resolve, 600))
      const themeCalls = renderCalls
      const themeSettledMs = Number((performance.now() - themeStart).toFixed(2))

      // Reopen same document with same theme (tests SVG LRU cache hit)
      ed.destroy()
      host.remove()
      observed.clear()
      renderCalls = 0
      const host2 = document.createElement('div')
      document.body.append(host2)
      const reopenStart = performance.now()
      const ed2 = await createEditor({
        container: host2,
        initialContent: mermaidMd,
        mediaResolver: sharedResolver,
        enableMath: false,
        enableMermaid: true,
        mermaidLoader: sharedMermaidLoader,
      })
      await new Promise(resolve => setTimeout(resolve, 450))
      const reopenCalls = renderCalls
      const reopenSettledMs = Number((performance.now() - reopenStart).toFixed(2))
      ed2.destroy()
      host2.remove()
      document.documentElement.removeAttribute('data-theme')

      results.mermaid_15_diagrams = {
        total_diagrams: 15,
        visible_diagrams: 2,
        mount_render_calls: mountCalls,
        mount_settled_ms: mountSettledMs,
        theme_switch_render_calls: themeCalls,
        theme_switch_settled_ms: themeSettledMs,
        reopen_render_calls: reopenCalls,
        reopen_settled_ms: reopenSettledMs,
      }
    } finally {
      globalThis.IntersectionObserver = origIO
    }

    const outPath = process.env.PERF_FRONTEND_OUT
    if (outPath) {
      writeFileSync(outPath, JSON.stringify(results, null, 2) + '\n')
    }
    expect(Object.keys(results).length).toBeGreaterThanOrEqual(6)
  })
})
