import { describe, it, expect, beforeEach, vi } from 'vitest'
import { post, del, postBytes, _setSettingsForTests } from './client'
import { ShareError } from './types'

const setCfg = (patch: Partial<{ baseUrl: string; apiKey: string }>) =>
  _setSettingsForTests({
    baseUrl: 'https://w.example.com',
    apiKey: 'k',
    ...patch,
  })

const mockFetch = (init: { status: number; body?: any; throws?: boolean }) => {
  globalThis.fetch = vi.fn().mockImplementation(async () => {
    if (init.throws) throw new Error('boom')
    return {
      ok: init.status >= 200 && init.status < 300,
      status: init.status,
      statusText: 'STATUS',
      json: async () => init.body ?? {},
    } as any
  })
}

describe('client', () => {
  beforeEach(() => setCfg({}))

  it('throws not_configured when baseUrl missing', async () => {
    _setSettingsForTests({})
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'not_configured' })
  })

  it('throws not_configured when apiKey missing', async () => {
    _setSettingsForTests({ baseUrl: 'https://w' })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'not_configured' })
  })

  it('throws network on fetch failure', async () => {
    mockFetch({ status: 0, throws: true })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'network' })
  })

  it('throws auth on 401', async () => {
    mockFetch({ status: 401 })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'auth' })
  })

  it('throws too_large on 413', async () => {
    mockFetch({ status: 413 })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'too_large' })
  })

  it('throws server on 503', async () => {
    mockFetch({ status: 503 })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'server' })
  })

  it('returns parsed json on 200', async () => {
    mockFetch({ status: 200, body: { ok: true } })
    expect(await post('/publish', { x: 1 })).toEqual({ ok: true })
  })

  it('strips trailing slash from baseUrl', async () => {
    _setSettingsForTests({ baseUrl: 'https://w.example.com/', apiKey: 'k' })
    mockFetch({ status: 200 })
    await post('/publish', {})
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[0]).toBe('https://w.example.com/publish')
  })

  it('sends Authorization Bearer header', async () => {
    mockFetch({ status: 200 })
    await post('/publish', {})
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[1].headers.authorization).toBe('Bearer k')
  })

  it('del passes body for DELETE', async () => {
    mockFetch({ status: 200 })
    await del('/abc-123', { edit_token: 'tok' })
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[1].method).toBe('DELETE')
    expect(JSON.parse(call[1].body)).toEqual({ edit_token: 'tok' })
  })

  it('del treats 404 as success (idempotent unshare)', async () => {
    mockFetch({ status: 404 })
    expect(await del('/x', { edit_token: 't' })).toBeTruthy()
  })

  it('del throws forbidden on 403', async () => {
    mockFetch({ status: 403 })
    await expect(del('/x', { edit_token: 't' })).rejects.toMatchObject({ kind: 'forbidden' })
  })

  it('uses workbuddy credentials when provider is workbuddy', async () => {
    _setSettingsForTests({
      provider: 'workbuddy',
      baseUrl: 'https://cf.example.com',
      apiKey: 'cf-key',
      workbuddyBaseUrl: 'https://wb.example.com/',
      workbuddyApiKey: 'wb-key',
    })
    mockFetch({ status: 200, body: { ok: true } })
    await post('/publish', { slug: 'a' })
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[0]).toBe('https://wb.example.com/publish')
    expect(call[1].headers.authorization).toBe('Bearer wb-key')
  })

  it('allows explicit target override on del for cross-provider revoke', async () => {
    _setSettingsForTests({
      provider: 'workbuddy',
      workbuddyBaseUrl: 'https://wb.example.com',
      workbuddyApiKey: 'wb-key',
    })
    mockFetch({ status: 200 })
    await del('/old-slug', { edit_token: 'tok' }, { baseUrl: 'https://cf.example.com/', apiKey: 'cf-key' })
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[0]).toBe('https://cf.example.com/old-slug')
    expect(call[1].headers.authorization).toBe('Bearer cf-key')
  })

  it('inserts request path before WorkBuddy ?sharecode query parameter', async () => {
    _setSettingsForTests({
      provider: 'workbuddy',
      workbuddyBaseUrl: 'https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI',
      workbuddyApiKey: 'wb-key',
    })
    mockFetch({ status: 200, body: { ok: true } })
    await post('/publish', { slug: '2026-12-28-a-xyz' })
    const call = (globalThis.fetch as any).mock.calls[0]
    expect(call[0]).toBe('https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI')
    expect(call[1].headers.authorization).toBe('Bearer wb-key')
    expect(call[1].headers['x-api-key']).toBe('wb-key')
    expect((globalThis.fetch as any).mock.calls).toHaveLength(1)
  })

  it('retries WorkBuddy POST and postBytes with ?api_key= when gateway strips Authorization (401)', async () => {
    _setSettingsForTests({
      provider: 'workbuddy',
      workbuddyBaseUrl: 'https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI',
      workbuddyApiKey: 'wb-key',
    })
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      const ok = url.includes('api_key=wb-key')
      return {
        ok,
        status: ok ? 200 : 401,
        statusText: ok ? 'OK' : 'Unauthorized',
        json: async () => (ok ? { ok: true, id: 'img1', ext: 'png' } : { error: 'unauthorized' }),
      } as any
    })

    expect(await post('/publish', { slug: 's' })).toEqual({ ok: true, id: 'img1', ext: 'png' })
    expect((globalThis.fetch as any).mock.calls.map((c: any[]) => c[0])).toEqual([
      'https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI',
      'https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI&api_key=wb-key',
    ])

    ;(globalThis.fetch as any).mockClear()
    const uploaded = await postBytes('/upload', new Uint8Array([1, 2]), 'image/png', { 'X-Filename': 'a.png' })
    expect(uploaded.id).toBe('img1')
    expect((globalThis.fetch as any).mock.calls.map((c: any[]) => c[0])).toEqual([
      'https://notemd-share.app.workbuddy.host/upload?sharecode=N5VHNMXMUI',
      'https://notemd-share.app.workbuddy.host/upload?sharecode=N5VHNMXMUI&api_key=wb-key',
    ])
  })

  it('never retries with ?api_key= or sends x-api-key for Cloudflare Worker', async () => {
    setCfg({ baseUrl: 'https://cf.example.com', apiKey: 'cf-key' })
    mockFetch({ status: 401 })
    await expect(post('/publish', {})).rejects.toMatchObject({ kind: 'auth' })
    expect((globalThis.fetch as any).mock.calls).toHaveLength(1)
    expect((globalThis.fetch as any).mock.calls[0][1].headers['x-api-key']).toBeUndefined()
  })
})
