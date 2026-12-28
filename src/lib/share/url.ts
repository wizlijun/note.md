/**
 * Pure URL helpers for share services (zero runtime/settings dependencies).
 *
 * Preserves gateway query parameters on configured service URLs — in particular
 * WorkBuddy's `https://<app>.app.workbuddy.host/?sharecode=<CODE>` — when
 * joining request paths, merging endpoint query parameters, or decorating
 * server-returned same-origin URLs.
 */

export function splitBaseUrl(value: unknown): { basePath: string; query: string } {
  if (typeof value !== 'string') return { basePath: '', query: '' }
  const trimmed = value.trim()
  if (!trimmed) return { basePath: '', query: '' }
  const hashIdx = trimmed.indexOf('#')
  const withoutHash = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed
  const qIdx = withoutHash.indexOf('?')
  if (qIdx < 0) {
    return { basePath: withoutHash.replace(/\/+$/, ''), query: '' }
  }
  const basePath = withoutHash.slice(0, qIdx).replace(/\/+$/, '')
  const query = withoutHash.slice(qIdx + 1)
  return { basePath, query }
}

export function normalizeBaseUrl(value: unknown): string {
  const { basePath, query } = splitBaseUrl(value)
  if (!basePath) return ''
  return query ? `${basePath}?${query}` : basePath
}

/**
 * Join a share service `baseUrl` (which may carry gateway query parameters like
 * `?sharecode=...`) with a request/resource `pathAndQuery` (e.g. `'/publish'`
 * or `'/a/stats-all?from=1&to=2'`), inserting the path before `?` and merging
 * query parameters without duplicate `?` or overriding explicit request params.
 */
export function buildShareUrl(baseUrl: string, pathAndQuery: string): string {
  const { basePath, query: baseQuery } = splitBaseUrl(baseUrl)
  const qIdx = pathAndQuery.indexOf('?')
  const rawPath = qIdx >= 0 ? pathAndQuery.slice(0, qIdx) : pathAndQuery
  const reqQuery = qIdx >= 0 ? pathAndQuery.slice(qIdx + 1) : ''
  const cleanPath = rawPath
    ? (rawPath.startsWith('/') ? rawPath : '/' + rawPath)
    : ''
  const joinedPath = basePath + cleanPath

  if (!baseQuery && !reqQuery) return joinedPath
  if (!baseQuery) return `${joinedPath}?${reqQuery}`
  if (!reqQuery) return `${joinedPath}?${baseQuery}`

  const merged = new URLSearchParams(reqQuery)
  const baseParams = new URLSearchParams(baseQuery)
  for (const [k, v] of baseParams.entries()) {
    if (!merged.has(k)) merged.append(k, v)
  }
  return `${joinedPath}?${merged.toString()}`
}

/**
 * Propagate any fixed query params from `baseUrl` (such as `?sharecode=...`)
 * onto a server-returned absolute URL on the same origin (e.g. `/f/<id>.png`),
 * leaving URLs on other origins or without base query params untouched.
 */
export function applyBaseQueryToUrl(returnedUrl: string, baseUrl: string): string {
  const { basePath, query: baseQuery } = splitBaseUrl(baseUrl)
  if (!returnedUrl || !baseQuery) return returnedUrl
  try {
    const target = new URL(returnedUrl)
    const base = new URL(basePath)
    if (target.origin !== base.origin) return returnedUrl
    const baseParams = new URLSearchParams(baseQuery)
    for (const [k, v] of baseParams.entries()) {
      if (!target.searchParams.has(k)) target.searchParams.append(k, v)
    }
    return target.toString()
  } catch {
    return returnedUrl
  }
}

/**
 * Append `api_key` as a query parameter onto a private API request URL.
 * Used strictly as a fallback when a hosting gateway (such as
 * `*.app.workbuddy.host`) strips the `Authorization` header on upstream calls.
 * Never call this on public share URLs.
 */
export function withApiKeyQuery(requestUrl: string, apiKey: string): string {
  const key = apiKey.trim()
  if (!requestUrl || !key) return requestUrl
  try {
    const parsed = new URL(requestUrl)
    if (!parsed.searchParams.has('api_key')) {
      parsed.searchParams.set('api_key', key)
    }
    return parsed.toString()
  } catch {
    const sep = requestUrl.includes('?') ? '&' : '?'
    return `${requestUrl}${sep}api_key=${encodeURIComponent(key)}`
  }
}

/**
 * Whether `recordUrl` belongs to the service rooted at `baseUrl` (comparing
 * origin + path prefix, independent of trailing gateway query params like
 * `?sharecode=...`). Non-URL placeholders (legacy unit tests) return true.
 */
export function isUrlOnBase(recordUrl: string | undefined, baseUrl: string): boolean {
  const { basePath } = splitBaseUrl(baseUrl)
  if (!basePath || !recordUrl) return false
  if (!/^https?:\/\//i.test(recordUrl)) return true
  const { basePath: recordPath } = splitBaseUrl(recordUrl)
  return recordPath === basePath || recordPath.startsWith(basePath + '/')
}
