import { describe, it, expect, beforeEach, vi } from 'vitest'

vi.mock('./client', () => ({
  post: vi.fn(),
}))
vi.mock('./records', () => {
  let bag: Record<string, any> = {}
  return {
    getRecord: (p: string) => bag[p],
    putRecord: vi.fn(async (p: string, r: any) => { bag[p] = r }),
    _reset: () => { bag = {} },
  }
})
vi.mock('./slug', () => ({
  generateSlug: vi.fn(() => '2026-05-09-foo-XYZ'),
}))

import { encodeUtf8Base64, publishHtml, vaultRelativeSrc } from './publish'
import { post } from './client'
import * as records from './records'
import { ShareError, type HtmlShareRecord } from './types'

describe('publishHtml', () => {
  beforeEach(() => {
    ;(records as any)._reset()
    vi.clearAllMocks()
  })

  it('posts html with new slug + edit_token; writes record on 200', async () => {
    ;(post as any).mockResolvedValue({})
    const r = await publishHtml({
      path: '/vault/notes/foo.md', filename: 'foo.md', html: '<p>hi</p>',
      baseUrl: 'https://w', defaultExpiry: 'never', slugRandomSuffix: true,
      src: 'notes/foo.md',
    })
    expect((post as any).mock.calls[0][0]).toBe('/publish')
    const body = (post as any).mock.calls[0][1]
    expect(body.slug).toBe('2026-05-09-foo-XYZ')
    expect(body.edit_token).toMatch(/^[0-9a-f]{32}$/)
    expect(body.html).toBe('<p>hi</p>')
    expect(body.expires_in_seconds).toBeNull()
    expect(body.metadata.src).toBe('notes/foo.md')
    expect(r.url).toBe('https://w/2026-05-09-foo-XYZ')
    expect(r.isUpdate).toBe(false)
    expect((records.getRecord('/vault/notes/foo.md') as HtmlShareRecord | undefined)?.slug).toBe('2026-05-09-foo-XYZ')
  })

  it('reuses slug + edit_token from existing record (update flow)', async () => {
    await (records as any).putRecord('/foo.md', {
      slug: 'old-slug', edit_token: 'oldtok',
      url: 'https://w/old-slug', created_at: 't', expires_at: null, filename: 'foo.md',
    })
    ;(post as any).mockResolvedValue({})
    const r = await publishHtml({
      path: '/foo.md', filename: 'foo.md', html: '<p>v2</p>',
      baseUrl: 'https://w', defaultExpiry: 'never', slugRandomSuffix: true,
      src: 'foo.md',
    })
    expect((post as any).mock.calls[0][1].slug).toBe('old-slug')
    expect((post as any).mock.calls[0][1].edit_token).toBe('oldtok')
    expect(r.isUpdate).toBe(true)
  })

  it('maps expiry strings to seconds', async () => {
    ;(post as any).mockResolvedValue({})
    await publishHtml({
      path: '/foo.md', filename: 'foo.md', html: 'h',
      baseUrl: 'https://w', defaultExpiry: '7d', slugRandomSuffix: true,
      src: 'foo.md',
    })
    expect((post as any).mock.calls[0][1].expires_in_seconds).toBe(604800)
  })

  it('starts a fresh share instead of updating when publishing to a different provider baseUrl', async () => {
    await (records as any).putRecord('/foo.md', {
      provider: 'cloudflare',
      slug: 'old-cf-slug', edit_token: 'oldtok',
      url: 'https://cf.example.com/old-cf-slug', created_at: '2026-01-01T00:00:00Z',
      expires_at: null, filename: 'foo.md',
    })
    ;(post as any).mockResolvedValue({})
    const r = await publishHtml({
      path: '/foo.md', filename: 'foo.md', html: '<p>wb</p>',
      baseUrl: 'https://wb.example.com', provider: 'workbuddy',
      defaultExpiry: 'never', slugRandomSuffix: true,
      src: 'foo.md',
    })
    expect(r.isUpdate).toBe(false)
    expect(r.slug).toBe('2026-05-09-foo-XYZ')
    expect(r.url).toBe('https://wb.example.com/2026-05-09-foo-XYZ')
    expect((post as any).mock.calls[0][1].edit_token).not.toBe('oldtok')
    const rec = records.getRecord('/foo.md') as HtmlShareRecord | undefined
    expect(rec?.provider).toBe('workbuddy')
    expect(rec?.created_at).not.toBe('2026-01-01T00:00:00Z')
  })

  it('appends WorkBuddy ?sharecode=... onto generated share URLs and preserves update detection', async () => {
    ;(post as any).mockResolvedValue({})
    const wbBase = 'https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI'
    const first = await publishHtml({
      path: '/wb.md', filename: 'wb.md', html: '<p>v1</p>',
      baseUrl: wbBase, provider: 'workbuddy',
      defaultExpiry: 'never', slugRandomSuffix: true,
      src: 'wb.md',
    })
    expect(first.isUpdate).toBe(false)
    expect(first.url).toBe('https://notemd-share.app.workbuddy.host/2026-05-09-foo-XYZ?sharecode=N5VHNMXMUI')

    const second = await publishHtml({
      path: '/wb.md', filename: 'wb.md', html: '<p>v2</p>',
      baseUrl: wbBase, provider: 'workbuddy',
      defaultExpiry: 'never', slugRandomSuffix: true,
      src: 'wb.md',
    })
    expect(second.isUpdate).toBe(true)
    expect(second.url).toBe(first.url)
  })

  it('sends UTF-8 html_base64 (not plain html) for WorkBuddy to avoid WAF XSS false positives', async () => {
    ;(post as any).mockResolvedValue({})
    const rawHtml = '<!doctype html><html><body><h1>中文测试</h1><script>alert(1)</script></body></html>'
    await publishHtml({
      path: '/waf.md', filename: 'waf.md', html: rawHtml,
      baseUrl: 'https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI',
      provider: 'workbuddy',
      defaultExpiry: '7d', slugRandomSuffix: true,
      src: 'waf.md',
    })
    const body = (post as any).mock.calls[0][1]
    expect(body.html).toBeUndefined()
    expect(body.html_base64).toBe(encodeUtf8Base64(rawHtml))
    expect(Buffer.from(body.html_base64, 'base64').toString('utf8')).toBe(rawHtml)
  })

  it('handles multi-megabyte HTML in encodeUtf8Base64 without stack overflow', () => {
    const big = '中文' + 'A'.repeat(2 * 1024 * 1024)
    const encoded = encodeUtf8Base64(big)
    expect(Buffer.from(encoded, 'base64').toString('utf8')).toBe(big)
  })
})

describe('vaultRelativeSrc', () => {
  it('returns the path relative to the vault root when under it', () => {
    expect(vaultRelativeSrc('/vault/notes/foo.md', '/vault')).toBe('notes/foo.md')
    expect(vaultRelativeSrc('/vault/foo.md', '/vault/')).toBe('foo.md')
  })
  it('throws rather than emit an absolute src (outside the vault, the root itself, or no vault)', () => {
    // We never persist an absolute src — other terminals could never resolve it.
    expect(() => vaultRelativeSrc('/elsewhere/x.md', '/vault')).toThrow(ShareError)
    expect(() => vaultRelativeSrc('/vault', '/vault')).toThrow(ShareError) // the root itself, not a child
    expect(() => vaultRelativeSrc('/any/x.md', null)).toThrow(ShareError)
  })
})
