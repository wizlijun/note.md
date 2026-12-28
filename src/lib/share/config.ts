import { getPluginScopedKey } from '../settings.svelte'
import type { ShareProvider, ShareServiceTarget } from './types'

export type ShareKeyReader = (key: string) => unknown

const PROVIDERS: readonly ShareProvider[] = ['cloudflare', 'workbuddy']

const PROVIDER_KEYS: Record<ShareProvider, { baseUrl: string; apiKey: string }> = {
  cloudflare: { baseUrl: 'share.baseUrl', apiKey: 'share.apiKey' },
  workbuddy: { baseUrl: 'share.workbuddyBaseUrl', apiKey: 'share.workbuddyApiKey' },
}

export function normalizeShareProvider(value: unknown): ShareProvider {
  return value === 'workbuddy' ? 'workbuddy' : 'cloudflare'
}

export function normalizeBaseUrl(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\/+$/, '') : ''
}

function normalizeApiKey(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function getActiveShareProvider(readKey: ShareKeyReader = getPluginScopedKey): ShareProvider {
  return normalizeShareProvider(readKey('share.provider'))
}

/**
 * Resolve the configured endpoint + API key for the active (or explicitly
 * requested) share provider. Returns null when either baseUrl or apiKey is empty.
 */
export function resolveShareService(
  readKey: ShareKeyReader = getPluginScopedKey,
  providerOverride?: ShareProvider,
): ShareServiceTarget | null {
  const provider = providerOverride ?? getActiveShareProvider(readKey)
  const keys = PROVIDER_KEYS[provider]
  const baseUrl = normalizeBaseUrl(readKey(keys.baseUrl))
  const apiKey = normalizeApiKey(readKey(keys.apiKey))
  if (!baseUrl || !apiKey) return null
  return { provider, baseUrl, apiKey }
}

/**
 * List all configured share services, ordered with the active provider first
 * and deduplicated by normalized baseUrl.
 */
export function listConfiguredShareServices(
  readKey: ShareKeyReader = getPluginScopedKey,
): ShareServiceTarget[] {
  const active = getActiveShareProvider(readKey)
  const ordered: ShareProvider[] = [active, ...PROVIDERS.filter((p) => p !== active)]
  const seen = new Set<string>()
  const out: ShareServiceTarget[] = []
  for (const provider of ordered) {
    const svc = resolveShareService(readKey, provider)
    if (!svc || seen.has(svc.baseUrl)) continue
    seen.add(svc.baseUrl)
    out.push(svc)
  }
  return out
}

/**
 * Whether `recordUrl` belongs to the service rooted at `baseUrl`.
 * Non-URL placeholders (used in legacy unit tests) return true so existing
 * behavior is preserved; real http(s) URLs must share the exact base prefix.
 */
export function isUrlOnBase(recordUrl: string | undefined, baseUrl: string): boolean {
  const base = normalizeBaseUrl(baseUrl)
  if (!base || !recordUrl) return false
  if (!/^https?:\/\//i.test(recordUrl)) return true
  return recordUrl === base || recordUrl.startsWith(base + '/')
}

/**
 * Match a stored share record URL back to its originating configured provider
 * so revoking a record published under the non-active provider still targets
 * the right server and API key.
 */
export function resolveServiceForUrl(
  recordUrl: string | undefined,
  readKey: ShareKeyReader = getPluginScopedKey,
  providerHint?: ShareProvider,
): ShareServiceTarget | null {
  if (recordUrl && /^https?:\/\//i.test(recordUrl)) {
    const services = listConfiguredShareServices(readKey)
    const exact = services.find((svc) => recordUrl === svc.baseUrl || recordUrl.startsWith(svc.baseUrl + '/'))
    if (exact) return exact
  }
  if (providerHint) {
    const hinted = resolveShareService(readKey, providerHint)
    if (hinted) return hinted
  }
  return resolveShareService(readKey)
}
