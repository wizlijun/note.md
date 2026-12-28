// @vitest-environment happy-dom
//
// The regression this file exists for: the Search & Index tab used to load
// its data from the tab-strip button's `onclick`, so the OTHER entry point —
// `SearchPanel.svelte`'s gear button, which goes through
// `openSettings('search')` → `pendingSettingsTab` → `selectedTab` and never
// touches that button — opened a page that had never called `stats()`. A
// fully built index rendered as "— / — / Last built: Never" plus the
// affirmative falsehood "No files are currently skipped", on the very panel
// whose job is to explain why a file is missing from search.
//
// Three separate task reviews accepted the claim that no component-test
// harness existed for this file. `ThemeImportDialog.test.ts` is one; the real
// obstacle was only SettingsDialog's import surface, mocked below.
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest'
import { mount, unmount, flushSync } from 'svelte'

// SettingsDialog pulls in most of the app's store layer transitively. Only
// the Tauri host boundary needs stubbing — the stores themselves run for
// real, which is what makes this a test of the wiring rather than of a mock.
// `sotvault_vault_root` is special-cased to resolve — several Save buttons
// in the new C-T11 blocks below (source globs / weights) are correctly
// gated on `vaultSettings.vaultPath` being truthy (same gate the
// pre-existing search-exclude-dirs/threshold Save buttons use), and that
// field is populated from exactly this command in `loadVaultSettings()`.
// Every OTHER command still rejects, including `notemd_vault_settings_set`
// itself — the weights-rejection test below depends on that save call
// failing.
//
// `defaultInvokeImpl` is exposed via `vi.hoisted` (not just captured in the
// factory closure) so the per-row-match-count test below can temporarily
// swap in a richer implementation (one that also answers
// `notemd_vault_settings_get`/`notemd_search_glob_matches`) and this file's
// `beforeEach` can then restore the plain default for every other test —
// `vi.clearAllMocks()` alone does NOT undo a `.mockImplementation()`
// override, only clears call history.
const { invokeMock, defaultInvokeImpl } = vi.hoisted(() => {
  const defaultInvokeImpl = async (cmd: string, _args?: unknown): Promise<unknown> => {
    if (cmd === 'desktop_capabilities') return { distributionChannel: 'direct', cliInstall: true, themeFontInstall: true, setDefaultApp: true, location: true, globalShortcuts: true, windowDecorations: true }
    if (cmd === 'plugin_market_host_triple') return 'x86_64-unknown-linux-gnu'
    if (cmd === 'sotvault_vault_root') return '/tmp/vault'
    throw new Error('no tauri host in vitest')
  }
  return { invokeMock: vi.fn(defaultInvokeImpl), defaultInvokeImpl }
})
vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
  convertFileSrc: (p: string) => p,
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async () => () => {}),
  emit: vi.fn(async () => {}),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  ask: vi.fn(async () => false),
  confirm: vi.fn(async () => false),
  open: vi.fn(async () => null),
  save: vi.fn(async () => null),
  message: vi.fn(async () => {}),
}))
// The unlabeled-tier-click test (design spec §7.4) routes through
// `setActiveView`/`setSideVisible` (`../lib/side-panel/registry.svelte`),
// both of which call `Store.load(...)` before touching `sidePanels` state —
// without this mock that hits the same unmocked `invoke` boundary as
// everything else here and would reject before `sidePanels`/`searchStore`
// ever update. Same stub shape as `SearchPanel.test.ts`'s.
vi.mock('@tauri-apps/plugin-store', () => ({
  Store: { load: vi.fn(async () => ({ get: vi.fn(async () => undefined), set: vi.fn(async () => {}), save: vi.fn(async () => {}) })) },
}))
// Desktop, not iOS — the tab is `!isIOSPlatform`-gated in the strip.
vi.mock('@tauri-apps/plugin-os', () => ({ platform: vi.fn(() => 'macos'), type: () => 'macos', arch: () => 'x86_64' }))
const { writeTextMock } = vi.hoisted(() => ({ writeTextMock: vi.fn(async (_text: string) => {}) }))
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: writeTextMock }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: vi.fn(async () => null) }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: vi.fn(async () => '6.1015.1') }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: vi.fn(async () => {}), exit: vi.fn(async () => {}) }))
vi.mock('@tauri-apps/api/webviewWindow', () => ({
  WebviewWindow: class { static getCurrent() { return { label: 'main' } } },
  getCurrentWebviewWindow: () => ({ label: 'main', listen: async () => () => {} }),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ label: 'main', listen: async () => () => {} }),
}))

import { openSettings, closeSettings, uiState } from '../lib/ui-state.svelte'
import { indexStatus, _setIndexApi } from '../lib/search/index-status.svelte'
import { sotvaultStore } from '../lib/sotvault.svelte'
import type { SearchStats, SearchProgress, SearchResponse } from '../lib/search/api'
import { searchStore, _setSearchImpl } from '../lib/search/store.svelte'
import { sidePanels } from '../lib/side-panel/registry.svelte'
import { toasts } from '../lib/toast.svelte'
import { getPluginScopedAll, settings } from '../lib/settings.svelte'
import { DEFAULT_SMART_LOOKUP_SETTINGS } from '../lib/smart-search/settings'
import { JEV_REQUEST_EXAMPLE } from '../lib/smart-search/api'
import { ask, open as openFilePicker } from '@tauri-apps/plugin-dialog'
import * as settingsModule from '../lib/settings.svelte'
import * as toastModule from '../lib/toast.svelte'
import { t } from '../lib/i18n/store.svelte'
import { i18n } from '../lib/i18n/store.svelte'
import { platform as nativePlatform } from '@tauri-apps/plugin-os'
import { _resetCacheForTests } from '../lib/platform.svelte'
import { desktopCapabilities } from '../lib/desktop-capabilities.svelte'
import { pendingThemeImport } from '../lib/theme-import-bus.svelte'

let stats: Mock<() => Promise<SearchStats | null>>
let progress: Mock<() => Promise<SearchProgress | null>>

beforeEach(() => {
  // See ThemeImportDialog.test.ts: resetModules() breaks Svelte's DOM
  // operations singleton under happy-dom; clearAllMocks is enough.
  vi.mocked(nativePlatform).mockReturnValue('macos')
  _resetCacheForTests()
  desktopCapabilities.value = null
  desktopCapabilities.error = null
  vi.clearAllMocks()
  invokeMock.mockImplementation(defaultInvokeImpl)
  document.body.innerHTML = ''
  // The tab's body is gated on having a vault at all ("Open a vault to see
  // its search index status") — without this the render assertions would be
  // checking the empty-state branch.
  sotvaultStore.vaultRoot = '/tmp/vault'
  indexStatus.reset()
  stats = vi.fn(async () => ({
    files: 128, blocks: 900, dbBytes: 4096, builtAt: '2026-08-11T00:00:00Z',
    tokenizerId: 'jieba-v1', skippedLarge: [{ path: 'big.md', sizeBytes: 9_000_000 }],
    originCounts: { human: 40, derived: 70, source: 18, unlabeled: 9 },
    typeCounts: { 'Book Summary': 25, Answer: 12 },
    attentionFiles: 0,
    attentionAsOf: null,
  }))
  progress = vi.fn(async () => null)
  _setIndexApi({ stats, progress, rebuild: vi.fn(async () => {}) })
  searchStore.clear()
  sidePanels.left.visible = false
  sidePanels.left.activeId = null
  settings.smartLookup = structuredClone(DEFAULT_SMART_LOOKUP_SETTINGS)
})

// Review round 1, Minor 7: a test that throws BEFORE reaching its own
// `unmount(app)` used to leave a live component instance mounted — still
// subscribed to module-singleton stores like `uiState.pendingSettingsTab` —
// which could then steal that flag from whichever test ran next, turning
// its failure into a misleading "section not found" instead of the real
// assertion mismatch (observed first-hand during this task's own mutation
// checks). Tracking the current instance here and force-unmounting it in
// `afterEach` makes each test's own guarantee independent of whether the
// PREVIOUS test passed, failed cleanly, or threw. Individual tests no
// longer need (or call) `unmount(app)` themselves.
let currentApp: ReturnType<typeof mount> | null = null

afterEach(() => {
  vi.restoreAllMocks()
  closeSettings()
  sotvaultStore.vaultRoot = null
  if (currentApp) {
    try { unmount(currentApp) } catch { /* already unmounted by the test itself */ }
    currentApp = null
  }
})

