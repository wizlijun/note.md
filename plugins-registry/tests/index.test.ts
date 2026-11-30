import { describe, it, expect, beforeEach } from 'vitest'
import { SELF, env } from 'cloudflare:test'

interface TestEnv {
  INDEX: KVNamespace
  PKGS: R2Bucket
}
const testEnv = env as unknown as TestEnv

const SAMPLE_INDEX = JSON.stringify({
  plugins: [
    {
      id: 'notemd.md2pdf',
      version: '1.2.0',
      min_host: '>=0.1.0',
      archs: ['aarch64-apple-darwin'],
      size: 1024,
      sha256: { 'aarch64-apple-darwin': 'deadbeef' },
      name: 'Export to PDF',
      category: 'import-export',
      download: {
        'aarch64-apple-darwin':
          'https://plugins.notemd.net/api/download/notemd.md2pdf/1.2.0/aarch64-apple-darwin',
      },
    },
  ],
})

// Miniflare KV/R2 persist across tests within a run; clear the keys we touch so
// each test starts from a known state.
beforeEach(async () => {
  await testEnv.INDEX.delete('index')
  await testEnv.INDEX.delete('stats:notemd.md2pdf')
  await testEnv.PKGS.delete('notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg')
  await testEnv.PKGS.delete('notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg.minisig')
})

describe('GET /api/index.json', () => {
  it('hides all retired versions from stale KV without changing other entries', async () => {
    const current = JSON.parse(SAMPLE_INDEX)
    await testEnv.INDEX.put('index', JSON.stringify({ plugins: [
      { id: 'notemd.openclaw-chat', version: '1.0.0' },
      ...current.plugins,
      { id: 'notemd.openclaw-chat', version: '1.0.4' },
    ] }))
    const response = await SELF.fetch('http://x/api/index.json')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(current)
  })

  it('returns the KV index verbatim with json + cache + CORS headers', async () => {
    await testEnv.INDEX.put('index', SAMPLE_INDEX)
    const r = await SELF.fetch('http://x/api/index.json')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('application/json')
    expect(r.headers.get('cache-control')).toBe('public, max-age=300')
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    const body = await r.json() as { plugins: { id: string }[] }
    expect(body.plugins[0].id).toBe('notemd.md2pdf')
  })

  it('returns {"plugins":[]} when KV is empty', async () => {
    const r = await SELF.fetch('http://x/api/index.json')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ plugins: [] })
  })

  it('405 for POST', async () => {
    const r = await SELF.fetch('http://x/api/index.json', { method: 'POST' })
    expect(r.status).toBe(405)
    expect(r.headers.get('allow')).toContain('GET')
  })
})

describe('GET /api/download/<id>/<version>/<arch>', () => {
  it('rejects retired packages and signatures even when old R2 objects exist', async () => {
    for (const version of ['1.0.0', '1.0.4']) {
      for (const suffix of ['', '.minisig']) {
        const key = `notemd.openclaw-chat/${version}/aarch64-apple-darwin.notemdpkg${suffix}`
        await testEnv.PKGS.put(key, 'retired package')
        try {
          for (const method of ['GET', 'HEAD']) {
            const response = await SELF.fetch(`http://x/api/download/notemd.openclaw-chat/${version}/aarch64-apple-darwin${suffix}`, { method })
            await response.arrayBuffer()
            expect(response.status).toBe(404)
          }
        } finally {
          await testEnv.PKGS.delete(key)
        }
      }
    }
  })

  it('streams the package with octet-stream content-type', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5])
    await testEnv.PKGS.put('notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg', bytes)
    const r = await SELF.fetch('http://x/api/download/notemd.md2pdf/1.2.0/aarch64-apple-darwin')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('application/octet-stream')
    const got = new Uint8Array(await r.arrayBuffer())
    expect(Array.from(got)).toEqual([1, 2, 3, 4, 5])
  })

  it('serves the .minisig sibling from the <...>.notemdpkg.minisig key', async () => {
    const sig = new TextEncoder().encode('untrusted comment: signature\nRWQ...\n')
    await testEnv.PKGS.put('notemd.md2pdf/1.2.0/aarch64-apple-darwin.notemdpkg.minisig', sig)
    const r = await SELF.fetch('http://x/api/download/notemd.md2pdf/1.2.0/aarch64-apple-darwin.minisig')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toBe('application/octet-stream')
    expect(await r.text()).toContain('untrusted comment')
  })

  it('404 when the R2 object is absent', async () => {
    const r = await SELF.fetch('http://x/api/download/notemd.md2pdf/9.9.9/aarch64-apple-darwin')
    expect(r.status).toBe(404)
  })

  it('404 on a malformed / path-traversal id', async () => {
    const r = await SELF.fetch('http://x/api/download/..%2Fescape/1.0.0/x')
    expect(r.status).toBe(404)
  })

  it('405 for POST', async () => {
    const r = await SELF.fetch('http://x/api/download/notemd.md2pdf/1.2.0/aarch64-apple-darwin', {
      method: 'POST',
    })
    expect(r.status).toBe(405)
  })
})

