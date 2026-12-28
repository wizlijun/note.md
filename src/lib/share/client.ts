import { ShareError, type ShareProvider, type ShareServiceTarget, type ShareSettings } from './types'
import { buildShareUrl, normalizeBaseUrl, normalizeShareProvider, resolveShareService, withApiKeyQuery } from './config'

export type ShareRequestTarget = Pick<ShareServiceTarget, 'baseUrl' | 'apiKey'> & {
  provider?: ShareProvider
}

let testSettings: ShareSettings | null = null

/** Test seam: bypass settings.svelte storage. */
export function _setSettingsForTests(s: ShareSettings | null) {
  testSettings = s
}

function resolveActiveTarget(): ShareServiceTarget | null {
  if (testSettings !== null) {
    const provider = normalizeShareProvider(testSettings.provider)
    const rawBase = provider === 'workbuddy' ? testSettings.workbuddyBaseUrl : testSettings.baseUrl
    const rawKey = provider === 'workbuddy' ? testSettings.workbuddyApiKey : testSettings.apiKey
    const baseUrl = normalizeBaseUrl(rawBase)
    const apiKey = typeof rawKey === 'string' ? rawKey.trim() : ''
    if (!baseUrl || !apiKey) return null
    return { provider, baseUrl, apiKey }
  }
  return resolveShareService()
}

function buildUrl(path: string, target?: ShareRequestTarget): { url: string; apiKey: string; provider: ShareProvider } {
  const cfg = target
    ? {
        provider: target.provider ?? 'cloudflare',
        baseUrl: normalizeBaseUrl(target.baseUrl),
        apiKey: target.apiKey.trim(),
      }
    : resolveActiveTarget()
  if (!cfg || !cfg.baseUrl || !cfg.apiKey) throw new ShareError('not_configured')
  return { url: buildShareUrl(cfg.baseUrl, path), apiKey: cfg.apiKey, provider: cfg.provider }
}

/**
 * Send an authenticated request to the share service. For WorkBuddy, we also
 * send `X-API-Key` alongside `Authorization: Bearer` (survives proxies that
 * strip `Authorization`), and if the server still responds 401 (e.g.
 * `*.app.workbuddy.host` stripped `Authorization` and the backend does not yet
 * read `X-API-Key`), retry once with `?api_key=...` on the private API call.
 */
async function fetchWithAuth(
  url: string,
  apiKey: string,
  provider: ShareProvider,
  makeInit: (headers: Record<string, string>) => RequestInit,
): Promise<Response> {
  const baseHeaders: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    ...(provider === 'workbuddy' ? { 'x-api-key': apiKey } : {}),
  }
  let res: Response
  try {
    res = await fetch(url, makeInit(baseHeaders))
  } catch (e) {
    throw new ShareError('network', e instanceof Error ? e.message : String(e))
  }
  if (res.status === 401 && provider === 'workbuddy') {
    const fallbackUrl = withApiKeyQuery(url, apiKey)
    if (fallbackUrl !== url) {
      try {
        res = await fetch(fallbackUrl, makeInit(baseHeaders))
      } catch (e) {
        throw new ShareError('network', e instanceof Error ? e.message : String(e))
      }
    }
  }
  return res
}

async function call(
  method: 'POST' | 'DELETE',
  path: string,
  body?: unknown,
  target?: ShareRequestTarget,
): Promise<any> {
  const { url, apiKey, provider } = buildUrl(path, target)
  const payload = body !== undefined ? JSON.stringify(body) : undefined
  const res = await fetchWithAuth(url, apiKey, provider, (authHeaders) => ({
    method,
    headers: {
      ...authHeaders,
      'content-type': 'application/json',
    },
    body: payload,
  }))
  if (res.ok) {
    try { return await res.json() } catch { return {} }
  }
  if (res.status === 401) throw new ShareError('auth')
  if (res.status === 403) throw new ShareError('forbidden')
  if (res.status === 404 && method === 'DELETE') return { ok: true }
  if (res.status === 409) throw new ShareError('conflict')
  if (res.status === 413) throw new ShareError('too_large')
  if (res.status === 415) throw new ShareError('unsupported')
  if (res.status >= 500) throw new ShareError('server', `HTTP ${res.status} ${res.statusText}`)
  throw new ShareError('http', `HTTP ${res.status} ${res.statusText}`)
}

export const post = (path: string, body: unknown, target?: ShareRequestTarget) =>
  call('POST', path, body, target)
export const del  = (path: string, body: unknown, target?: ShareRequestTarget) =>
  call('DELETE', path, body, target)

/** Raw POST for image upload (binary body, custom headers). */
export async function postBytes(
  path: string,
  bytes: ArrayBuffer | Uint8Array,
  contentType: string,
  extraHeaders: Record<string, string>,
  target?: ShareRequestTarget,
): Promise<any> {
  const { url, apiKey, provider } = buildUrl(path, target)
  const res = await fetchWithAuth(url, apiKey, provider, (authHeaders) => ({
    method: 'POST',
    headers: {
      ...authHeaders,
      'content-type': contentType,
      ...extraHeaders,
    },
    body: bytes as BodyInit,
  }))
  if (res.ok) {
    try { return await res.json() } catch (e) {
      throw new ShareError('parse', e instanceof Error ? e.message : String(e))
    }
  }
  if (res.status === 401) throw new ShareError('auth')
  if (res.status === 413) throw new ShareError('too_large')
  if (res.status === 415) throw new ShareError('unsupported')
  if (res.status >= 500) throw new ShareError('server', `HTTP ${res.status} ${res.statusText}`)
  throw new ShareError('http', `HTTP ${res.status} ${res.statusText}`)
}