describe('SettingsDialog — accessible modal and persistent navigation', () => {
  it('exposes the diagram toolbar preference in General and saves changes', async () => {
    settings.showDiagramToolbar = true
    const save = vi.spyOn(settingsModule, 'saveSettings').mockResolvedValue()
    await mountDialog()
    await settle()
    openSettings('core')
    await settle()
    const label = Array.from(document.querySelectorAll('label'))
      .find(item => item.textContent?.includes(t('settings.showDiagramToolbar')))!
    const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(input.checked).toBe(true)
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent)
      .toBe(t('settings.showDiagramToolbarHint'))
    input.click()
    await settle()
    expect(settings.showDiagramToolbar).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    input.click()
    await settle()
    expect(settings.showDiagramToolbar).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('exposes the Rich metadata visibility preference in General and saves changes', async () => {
    settings.hideRichFrontmatter = true
    const save = vi.spyOn(settingsModule, 'saveSettings').mockResolvedValue()
    await mountDialog()
    await settle()
    openSettings('core')
    await settle()
    const label = Array.from(document.querySelectorAll('label'))
      .find(item => item.textContent?.includes(t('settings.hideRichFrontmatter')))!
    const input = label.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(input.checked).toBe(true)
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent)
      .toBe(t('settings.hideRichFrontmatterHint'))
    input.click()
    await settle()
    expect(settings.hideRichFrontmatter).toBe(false)
    expect(save).toHaveBeenCalledTimes(1)
    input.click()
    await settle()
    expect(settings.hideRichFrontmatter).toBe(true)
    expect(save).toHaveBeenCalledTimes(2)
  })

  function key(key: string, options: KeyboardEventInit = {}) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
    document.activeElement!.dispatchEvent(event)
    return event
  }
  function autoSaveControl() {
    const label = Array.from(document.querySelectorAll('label')).find((item) => item.textContent?.includes(t('settings.autoSaveLabel')))
    return label!.querySelector('input')!
  }

  it('keeps labelled navigation and Done separate from the scrolling content', async () => {
    await mountDialog()
    await settle()
    const dialog = document.querySelector('[role="dialog"]')!
    expect(document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent).toBe(t('settings.title'))
    const content = dialog.querySelector('.settings-content')!
    expect(content.getAttribute('role')).toBe('region')
    expect(content.contains(dialog.querySelector('nav'))).toBe(false)
    expect(content.contains(buttonByText(dialog, t('settings.done')))).toBe(false)
    expect(dialog.querySelectorAll('nav [aria-current="page"]')).toHaveLength(1)
    openSettings('search')
    await settle()
    expect(dialog.querySelector('nav [aria-current="page"]')?.textContent?.trim()).toBe(t('settings.tab.search'))
    expect(content.getAttribute('aria-label')).toBe(t('settings.tab.search'))
  })

  it('traps forward/backward Tab and restores the opener when Escape closes settings', async () => {
    const trigger = document.createElement('button')
    document.body.append(trigger)
    trigger.focus()
    await mountDialog()
    await settle()
    const first = document.querySelector('nav button')!
    expect(document.activeElement).toBe(first)
    expect(key('Tab', { shiftKey: true }).defaultPrevented).toBe(true)
    expect(document.activeElement?.textContent).toBe(t('settings.done'))
    key('Tab')
    expect(document.activeElement).toBe(first)
    key('Escape')
    await settle()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps Escape as cancel-recording before it can close the dialog', async () => {
    await mountDialog()
    await settle()
    openSettings('outline-notes')
    await settle()
    const record = document.querySelector<HTMLButtonElement>('.shortcut-input')!
    record.focus()
    record.click()
    await settle()
    expect(record.classList.contains('recording')).toBe(true)
    key('Escape')
    await settle()
    expect(record.classList.contains('recording')).toBe(false)
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    key('Escape')
    await settle()
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('gives every displayed core and search form field a real accessible name', async () => {
    await mountDialog()
    await settle()
    for (const tab of ['core', 'search']) {
      openSettings(tab)
      await settle()
      for (const field of document.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')) {
        const label = field.getAttribute('aria-label') || field.getAttribute('aria-labelledby')
          || Array.from(field.labels ?? []).map((item) => item.textContent?.trim()).join('')
        expect(label, `missing field name: ${field.outerHTML}`).toBeTruthy()
      }
    }
  })

  it('keeps a failed settings save visible and retries without claiming success early', async () => {
    const save = vi.spyOn(settingsModule, 'saveSettings').mockRejectedValueOnce(new Error('disk unavailable')).mockResolvedValue(undefined)
    await mountDialog()
    await settle()
    const input = autoSaveControl()
    input.checked = !input.checked
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    const feedback = document.querySelector('.save-feedback[role="alert"]')!
    expect(feedback.textContent).toContain('disk unavailable')
    buttonByText(feedback, t('vaultSync.save')).click()
    await settle()
    expect(save).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.save-feedback')).toBeNull()
  })

  it.each([
    ['settings.dailyNotes.label', 'set_daily_notes_enabled'],
    ['settings.mcp.enable', 'set_mcp_enabled'],
  ] as const)('retries both persistence and runtime activation for %s without hiding another task failure', async (labelKey, command) => {
    const save = vi.spyOn(settingsModule, 'saveSettings').mockRejectedValueOnce(new Error('disk unavailable')).mockResolvedValue(undefined)
    const activate = vi.fn().mockRejectedValueOnce(new Error('runtime unavailable')).mockResolvedValue(undefined)
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => cmd === command ? activate(args) : defaultInvokeImpl(cmd, args))
    await mountDialog()
    await settle()
    if (command === 'set_mcp_enabled') { openSettings('search'); await settle() }
    const label = Array.from(document.querySelectorAll('label')).find((item) => item.textContent?.trim() === t(labelKey))!
    const input = label.querySelector('input')!
    input.checked = !input.checked
    const enabled = input.checked
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(activate).not.toHaveBeenCalled()
    expect(document.querySelector('.save-feedback')?.textContent).toContain('disk unavailable')

    if (command === 'set_mcp_enabled') { openSettings('core'); await settle() }
    autoSaveControl().dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(document.querySelector('.save-feedback')?.textContent).toContain('disk unavailable')
    buttonByText(document.querySelector('.save-feedback')!, t('vaultSync.save')).click()
    await settle()
    expect(activate).toHaveBeenCalledWith({ enabled })
    expect(document.querySelector('.save-feedback')?.textContent).toContain('runtime unavailable')
    buttonByText(document.querySelector('.save-feedback')!, t('vaultSync.save')).click()
    await settle()
    expect(save).toHaveBeenCalledTimes(4)
    expect(activate).toHaveBeenCalledTimes(2)
    expect(document.querySelector('.save-feedback')).toBeNull()
  })

  // 2026-11-04 spec §2.1:note.md 只生成用法说明,复制到剪贴板;不碰 Claude 的配置。
  it('copies the Claude setup instructions generated for the UI language', async () => {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) =>
      cmd === 'mcp_setup_text' ? `setup for ${(args as { locale: string }).locale}` : defaultInvokeImpl(cmd, args))
    settings.mcpServer.enabled = true
    await mountDialog()
    await settle()
    expect(document.body.textContent).not.toContain(t('settings.mcp.enable'))
    openSettings('search')
    await settle()
    expect(document.querySelector('.settings-content')?.getAttribute('aria-label')).toBe(t('settings.tab.search'))
    buttonByText(document, t('settings.mcp.copySetup')).click()
    await settle()
    expect(invokeMock).toHaveBeenCalledWith('mcp_setup_text', { locale: i18n.locale })
    expect(writeTextMock).toHaveBeenCalledWith(`setup for ${i18n.locale}`)
    expect(document.body.textContent).toContain(t('settings.mcp.copied'))
    expect(document.body.textContent).not.toContain('"command": "notemd"')
  })

  it('shows why setup instructions are unavailable and copies nothing', async () => {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'mcp_setup_text') throw 'note.md is running from a temporary location'
      return defaultInvokeImpl(cmd, args)
    })
    settings.mcpServer.enabled = true
    await mountDialog()
    await settle()
    expect(document.body.textContent).not.toContain(t('settings.mcp.enable'))
    openSettings('search')
    await settle()
    expect(document.querySelector('.settings-content')?.getAttribute('aria-label')).toBe(t('settings.tab.search'))
    buttonByText(document, t('settings.mcp.copySetup')).click()
    await settle()
    expect(writeTextMock).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('temporary location')
  })

  it('disables the setup-instructions button while MCP is off', async () => {
    settings.mcpServer.enabled = false
    await mountDialog()
    await settle()
    expect(document.body.textContent).not.toContain(t('settings.mcp.enable'))
    openSettings('search')
    await settle()
    expect(document.querySelector('.settings-content')?.getAttribute('aria-label')).toBe(t('settings.tab.search'))
    expect(buttonByText(document, t('settings.mcp.copySetup')).disabled).toBe(true)
    settings.mcpServer.enabled = true
  })

  it('does not dismiss a pending setting write with Escape or the backdrop', async () => {
    let finish!: () => void
    vi.spyOn(settingsModule, 'saveSettings').mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve }))
    await mountDialog()
    await settle()
    autoSaveControl().dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(buttonByText(document, t('settings.done')).disabled).toBe(true)
    key('Escape')
    document.querySelector<HTMLElement>('.overlay')!.click()
    await settle()
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    finish()
    await settle()
    expect(buttonByText(document, t('settings.done')).disabled).toBe(false)
  })

  it.each([
    ['settings.revealThemes', 'theme_reveal'],
    ['settings.restoreBuiltins', 'theme_restore_builtins'],
  ] as const)('reports failure of the explicit %s action', async (labelKey, command) => {
    const toast = vi.spyOn(toastModule, 'pushToast').mockReturnValue(1)
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === command) throw new Error('theme action unavailable')
      return defaultInvokeImpl(cmd, args)
    })
    await mountDialog()
    await settle()
    buttonByText(document, t(labelKey)).click()
    await settle()
    expect(invokeMock).toHaveBeenCalledWith(command)
    expect(toast).toHaveBeenCalledWith({ level: 'error', message: t(labelKey), detail: 'Error: theme action unavailable' })
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it.each(['picker', 'preparation'] as const)('reports theme import %s failure while retaining the existing error report', async (stage) => {
    const toast = vi.spyOn(toastModule, 'pushToast').mockReturnValue(1)
    if (stage === 'picker') vi.mocked(openFilePicker).mockRejectedValueOnce(new Error('file picker unavailable'))
    else vi.mocked(openFilePicker).mockResolvedValueOnce('/tmp/theme.zip')
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'theme_import') throw new Error('invalid theme archive')
      return defaultInvokeImpl(cmd, args)
    })
    await mountDialog()
    await settle()
    buttonByText(document, t('settings.importTypora')).click()
    await settle()
    const failure = stage === 'picker' ? 'file picker unavailable' : 'invalid theme archive'
    expect(toast).toHaveBeenCalledWith({ level: 'error', message: t('settings.importTypora'), detail: `Error: ${failure}` })
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2)
    expect(document.body.textContent).toContain(failure)
    expect(document.querySelector<HTMLButtonElement>('.dialog .dialog button.primary')!.disabled).toBe(true)
    if (stage === 'picker') expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'theme_import')).toBe(false)
    else expect(invokeMock).toHaveBeenCalledWith('theme_import', { zipPath: '/tmp/theme.zip' })
  })

  it('closes only the nested theme import on Escape and returns focus inside Settings', async () => {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => cmd === 'theme_cancel_import' ? undefined : defaultInvokeImpl(cmd, args))
    await mountDialog()
    await settle()
    pendingThemeImport.report = { themes: [], asset_dirs: [], errors: [], staging_dir: '/tmp/themes' }
    await settle()
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(2)
    key('Escape')
    await settle()
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true)
  })
})

