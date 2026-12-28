import { describe, it, expect, vi, beforeEach } from 'vitest'

const settingsBag: Record<string, unknown> = {}

vi.mock('@tauri-apps/plugin-fs', () => ({
  exists: vi.fn(async () => false),
  mkdir: vi.fn(async () => {}),
  readDir: vi.fn(async () => []),
  readTextFile: vi.fn(async () => ''),
  writeTextFile: vi.fn(async () => {}),
}))
vi.mock('../settings.svelte', () => ({
  getDeviceId: () => 'dev-1',
  getPluginScopedKey: (k: string) => settingsBag[k],
}))
vi.mock('../sotvault.svelte', () => ({
  sotvaultStore: { vaultRoot: '/vault' },
}))
vi.mock('../share/records', () => ({
  getRecord: () => undefined,
}))
vi.mock('./audience', () => ({
  fetchAudienceStatsAll: vi.fn(),
  fetchAudienceSessions: vi.fn(),
}))

import { buildDashboardDeps, fetchRowAudienceSessions } from './run'
import { fetchAudienceStatsAll, fetchAudienceSessions, type AudienceStats } from './audience'

describe('insights/run multi-provider audience aggregation', () => {
  beforeEach(() => {
    for (const k of Object.keys(settingsBag)) delete settingsBag[k]
    vi.clearAllMocks()
  })

  it('merges audience stats across Cloudflare and WorkBuddy and resolves each slug to its own origin', async () => {
    Object.assign(settingsBag, {
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com/',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://wb.example.com/',
      'share.workbuddyApiKey': 'wb-key',
    })
    vi.mocked(fetchAudienceStatsAll).mockImplementation(async (baseUrl): Promise<Record<string, AudienceStats>> => {
      if (baseUrl === 'https://wb.example.com') {
        return { 'wb-slug': { total_ms: 12000, unique_readers: 2, days: { '2026-12-28': 12000 }, src: 'notes/a.md' } }
      }
      return { 'cf-slug': { total_ms: 8000, unique_readers: 1, days: { '2026-12-28': 8000 }, src: 'notes/b.md' } }
    })

    const deps = buildDashboardDeps('/vault')
    const all = await deps.fetchAudienceAll('2026-12-28', '2026-12-28')

    expect(fetchAudienceStatsAll).toHaveBeenCalledTimes(2)
    expect(all['wb-slug']?.total_ms).toBe(12000)
    expect(all['cf-slug']?.total_ms).toBe(8000)
    expect(deps.resolveSlugUrl('wb-slug')).toBe('https://wb.example.com/wb-slug')
    expect(deps.resolveSlugUrl('cf-slug')).toBe('https://cf.example.com/cf-slug')
  })

  it('fetches and sorts audience sessions across configured providers', async () => {
    Object.assign(settingsBag, {
      'share.provider': 'workbuddy',
      'share.baseUrl': 'https://cf.example.com',
      'share.apiKey': 'cf-key',
      'share.workbuddyBaseUrl': 'https://wb.example.com',
      'share.workbuddyApiKey': 'wb-key',
    })
    vi.mocked(fetchAudienceSessions).mockImplementation(async (baseUrl) =>
      baseUrl === 'https://wb.example.com'
        ? [{ start: 2000, end: 5000, ms: 3000 }]
        : [{ start: 1000, end: 2500, ms: 1500 }],
    )

    const sessions = await fetchRowAudienceSessions(['s1'], '2026-12-28', '2026-12-28')
    expect(sessions).toEqual([
      { start: 1000, end: 2500, ms: 1500 },
      { start: 2000, end: 5000, ms: 3000 },
    ])
  })

  it('preserves WorkBuddy ?sharecode=... in resolveSlugUrl', async () => {
    Object.assign(settingsBag, {
      'share.provider': 'workbuddy',
      'share.workbuddyBaseUrl': 'https://notemd-share.app.workbuddy.host/?sharecode=N5VHNMXMUI',
      'share.workbuddyApiKey': 'wb-key',
    })
    vi.mocked(fetchAudienceStatsAll).mockResolvedValue({
      '2026-12-28-doc-abc': { total_ms: 5000, unique_readers: 1, days: { '2026-12-28': 5000 } },
    })

    const deps = buildDashboardDeps('/vault')
    await deps.fetchAudienceAll('2026-12-28', '2026-12-28')
    expect(deps.resolveSlugUrl('2026-12-28-doc-abc')).toBe(
      'https://notemd-share.app.workbuddy.host/2026-12-28-doc-abc?sharecode=N5VHNMXMUI',
    )
  })
})
