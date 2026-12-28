import { exists, mkdir, readDir, readTextFile, writeTextFile } from '@tauri-apps/plugin-fs'
import { createAnalyticsStore, type Fs } from './store.svelte'
import { assembleRows, type AssembleDeps, type InsightRow } from './dashboard.svelte'
import { DEFAULT_WEIGHTS } from './value'
import { fetchAudienceStatsAll, fetchAudienceSessions, type AudienceSession, type AudienceStats } from './audience'
import { localTzOffsetMinutes } from './model'
import { renderDailyReport } from './report'
import { getDeviceId } from '../settings.svelte'
import { sotvaultStore } from '../sotvault.svelte'
import { getRecord } from '../share/records'
import { buildShareUrl, listConfiguredShareServices } from '../share/config'
import { basename } from '../fs'

const fs: Fs = {
  exists: (p) => exists(p),
  mkdir: (p, o) => mkdir(p, o).then(() => {}),
  readDir: async (p) => (await readDir(p)).map((e) => ({ name: e.name, isFile: e.isFile })),
  readTextFile: (p) => readTextFile(p),
  writeTextFile: (p, c) => writeTextFile(p, c),
}

const trimSlash = (s: string) => s.replace(/\/+$/, '')

function mergeAudienceStats(target: AudienceStats | undefined, incoming: AudienceStats): AudienceStats {
  if (!target) {
    return {
      total_ms: incoming.total_ms,
      unique_readers: incoming.unique_readers,
      days: { ...incoming.days },
      ...(incoming.src ? { src: incoming.src } : {}),
    }
  }
  const days: Record<string, number> = { ...target.days }
  for (const [day, ms] of Object.entries(incoming.days)) {
    days[day] = (days[day] ?? 0) + ms
  }
  return {
    total_ms: target.total_ms + incoming.total_ms,
    unique_readers: target.unique_readers + incoming.unique_readers,
    days,
    ...(target.src ?? incoming.src ? { src: target.src ?? incoming.src } : {}),
  }
}

/**
 * Build the dashboard/report data dependencies (owner analytics from the Vault +
 * audience stats from configured share service(s), joined via share records).
 * Shared by the in-app Insights window and the `notemd reading-insights report`
 * CLI so the CLI gets the SAME online (audience) data — ALL audience data is
 * fetched by date in one `/a/stats-all` request per configured service.
 */
export function buildDashboardDeps(vaultOverride?: string | null): AssembleDeps {
  const vaultRoot = vaultOverride ?? sotvaultStore.vaultRoot
  const services = listConfiguredShareServices()
  const primaryBaseUrl = services[0]?.baseUrl ?? ''
  const slugBaseUrl = new Map<string, string>()
  return {
    readDevices: () =>
      createAnalyticsStore({
        fs,
        vaultRoot: () => vaultRoot,
        deviceId: getDeviceId(),
        deviceName: '',
        tzOffsetMinutes: localTzOffsetMinutes(),
      }).readAllDevices(),
    resolveShare: (docKey) => {
      const path = docKey.startsWith('rel:')
        ? vaultRoot
          ? trimSlash(vaultRoot) + '/' + docKey.slice(4)
          : null
        : docKey.slice(4) // 'abs:'
      const rec = path ? getRecord(path) : undefined
      return {
        path,
        label: path ? basename(path) : docKey,
        slug: (rec && 'slug' in rec ? rec.slug : null) ?? null,
        url: (rec && 'url' in rec ? rec.url : null) ?? null,
      }
    },
    fetchAudienceAll: async (from, to) => {
      if (services.length === 0) return {}
      const results = await Promise.all(
        services.map(async (svc) => ({
          baseUrl: svc.baseUrl,
          stats: await fetchAudienceStatsAll(svc.baseUrl, svc.apiKey, from, to, svc.provider),
        })),
      )
      const merged: Record<string, AudienceStats> = {}
      for (const { baseUrl, stats } of results) {
        for (const [slug, stat] of Object.entries(stats)) {
          if (!slugBaseUrl.has(slug)) slugBaseUrl.set(slug, baseUrl)
          merged[slug] = mergeAudienceStats(merged[slug], stat)
        }
      }
      return merged
    },
    resolveSrc: (src) => {
      // Absolute path (file outside the vault) → device-local abs: key, as-is.
      if (src.startsWith('/')) return { docKey: `abs:${src}`, path: src, label: basename(src) }
      // Otherwise vault-relative → rel: key + absolute path under the vault root.
      const path = vaultRoot ? trimSlash(vaultRoot) + '/' + src : null
      return { docKey: `rel:${src}`, path, label: basename(src) }
    },
    // Audience-only shares carry no local record; prefer the service that returned the slug.
    resolveSlugUrl: (slug) => {
      const base = slugBaseUrl.get(slug) ?? primaryBaseUrl
      return base ? buildShareUrl(base, `/${slug}`) : null
    },
    weights: DEFAULT_WEIGHTS,
  }
}

/**
 * Lazily fetch and merge the audience reading intervals for a row's share slugs
 * (called when a dashboard row is expanded). Uses configured share service(s).
 * Fail-soft: slugs that error contribute nothing. Result is sorted by start.
 */
export async function fetchRowAudienceSessions(
  slugs: string[],
  fromDay: string,
  toDay: string,
): Promise<AudienceSession[]> {
  const services = listConfiguredShareServices()
  if (services.length === 0 || slugs.length === 0) return []
  const lists = await Promise.all(
    services.flatMap((svc) =>
      slugs.map((slug) => fetchAudienceSessions(svc.baseUrl, svc.apiKey, slug, fromDay, toDay, svc.provider)),
    ),
  )
  return lists.flat().sort((a, b) => a.start - b.start)
}

/**
 * Fetch every shared row's audience reading intervals for the report, keyed by
 * docKey (a row may map several slugs → merged). Fail-soft per row. Rows with no
 * slugs are skipped. Used by both the in-app and CLI report generators.
 */
export async function buildReportAudienceSessions(
  rows: InsightRow[],
  fromDay: string,
  toDay: string,
): Promise<Record<string, AudienceSession[]>> {
  const shared = rows.filter((r) => r.slugs.length > 0)
  const entries = await Promise.all(
    shared.map(async (r) => [r.docKey, await fetchRowAudienceSessions(r.slugs, fromDay, toDay)] as const),
  )
  return Object.fromEntries(entries.filter(([, s]) => s.length > 0))
}

/** Assemble rows + render the daily report markdown (owner + audience + value +
 *  read/edit & audience time intervals). */
export async function generateInsightsReport(
  fromDay: string,
  toDay: string,
  vaultOverride?: string | null,
): Promise<{ filename: string; markdown: string }> {
  const rows = await assembleRows(buildDashboardDeps(vaultOverride), fromDay, toDay)
  const audSessions = await buildReportAudienceSessions(rows, fromDay, toDay)
  return renderDailyReport(rows, fromDay, toDay, audSessions)
}