async function mountDialog() {
  const { default: SettingsDialog } = await import('./SettingsDialog.svelte')
  currentApp = mount(SettingsDialog as unknown as Parameters<typeof mount>[0], {
    target: document.body,
    props: { open: true },
  })
  return currentApp
}

// Lets the pending-tab $effect, the tab-entry $effect and the async
// stats()/progress() promises all settle.
async function settle() {
  flushSync()
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await new Promise((r) => setTimeout(r, 0))
  flushSync()
}

describe('SettingsDialog — single-file share theme preference', () => {
  it('defaults on, saves an unchecked preference, and restores it when reopened', async () => {
    await settingsModule.setPluginScopedValue('share', 'useCurrentTheme', undefined)
    await mountDialog()
    await settle()
    openSettings('share')
    await settle()
    const themeControl = () => {
      const label = Array.from(document.querySelectorAll('.plugin-field'))
        .find((item) => /current theme|使用当前主题/.test(item.textContent ?? ''))
      return label?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    }
    expect(themeControl()?.checked).toBe(true)
    themeControl()!.click()
    await settle()
    expect(getPluginScopedAll('share')['share.useCurrentTheme']).toBe(false)
    closeSettings()
    await settle()
    openSettings('share')
    await settle()
    expect(themeControl()?.checked).toBe(false)
    themeControl()!.click()
    await settle()
    expect(getPluginScopedAll('share')['share.useCurrentTheme']).toBe(true)
  })

  it('switches between Cloudflare Worker and WorkBuddy share providers while preserving separate credentials', async () => {
    await settingsModule.setPluginScopedValue('share', 'provider', undefined)
    await settingsModule.setPluginScopedValue('share', 'baseUrl', 'https://cf.example.com')
    await settingsModule.setPluginScopedValue('share', 'apiKey', 'cf-secret')
    await settingsModule.setPluginScopedValue('share', 'workbuddyBaseUrl', '')
    await settingsModule.setPluginScopedValue('share', 'workbuddyApiKey', '')

    await mountDialog()
    await settle()
    openSettings('share')
    await settle()

    const findField = (pattern: RegExp) =>
      Array.from(document.querySelectorAll('.plugin-field')).find((el) => pattern.test(el.textContent ?? ''))

    // Default provider is Cloudflare Worker: Cloudflare inputs shown, WorkBuddy hidden.
    const providerSelect = findField(/Share Service|分享服务/)?.querySelector<HTMLSelectElement>('select')
    expect(providerSelect).toBeTruthy()
    expect(providerSelect?.value).toBe('cloudflare')
    expect(findField(/Service Base URL|服务基础 URL/)).toBeTruthy()
    expect(findField(/WorkBuddy Service URL|WorkBuddy 服务地址/)).toBeUndefined()

    // Switch to WorkBuddy: WorkBuddy inputs + hint appear, Cloudflare inputs hide.
    providerSelect!.value = 'workbuddy'
    providerSelect!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    expect(getPluginScopedAll('share')['share.provider']).toBe('workbuddy')
    expect(findField(/Service Base URL|服务基础 URL/)).toBeUndefined()
    const wbUrlInput = findField(/WorkBuddy Service URL|WorkBuddy 服务地址/)?.querySelector<HTMLInputElement>('input[type="text"]')
    const wbKeyInput = findField(/WorkBuddy API Key/)?.querySelector<HTMLInputElement>('input[type="password"]')
    expect(wbUrlInput).toBeTruthy()
    expect(wbKeyInput).toBeTruthy()
    expect(document.querySelectorAll('.plugin-field-hint').length).toBeGreaterThan(0)

    wbUrlInput!.value = 'https://share.mybrand.cn'
    wbUrlInput!.dispatchEvent(new Event('change', { bubbles: true }))
    wbKeyInput!.value = 'wb-secret'
    wbKeyInput!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()

    const saved = getPluginScopedAll('share')
    expect(saved['share.workbuddyBaseUrl']).toBe('https://share.mybrand.cn')
    expect(saved['share.workbuddyApiKey']).toBe('wb-secret')
    // Existing Cloudflare credentials remain untouched.
    expect(saved['share.baseUrl']).toBe('https://cf.example.com')
    expect(saved['share.apiKey']).toBe('cf-secret')
  })
})

describe('SettingsDialog — plugin number fields', () => {
  it('renders numeric constraints and only persists finite valueAsNumber values', async () => {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'get_plugin_manifests') {
        return [{
          id: 'number-field-test',
          name: 'Number field test',
          version: '1.0.0',
          binary: '',
          host_capabilities: ['settings'],
          settings: {
            tab_label: 'WIP test',
            schema: [{
              key: 'number-field-test.wipLimit',
              type: 'number',
              label: 'WIP limit',
              default: 5,
              min: 1,
              max: 20,
              step: 1,
            }],
          },
        }]
      }
      return defaultInvokeImpl(cmd, args)
    })

    await mountDialog()
    await settle()

    const tab = Array.from(document.body.querySelectorAll('nav.tab-strip button'))
      .find((button) => button.textContent?.trim() === 'WIP test') as HTMLButtonElement
    tab.click()
    await settle()

    const input = document.body.querySelector('.plugin-field input[type="number"]') as HTMLInputElement
    expect(input.value).toBe('5')
    expect(input.min).toBe('1')
    expect(input.max).toBe('20')
    expect(input.step).toBe('1')

    input.value = '7'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(getPluginScopedAll('number-field-test')).toEqual({
      'number-field-test.wipLimit': 7,
    })

    input.value = ''
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(getPluginScopedAll('number-field-test')).toEqual({
      'number-field-test.wipLimit': 7,
    })

    input.value = '0'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(getPluginScopedAll('number-field-test')).toEqual({
      'number-field-test.wipLimit': 7,
    })

    input.value = 'not-a-number'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(getPluginScopedAll('number-field-test')).toEqual({
      'number-field-test.wipLimit': 7,
    })
  })
})

describe('SettingsDialog — Search & Index tab entry', () => {
  it('gear-button path (openSettings("search")) actually loads the index status', async () => {
    await mountDialog()
    await settle()
    expect(stats).not.toHaveBeenCalled() // 'core' tab: nothing search-related yet

    openSettings('search') // exactly what SearchPanel's gear button calls
    await settle()

    expect(stats).toHaveBeenCalled()
    expect(indexStatus.stats?.files).toBe(128)
  })

  it('the same path also renders the loaded numbers instead of the em-dash placeholders', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const text = document.body.textContent ?? ''
    expect(text).toContain('128')       // file count, not '—'
    expect(text).toContain('jieba-v1')  // tokenizer id, not '—'
    // The skipped list is populated, so the "nothing is skipped" reassurance
    // must NOT be on screen — that sentence being a lie is the whole bug.
    expect(text).toContain('big.md')
    expect(text).not.toContain('No files are currently skipped')
  })

  it('the tab-strip button path loads it too — one entry point, not two', async () => {
    await mountDialog()
    await settle()

    const btn = Array.from(document.body.querySelectorAll('nav.tab-strip button'))
      .find((b) => b.textContent?.trim() === 'Search & Index') as HTMLButtonElement
    expect(btn, 'the Search & Index tab button should be in the strip').toBeTruthy()
    btn.click()
    await settle()

    expect(stats).toHaveBeenCalled()
  })

  it('restores an automatically excluded directory from settings without writing shared rules', async () => {
    const { dismissHomeContent, homeContentStore, installHomeContent, refreshHomeContent } = await import('../lib/home-content/store.svelte')
    const root = '/tmp/vault'
    const directory = 'pipeline/agent-sessions'
    const dismissed = [1, 2, 3, 4].map(n => `${root}/${directory}/${n}.md`)
    const remaining = `${root}/${directory}/remaining.md`
    const manual = `${root}/by-rule/excluded.md`
    const items = [...dismissed, remaining, manual].map(path => ({
      path, title: null, conceptType: null, createdAt: Date.now(), modifiedAt: Date.now(),
    }))
    invokeMock.mockImplementation(async (cmd, args) => {
      if (cmd === 'home_content_catalog') return { root, items, skipped: 0 }
      if (cmd === 'notemd_vault_settings_get') return { homeNewExcludeDirs: ['by-rule'] }
      if (cmd === 'update_latest_menu' || cmd === 'update_recent_menu') return
      return defaultInvokeImpl(cmd, args)
    })

    const dispose = installHomeContent(root)
    try {
      await refreshHomeContent()
      for (const path of dismissed) await dismissHomeContent('new', path)
      expect(homeContentStore.automaticExcludedDirs).toEqual([directory])
      expect(homeContentStore.newItems).toHaveLength(0)

      await mountDialog()
      openSettings('search')
      await settle()
      const restore = document.querySelector<HTMLButtonElement>(`button[aria-label="Restore ${directory}"]`)!
      expect(restore).toBeTruthy()
      restore.click()
      await settle()

      expect(document.querySelector('.home-new-auto-dirs')).toBeNull()
      expect(homeContentStore.newItems.map(item => item.path)).toEqual([remaining])
      expect(document.querySelector<HTMLTextAreaElement>('#settings-home-new-excludes')?.value).toBe('by-rule')
      expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'notemd_vault_settings_set')).toBe(false)
    } finally {
      dispose()
      installHomeContent(null)()
    }
  })

  it('exposes the persistent Smart Lookup controls on the Search & Index page', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = Array.from(document.body.querySelectorAll('section.block')).find(
      (candidate) => candidate.querySelector('h3')?.textContent?.trim() === 'Smart Lookup',
    )
    expect(section).toBeTruthy()
    expect(section?.textContent).not.toContain('Understand natural language')
    // The removed planner's provider row was labelled exactly "AI service".
    expect(Array.from(section!.querySelectorAll('.lbl')).map((label) => label.textContent?.trim()))
      .not.toContain('AI service')
    expect(section?.textContent).toContain('Maximum results')
    expect(section?.textContent).not.toContain('Quick answer')
    expect(section?.textContent).not.toContain('Research assistant')

    const deepRow = Array.from(section!.querySelectorAll('label.row')).find(
      (row) => row.querySelector('.lbl')?.textContent?.trim() === 'Search more broadly when nothing is found',
    )
    const checkbox = deepRow?.querySelector<HTMLInputElement>('input[type="checkbox"]')
    expect(checkbox?.checked).toBe(true)
    checkbox!.checked = false
    checkbox!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(settings.smartLookup.results.autoDeepOnZero).toBe(false)
  })
})

