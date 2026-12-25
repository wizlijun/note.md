import { DEFAULT_PREFERENCES, normalizePreferences, type ExtensionPreferences } from './preferences'

const SYNC_KEYS: Array<keyof ExtensionPreferences> = [
  'enabled',
  'theme',
  'appearance',
  'fontSize',
  'lineHeight',
  'headingLineHeight',
  'tableFontSize',
  'maxWidth',
  'tocOpen',
  'autoRefreshLocal',
  'disabledHosts',
]

export async function loadPreferences(): Promise<ExtensionPreferences> {
  if (typeof chrome === 'undefined' || !chrome.storage) {
    return { ...DEFAULT_PREFERENCES }
  }
  const [syncData, localData] = await Promise.all([
    chrome.storage.sync.get(SYNC_KEYS).catch(() => ({})),
    chrome.storage.local.get(['customCss']).catch(() => ({})),
  ])
  return normalizePreferences({ ...syncData, ...localData })
}

let writeQueue: Promise<unknown> = Promise.resolve()

export async function savePreferences(patch: Partial<ExtensionPreferences>): Promise<ExtensionPreferences> {
  const run = async (): Promise<ExtensionPreferences> => {
    const current = await loadPreferences()
    const next = normalizePreferences({ ...current, ...patch })
    if (typeof chrome === 'undefined' || !chrome.storage) return next

    const syncPayload: Record<string, unknown> = {}
    for (const key of SYNC_KEYS) syncPayload[key] = next[key]
    await Promise.all([
      chrome.storage.sync.set(syncPayload),
      chrome.storage.local.set({ customCss: next.customCss }),
    ])
    return next
  }
  const result = writeQueue.then(run, run)
  writeQueue = result.then(() => undefined, () => undefined)
  return result
}

export function subscribePreferences(onChange: (prefs: ExtensionPreferences) => void): () => void {
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return () => {}
  }
  const listener = (_changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
    if (areaName !== 'sync' && areaName !== 'local') return
    void loadPreferences().then(onChange)
  }
  chrome.storage.onChanged.addListener(listener)
  return () => chrome.storage.onChanged.removeListener(listener)
}
