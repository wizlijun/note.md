import { buildShareUrl, withApiKeyQuery } from '../share/url'
import type { ShareProvider } from '../share/types'

export interface AudienceStats {
  total_ms: number
  unique_readers: number
  days: Record<string, number>
  /** The source md's path relative to the vault root (e.g. `notes/foo.md`), or an
   *  absolute path if it lives outside the vault. Recorded at publish time so an
   *  online-read share maps back to the right local document. Absent for shares
   *  published before this was tracked. */
  src?: string
}

/** One anonymous audience reading interval, as returned by `/a/sessions`. */
export interface AudienceSession {
  start: number
  end: number
  ms: number
}

/** Inclusive day range → epoch-ms [start-of-from, end-of-to] in UTC. */
export function dayRangeToEpoch(fromDay: string, toDay: string): { from: number; to: number } {
  return {
    from: Date.parse(fromDay + 'T00:00:00.000Z'),
    to: Date.parse(toDay + 'T23:59:59.999Z'),
  }
}

async function fetchAudienceWithAuth(
  url: string,
  apiKey: string,
  provider: ShareProvider | undefined,
  init: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init.headers ?? {}),
    Authorization: `Bearer ${apiKey}`,
    ...(provider === 'workbuddy' ? { 'X-API-Key': apiKey } : {}),
  }
  const reqInit: RequestInit = { ...init, headers }
  let res = await fetch(url, reqInit)
  if (res.status === 401 && provider === 'workbuddy') {
    const fallbackUrl = withApiKeyQuery(url, apiKey)
    if (fallbackUrl !== url) res = await fetch(fallbackUrl, reqInit)
  }
  return res
}

/**
 * Fetch audience aggregates for one shared slug. Authenticated with the share
 * API key (the same key used to publish). Fail-soft: returns null on any error.
 */
export async function fetchAudienceStats(
  baseUrl: string,
  apiKey: string,
  slug: string,
  fromDay: string,
  toDay: string,
  provider?: ShareProvider,
): Promise<AudienceStats | null> {
  try {
    const { from, to } = dayRangeToEpoch(fromDay, toDay)
    const url = buildShareUrl(baseUrl, `/a/stats?slug=${encodeURIComponent(slug)}&from=${from}&to=${to}`)
    const res = await fetchAudienceWithAuth(url, apiKey, provider)
    if (!res.ok) return null
    return (await res.json()) as AudienceStats
  } catch {
    return null
  }
}

/**
 * Fetch audience aggregates for many slugs in ONE request (the author's share
 * API key authenticates all of them). Returns a `{ slug: stats }` map; slugs
 * with no data map to `{ total_ms: 0, unique_readers: 0, days: {} }`. Fail-soft:
 * returns `{}` on any error.
 */
export async function fetchAudienceStatsBatch(
  baseUrl: string,
  apiKey: string,
  slugs: string[],
  fromDay: string,
  toDay: string,
  provider?: ShareProvider,
): Promise<Record<string, AudienceStats>> {
  if (slugs.length === 0) return {}
  try {
    const { from, to } = dayRangeToEpoch(fromDay, toDay)
    const res = await fetchAudienceWithAuth(buildShareUrl(baseUrl, '/a/stats-batch'), apiKey, provider, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slugs, from, to }),
    })
    if (!res.ok) return {}
    return (await res.json()) as Record<string, AudienceStats>
  } catch {
    return {}
  }
}

/**
 * Fetch audience aggregates for EVERY slug that had a reader in the range, in one
 * request — no slug list required. The server reads per-day rollup DOs over the
 * range (O(days), independent of how many shares exist), so this stays fast as
 * the library grows. Returns a `{ slug: stats }` map. Fail-soft: `{}` on error.
 */
export async function fetchAudienceStatsAll(
  baseUrl: string,
  apiKey: string,
  fromDay: string,
  toDay: string,
  provider?: ShareProvider,
): Promise<Record<string, AudienceStats>> {
  try {
    const { from, to } = dayRangeToEpoch(fromDay, toDay)
    const res = await fetchAudienceWithAuth(
      buildShareUrl(baseUrl, `/a/stats-all?from=${from}&to=${to}`),
      apiKey,
      provider,
      { cache: 'no-store' },
    )
    if (!res.ok) return {}
    return (await res.json()) as Record<string, AudienceStats>
  } catch {
    return {}
  }
}

/**
 * Fetch one share's discrete audience reading intervals for a day range. Lazily
 * called when a dashboard row is expanded (kept out of the aggregate load).
 * Authenticated with the share API key. Fail-soft: returns `[]` on any error.
 */
export async function fetchAudienceSessions(
  baseUrl: string,
  apiKey: string,
  slug: string,
  fromDay: string,
  toDay: string,
  provider?: ShareProvider,
): Promise<AudienceSession[]> {
  try {
    const { from, to } = dayRangeToEpoch(fromDay, toDay)
    const url = buildShareUrl(baseUrl, `/a/sessions?slug=${encodeURIComponent(slug)}&from=${from}&to=${to}`)
    const res = await fetchAudienceWithAuth(url, apiKey, provider, { cache: 'no-store' })
    if (!res.ok) return []
    const body = (await res.json()) as { sessions?: AudienceSession[] }
    return Array.isArray(body.sessions) ? body.sessions : []
  } catch {
    return []
  }
}