// Task 8: the Lookup enhancement tab. Keys go to the host once and are never
// kept in `settings`; consent is bound to the host parsed from the URL shown.
describe('SettingsDialog — Lookup enhancement tab', () => {
  // Answers the key/test commands on top of the file's default host stub.
  function hostWith(answers: Record<string, (args: any) => unknown>) {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd in answers) return answers[cmd](args)
      return defaultInvokeImpl(cmd, args)
    })
  }

  async function openEnhanceTab() {
    await mountDialog()
    await settle()
    openSettings('enhance')
    await settle()
  }

  function section(title: string): Element {
    const found = Array.from(document.body.querySelectorAll('section.block')).find(
      (candidate) => candidate.querySelector('h3')?.textContent?.trim() === title,
    )
    if (!found) throw new Error(`section "${title}" not found`)
    return found
  }
  const jevSection = () => section('Check the evidence · Jev')
  const chatSection = () => section('Write the answer and rephrase · OpenAI-compatible endpoint')
  const SWITCH_TITLE = 'Answer with sources when you press Return'
  const switchSection = () => {
    const found = Array.from(document.body.querySelectorAll('section.block')).find((candidate) => candidate.textContent?.includes(SWITCH_TITLE))
    if (!found) throw new Error('switch section not found')
    return found
  }

  function field<T extends HTMLElement>(root: Element, label: string, selector: string): T {
    const row = Array.from(root.querySelectorAll('label.row')).find(
      (candidate) => candidate.querySelector('.lbl')?.textContent?.trim() === label,
    )
    const control = row?.querySelector<T>(selector)
    if (!control) throw new Error(`no ${selector} labelled "${label}"`)
    return control
  }
  function button(root: Element, text: string): HTMLButtonElement {
    const found = Array.from(root.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)
    if (!found) throw new Error(`no button "${text}"`)
    return found as HTMLButtonElement
  }
  function consentCheckbox(): HTMLInputElement {
    return jevSection().querySelector<HTMLInputElement>('[data-consent] input[type="checkbox"]')!
  }
  const consentLabel = () => jevSection().querySelector('[data-consent]')?.textContent ?? ''
  const keyRow = (kind: 'jev' | 'chat') => document.body.querySelector(`[data-key-row="${kind}"]`)!
  const testButton = () => button(jevSection(), 'Test connection')

  async function typeInto(input: HTMLInputElement, value: string) {
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }
  const typeUrl = (value: string) => typeInto(field<HTMLInputElement>(jevSection(), 'Endpoint URL', 'input'), value)
  async function choosePreset(value: 'official' | 'openrouter' | 'custom') {
    const select = field<HTMLSelectElement>(jevSection(), 'Service', 'select')
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
  }
  async function checkConsent() {
    consentCheckbox().click()
    await settle()
  }
  async function saveKey(kind: 'jev' | 'chat', key: string) {
    const row = keyRow(kind)
    const input = row.querySelector<HTMLInputElement>('input[type="password"]')!
    input.value = key
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
    const save = Array.from(row.querySelectorAll('button')).find((b) => ['Save', 'Replace'].includes(b.textContent?.trim() ?? ''))!
    save.click()
    await settle()
  }

  it('is a desktop tab next to Search & Index, labelled in the header', async () => {
    await mountDialog()
    await settle()
    const labels = Array.from(document.body.querySelectorAll('nav.tab-strip button')).map((b) => b.textContent?.trim())
    expect(labels.indexOf('Lookup enhancement')).toBe(labels.indexOf('Search & Index') + 1)
    openSettings('enhance')
    await settle()
    expect(document.body.querySelector('.current-page')?.textContent).toBe('Lookup enhancement')
    expect(switchSection().textContent).toContain(SWITCH_TITLE)
  })

  it('is hidden on iOS and a request for it is dropped', async () => {
    vi.mocked(nativePlatform).mockReturnValue('ios')
    _resetCacheForTests()
    await mountDialog()
    await settle()
    const labels = Array.from(document.body.querySelectorAll('nav.tab-strip button')).map((b) => b.textContent?.trim())
    expect(labels).not.toContain('Lookup enhancement')
    openSettings('enhance')
    await settle()
    expect(document.body.querySelector('.current-page')?.textContent).not.toBe('Lookup enhancement')
    expect(document.body.textContent).not.toContain(SWITCH_TITLE)
  })

  it('choosing OpenRouter fills the URL and consent is bound to the shown host', async () => {
    settings.smartLookup.enhance.jev.model = 'my-model'
    await openEnhanceTab()
    await choosePreset('openrouter')
    expect(settings.smartLookup.enhance.jev.url).toBe('https://openrouter.ai/api/alpha/decisions')
    expect(settings.smartLookup.enhance.jev.model).toBe('my-model')
    expect(consentLabel()).toContain('openrouter.ai')
    await checkConsent()
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('openrouter.ai')
    expect(consentCheckbox().checked).toBe(true)
    await typeUrl('https://api.typesafe.ai/v1')
    expect(settings.smartLookup.enhance.jev.preset).toBe('custom')
    expect(consentLabel()).toContain('api.typesafe.ai')
    expect(consentCheckbox().checked).toBe(false)
    await checkConsent()
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('api.typesafe.ai')
    await checkConsent()
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('')
  })

  it('the repair model has its own consent for the evidence answer, bound to its host', async () => {
    await openEnhanceTab()
    const chatConsent = () => chatSection().querySelector<HTMLInputElement>('[data-chat-consent] input[type="checkbox"]')!
    const chatConsentLabel = () => chatSection().querySelector('[data-chat-consent]')?.textContent ?? ''
    expect(chatConsent().disabled).toBe(true)
    await typeInto(field<HTMLInputElement>(chatSection(), 'Endpoint URL', 'input'), 'https://api.deepseek.com/v1')
    expect(chatConsentLabel()).toContain('api.deepseek.com')
    expect(chatConsent().checked).toBe(false)
    chatConsent().click()
    await settle()
    expect(settings.smartLookup.enhance.chat.consentHost).toBe('api.deepseek.com')
    // The Jev consent is separate.
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('')
    await typeInto(field<HTMLInputElement>(chatSection(), 'Endpoint URL', 'input'), 'https://other.example/v1')
    expect(chatConsent().checked).toBe(false)
    chatConsent().click()
    await settle()
    expect(settings.smartLookup.enhance.chat.consentHost).toBe('other.example')
    chatConsent().click()
    await settle()
    expect(settings.smartLookup.enhance.chat.consentHost).toBe('')
    // A bearer key over plain http to a remote host: consent cannot be given.
    await typeInto(field<HTMLInputElement>(chatSection(), 'Endpoint URL', 'input'), 'http://other.example/v1')
    expect(chatConsent().disabled).toBe(true)
  })

  it('choosing Official Jev fills its URL; an explicit port is part of the host', async () => {
    await openEnhanceTab()
    await choosePreset('official')
    expect(settings.smartLookup.enhance.jev).toMatchObject({ preset: 'official', url: 'https://api.typesafe.ai/v1' })
    await typeUrl('http://LOCALHOST:8000/v1')
    expect(consentLabel()).toContain('localhost:8000')
  })

  it('an unparseable URL disables the consent checkbox', async () => {
    await openEnhanceTab()
    await typeUrl('not a url')
    expect(consentCheckbox().disabled).toBe(true)
    await typeUrl('https://jev.example/v1')
    expect(consentCheckbox().disabled).toBe(false)
  })

  it('a key is sent once, never stored in settings, and only its status is shown', async () => {
    hostWith({ smart_lookup_key_status: () => ({ jev: false, chat: false }), smart_lookup_key_set: () => undefined })
    await openEnhanceTab()
    expect(keyRow('jev').textContent).toContain('Not saved')
    await saveKey('jev', 'sk-test-123')
    expect(invokeMock).toHaveBeenCalledWith('smart_lookup_key_set', { kind: 'jev', key: 'sk-test-123' })
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === 'smart_lookup_key_set')).toHaveLength(1)
    expect(JSON.stringify(settings.smartLookup)).not.toContain('sk-test-123')
    expect(document.body.textContent).not.toContain('sk-test-123')
    expect(keyRow('jev').querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe('')
    expect(keyRow('jev').textContent).toContain('Saved')
    expect(keyRow('jev').textContent).not.toContain('Not saved')
    expect(keyRow('chat').textContent).toContain('Not saved')
  })

  it('a stored key can be replaced or cleared; a failed save keeps the status', async () => {
    let fail = true
    hostWith({
      smart_lookup_key_status: () => ({ jev: false, chat: true }),
      smart_lookup_key_set: () => { if (fail) throw new Error('store locked') },
      smart_lookup_key_clear: () => undefined,
    })
    await openEnhanceTab()
    expect(keyRow('chat').textContent).toContain('Saved')
    expect(button(keyRow('chat'), 'Replace')).toBeTruthy()
    await saveKey('chat', 'sk-new')
    expect(keyRow('chat').textContent).toContain('store locked')
    fail = false
    await saveKey('chat', 'sk-new')
    expect(invokeMock).toHaveBeenLastCalledWith('smart_lookup_key_set', { kind: 'chat', key: 'sk-new' })
    button(keyRow('chat'), 'Clear').click()
    await settle()
    expect(invokeMock).toHaveBeenCalledWith('smart_lookup_key_clear', { kind: 'chat' })
    expect(keyRow('chat').textContent).toContain('Not saved')
  })

  it('plain http with a key to a remote host warns and disables the test', async () => {
    await openEnhanceTab()
    await typeUrl('http://jev.example/v1')
    expect(document.body.textContent).toContain('would send the key in clear text')
    expect(testButton().disabled).toBe(true)
    expect(consentCheckbox().disabled).toBe(true)
    const auth = field<HTMLSelectElement>(jevSection(), 'Authentication', 'select')
    auth.value = 'none'
    auth.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(settings.smartLookup.enhance.jev.authMode).toBe('none')
    expect(jevSection().textContent).not.toContain('would send the key in clear text')
    expect(testButton().disabled).toBe(false)
  })

  it('consent can still be withdrawn after the URL turns insecure', async () => {
    await openEnhanceTab()
    await typeUrl('https://jev.example/v1')
    await checkConsent()
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('jev.example')
    // Same host, now plain http with a Bearer key.
    await typeUrl('http://jev.example/v1')
    expect(consentCheckbox().checked).toBe(true)
    expect(consentCheckbox().disabled).toBe(false)
    await checkConsent()
    expect(settings.smartLookup.enhance.jev.consentHost).toBe('')
    // Giving consent again needs a safe URL.
    expect(consentCheckbox().checked).toBe(false)
    expect(consentCheckbox().disabled).toBe(true)
  })

  it('an unsaved key draft is dropped when the dialog closes', async () => {
    // Bound like App.svelte's bind:open, so the dialog really closes and reopens.
    const { default: SettingsDialog } = await import('./SettingsDialog.svelte')
    currentApp = mount(SettingsDialog as unknown as Parameters<typeof mount>[0], {
      target: document.body,
      props: {
        get open() { return uiState.showSettings },
        set open(value: boolean) { uiState.showSettings = value },
      },
    })
    openSettings('enhance')
    await settle()
    const draft = (kind: 'jev' | 'chat') => keyRow(kind).querySelector<HTMLInputElement>('input[type="password"]')!
    for (const kind of ['jev', 'chat'] as const) {
      draft(kind).value = `sk-unsaved-${kind}`
      draft(kind).dispatchEvent(new Event('input', { bubbles: true }))
    }
    await settle()
    expect(draft('jev').value).toBe('sk-unsaved-jev')
    button(document.body, 'Done').click()
    await settle()
    expect(uiState.showSettings).toBe(false)
    expect(document.body.querySelector('[data-key-row="jev"]')).toBeNull()
    openSettings('enhance')
    await settle()
    expect(draft('jev').value).toBe('')
    expect(draft('chat').value).toBe('')
    expect(invokeMock.mock.calls.filter(([cmd]) => cmd === 'smart_lookup_key_set')).toHaveLength(0)
  })

  it('tests the connection with exactly url, model and authMode and shows the outcome', async () => {
    const results = [
      { status: 'ok', missing: null, endpointHost: 'jev.example', statusClass: null, elapsedMs: 412 },
      { status: 'keyInvalid', missing: null, endpointHost: 'jev.example', statusClass: '4xx', elapsedMs: 80 },
      { status: 'unreachable', missing: null, endpointHost: 'jev.example', statusClass: '5xx', elapsedMs: 90 },
    ]
    hostWith({ smart_lookup_test_jev: () => results.shift() })
    settings.smartLookup.enhance.jev = { preset: 'custom', url: 'https://jev.example/v1', model: 'm1', authMode: 'bearer', consentHost: '' }
    await openEnhanceTab()
    testButton().click()
    await settle()
    expect(invokeMock).toHaveBeenCalledWith('smart_lookup_test_jev', { config: { url: 'https://jev.example/v1', model: 'm1', authMode: 'bearer' } })
    expect(jevSection().textContent).toContain('Connected (412 ms)')
    testButton().click()
    await settle()
    expect(jevSection().textContent).toContain('jev.example rejected the key (4xx)')
    testButton().click()
    await settle()
    expect(jevSection().textContent).toContain("Couldn't reach jev.example · 5xx")
  })

  it('the repair model has its own URL, model, key and test, and says what it sends', async () => {
    hostWith({
      smart_lookup_key_status: () => ({ jev: false, chat: false }),
      smart_lookup_test_chat: () => ({ status: 'ok', missing: null, endpointHost: 'chat.example', statusClass: null, elapsedMs: 200 }),
    })
    await openEnhanceTab()
    const chat = chatSection()
    expect(chat.textContent).toContain('Writing an answer sends the question and the confirmed evidence passages; rephrasing (when nothing is found) sends only the question and search terms.')
    expect(chat.textContent).toContain('Each answer sends the question and the evidence passages; notes marked confidential never are.')
    expect(chat.textContent).toContain('The same permission covers rephrasing when nothing is found')
    await typeInto(field<HTMLInputElement>(chat, 'Endpoint URL', 'input'), 'https://chat.example/v1')
    await typeInto(field<HTMLInputElement>(chat, 'Model', 'input'), 'gpt-x')
    expect(settings.smartLookup.enhance.chat).toEqual({ url: 'https://chat.example/v1', model: 'gpt-x', consentHost: '' })
    expect(settings.smartLookup.enhance.jev.url).toBe('')
    button(chat, 'Test connection').click()
    await settle()
    expect(invokeMock).toHaveBeenCalledWith('smart_lookup_test_chat', { chat: { url: 'https://chat.example/v1', model: 'gpt-x' } })
    expect(chatSection().textContent).toContain('Connected (200 ms)')
    await typeInto(field<HTMLInputElement>(chat, 'Endpoint URL', 'input'), 'http://chat.example/v1')
    expect(chatSection().textContent).toContain('would send the key in clear text')
    expect(button(chatSection(), 'Test connection').disabled).toBe(true)
  })

  it('the enable switch, budget and request example are on the page', async () => {
    await openEnhanceTab()
    const enabled = field<HTMLInputElement>(switchSection(), SWITCH_TITLE, 'input[type="checkbox"]')
    expect(enabled.checked).toBe(true)
    expect(switchSection().textContent).toContain('Set up once.')
    enabled.click()
    await settle()
    expect(settings.smartLookup.enhance.enabled).toBe(false)
    expect(jevSection().textContent).toContain('By default, per Return: the evidence check runs up to 2 rounds, up to 65 passages per round (115 after a line-by-line scan or an expanded search) and 10 seconds per round, at most 200,000 tokens in all; then 1 answer is written, with its own budget and up to 3 requests')
    expect(jevSection().textContent).toContain('earlier evidence passages again in later rounds')
    // The example is collapsed until asked for.
    const example = jevSection().querySelector<HTMLDetailsElement>('details.enhance-example')!
    expect(example.open).toBe(false)
    expect(example.querySelector('summary')?.textContent).toBe('View an example of what is sent')
    expect(example.querySelector('pre')?.textContent).toBe(JSON.stringify(JEV_REQUEST_EXAMPLE, null, 2))
  })

  it('gives every enhance form field a real accessible name', async () => {
    await openEnhanceTab()
    for (const control of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.settings-content input, .settings-content select')) {
      const label = control.getAttribute('aria-label') || control.getAttribute('aria-labelledby')
        || Array.from(control.labels ?? []).map((item) => item.textContent?.trim()).join('')
      expect(label, `missing field name: ${control.outerHTML}`).toBeTruthy()
    }
  })

  it('the request example has the SAG2 score_noul field structure', () => {
    const example = JEV_REQUEST_EXAMPLE as any
    expect(Object.keys(example)).toEqual(['model', 'questions', 'state'])
    expect(Object.keys(example.questions)).toEqual(['candidate_<id>'])
    const question = example.questions['candidate_<id>']
    expect(Object.keys(question)).toEqual(['criteria', 'instructions', 'type'])
    expect(Object.keys(question.instructions)).toEqual(['candidate_heading', 'candidate_passage', 'candidate_title', 'question'])
    expect(question.instructions.question).toMatch(/^Is this candidate itself necessary evidence/)
    expect(question.criteria.true).toMatch(/^This candidate itself supplies a necessary fact/)
    // Earlier evidence goes out again in `state`, with every optional field shown.
    expect(Object.keys(example.state)).toEqual([
      'original_question', 'previously_retrieved_evidence', 'evidence_score_note', 'explicit_filters', 'time_range',
    ])
    expect(Object.keys(example.state.previously_retrieved_evidence[0])).toEqual(['title', 'passage', 'heading', 'previous_jev_score'])
    // Never a vault path or a key.
    expect(JSON.stringify(example)).not.toMatch(/path|\.md|key/i)
  })
})

