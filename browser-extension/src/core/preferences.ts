export type ThemeId = 'default' | 'effie' | 'paper'
export type AppearanceMode = 'system' | 'light' | 'dark'
export type ColorScheme = 'light' | 'dark'

export interface ExtensionPreferences {
  enabled: boolean
  theme: ThemeId
  appearance: AppearanceMode
  fontSize: number
  lineHeight: number
  headingLineHeight: number
  tableFontSize: number
  maxWidth: number // 0 means full width
  tocOpen: boolean
  autoRefreshLocal: boolean
  disabledHosts: string[]
  customCss: string
}

export const DEFAULT_PREFERENCES: ExtensionPreferences = {
  enabled: true,
  theme: 'default',
  appearance: 'system',
  fontSize: 16,
  lineHeight: 1.7,
  headingLineHeight: 1.3,
  tableFontSize: 14,
  maxWidth: 720,
  tocOpen: false,
  autoRefreshLocal: false,
  disabledHosts: [],
  customCss: '',
}

const VALID_THEMES = new Set<ThemeId>(['default', 'effie', 'paper'])
const VALID_APPEARANCES = new Set<AppearanceMode>(['system', 'light', 'dark'])

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100))
}

export function normalizePreferences(raw: Partial<Record<keyof ExtensionPreferences, unknown>> | null | undefined): ExtensionPreferences {
  const input = raw && typeof raw === 'object' ? raw : {}
  const theme = typeof input.theme === 'string' && VALID_THEMES.has(input.theme as ThemeId)
    ? (input.theme as ThemeId)
    : DEFAULT_PREFERENCES.theme
  const appearance = typeof input.appearance === 'string' && VALID_APPEARANCES.has(input.appearance as AppearanceMode)
    ? (input.appearance as AppearanceMode)
    : DEFAULT_PREFERENCES.appearance
  const maxWidthRaw = typeof input.maxWidth === 'number' ? input.maxWidth : Number(input.maxWidth)
  const maxWidth = maxWidthRaw === 0
    ? 0
    : clampNumber(maxWidthRaw, 520, 1400, DEFAULT_PREFERENCES.maxWidth)
  const disabledHosts = Array.isArray(input.disabledHosts)
    ? [...new Set(input.disabledHosts.filter((h): h is string => typeof h === 'string' && h.trim().length > 0).map(h => h.trim().toLowerCase()))]
    : []

  return {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_PREFERENCES.enabled,
    theme,
    appearance,
    fontSize: clampNumber(input.fontSize, 13, 22, DEFAULT_PREFERENCES.fontSize),
    lineHeight: clampNumber(input.lineHeight, 1.3, 2.2, DEFAULT_PREFERENCES.lineHeight),
    headingLineHeight: clampNumber(input.headingLineHeight, 1.1, 1.6, DEFAULT_PREFERENCES.headingLineHeight),
    tableFontSize: clampNumber(input.tableFontSize, 12, 18, DEFAULT_PREFERENCES.tableFontSize),
    maxWidth,
    tocOpen: typeof input.tocOpen === 'boolean' ? input.tocOpen : DEFAULT_PREFERENCES.tocOpen,
    autoRefreshLocal: typeof input.autoRefreshLocal === 'boolean' ? input.autoRefreshLocal : DEFAULT_PREFERENCES.autoRefreshLocal,
    disabledHosts,
    customCss: typeof input.customCss === 'string' ? input.customCss.slice(0, 65_536) : '',
  }
}

export function resolveColorScheme(appearance: AppearanceMode, systemDark: boolean): ColorScheme {
  if (appearance === 'dark') return 'dark'
  if (appearance === 'light') return 'light'
  return systemDark ? 'dark' : 'light'
}

export function hostKeyForUrl(urlString: string): string | null {
  try {
    const url = new URL(urlString)
    if (url.protocol === 'file:') return 'file://'
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.hostname.toLowerCase()
    }
    return null
  } catch {
    return null
  }
}

export function isHostDisabled(prefs: Pick<ExtensionPreferences, 'enabled' | 'disabledHosts'>, urlString: string): boolean {
  if (!prefs.enabled) return true
  const key = hostKeyForUrl(urlString)
  if (!key) return false
  return prefs.disabledHosts.includes(key)
}

export function toggleHostDisabled(prefs: ExtensionPreferences, urlString: string): ExtensionPreferences {
  const key = hostKeyForUrl(urlString)
  if (!key) return prefs
  const exists = prefs.disabledHosts.includes(key)
  return {
    ...prefs,
    disabledHosts: exists
      ? prefs.disabledHosts.filter(h => h !== key)
      : [...prefs.disabledHosts, key],
  }
}
