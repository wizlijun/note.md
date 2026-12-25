import {
  hostKeyForUrl,
  isHostDisabled,
  toggleHostDisabled,
  type AppearanceMode,
  type ExtensionPreferences,
  type ThemeId,
} from '../core/preferences'
import { loadPreferences, savePreferences } from '../core/storage'
import { BUILT_IN_THEMES } from '../core/themes'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

async function initPopup(): Promise<void> {
  let prefs: ExtensionPreferences = await loadPreferences()
  const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const tabUrl = activeTab?.url ?? ''

  // Check file:// scheme permission
  chrome.extension.isAllowedFileSchemeAccess(allowed => {
    const banner = $('file-banner')
    banner.hidden = allowed
  })

  $('open-ext-settings').addEventListener('click', () => {
    chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` })
  })

  $('open-options-btn').addEventListener('click', () => {
    chrome.runtime.openOptionsPage()
  })

  const globalCb = $<HTMLInputElement>('global-enabled')
  const fontRange = $<HTMLInputElement>('font-size')
  const lhRange = $<HTMLInputElement>('line-height')
  const siteToggleBtn = $<HTMLButtonElement>('site-toggle-btn')
  const tabCard = $('tab-card')
  const tabStatusText = $('tab-status-text')
  const tabActionBtn = $<HTMLButtonElement>('tab-action-btn')

  let tabStatus: { isMarkdownPage: boolean; rendered: boolean; rawMode: boolean } | null = null
  if (activeTab?.id) {
    try {
      tabStatus = await chrome.tabs.sendMessage(activeTab.id, { type: 'notemd:get-status' })
    } catch {
      tabStatus = null
    }
  }

  function render(): void {
    globalCb.checked = prefs.enabled
    fontRange.value = String(prefs.fontSize)
    $('font-size-val').textContent = `${prefs.fontSize}px`
    lhRange.value = String(prefs.lineHeight)
    $('line-height-val').textContent = prefs.lineHeight.toFixed(2)

    const themeSeg = $('theme-seg')
    themeSeg.innerHTML = ''
    for (const theme of BUILT_IN_THEMES) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = theme.name
      if (prefs.theme === theme.id) b.className = 'active'
      b.addEventListener('click', () => void patch({ theme: theme.id as ThemeId }))
      themeSeg.append(b)
    }

    const appSeg = $('appearance-seg')
    appSeg.innerHTML = ''
    for (const [mode, label] of [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      if (prefs.appearance === mode) b.className = 'active'
      b.addEventListener('click', () => void patch({ appearance: mode as AppearanceMode }))
      appSeg.append(b)
    }

    const hostKey = hostKeyForUrl(tabUrl)
    if (hostKey) {
      siteToggleBtn.hidden = false
      const disabled = prefs.disabledHosts.includes(hostKey)
      siteToggleBtn.textContent = disabled ? `恢复 ${hostKey}` : `在此站点暂停`
    } else {
      siteToggleBtn.hidden = true
    }

    if (tabStatus?.isMarkdownPage) {
      tabCard.hidden = false
      tabStatusText.textContent = tabStatus.rawMode ? '当前为 Markdown 源码' : '已按 note.md 渲染'
      tabActionBtn.textContent = tabStatus.rawMode ? '切换渲染' : '查看源码'
    } else {
      tabCard.hidden = true
    }
  }

  async function patch(next: Partial<ExtensionPreferences>): Promise<void> {
    prefs = await savePreferences(next)
    render()
  }

  globalCb.addEventListener('change', () => void patch({ enabled: globalCb.checked }))
  fontRange.addEventListener('input', () => void patch({ fontSize: Number(fontRange.value) }))
  lhRange.addEventListener('input', () => void patch({ lineHeight: Number(lhRange.value) }))

  siteToggleBtn.addEventListener('click', async () => {
    const next = toggleHostDisabled(prefs, tabUrl)
    prefs = await savePreferences({ disabledHosts: next.disabledHosts })
    if (!isHostDisabled(prefs, tabUrl) && activeTab?.id && tabStatus?.isMarkdownPage && !tabStatus.rendered) {
      await chrome.tabs.sendMessage(activeTab.id, { type: 'notemd:force-render' }).catch(() => {})
    }
    render()
  })

  tabActionBtn.addEventListener('click', async () => {
    if (!activeTab?.id || !tabStatus?.isMarkdownPage) return
    if (!tabStatus.rendered && tabStatus.rawMode) {
      await chrome.tabs.sendMessage(activeTab.id, { type: 'notemd:force-render' }).catch(() => {})
      tabStatus = { ...tabStatus, rendered: true, rawMode: false }
    } else {
      const res = await chrome.tabs.sendMessage(activeTab.id, { type: 'notemd:toggle-raw' }).catch(() => null)
      if (res && typeof res.rawMode === 'boolean') {
        tabStatus = { ...tabStatus, rawMode: res.rawMode, rendered: !res.rawMode }
      }
    }
    render()
  })

  render()
}

void initPopup()