// Locates the "Provenance tiers" section specifically — not the whole
// dialog body — and reads each row as a (label, value) PAIR rather than a
// bag of substrings. Review round 1 finding: the original version of this
// suite asserted `document.body.textContent` contained each expected number
// and label independently. That passed even when the reviewer swapped
// `oc.human` and `oc.source` under each other's labels in the component —
// an inverted pole is the one failure mode that actively defeats spec §9's
// discovery path ("source looks high → you're missing frontmatter"), and a
// substring check cannot see it because both numbers are still present
// SOMEWHERE on the page, just under the wrong label.
function tierSection(): Element {
  const section = Array.from(document.body.querySelectorAll('section.block')).find(
    (s) => s.querySelector('h3')?.textContent?.trim() === 'Provenance tiers',
  )
  if (!section) throw new Error('Provenance tiers section not found')
  return section
}

function rowValue(section: Element, label: string): string {
  const row = Array.from(section.querySelectorAll(':scope > .row')).find(
    (r) => r.querySelector('.lbl')?.textContent?.trim() === label,
  )
  if (!row) throw new Error(`no row for label "${label}" in tier section`)
  const spans = row.querySelectorAll('span')
  return spans[spans.length - 1]?.textContent?.trim() ?? ''
}

// Task B-T8 (design spec §6/§9): the placeholder a previous project left
// ("Per-tier statistics are coming soon.") is now filled in with real
// numbers read through the same one entry point as the rest of the tab —
// no second load path, per the regression this file exists to prevent.
describe('SettingsDialog — Search & Index tab, per-tier statistics (task B-T8)', () => {
  it('renders each origin/type count next to its own label, not just anywhere on the page', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    // From the beforeEach stub: human 40, derived 70, source 18, unlabeled 9,
    // typeCounts { 'Book Summary': 25, Answer: 12 } → untyped derived
    // remainder is 70 - (25 + 12) = 33. Four distinct tier numbers (40, 70,
    // 18, 9) deliberately chosen so no two tiers could pass by coincidence
    // if their labels were swapped underneath them — see this file's header
    // comment on why `rowValue` locates by label instead of `toContain`.
    const section = tierSection()
    expect(rowValue(section, 'Written by you')).toBe('40') // origin.human pole
    expect(rowValue(section, 'AI-produced')).toBe('70') // origin.derived total
    expect(rowValue(section, 'Book Summary')).toBe('25') // raw concept_type, not translated
    expect(rowValue(section, 'Answer')).toBe('12')
    expect(rowValue(section, 'Other')).toBe('33') // computed untyped-derived remainder
    expect(rowValue(section, 'Raw source material')).toBe('18') // origin.source pole
    expect(rowValue(section, 'Unlabeled')).toBe('9') // origin.unlabeled — task C-T11's fourth tier

    // The old placeholder sentence must be gone.
    expect(document.body.textContent).not.toContain('coming soon')
  })

  it('the rendered numbers track the stats payload, not a fixed stub (mutation check)', async () => {
    stats.mockResolvedValue({
      files: 5, blocks: 5, dbBytes: 1, builtAt: null, tokenizerId: 'x',
      skippedLarge: [],
      originCounts: { human: 7, derived: 9, source: 3, unlabeled: 11 },
      typeCounts: { Idea: 4 },
      attentionFiles: 0,
      attentionAsOf: null,
    })
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = tierSection()
    expect(rowValue(section, 'Written by you')).toBe('7')
    expect(rowValue(section, 'AI-produced')).toBe('9')
    expect(rowValue(section, 'Idea')).toBe('4')
    // 9 - 4 = 5 untyped-derived — proves the "Other" row is recomputed per
    // payload, not a number left over from the default stub (40/70/18/33/9).
    expect(rowValue(section, 'Other')).toBe('5')
    expect(rowValue(section, 'Raw source material')).toBe('3')
    expect(rowValue(section, 'Unlabeled')).toBe('11')
  })
})

