import { describe, it, expect } from 'vitest'
import {
  applyBaseQueryToUrl,
  buildShareUrl,
  getActiveShareProvider,
  isUrlOnBase,
  listConfiguredShareServices,
  normalizeBaseUrl,
  normalizeShareProvider,
  resolveServiceForUrl,
  resolveShareService,
  withApiKeyQuery,
} from './config'

const reader = (bag: Record<string, unknown>) => (key: string) => bag[key]

describe('share/config', () => {
  it('defaults provider to cloudflare when unset or unknown', () => {
    expect(normalizeShareProvider(undefined)).toBe('cloudflare')
    expect(normalizeShareProvider('unknown')).toBe('cloudflare')
    expect(normalizeShareProvider('workbuddy')).toBe('workbuddy')
    expect(getActiveShareProvider(reader({}))).toBe('cloudflare')
  })

  it('normalizes trailing slashes and surrounding whitespace', () => {
    expect(normalizeBaseUrl('  https://share.example.com///  ')).toBe('https://share.example.com')
    expect(normalizeBaseUrl(undefined)).toBe('')
  })

  it('resolves independent credentials for cloudflare and workbuddy', () => {
    const read = reader({
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com/',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://wb.example.com/',
      'share.workbuddyApiKey': 'wb-key',
    })

    expect(resolveShareService(read)).toEqual({
      provider: 'workbuddy',
      baseUrl: 'https://wb.example.com',
      apiKey: 'wb-key',
    })
    expect(resolveShareService(read, 'cloudflare')).toEqual({
      provider: 'cloudflare',
      baseUrl: 'https://cf.example.com',
      apiKey: 'cf-key',
    })
  })

  it('returns null when active provider lacks baseUrl or apiKey even if the other is configured', () => {
    const read = reader({
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com',
      'share.apiKey': 'cf-key',
    })
    expect(resolveShareService(read)).toBeNull()
  })

  it('lists configured services with active provider first and deduplicates identical baseUrl', () => {
    const both = reader({
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://wb.example.com',
      'share.workbuddyApiKey': 'wb-key',
    })
    expect(listConfiguredShareServices(both).map((s) => s.provider)).toEqual(['workbuddy', 'cloudflare'])

    const sameUrl = reader({
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://same.example.com/',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://same.example.com',
      'share.workbuddyApiKey': 'wb-key',
    })
    expect(listConfiguredShareServices(sameUrl)).toEqual([
      { provider: 'workbuddy', baseUrl: 'https://same.example.com', apiKey: 'wb-key' },
    ])
  })

  it('checks whether a record URL belongs to a service base URL', () => {
    expect(isUrlOnBase('https://wb.example.com/2026-doc-abc', 'https://wb.example.com/')).toBe(true)
    expect(isUrlOnBase('https://cf.example.com/2026-doc-abc', 'https://wb.example.com')).toBe(false)
    expect(isUrlOnBase('https://wb.example.com.evil.com/x', 'https://wb.example.com')).toBe(false)
    // Legacy unit-test placeholder URLs without http(s) stay compatible.
    expect(isUrlOnBase('u', 'https://wb.example.com')).toBe(true)
  })

  it('routes revoke/delete URLs back to the originating configured provider', () => {
    const read = reader({
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://wb.example.com',
      'share.workbuddyApiKey': 'wb-key',
    })
    expect(resolveServiceForUrl('https://cf.example.com/old-slug', read)).toEqual({
      provider: 'cloudflare',
      baseUrl: 'https://cf.example.com',
      apiKey: 'cf-key',
    })
    expect(resolveServiceForUrl('https://wb.example.com/new-slug', read)).toEqual({
      provider: 'workbuddy',
      baseUrl: 'https://wb.example.com',
      apiKey: 'wb-key',
    })
    expect(resolveServiceForUrl('https://other.example.com/x', read, 'cloudflare')).toEqual({
      provider: 'cloudflare',
      baseUrl: 'https://cf.example.com',
      apiKey: 'cf-key',
    })
  })

  it('preserves WorkBuddy gateway query params (?sharecode=...) across paths, queries, and returned URLs', () => {
    const wbRaw = '  https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI#ignored  '
    const normalized = normalizeBaseUrl(wbRaw)
    expect(normalized).toBe('https://notemd-share.app.workbuddy.host?sharecode=N5VHNMXMUI')

    expect(buildShareUrl(wbRaw, '/publish')).toBe(
      'https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI',
    )
    expect(buildShareUrl(wbRaw, '/2026-12-28-doc-abc')).toBe(
      'https://notemd-share.app.workbuddy.host/2026-12-28-doc-abc?sharecode=N5VHNMXMUI',
    )
    expect(buildShareUrl(wbRaw, '/assets/og-default.png')).toBe(
      'https://notemd-share.app.workbuddy.host/assets/og-default.png?sharecode=N5VHNMXMUI',
    )
    expect(buildShareUrl(wbRaw, '/a/stats-all?from=1&to=2')).toBe(
      'https://notemd-share.app.workbuddy.host/a/stats-all?from=1&to=2&sharecode=N5VHNMXMUI',
    )
    // Does not duplicate sharecode if already present.
    expect(buildShareUrl(wbRaw, '/a/hit?sharecode=CUSTOM')).toBe(
      'https://notemd-share.app.workbuddy.host/a/hit?sharecode=CUSTOM',
    )

    // Propagates sharecode onto same-origin server-returned URLs (e.g. /upload image URL).
    expect(
      applyBaseQueryToUrl('https://notemd-share.app.workbuddy.host/f/abc123.png', wbRaw),
    ).toBe('https://notemd-share.app.workbuddy.host/f/abc123.png?sharecode=N5VHNMXMUI')
    // Leaves other-origin URLs untouched.
    expect(
      applyBaseQueryToUrl('https://cdn.other.com/f/abc123.png', wbRaw),
    ).toBe('https://cdn.other.com/f/abc123.png')

    // Origin/path matching ignores trailing query differences so updates and revokes stay bound.
    expect(
      isUrlOnBase(
        'https://notemd-share.app.workbuddy.host/2026-12-28-doc-abc?sharecode=N5VHNMXMUI',
        wbRaw,
      ),
    ).toBe(true)
    expect(
      isUrlOnBase(
        'https://other-app.app.workbuddy.host/2026-12-28-doc-abc?sharecode=N5VHNMXMUI',
        wbRaw,
      ),
    ).toBe(false)

    expect(
      withApiKeyQuery(
        'https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI',
        'nmd_secret',
      ),
    ).toBe('https://notemd-share.app.workbuddy.host/publish?sharecode=N5VHNMXMUI&api_key=nmd_secret')
  })
})