describe('POST /api/stats/install', () => {
  it('does not recreate counters for a retired plugin', async () => {
    await testEnv.INDEX.delete('stats:notemd.openclaw-chat')
    const response = await SELF.fetch('http://x/api/stats/install', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'notemd.openclaw-chat', version: '1.0.4' }),
    })
    expect(await response.json()).toEqual({ ok: true })
    expect(await testEnv.INDEX.get('stats:notemd.openclaw-chat')).toBeNull()
  })

  it('increments the per-id counter and returns 200', async () => {
    const r = await SELF.fetch('http://x/api/stats/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'notemd.md2pdf', version: '1.2.0' }),
    })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
    expect(await testEnv.INDEX.get('stats:notemd.md2pdf')).toBe('1')

    await SELF.fetch('http://x/api/stats/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'notemd.md2pdf', version: '1.2.0' }),
    })
    expect(await testEnv.INDEX.get('stats:notemd.md2pdf')).toBe('2')
  })

  it('returns 200 even for a malformed body (fire-and-forget) without counting', async () => {
    const r = await SELF.fetch('http://x/api/stats/install', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'not json',
    })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
    expect(await testEnv.INDEX.get('stats:notemd.md2pdf')).toBeNull()
  })

  it('405 for GET', async () => {
    const r = await SELF.fetch('http://x/api/stats/install')
    expect(r.status).toBe(405)
    expect(r.headers.get('allow')).toContain('POST')
  })
})

describe('GET / (landing page)', () => {
  it('serves the HTML marketplace page with html content-type + CORS', async () => {
    const r = await SELF.fetch('http://x/')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/html')
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    const body = await r.text()
    expect(body).toContain('<!DOCTYPE html>')
    expect(body).toContain('/api/index.json')
    expect(body).toContain('Advance')
    expect(body).not.toContain('group_inspiration:')
    expect(body).toContain('Review')
    expect(body).toContain('Write')
    expect(body).toContain('Import & Export')
    expect(body).toContain('Other')
    expect(body).toContain("group_ai:'AI'")
    expect(body).toContain('System Feature')
    expect(body).toContain('Location Log')
    expect(body).toContain('位置记录')
    expect(body).toContain("'capture-import':'record'")
    expect(body).toContain("'notemd.idea-spark':'create'")
    expect(body).toContain("'notemd.power-mode':'experience'")
    expect(body).toContain("'notemd.conversation-dictionary':'ai'")
    expect(body).toContain("'notemd.assistant-mail':'record'")
    expect(body).toContain("'notemd.meetings':'record'")
    expect(body).toContain("'notemd.apple-notes':'record'")
    expect(body).toContain("'notemd.health-sync':'record'")
    expect(body).toContain('Import health data…')
    expect(body).toContain('notemd health-sync')
    expect(body).toContain("'notemd.index-viewer':'reading'")
    expect(body).toContain("'notemd.knowledge-browser':'reading'")
    expect(body).toContain("'notemd.typst-reader':'reading'")
    expect(body).toContain("'notemd.memory':'reflect'")
    expect(body).toContain("'notemd.roam-import':'record'")
    expect(body).toContain('Sync Roam Research…')
    expect(body).toContain('同步 Roam Research…')
    expect(body).toContain('Conversation Transcript Corrections…')
    expect(body).toContain('沟通转写勘误…')
    expect(body).not.toContain('Conversation Dictionary…')
    expect(body).not.toContain('沟通词典…')
    expect(body).toContain('Assistant Mail…')
    expect(body).toContain('Sync Apple Notes…')
    expect(body).toContain('Open Knowledge Browser…')
    expect(body).toContain('Meetings…')
    expect(body).toContain('Open Typeset Reader')
    expect(body).not.toContain('→ Import from Roam Research…')
    expect(body).not.toContain('→ 从 Roam Research 导入…')
    expect(body).toContain("'notemd.codex-agent':{en:'AI Action',zh:'AI 执行'}")
    expect(body).toContain("'notemd.agy-agent':{en:'AI Action',zh:'AI 执行'}")
    expect(body).toContain("'notemd.memory':{en:'AI Memory',zh:'AI 记忆'}")
    expect(body).toContain("'notemd.conversation-dictionary':{en:'AI Review',zh:'AI 审阅'}")
    expect(body).toContain("if(values.indexOf('universal')>=0)return d.platform_all")
    expect(body).toContain("arch==='aarch64-apple-darwin'")
    expect(body).toContain("arch==='x86_64-pc-windows-msvc'")
    expect(body).toContain("platform:'Platforms: '")
    expect(body).toContain("platform:'支持平台：'")
    expect(body).toContain('native backends, when present, run out of process')
    expect(body).not.toContain("each plugin's process is its own")
    expect(body).not.toContain('每个插件独立进程运行')
    expect(body).toContain('<link rel="canonical" href="https://plugins.notemd.net/">')
    expect(body).toContain('<meta property="og:title" content="note.md plugins">')
    expect(body).toContain('<meta name="twitter:card" content="summary">')
    expect(body).toContain('<a href="?lang=en" data-lang="en">EN</a>')
    expect(body).toContain('<a href="?lang=zh" data-lang="zh">中文</a>')
    expect(body).toContain('groupPlugins')
  })

  it('serves the same page at /index.html', async () => {
    const r = await SELF.fetch('http://x/index.html')
    expect(r.status).toBe(200)
    expect(r.headers.get('content-type')).toContain('text/html')
  })

  it('HEAD / returns 200 with no body', async () => {
    const r = await SELF.fetch('http://x/', { method: 'HEAD' })
    expect(r.status).toBe(200)
    expect(await r.text()).toBe('')
  })

  it('405 for POST /', async () => {
    const r = await SELF.fetch('http://x/', { method: 'POST' })
    expect(r.status).toBe(405)
    expect(r.headers.get('allow')).toContain('GET')
  })
})

describe('routing', () => {
  it('404 for an unknown path', async () => {
    const r = await SELF.fetch('http://x/api/nope')
    expect(r.status).toBe(404)
  })

  it('OPTIONS preflight returns 204 with CORS headers', async () => {
    const r = await SELF.fetch('http://x/api/index.json', { method: 'OPTIONS' })
    expect(r.status).toBe(204)
    expect(r.headers.get('access-control-allow-origin')).toBe('*')
    expect(r.headers.get('access-control-allow-methods')).toContain('GET')
  })
})