// Task 12 (attention-weighted retrieval spec): ingestion "just not having
// run" produces no visible symptom anywhere else — search silently degrades
// to unweighted results. This row is the only place that fact surfaces, so
// its three states (never run / ran with zero rows / ran with data) must be
// told apart rather than collapsed into "has a number or doesn't".
describe('SettingsDialog — Search & Index tab, attention coverage row (task 12)', () => {
  it('shows N / M once ingestion has run and produced rows', async () => {
    stats.mockResolvedValue({
      files: 100, blocks: 900, dbBytes: 4096, builtAt: '2026-08-11T00:00:00Z',
      tokenizerId: 'jieba-v1', skippedLarge: [],
      originCounts: { human: 40, derived: 70, source: 18, unlabeled: 9 },
      typeCounts: {},
      attentionFiles: 37,
      attentionAsOf: '2026-08-13',
    })
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    expect(screen_getByText('37 / 100')).toBeTruthy()
  })

  it('hides the row entirely when ingestion has never run on this index (attentionAsOf === null)', async () => {
    stats.mockResolvedValue({
      files: 100, blocks: 900, dbBytes: 4096, builtAt: '2026-08-11T00:00:00Z',
      tokenizerId: 'jieba-v1', skippedLarge: [],
      originCounts: { human: 40, derived: 70, source: 18, unlabeled: 9 },
      typeCounts: {},
      attentionFiles: 0,
      attentionAsOf: null,
    })
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    expect(queryByAttentionText()).toBeNull()
  })

  it('shows 0 / M when ingestion ran but produced zero rows — the most important diagnostic case, distinct from never-run', async () => {
    stats.mockResolvedValue({
      files: 100, blocks: 900, dbBytes: 4096, builtAt: '2026-08-11T00:00:00Z',
      tokenizerId: 'jieba-v1', skippedLarge: [],
      originCounts: { human: 40, derived: 70, source: 18, unlabeled: 9 },
      typeCounts: {},
      attentionFiles: 0,
      attentionAsOf: '2026-08-13',
    })
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    expect(screen_getByText('0 / 100')).toBeTruthy()
  })
})

// Small local helpers mirroring @testing-library/dom's semantics without
// pulling in the dependency: the rest of this file already reads the DOM
// directly (see `rowValue`/`tierSection` above), so these two match that
// convention instead of introducing a new import surface.
function screen_getByText(text: string): Element {
  const el = Array.from(document.body.querySelectorAll('span')).find((s) => s.textContent?.trim() === text)
  if (!el) throw new Error(`no element with text "${text}"`)
  return el
}

function queryByAttentionText(): Element | null {
  return Array.from(document.body.querySelectorAll('span.lbl')).find((s) =>
    /注意力|Attention/i.test(s.textContent ?? ''),
  ) ?? null
}

function namedSection(heading: string): Element {
  const section = Array.from(document.body.querySelectorAll('section.block')).find(
    (s) => s.querySelector('h3')?.textContent?.trim() === heading,
  )
  if (!section) throw new Error(`no section for heading "${heading}"`)
  return section
}

function buttonByText(scope: Element | Document, text: string): HTMLButtonElement {
  const btn = Array.from(scope.querySelectorAll('button')).find((b) => b.textContent?.trim() === text)
  if (!btn) throw new Error(`no button with text "${text}"`)
  return btn as HTMLButtonElement
}

describe('SettingsDialog — offline theme fonts', () => {
  it('shows the download after Effie selection and refreshes the compiled theme after installation', async () => {
    const previousTheme = { ...settings.theme }
    const previousLocale = i18n.locale
    settings.theme.light = 'default'
    settings.theme.dark = 'default'
    i18n.locale = 'en'
    const commands: string[] = []
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'theme_font_status') return { installed: 1, total: 3 }
      if (cmd === 'theme_font_download') { commands.push(cmd); return { installed: 3, total: 3 } }
      if (cmd === 'theme_recompile_all') { commands.push(cmd); return [] }
      if (cmd === 'theme_list') {
        commands.push(cmd)
        return [
          { id: 'default', name: 'Default', appearance: 'light' },
          { id: 'effie', name: 'Effie', appearance: 'light' },
        ]
      }
      return defaultInvokeImpl(cmd, args)
    })

    try {
      await mountDialog()
      await settle()
      const section = namedSection(t('settings.themes'))
      expect(Array.from(section.querySelectorAll('button')).some((button) => button.textContent?.trim() === 'Download offline fonts')).toBe(false)
      const light = Array.from(section.querySelectorAll('label')).find((label) => label.textContent?.includes(t('settings.lightTheme')))?.querySelector('select')
      expect(light).toBeTruthy()
      light!.value = 'effie'
      light!.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
      expect(buttonByText(section, 'Download offline fonts').nextElementSibling?.textContent).toBe('1/3')
      buttonByText(section, 'Download offline fonts').click()
      await settle()
      expect(section.textContent).toContain('Installed 3/3')
      expect(commands.slice(-3)).toEqual(['theme_font_download', 'theme_recompile_all', 'theme_list'])

      settings.theme.dark = 'effie'
      await settle()
      expect(section.textContent?.match(/Installed 3\/3/g)).toHaveLength(2)
    } finally {
      settings.theme = previousTheme
      i18n.locale = previousLocale
    }
  })
})

function typeInto(el: Element, value: string): void {
  const input = el as HTMLInputElement
  input.value = value
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

// Task C-T10/C-T11 (design spec §7.1): "generate from a sample path" must
// default-select the NARROWEST candidate (the file's own directory) — not
// whichever candidate happens to match the fewest real files. A reviewer
// proved the match-count ladder can invert in an ordinary mixed-media
// import folder, so a UI that defaulted to "smallest count" would silently
// pick the wrong rung there. `suggestGlobs('ebook/三体/book.md')`'s own
// contract (see `glob-suggest.ts`) puts `ebook/三体/**` first.
describe('SettingsDialog — Search & Index tab, source-glob candidates (task C-T11)', () => {
  it('pasting a sample path selects the narrowest candidate by default', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Raw source patterns')
    typeInto(section.querySelector('input[type="text"]')!, 'ebook/三体/book.md')
    await settle()
    buttonByText(section, 'Generate candidates').click()
    await settle()

    const checked = document.body.querySelector('input[name="glob-candidate"]:checked') as HTMLInputElement | null
    expect(checked?.value).toBe('ebook/三体/**')
  })
})

// Review round 1, Important 2: the candidate ladder already showed a count
// per candidate; the SAVED pattern list — what actually ships into the
// index — did not, so a pattern that quietly matches tens of thousands of
// files had no on-screen signal at all (the zero-match warning only fires
// at exactly 0). Every already-saved row must show its real count too.
describe('SettingsDialog — Search & Index tab, saved pattern row shows its real match count (review round 1, Important 2)', () => {
  it('renders the count next to each already-saved pattern, not just the candidate ladder', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'desktop_capabilities') return { distributionChannel: 'direct', cliInstall: true, themeFontInstall: true, setDefaultApp: true, location: true, globalShortcuts: true, windowDecorations: true }
    if (cmd === 'sotvault_vault_root') return '/tmp/vault'
      if (cmd === 'notemd_vault_settings_get') return { searchSourceGlobs: ['ebook/**'] }
      if (cmd === 'notemd_search_glob_matches') return 42
      throw new Error('no tauri host in vitest')
    })

    await mountDialog()
    await settle()
    openSettings('search')
    await settle()
    await settle() // one more tick for the count fetch `refreshGlobCounts` kicks off on load

    const section = namedSection('Raw source patterns')
    const row = section.querySelector('.glob-row')
    const input = row?.querySelector('input[type="text"]') as HTMLInputElement | null
    expect(input?.value).toBe('ebook/**')
    expect(row?.querySelector('.glob-count')?.textContent?.trim()).toBe('42 files')
  })
})

