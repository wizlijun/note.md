import { ShareError, type ShareServiceTarget, type ShareSettings } from './types'
import { buildShareUrl, normalizeBaseUrl, normalizeShareProvider, resolveShareService } from './config'

export type ShareRequestTarget = Pick<ShareServiceTarget, 'baseUrl' | 'apiKey'>

let testSettings: ShareSettings | null = null

/** Test seam: bypass settings.svelte storage. */
export function _setSettingsForTests(s: ShareSettings | null) {
  testSettings = s
}

function resolveActiveTarget(): ShareRequestTarget | null {
  if (testSettings !== null) {
    const provider = normalizeShareProvider(testSettings.provider)
    const rawBase = provider === 'workbuddy' ? testSettings.workbuddyBaseUrl : testSettings.baseUrl
    const rawKey = provider === 'workbuddy' ? testSettings.workbuddyApiKey : testSettings.apiKey
    const baseUrl = normalizeBaseUrl(rawBase)
    const apiKey = typeof rawKey === 'string' ? rawKey.trim() : ''
    if (!baseUrl || !apiKey) return null
    return { baseUrl, apiKey }
  }
  return resolveShareService()
}

function buildUrl(path: string, target?: ShareRequestTarget): { url: string; apiKey: string } {
  const cfg = target
    ? { baseUrl: normalizeBaseUrl(target.baseUrl), apiKey: target.apiKey.trim() }
    : resolveActiveTarget()
  if (!cfg || !cfg.baseUrl || !cfg.apiKey) throw new ShareError('not_configured')
  return { url: buildShareUrl(cfg.baseUrl, path), apiKey: cfg.apiKey }
}

async function call(
  method: 'POST' | 'DELETE',
  path: string,
  body?: unknown,
  target?: ShareRequestTarget,
): Promise<any> {
  const { url, apiKey } = buildUrl(path, target)
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (e) {
    throw new ShareError('network', e instanceof Error ? e.message : String(e))
  }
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
  const { url, apiKey } = buildUrl(path, target)
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': contentType,
        ...extraHeaders,
      },
      body: bytes as BodyInit,
    })
  } catch (e) {
    throw new ShareError('network', e instanceof Error ? e.message : String(e))
  }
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