// Design spec §7.4: the "Unlabeled" tier row is the designed exit from the
// ×0.3 demotion — it must be a real, clickable action, not decoration.
describe('SettingsDialog — Search & Index tab, unlabeled tier click (design spec §7.4)', () => {
  it('clicking the Unlabeled row runs origin:unlabeled in the search panel and closes the dialog', async () => {
    let lastQuery: string | null = null
    _setSearchImpl(async (q): Promise<SearchResponse> => {
      lastQuery = q
      return { route: 't1-fts', tookMs: 1, total: 0, hits: [], truncated: false, deepAvailable: false }
    })

    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = tierSection()
    const row = Array.from(section.querySelectorAll(':scope > .row')).find(
      (r) => r.querySelector('.lbl')?.textContent?.trim() === 'Unlabeled',
    ) as HTMLElement
    row.click()
    await settle()

    expect(lastQuery).toBe('origin:unlabeled')
    expect(sidePanels.left.visible).toBe(true)
    expect(sidePanels.left.activeId).toBe('vault-search')
    // The dialog is a full-screen overlay over the search panel — it has to
    // close for the results to actually be visible.
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})

// Design spec §8: an invalid weight must be rejected and the previously
// stored value retained. Review round 1, Minor 6: Svelte's number-input
// binding writes `null` for a cleared/unparseable field, and the backend
// stores `search_weights` as one wholesale struct (`vault_settings.rs`'s
// `merge` does `out.search_weights = Some(w)`, not a per-field merge) — so
// letting a `null` field slip through used to silently replace the ENTIRE
// stored weights (including any other customized field) with defaults,
// behind a plain "Saved" success toast. The fix intercepts this
// client-side, before any request is sent — the two tests below cover both
// that new path and the pre-existing backend-rejection backstop.
describe('SettingsDialog — Search & Index tab, invalid weight rejected (design spec §8, review round 1 Minor 6)', () => {
  it('an out-of-range value is rejected client-side — no request sent, typed value stays visible, no toast', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Ranking weights')
    const humanInput = section.querySelector('input[type="number"]') as HTMLInputElement
    expect(humanInput.value).toBe('1.25') // the shipped default (design spec §3.1)
    typeInto(humanInput, '0')
    await settle()
    expect(humanInput.value).toBe('0')

    const toastCountBefore = toasts.list.length
    buttonByText(section, 'Save').click()
    await settle()

    // Rejected before ever reaching `invoke` — the input keeps showing the
    // value the user typed (neither silently reset to the default nor
    // silently accepted), an inline error names the offending field, and no
    // save toast fires either way because no request was ever made.
    expect(humanInput.value).toBe('0')
    expect(section.querySelector('.result.fail')?.textContent).toContain('Written by you')
    expect(toasts.list.length).toBe(toastCountBefore)
  })

  it('a genuine backend rejection still reverts the draft and shows an error toast (backstop path)', async () => {
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Ranking weights')
    const humanInput = section.querySelector('input[type="number"]') as HTMLInputElement
    typeInto(humanInput, '2') // passes client-side validation (finite, >0, <=5)
    await settle()
    expect(humanInput.value).toBe('2')

    buttonByText(section, 'Save').click()
    await settle()

    // `invoke` is globally mocked to always reject ("no tauri host in
    // vitest") — client-side validation cannot catch every failure (e.g. a
    // concurrent write elsewhere), so this backstop must still revert to
    // the retained previous value and surface an error, per spec §8.
    expect(humanInput.value).toBe('1.25')
    expect(toasts.list.at(-1)?.level).toBe('error')
  })
})

// Review round 2: the round-1 report disclosed Important 3's confirm path
// as "not testable" because `ask` is mocked to always resolve `false`
// file-wide — that reasoning doesn't hold. `ask` is the same
// `vi.fn(async () => false)` shape `invokeMock` is (see the file-wide
// `@tauri-apps/plugin-dialog` mock above), and it can be overridden per
// test with `vi.mocked(ask).mockResolvedValueOnce(...)` exactly like
// `invokeMock.mockImplementation(...)` is overridden for the saved-count
// test above. Both directions are pinned below: declined never reaches
// `notemd_vault_settings_set`; accepted reaches it with an explicit `[]`.
describe('SettingsDialog — Search & Index tab, empty pattern list confirm (design spec §8, review round 1 Important 3)', () => {
  it('declining the confirm leaves the save aborted — notemd_vault_settings_set is never called', async () => {
    // `ask`'s file-wide default already resolves `false` — no override
    // needed to exercise the decline path.
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    // No patterns configured — `globRows` starts empty, so clicking Save
    // goes straight to the empty-list confirm (design spec §8/Important 3).
    const section = namedSection('Raw source patterns')
    buttonByText(section, 'Save').click()
    await settle()

    const settingsSetCalls = invokeMock.mock.calls.filter(([cmd]) => cmd === 'notemd_vault_settings_set')
    const globsCall = settingsSetCalls.find(
      ([, args]) => args != null && typeof args === 'object' && 'searchSourceGlobs' in (args as object),
    )
    expect(globsCall, `declining must not reach notemd_vault_settings_set: ${JSON.stringify(settingsSetCalls)}`).toBeUndefined()
  })

  it('accepting the confirm proceeds to save an explicit empty list', async () => {
    vi.mocked(ask).mockResolvedValueOnce(true)

    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Raw source patterns')
    buttonByText(section, 'Save').click()
    await settle()

    const settingsSetCalls = invokeMock.mock.calls.filter(([cmd]) => cmd === 'notemd_vault_settings_set')
    const globsCall = settingsSetCalls.find(
      ([, args]) => args != null && typeof args === 'object' && 'searchSourceGlobs' in (args as object),
    )
    expect(globsCall?.[1]).toMatchObject({ searchSourceGlobs: [] })
  })
})

// Final review I-2, end to end through the UI: the settings page sends the
// whole weights draft, and `vault_settings::merge` REPLACES the stored struct
// with it — so a field the page does not carry is a field deleted from
// `settings.json`. `attention` (the attention-boost `k`) has no input here on
// purpose, which is exactly why it has to survive the round trip: hand-editing
// `settings.json` is the only way to set it, and `0` — "turn attention
// weighting off" — is the value users will set.
describe('SettingsDialog — Search & Index tab, saving tier weights preserves attention (final review I-2)', () => {
  /** Answers the settings-load command with a stored `attention`, and lets
   *  the save succeed so the payload can be inspected. */
  function routeStoredWeights(attention: number) {
    invokeMock.mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === 'desktop_capabilities') return { distributionChannel: 'direct', cliInstall: true, themeFontInstall: true, setDefaultApp: true, location: true, globalShortcuts: true, windowDecorations: true }
    if (cmd === 'sotvault_vault_root') return '/tmp/vault'
      if (cmd === 'notemd_vault_settings_get') {
        return { searchWeights: { human: 1.25, derived: 1, source: 0.9, unlabeled: 0.3, attention } }
      }
      if (cmd === 'notemd_vault_settings_set') {
        return { searchWeights: (args as { searchWeights: unknown }).searchWeights }
      }
      throw new Error(`no tauri host in vitest: ${cmd}`)
    })
  }

  function savedWeights(): Record<string, number> {
    const call = invokeMock.mock.calls.filter((c) => c[0] === 'notemd_vault_settings_set').at(-1)
    if (!call) throw new Error('notemd_vault_settings_set was never called')
    return (call[1] as { searchWeights: Record<string, number> }).searchWeights
  }

  // Note on this first test's power, measured: with the pre-fix mirror it
  // passes anyway, because `{ ...vaultSettings.searchWeights }` carries an
  // extra runtime key the TS type never declared. What it pins is the
  // contract (the payload must carry `attention`), and the type layer +
  // `pnpm check` is what keeps the mirror honest. The `restore defaults`
  // test below is the one that goes red on the actual pre-fix code — that
  // path builds its draft from `DEFAULT_SEARCH_WEIGHTS` alone, so a missing
  // field there really does delete the stored value.
  it('a stored attention: 0 is still 0 after the user saves the four tier weights', async () => {
    routeStoredWeights(0)
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Ranking weights')
    typeInto(section.querySelector('input[type="number"]') as HTMLInputElement, '2')
    await settle()
    buttonByText(section, 'Save').click()
    await settle()

    expect(savedWeights().human).toBe(2)
    expect(savedWeights().attention, 'saving tier weights must not wipe the attention weight').toBe(0)
  })

  it('"restore defaults" resets the four tiers it is about, not the attention weight it never mentions', async () => {
    routeStoredWeights(0)
    await mountDialog()
    await settle()
    openSettings('search')
    await settle()

    const section = namedSection('Ranking weights')
    buttonByText(section, 'Restore defaults').click()
    await settle()
    buttonByText(section, 'Save').click()
    await settle()

    expect(savedWeights().human).toBe(1.25) // the tier defaults did get restored
    expect(savedWeights().attention).toBe(0)
  })
})


describe('SettingsDialog — desktop distribution capabilities', () => {
  it('package-manager restores update checks while keeping Mac-only capabilities hidden', async () => {
    vi.mocked(nativePlatform).mockReturnValue('linux')
    const normalInvoke = invokeMock.getMockImplementation()!
    invokeMock.mockImplementation(async (cmd, args) => cmd === 'desktop_capabilities'
      ? { distributionChannel: 'package-manager', cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: true, windowDecorations: true }
      : normalInvoke(cmd, args))
    const { updater } = await import('../lib/updater.svelte')
    updater.currentVersion = '6.1015.1'
    await mountDialog()
    openSettings('updates')
    await settle()
    expect(document.body.textContent).toContain('6.1015.1')
    expect(document.body.textContent).not.toContain('omarchy update')
    expect(document.body.textContent).toContain(t('settings.update.packageManager'))
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === t('settings.update.checkNow'))).toBe(true)
    expect(document.querySelector('input[type="checkbox"]')).not.toBe(null)
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === t('settings.tab.cli'))).toBe(false)
    openSettings('core')
    await settle()
    expect(document.body.textContent).not.toContain(t('settings.defaultApp.heading'))
    expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'cli_install_status')).toBe(false)
    const previousTheme = { ...settings.theme }
    try {
      settings.theme.light = 'effie'
      await settle()
      expect(document.body.textContent).not.toContain('Download offline fonts')
      expect(invokeMock.mock.calls.some(([cmd]) => cmd === 'theme_font_status' || cmd === 'theme_font_download')).toBe(false)
    } finally { settings.theme = previousTheme }
  })

  it.each(['direct', 'package-manager'])('shows the correct available-version action for %s', async channel => {
    vi.mocked(nativePlatform).mockReturnValue(channel === 'package-manager' ? 'linux' : 'macos')
    const normalInvoke = invokeMock.getMockImplementation()!
    invokeMock.mockImplementation(async (cmd, args) => cmd === 'desktop_capabilities'
      ? { distributionChannel: channel, cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: true, windowDecorations: true }
      : normalInvoke(cmd, args))
    const { updater } = await import('../lib/updater.svelte')
    Object.assign(updater, { state: 'available', currentVersion: '6.1109.4', latestVersion: '6.1110.2', notes: 'Verified release notes', error: null })
    try {
      await mountDialog()
      openSettings('updates')
      await settle()
      const expected = t(channel === 'package-manager' ? 'settings.update.viewDownloads' : 'settings.update.downloadInstall', { version: '6.1110.2' })
      expect([...document.querySelectorAll('button')].some(b => b.textContent?.trim() === expected)).toBe(true)
      expect(document.body.textContent).toContain('Verified release notes')
      if (channel === 'package-manager') {
        expect(document.body.textContent).not.toContain(t('settings.update.downloadInstall', { version: '6.1110.2' }))
        expect(document.body.textContent).not.toContain(t('settings.update.distNote'))
      }
    } finally {
      Object.assign(updater, { state: 'idle', latestVersion: null, notes: null, error: null })
    }
  })

  it('capability errors from updater initialization disappear after Settings retry', async () => {
    let fail = true
    const normalInvoke = invokeMock.getMockImplementation()!
    invokeMock.mockImplementation(async (cmd, args) => {
      if (cmd === 'desktop_capabilities' && fail) throw new Error('desktop identity unavailable')
      return normalInvoke(cmd, args)
    })
    const { initUpdater, updater } = await import('../lib/updater.svelte')
    await initUpdater()
    expect(updater.error).toBe('desktop identity unavailable')
    await mountDialog()
    openSettings('updates')
    await settle()
    expect(document.body.textContent).toContain('desktop identity unavailable')
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === t('settings.update.checkNow'))).toBe(false)
    fail = false
    const retry = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Retry') || b.textContent?.includes('重试'))
    expect(retry).toBeTruthy()
    retry!.click()
    await settle()
    expect(updater.error).toBe(null)
    expect(updater.state).toBe('idle')
    expect(document.body.textContent).not.toContain('desktop identity unavailable')
    expect([...document.querySelectorAll('button')].some((b) => b.textContent === t('settings.update.checkNow'))).toBe(true)
  })
  it.each(['network unavailable', 'download interrupted', 'signature mismatch'])('capability retry preserves genuine updater error: %s', async (message) => {
    const { check } = await import('@tauri-apps/plugin-updater')
    const { runCheck, downloadAndInstall, updater } = await import('../lib/updater.svelte')
    if (message === 'network unavailable') {
      vi.mocked(check).mockRejectedValueOnce(new Error(message))
      await expect(runCheck()).rejects.toThrow(message)
    } else {
      vi.mocked(check).mockResolvedValueOnce({ version: '999.0.0', downloadAndInstall: async () => { throw new Error(message) } } as unknown as Awaited<ReturnType<typeof check>>)
      await runCheck()
      await expect(downloadAndInstall()).rejects.toThrow(message)
    }
    desktopCapabilities.value = null
    let fail = true
    invokeMock.mockImplementation(async (cmd, args) => {
      if (cmd === 'desktop_capabilities' && fail) throw new Error('identity retry needed')
      return defaultInvokeImpl(cmd, args)
    })
    await runCheck() // The capability gate must not overwrite a genuine updater error.
    await mountDialog()
    openSettings('updates')
    await settle()
    expect(document.body.textContent).toContain('identity retry needed')
    fail = false
    const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === t('settings.capabilities.retry'))!
    retry.click()
    await settle()
    expect(desktopCapabilities.error).toBe(null)
    expect(updater.error).toBe(message)
    expect(updater.state).toBe('error')
    expect(document.body.textContent).toContain(message)
    updater.error = null
    updater.state = 'idle'
  })

})


describe('SettingsDialog — Linux desktop policy', () => {
  it('shows a copyable Hyprland replacement when native global shortcuts are unavailable', async () => {
    vi.mocked(nativePlatform).mockReturnValue('linux')
    invokeMock.mockImplementation(async (command, args) => {
      if (command === 'desktop_capabilities') return { distributionChannel: 'direct', cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: false, windowDecorations: false }
      if (command === 'shared_config_read') return { version: 1 }
      return defaultInvokeImpl(command, args)
    })
    await mountDialog()
    await settle()
    expect(document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value).toContain('bind = SUPER CTRL, M, exec, notemd --gui --action smart-search')
    expect(document.querySelector<HTMLTextAreaElement>('textarea[readonly]')?.value).toContain('--action plugin:PLUGIN_ID:WINDOW_ID')
    expect(document.querySelector('select[aria-label="Linux window decorations"]')).not.toBe(null)
  })
  it('saves a Linux decoration override and refreshes the effective native capability', async () => {
    vi.mocked(nativePlatform).mockReturnValue('linux')
    invokeMock.mockImplementation(async (command, args) => {
      if (command === 'desktop_capabilities') return { distributionChannel: 'direct', cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: false, windowDecorations: false }
      if (command === 'shared_config_read') return { version: 1 }
      if (command === 'linux_window_decorations_set') return { value: true, capabilities: { ...desktopCapabilities.value, windowDecorations: true }, failedWindows: [] }
      return defaultInvokeImpl(command, args)
    })
    await mountDialog()
    await settle()
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Linux window decorations"]')
    expect(select).not.toBe(null)
    select!.value = 'on'
    select!.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(invokeMock).toHaveBeenCalledWith('linux_window_decorations_set', { value: true })
    expect(settings.linuxWindowDecorations).toBe(true)
    expect(desktopCapabilities.value?.windowDecorations).toBe(true)
  })
})


describe('SettingsDialog — committed Linux decoration failures', () => {
  it('keeps the committed preference and native cache visible after partial apply, then retries', async () => {
    vi.mocked(nativePlatform).mockReturnValue('linux')
    const previousLocale = i18n.locale
    i18n.locale = 'en'
    let diskPreference: boolean | null = null
    let failed = true
    const native = { distributionChannel: 'direct', cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: false, windowDecorations: false }
    invokeMock.mockImplementation(async (command, args) => {
      if (command === 'desktop_capabilities') return native
      if (command === 'shared_config_read') return { version: 1, linuxWindowDecorations: diskPreference }
      if (command === 'linux_window_decorations_set') {
        diskPreference = (args as { value: boolean | null }).value
        return { value: diskPreference, capabilities: { ...native, windowDecorations: true }, failedWindows: failed ? [{ label: 'closed', error: 'window closed' }] : [] }
      }
      return defaultInvokeImpl(command, args)
    })
    try {
      await mountDialog()
      await settle()
      const select = document.querySelector<HTMLSelectElement>('select[aria-label="Linux window decorations"]')!
      select.value = 'on'
      select.dispatchEvent(new Event('change', { bubbles: true }))
      await settle()
      expect(select.value).toBe('on')
      expect(diskPreference).toBe(true)
      expect(settings.linuxWindowDecorations).toBe(true)
      expect(desktopCapabilities.value?.windowDecorations).toBe(true)
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('preference was saved')
      expect(document.querySelector('[role="alert"]')?.textContent).toContain('closed')
      const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Retry applying to windows')
      expect(retry).toBeTruthy()
      failed = false
      retry!.click()
      await settle()
      expect(invokeMock.mock.calls.filter(([command]) => command === 'linux_window_decorations_set')).toHaveLength(2)
      expect(settings.linuxWindowDecorations).toBe(true)
      expect(desktopCapabilities.value?.windowDecorations).toBe(true)
      expect(document.querySelector('[role="alert"]')).toBe(null)
    } finally { i18n.locale = previousLocale }
  })
  it('does not update committed frontend state or cache on a pure write failure', async () => {
    vi.mocked(nativePlatform).mockReturnValue('linux')
    const native = { distributionChannel: 'direct', cliInstall: false, themeFontInstall: false, setDefaultApp: false, location: false, globalShortcuts: false, windowDecorations: false }
    let fail = true
    invokeMock.mockImplementation(async (command, args) => {
      if (command === 'desktop_capabilities') return native
      if (command === 'shared_config_read') return { version: 1, linuxWindowDecorations: null }
      if (command === 'linux_window_decorations_set') {
        if (fail) throw new Error('shared.json write failed')
        return { value: true, capabilities: { ...native, windowDecorations: true }, failedWindows: [] }
      }
      return defaultInvokeImpl(command, args)
    })
    await mountDialog()
    await settle()
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="Linux window decorations"]')!
    select.value = 'on'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(settings.linuxWindowDecorations).toBe(null)
    expect(desktopCapabilities.value).toEqual(native)
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('shared.json write failed')
    expect(select.value).toBe('auto')
    fail = false
    select.value = 'on'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(invokeMock.mock.calls.filter(([command]) => command === 'linux_window_decorations_set')).toHaveLength(2)
    expect(settings.linuxWindowDecorations).toBe(true)
    expect(select.value).toBe('on')
    expect(document.querySelector('[role="alert"]')).toBe(null)
  })
})
