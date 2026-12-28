<script lang="ts">
  import { invoke } from '@tauri-apps/api/core'
  import { writeText } from '@tauri-apps/plugin-clipboard-manager'
  import { onMount, untrack } from 'svelte'
  import { ask, open as openFilePicker } from '@tauri-apps/plugin-dialog'
  import { settings, loadLinuxWindowDecorations, saveSettings as persistSettings, getPluginScopedAll, setPluginScopedValue, pluginScopedVersion } from '../lib/settings.svelte'
  import { modalFocus } from '../lib/ui/modal-focus'
  import { i18n, setLocale, availableLocales, t, type Locale } from '../lib/i18n/store.svelte'
  import type { Messages } from '../lib/i18n/en'
  import { pluginTabLabel, pluginFieldLabel, pluginOptionLabel, pluginFieldHint } from '../lib/plugins/plugin-i18n'
  import {
    updater as updaterState, runCheck as updaterRunCheck, setCheckOnStartup,
    downloadAndInstall as updaterDownloadAndInstall, restartApp as updaterRestart,
    hasUpdateForSettings, recoverUpdaterCapabilityError,
  } from '../lib/updater.svelte'
  import { desktopCapabilities, loadDesktopCapabilities, setLinuxWindowDecorations } from '../lib/desktop-capabilities.svelte'
  import { themes, loadThemes, reloadThemes } from '../lib/themes.svelte'
  import { pendingThemeImport } from '../lib/theme-import-bus.svelte'
  import ThemeImportDialog from './ThemeImportDialog.svelte'
  import { platform } from '../lib/platform.svelte'
  import { collectSettingsTabs, type SettingsTab } from '../lib/plugins/settings-registry'
  import { coreShareSettingsTab } from '../lib/share/settings-tab'
  import type { PluginManifest, SettingsField } from '../lib/plugins/types'
  import { isPluginActive } from '../lib/plugins/registry'
  import { outlineShortcuts, setShortcutOverride } from '../lib/outline/gate.svelte'
  import { outlineDirs, setOutlineDir } from '../lib/outline/dirs.svelte'
  import { inboxDir, setInboxDir } from '../lib/quick-note.svelte'
  import {
    vaultSettings, loadVaultSettings, saveSyncDir, DEFAULT_SYNC_DIR, saveLargeFileThreshold, DEFAULT_LARGE_FILE_THRESHOLD_MB,
    saveSearchExcludeDirs, saveSearchLargeFileThreshold, saveSearchSourceGlobs, saveSearchWeights, DEFAULT_SEARCH_WEIGHTS,
    saveHomeNewDirs, type SearchWeights,
  } from '../lib/vault-settings.svelte'
  import { applyHomeDirRules, clearAutomaticFolderExclusion, homeContentStore } from '../lib/home-content/store.svelte'
  import { pushToast } from '../lib/toast.svelte'
  import { sotvaultStore } from '../lib/sotvault.svelte'
  import { indexStatus, estimateRebuildSeconds, elideMiddle, formatElapsedMs } from '../lib/search/index-status.svelte'
  import { searchApi, type SearchProgress } from '../lib/search/api'
  import { suggestGlobs } from '../lib/search/glob-suggest'
  import { searchStore } from '../lib/search/store.svelte'
  import { setActiveView, setSideVisible } from '../lib/side-panel/registry.svelte'
  import {
    DEFAULT_SHORTCUTS, resolveShortcuts, displayShortcut, eventToShortcut, findConflict,
    type OutlineCommandId,
  } from '../lib/outline/shortcuts'
  import VaultSettingsTab from './VaultSettingsTab.svelte'
  import DesktopVaultSettings from './DesktopVaultSettings.svelte'
  import { openVaultManagement } from '../lib/vault-management.svelte'
  import { consumePendingSettingsTab } from '../lib/ui-state.svelte'
  import {
    JEV_PRESET_URLS, URL_MAX_LENGTH, MODEL_MAX_LENGTH, endpointHost, sendsKeyInClearText,
    type JevAuthMode, type JevPreset,
  } from '../lib/smart-search/settings'
  import { smartSearchApi, JEV_REQUEST_EXAMPLE, type ConnectionTest, type KeyStatus } from '../lib/smart-search/api'

  let { open = $bindable(false) }: { open: boolean } = $props()

  let isLinuxPlatform = $state(false)
  let linuxPolicyError = $state<string | null>(null)
  let linuxPolicyBusy = $state(false)
  let linuxPolicyFailures = $state<{ label: string; error: string }[]>([])
  const hyprlandBindings = "bind = SUPER CTRL, M, exec, notemd --gui --action smart-search\nbind = SUPER CTRL, P, exec, notemd --gui --action plugin:PLUGIN_ID:WINDOW_ID"
  let isIOSPlatform = $state(false)
  let isMacPlatform = $state(false)
  $effect(() => {
    platform().then((p) => {
      isIOSPlatform = p === 'ios'
      isLinuxPlatform = p === 'linux'
      isMacPlatform = p === 'macos'
    })
  })

  // MCP 接入:note.md 只给用法说明,不碰任何别的产品的配置(2026-11-04 spec §0)。
  // macOS 生成整份「给 Claude 的设置说明」;其他桌面平台给一行注册配置。
  let mcpSetupText = $state<string | null>(null)
  let mcpSetupError = $state<string | null>(null)
  let mcpSetupCopied = $state(false)
  let mcpRegisterLine = $state<string | null>(null)
  async function loadMcpSetupText(): Promise<string | null> {
    try {
      mcpSetupText = await invoke<string>('mcp_setup_text', { locale: i18n.locale })
      mcpSetupError = null
    } catch (error) {
      mcpSetupText = null
      mcpSetupError = String(error)
    }
    return mcpSetupText
  }
  async function copyMcpSetupText() {
    mcpSetupCopied = false
    const text = await loadMcpSetupText()
    if (text === null) return
    try { await writeText(text); mcpSetupCopied = true }
    catch (error) { mcpSetupError = String(error) }
  }
  $effect(() => {
    if (open && !isIOSPlatform && !isMacPlatform && mcpRegisterLine === null) {
      invoke<string>('mcp_register_line').then((line) => { mcpRegisterLine = line }).catch(() => {})
    }
  })

  let pluginTabs = $state<SettingsTab[]>([])
  let selectedTab = $state<'core' | string>('core')
  let contentPane = $state<HTMLDivElement | null>(null)
  let settingsSaveBusy = $state(0)
  let settingsSaveErrors = $state<Record<string, string>>({})
  const settingRetries = new Map<string, () => Promise<boolean>>()
  let localeSaveError = $state<string | null>(null)
  let pluginSaveErrors = $state<Record<string, string>>({})
  let vaultBusy = $state(false)
  const selectedTabLabel = $derived.by(() => {
    const coreLabels: Record<string, keyof Messages> = {
      core: 'settings.tab.core', block: 'settings.tab.block', cli: 'settings.tab.cli',
      updates: 'settings.tab.updates', vault: 'settings.tab.vault', search: 'settings.tab.search',
      enhance: 'settings.tab.enhance', 'outline-notes': 'settings.tab.outline',
    }
    const plugin = pluginTabs.find((tab) => tab.pluginId === selectedTab)
    return coreLabels[selectedTab] ? t(coreLabels[selectedTab])
      : plugin ? pluginTabLabel(plugin.manifest, plugin.label) : t('settings.title')
  })
  $effect(() => {
    void selectedTab
    if (contentPane) contentPane.scrollTop = 0
  })

  async function saveSettings(task = 'settings', activate?: () => Promise<void>): Promise<boolean> {
    settingsSaveBusy++
    try {
      await persistSettings()
      await activate?.()
      delete settingsSaveErrors[task]
      settingRetries.delete(task)
      return true
    } catch (error) {
      settingsSaveErrors[task] = t('vaultSync.saveFailed', { error: String(error) })
      settingRetries.set(task, () => saveSettings(task, activate))
      return false
    } finally { settingsSaveBusy-- }
  }
  async function changeLinuxDecorations(event: Event) {
    const select = event.currentTarget as HTMLSelectElement
    const raw = select.value
    await applyLinuxDecorations(raw === 'auto' ? null : raw === 'on')
    // A rejected write leaves the one-way-bound DOM at the uncommitted choice.
    select.value = settings.linuxWindowDecorations === null ? 'auto' : settings.linuxWindowDecorations ? 'on' : 'off'
  }
  async function applyLinuxDecorations(value: boolean | null) {
    linuxPolicyBusy = true
    try {
      const result = await setLinuxWindowDecorations(value)
      settings.linuxWindowDecorations = result.value
      linuxPolicyFailures = result.failedWindows
      linuxPolicyError = null
    } catch (error) { linuxPolicyError = String(error) }
    finally { linuxPolicyBusy = false }
  }
  async function copyHyprlandBindings() {
    try { await writeText(hyprlandBindings); linuxPolicyError = null }
    catch (error) { linuxPolicyError = String(error) }
  }
  $effect(() => {
    if (open && isLinuxPlatform) {
      linuxPolicyBusy = true
      loadLinuxWindowDecorations().catch((error) => { linuxPolicyError = String(error) })
        .finally(() => { linuxPolicyBusy = false })
    }
  })

  async function onLocaleChange(locale: Locale): Promise<void> {
    settingsSaveBusy++
    try { await setLocale(locale); localeSaveError = null }
    catch (error) { localeSaveError = t('vaultSync.saveFailed', { error: String(error) }) }
    finally { settingsSaveBusy-- }
  }

  function canClose(): boolean {
    return !linuxPolicyBusy && !importReport && !importBusy && !fontBusy && !busy && !cliBusy && !gitProxyBusy
      && !syncDirBusy && !thresholdBusy && !searchExcludeDirsBusy && !searchThresholdBusy && !homeNewDirsBusy
      && !globSaveBusy && !weightsBusy && !vaultBusy && settingsSaveBusy === 0
      && !enhanceKeyBusy.jev && !enhanceKeyBusy.chat
  }
  function closeDialog(): void { if (canClose()) open = false }
  let pluginValues = $state<Record<string, Record<string, unknown>>>({})
  // Callers that want the dialog to land on a specific tab (e.g. the search
  // panel's gear button) go through `openSettings(tab)`, which stashes the
  // request in `uiState.pendingSettingsTab` rather than writing `selectedTab`
  // directly — this module doesn't otherwise know about ui-state.svelte, and
  // routing through a pending flag means a repeat request for the same tab
  // (dialog already open, already on 'search') still re-fires because the
  // flag itself changed, not just its value.
  //
  // Deliberately NOT gated on `open`: this component is mounted once for the
  // app's lifetime (only its internal `{#if open}` block toggles), so this
  // effect runs on every change to `pendingSettingsTab` whether the dialog
  // is showing or not. `consumePendingSettingsTab()` (see ui-state.svelte.ts
  // for why) clears the flag unconditionally, so it can never survive to
  // redirect some later, unrelated open — e.g. a plain Preferences-menu
  // click landing on 'search' because the gear button set the flag earlier
  // and something skipped consuming it. Assigning `selectedTab` while closed
  // is harmless; it just means the dialog is already on the right tab by
  // the time it's shown.
  //
  // The flag is consumed unconditionally (before any decision below), but a
  // request for a tab this platform doesn't render is dropped rather than
  // honoured: iOS has no search commands and no `open_search_logs_window`,
  // so the tab button is `!isIOSPlatform`-gated in the strip and landing on
  // it via this path would show a page nothing can populate. The same holds
  // for 'enhance' (Smart Lookup and its commands are desktop-only); the
  // lookup window asks for that tab through `settings://open-tab` (App.svelte).
  $effect(() => {
    const tab = consumePendingSettingsTab()
    if (!tab) return
    if ((tab === 'search' || tab === 'enhance') && isIOSPlatform) return
    selectedTab = tab
  })

  // Lookup enhancement tab. Keys go to the host once (`smart_lookup_key_set`)
  // and only their saved / not-saved status comes back; the typed value lives
  // in a local draft that is cleared on success and never enters `settings`.
  type KeyKind = 'jev' | 'chat'
  let enhanceKeys = $state<KeyStatus>({ jev: false, chat: false })
  let enhanceKeyDrafts = $state<Record<KeyKind, string>>({ jev: '', chat: '' })
  let enhanceKeyBusy = $state<Record<KeyKind, boolean>>({ jev: false, chat: false })
  let enhanceKeyErrors = $state<Record<KeyKind, string | null>>({ jev: null, chat: null })
  let enhanceTests = $state<Record<KeyKind, ConnectionTest | null>>({ jev: null, chat: null })
  let enhanceTestErrors = $state<Record<KeyKind, string | null>>({ jev: null, chat: null })
  let enhanceTestBusy = $state<Record<KeyKind, boolean>>({ jev: false, chat: false })
  const jevHost = $derived(endpointHost(settings.smartLookup.enhance.jev.url, 'jev'))
  const jevInsecure = $derived(sendsKeyInClearText(settings.smartLookup.enhance.jev.url, settings.smartLookup.enhance.jev.authMode))
  // The repair model always sends a Bearer key (spec F.7).
  const chatInsecure = $derived(sendsKeyInClearText(settings.smartLookup.enhance.chat.url, 'bearer'))
  const jevConsented = $derived(jevHost !== null && jevHost === settings.smartLookup.enhance.jev.consentHost)
  // The evidence answer sends passages to the repair model's host, so it needs its own consent (spec H.6).
  const chatHost = $derived(endpointHost(settings.smartLookup.enhance.chat.url, 'chat'))
  const chatConsented = $derived(chatHost !== null && chatHost === settings.smartLookup.enhance.chat.consentHost)
  const jevRequestExample = JSON.stringify(JEV_REQUEST_EXAMPLE, null, 2)

  $effect(() => {
    if (open && selectedTab === 'enhance' && !isIOSPlatform) untrack(() => { void refreshEnhanceKeys() })
  })
  // The dialog stays mounted: an unsaved key draft must not outlive it.
  $effect(() => {
    if (!open) untrack(() => { enhanceKeyDrafts.jev = ''; enhanceKeyDrafts.chat = '' })
  })
  async function refreshEnhanceKeys() {
    try { enhanceKeys = await smartSearchApi.keyStatus() }
    catch (error) { console.warn('[SettingsDialog] smart_lookup_key_status:', error) }
  }
  function chooseJevPreset(preset: JevPreset) {
    const jev = settings.smartLookup.enhance.jev
    jev.preset = preset
    if (preset !== 'custom') jev.url = JEV_PRESET_URLS[preset]
    void saveSettings()
  }
  // Live, so the consent row follows the host as it is typed; saved on change.
  function editJevUrl(url: string) {
    settings.smartLookup.enhance.jev.url = url
    settings.smartLookup.enhance.jev.preset = 'custom'
  }
  function setJevConsent(allowed: boolean) {
    settings.smartLookup.enhance.jev.consentHost = allowed && jevHost !== null ? jevHost : ''
    void saveSettings()
  }
  function setChatConsent(allowed: boolean) {
    settings.smartLookup.enhance.chat.consentHost = allowed && chatHost !== null ? chatHost : ''
    void saveSettings()
  }
  async function saveEnhanceKey(kind: KeyKind) {
    const key = enhanceKeyDrafts[kind]
    if (!key) return
    enhanceKeyBusy[kind] = true
    try {
      await smartSearchApi.setKey(kind, key)
      enhanceKeyDrafts[kind] = ''
      enhanceKeys[kind] = true
      enhanceKeyErrors[kind] = null
    } catch (error) {
      enhanceKeyErrors[kind] = t('vaultSync.saveFailed', { error: String(error) })
    } finally { enhanceKeyBusy[kind] = false }
  }
  async function clearEnhanceKey(kind: KeyKind) {
    enhanceKeyBusy[kind] = true
    try {
      await smartSearchApi.clearKey(kind)
      enhanceKeys[kind] = false
      enhanceKeyErrors[kind] = null
    } catch (error) {
      enhanceKeyErrors[kind] = t('vaultSync.saveFailed', { error: String(error) })
    } finally { enhanceKeyBusy[kind] = false }
  }
  async function testEnhanceConnection(kind: KeyKind) {
    const { jev, chat } = settings.smartLookup.enhance
    enhanceTestBusy[kind] = true
    enhanceTests[kind] = null
    enhanceTestErrors[kind] = null
    try {
      enhanceTests[kind] = kind === 'jev'
        ? await smartSearchApi.testJev({ url: jev.url, model: jev.model, authMode: jev.authMode })
        : await smartSearchApi.testChat({ url: chat.url, model: chat.model })
    } catch (error) {
      enhanceTestErrors[kind] = String(error)
    } finally { enhanceTestBusy[kind] = false }
  }
  /** Same status copy as the lookup window's header; only host and status class, never remote text. */
  function connectionMessage(result: ConnectionTest): string {
    const host = result.endpointHost ?? ''
    switch (result.status) {
      case 'ok': return t('settings.enhance.testOk', { ms: result.elapsedMs })
      case 'notConfigured': return t('smartSearch.enhance.notConfigured')
      case 'noConsent': return t('smartSearch.enhance.noConsent', { host })
      case 'timeout': return t('smartSearch.enhance.timeout')
      case 'keyInvalid': return t('smartSearch.enhance.keyInvalid', { host, code: result.statusClass ?? '4xx' })
      case 'unreachable': return t('smartSearch.enhance.unreachable', { host, code: result.statusClass ? ` · ${result.statusClass}` : '' })
      default: return t('smartSearch.enhance.invalid', { host })
    }
  }

  // Vault-scoped sync folder (stored in {vault}/.notemd/settings.json). Loaded
  // whenever the dialog opens; edited into a draft, then saved on demand.
  let syncDirDraft = $state('')
  let syncDirBusy = $state(false)
  let thresholdDraft = $state(DEFAULT_LARGE_FILE_THRESHOLD_MB)
  let thresholdBusy = $state(false)
  let searchExcludeDirsDraft = $state('')
  let searchExcludeDirsBusy = $state(false)
  // Home → new content folder rules (vault settings, applied to the home list on save).
  let homeNewExcludeDraft = $state('')
  let homeNewIncludeDraft = $state('')
  let homeNewDirsBusy = $state(false)
  // Search & Index tab: index-skip threshold. Loaded from
  // `vaultSettings.searchLargeFileThresholdMb`, which is already the
  // *effective* value (explicit save, else the git gate, else the built-in
  // default — see that field's doc comment in vault-settings.svelte.ts).
  let searchThresholdDraft = $state(DEFAULT_LARGE_FILE_THRESHOLD_MB)
  let searchThresholdBusy = $state(false)

  // Raw source glob patterns (task C-T8/C-T11, design spec §4.1/§7.1).
  // Loaded from `vaultSettings.searchSourceGlobs` (null = unconfigured →
  // empty draft, an empty saved list is a different, explicit state) and
  // edited as plain strings; validated only at save time (see
  // `onSaveSourceGlobs`).
  //
  // Review round 1, Important 2/Minor 4: `count` travels WITH the row
  // object, not in a separate index-keyed `Set`/array — the earlier version
  // kept a `Set<number>` of "zero match" row indices alongside a plain
  // `string[]` of patterns, which went stale the moment a row was removed
  // (every index after the removed one shifted, but the `Set` didn't) or
  // edited (the old count/warning kept describing text that was no longer
  // on screen). Folding `count` into the row itself means removal takes the
  // stale count with it for free, and every edit path below explicitly
  // resets `count` to `null` so a warning can never outlive the pattern it
  // was measured against. `null` = not fetched yet (or invalidated by an
  // edit); the count itself is what drives BOTH the always-visible "N
  // files" readout (Important 2 — the saved list showing no count at all
  // was the actual gap the ×0.3-scale incident scenario needs) and the
  // `count === 0` warning (spec §8), so there is only one source of truth
  // for both.
  //
  // Review round 2 nit: `'error'` is a THIRD state, distinct from `null`
  // ("not fetched yet" — still shows "…") — without it, a `globMatches`
  // failure (offline, a locked index, …) left the row showing "…" forever,
  // indistinguishable from an in-flight fetch that just hasn't resolved.
  type MatchCount = number | null | 'error'
  interface GlobRow { pattern: string; count: MatchCount }
  let globRows = $state<GlobRow[]>([])
  let globSaveBusy = $state(false)
  // §8: a blank row is rejected outright, naming the row.
  let globPatternBlankError = $state<string | null>(null)

  // "Generate from a sample path" (design spec §7.1) — `suggestGlobs` is
  // pure/local; each candidate's match count is fetched independently from
  // the real vault via `searchApi.globMatches` (see that function's doc
  // comment for why one call per candidate, not a batch).
  let globSampleDraft = $state('')
  let globCandidates = $state<{ pattern: string; count: MatchCount }[]>([])
  // The candidate list is presented narrow → wide by SCOPE, never re-sorted
  // by count (a reviewer proved the ladder can invert in exactly the mixed-
  // media folder this feature targets — see `glob-suggest.ts`'s doc
  // comment). Default-selecting `candidates[0]` is what makes the narrowest
  // — the file's own directory, the most *intentional* scope — the default,
  // regardless of which candidate turns out to match fewer files.
  let globCandidateSelected = $state<string | null>(null)

  // Per-tier ranking weights (task C-T7/C-T11, design spec §3.1/§7.3).
  // Loaded from `vaultSettings.searchWeights`, which already falls back to
  // `DEFAULT_SEARCH_WEIGHTS` for any unset field.
  let weightsDraft = $state<SearchWeights>({ ...DEFAULT_SEARCH_WEIGHTS })
  let weightsBusy = $state(false)

  // `null` = not checked yet (or no vault / no AGENTS.md to check). Detection
  // is read-only (notemd_agents_search_section_missing); the write
  // (notemd_agents_append_search_section) only ever runs from onAddAgentsSearchSection,
  // after the user clicks the button below — never on load, never silently.
  let agentsSectionMissing = $state<boolean | null>(null)
  let agentsSectionBusy = $state(false)
  $effect(() => {
    if (!open) return
    const root = sotvaultStore.vaultRoot
    void loadVaultSettings().then(() => {
      if (root !== sotvaultStore.vaultRoot) return
      syncDirDraft = vaultSettings.syncDir
      thresholdDraft = vaultSettings.largeFileThresholdMb
      searchExcludeDirsDraft = vaultSettings.searchExcludeDirs.join('\n')
      homeNewExcludeDraft = vaultSettings.homeNewExcludeDirs.join('\n')
      homeNewIncludeDraft = vaultSettings.homeNewIncludeDirs.join('\n')
      searchThresholdDraft = vaultSettings.searchLargeFileThresholdMb
      globRows = (vaultSettings.searchSourceGlobs ?? []).map((p) => ({ pattern: p, count: null }))
      globPatternBlankError = null
      refreshGlobCounts()
      weightsDraft = { ...vaultSettings.searchWeights }
      if (!vaultSettings.vaultPath) { agentsSectionMissing = null; return }
      void invoke<boolean>('notemd_agents_search_section_missing')
        .then((missing) => { agentsSectionMissing = missing })
        .catch(() => { agentsSectionMissing = null })
    })
  })
  async function onAddAgentsSearchSection() {
    agentsSectionBusy = true
    try {
      await invoke('notemd_agents_append_search_section')
      agentsSectionMissing = false
      pushToast({ level: 'success', message: t('search.agentsAdded') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      agentsSectionBusy = false
    }
  }
  async function onSetOutlineDir(kind: 'wikipage' | 'dailynote', value: string) {
    try {
      await setOutlineDir(kind, value)
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    }
  }
  async function onSetInboxDir(value: string) {
    try {
      await setInboxDir(value)
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    }
  }
  async function onSaveSyncDir() {
    syncDirBusy = true
    try {
      await saveSyncDir(syncDirDraft)
      syncDirDraft = vaultSettings.syncDir
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      syncDirBusy = false
    }
  }
  async function onSaveThreshold() {
    const mb = Math.max(1, Math.floor(Number(thresholdDraft) || DEFAULT_LARGE_FILE_THRESHOLD_MB))
    thresholdBusy = true
    try {
      await saveLargeFileThreshold(mb)
      thresholdDraft = vaultSettings.largeFileThresholdMb
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      thresholdBusy = false
    }
  }
  const draftLines = (draft: string) => draft.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
  async function onSaveHomeNewDirs() {
    homeNewDirsBusy = true
    try {
      const rules = await saveHomeNewDirs({ exclude: draftLines(homeNewExcludeDraft), include: draftLines(homeNewIncludeDraft) })
      applyHomeDirRules(rules)
      homeNewExcludeDraft = rules.exclude.join('\n')
      homeNewIncludeDraft = rules.include.join('\n')
      pushToast({ level: 'success', message: t('settings.homeNewDirsSaved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      homeNewDirsBusy = false
    }
  }
  async function onRestoreHomeNewFolder(directory: string) {
    if (homeNewDirsBusy) return
    homeNewDirsBusy = true
    try {
      await clearAutomaticFolderExclusion(directory)
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      homeNewDirsBusy = false
    }
  }
  async function onSaveSearchExcludeDirs() {
    const dirs = searchExcludeDirsDraft
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
    searchExcludeDirsBusy = true
    try {
      await saveSearchExcludeDirs(dirs)
      searchExcludeDirsDraft = vaultSettings.searchExcludeDirs.join('\n')
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      searchExcludeDirsBusy = false
    }
  }
  // The one-way door: saving here always writes an explicit value, even if
  // it happens to equal the git gate's current number — from that point on
  // `vaultSettings.searchLargeFileThresholdExplicit` is true and this stops
  // following `largeFileThresholdMb` for good (see the field's doc comment
  // in vault-settings.svelte.ts, and `search.index.thresholdHint` above the
  // input in the template).
  async function onSaveSearchThreshold() {
    const mb = Math.max(1, Math.floor(Number(searchThresholdDraft) || DEFAULT_LARGE_FILE_THRESHOLD_MB))
    searchThresholdBusy = true
    try {
      await saveSearchLargeFileThreshold(mb)
      searchThresholdDraft = vaultSettings.searchLargeFileThresholdMb
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      searchThresholdBusy = false
    }
  }

  // ---- Raw source glob patterns (task C-T8/C-T11, design spec §4.1/§7.1) ----

  // Shared by the saved-pattern list and the candidate ladder. `'error'`
  // (review round 2 nit) renders distinctly from `null` ("still loading")
  // so a `globMatches` failure doesn't look identical to an in-flight fetch
  // forever.
  function formatMatchCount(count: MatchCount): string {
    if (count === null) return '…'
    if (count === 'error') return t('search.index.globsCountUnavailable')
    return t('search.index.globsMatchCount', { n: count })
  }

  // The vault-relative pattern the backend seeds when `searchSourceGlobs` is
  // `null` (never configured) — mirrors `search::options::source_globs_from`
  // exactly (`<resolved syncDir>/**`; see that function's doc comment for
  // why it reads the vault's currently-resolved sync dir, not the literal
  // `"sync/**"`). Used ONLY for display (review round 1, Important 3): the
  // settings page must show what's actually in effect before the user
  // replaces it, not leave an unconfigured vault looking identical to an
  // intentionally-empty one.
  //
  // Known imprecision (review round 2 nit, not fixed): this reads
  // `vaultSettings.syncDir` VERBATIM, the raw stored value — the backend's
  // actual seed instead goes through `vault_settings::resolve_sync_dir_from`,
  // which re-validates it (`validate_rel_dir`: rejects empty/absolute/`..`-
  // escaping values) and falls back to `DEFAULT_SYNC_DIR` on failure. A
  // hand-edited, invalid `syncDir` in `.notemd/settings.json` would make
  // this display a pattern that ISN'T the real effective one. Not fixed
  // here: re-implementing `validate_rel_dir` in TS would be exactly the
  // kind of cross-language duplication this codebase avoids elsewhere
  // (`search::options`'s own doc comment: "GUI 与 CLI 是两个进程... 逐字段
  // 一致") — the class of bug (drift between two implementations of the same
  // rule) is the same one C-T7's `weights_for_vault`/CLI contract test
  // exists to prevent for weights. A proper fix needs either a dedicated
  // backend command that returns the truly-resolved value, or moving this
  // validation somewhere both sides can share — out of scope for a nit.
  // `vaultSettings.syncDir` already carries this same imprecision anywhere
  // else it's displayed on this tab (e.g. the sync-dir field above), so this
  // is not a NEW gap, just one more place inheriting an existing one.
  let effectiveDefaultGlob = $derived(`${vaultSettings.syncDir}/**`)

  // Design spec §7.1: counts come from the real vault, never the index (see
  // `searchApi.globMatches`'s doc comment) — one call per pattern, fired in
  // parallel. Closes over each `row` OBJECT rather than an index, so a row
  // added/removed/reordered while a fetch is in flight can't misattribute
  // its result to the wrong row (the `Set<number>` this replaced could).
  // Guards against a since-edited pattern overwriting a stale in-flight
  // result with `row.pattern.trim() === p`.
  function refreshGlobCounts() {
    for (const row of globRows) {
      const p = row.pattern.trim()
      if (!p) continue
      void searchApi.globMatches([p]).then((n) => {
        if (row.pattern.trim() === p) row.count = n
      }).catch(() => {
        if (row.pattern.trim() === p) row.count = 'error'
      })
    }
  }

  function onAddGlobRow() {
    globRows = [...globRows, { pattern: '', count: null }]
  }
  function onRemoveGlobRow(i: number) {
    globRows = globRows.filter((_, idx) => idx !== i)
  }
  // Review round 1, Minor 4: editing a row's text must invalidate ITS OWN
  // `count` immediately — the old index-keyed `Set` left a stale "matches 0
  // files" (or a stale non-zero count) attached to text the user had
  // already changed. Folding `count` into the row object (see `GlobRow`'s
  // declaration) makes this a one-line reset instead of a second data
  // structure to keep in sync.
  function onGlobRowInput(i: number, value: string) {
    globRows[i].pattern = value
    globRows[i].count = null
  }
  function onGlobRowBlur(i: number) {
    const row = globRows[i]
    const p = row?.pattern.trim()
    if (!p) return
    void searchApi.globMatches([p]).then((n) => {
      if (row.pattern.trim() === p) row.count = n
    }).catch(() => {
      if (row.pattern.trim() === p) row.count = 'error'
    })
  }

  // §8, two DIFFERENT error handlings, plus review round 1's Important 3:
  //  - a blank row is rejected outright, naming which row, and the save
  //    never reaches the backend — `searchidx::globs::parse` tolerates a
  //    blank/unparseable entry (drops it silently), but that tolerance is a
  //    *consumer* obligation, not license for the UI to silently drop a row
  //    the user just typed and believes was saved.
  //  - a pattern matching 0 files is ALLOWED to save; flagged per-row
  //    afterward instead. This is the only safety net for a vault directory
  //    whose case was changed (§4.1 literal case-sensitive matching) — every
  //    pattern stays syntactically valid while matching nothing.
  //  - saving an EMPTY list needs its own confirmation: for every vault
  //    that has never configured this setting, the effective pattern is
  //    `effectiveDefaultGlob` (see above), never nothing — a click here
  //    replaces that implicit default with an explicit empty list, which
  //    demotes every file that default was tagging `Source` down to
  //    `Unlabeled` (×0.3) the moment the triggered rebuild finishes. That is
  //    real enough (and different enough from every other save on this
  //    page) to earn its own `ask()` rather than the ordinary Save button.
  async function onSaveSourceGlobs() {
    globPatternBlankError = null
    const blankIndex = globRows.findIndex((r) => r.pattern.trim() === '')
    if (blankIndex !== -1) {
      globPatternBlankError = t('search.index.globsBlankError', { row: String(blankIndex + 1) })
      return
    }
    const patterns = globRows.map((r) => r.pattern.trim())
    if (patterns.length === 0) {
      const ok = await ask(
        t('search.index.globsEmptySaveConfirmBody', { default: effectiveDefaultGlob }),
        { title: t('search.index.globsEmptySaveConfirmTitle'), kind: 'warning', okLabel: t('vaultSync.save'), cancelLabel: t('common.cancel') },
      )
      if (!ok) return
    }
    globSaveBusy = true
    try {
      await saveSearchSourceGlobs(patterns)
      globRows = (vaultSettings.searchSourceGlobs ?? []).map((p) => ({ pattern: p, count: null }))
      refreshGlobCounts()
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      globSaveBusy = false
    }
  }

  // "Generate from a sample path" — narrow-to-wide candidates from the pure
  // `suggestGlobs`, each candidate's match count fetched independently from
  // the real vault. Deliberately NOT sorted by count and NOT auto-selecting
  // whichever matches fewest — see `globCandidateSelected`'s declaration.
  function onGenerateGlobCandidates() {
    const sample = globSampleDraft.trim()
    const candidates = suggestGlobs(sample)
    globCandidates = candidates.map((c) => ({ pattern: c.pattern, count: null }))
    globCandidateSelected = candidates[0]?.pattern ?? null
    for (const c of candidates) {
      void searchApi.globMatches([c.pattern]).then((n) => {
        globCandidates = globCandidates.map((x) => (x.pattern === c.pattern ? { ...x, count: n } : x))
      }).catch(() => {
        globCandidates = globCandidates.map((x) => (x.pattern === c.pattern ? { ...x, count: 'error' as const } : x))
      })
    }
  }
  function onUseSelectedCandidate() {
    if (!globCandidateSelected) return
    if (!globRows.some((r) => r.pattern === globCandidateSelected)) {
      // Reuses the candidate's already-fetched count instead of re-querying
      // — `globMatches` was already called for every candidate above.
      const candidate = globCandidates.find((c) => c.pattern === globCandidateSelected)
      globRows = [...globRows, { pattern: globCandidateSelected, count: candidate?.count ?? null }]
    }
    globCandidates = []
    globCandidateSelected = null
    globSampleDraft = ''
  }

  // ---- Per-tier ranking weights (task C-T7/C-T11, design spec §3.1/§7.3) ----

  // The tier fields this page has inputs for. `SearchWeights` also carries
  // `attention` (the attention-boost `k`), which has NO input here — it is
  // only round-tripped, see `onResetWeightsDraft` and `vault-settings`'s
  // `SearchWeights` doc comment. `Exclude` rather than `keyof` so adding a
  // sixth backend field can never silently start being validated/labelled as
  // if it were a tier.
  type WeightField = Exclude<keyof SearchWeights, 'attention'>
  const WEIGHT_FIELDS: WeightField[] = ['human', 'derived', 'source', 'unlabeled']
  function weightFieldLabel(f: WeightField): string {
    if (f === 'human') return t('search.group.human')
    if (f === 'derived') return t('search.index.tiersDerivedLabel')
    if (f === 'source') return t('search.group.source')
    return t('search.group.unlabeled')
  }
  // Mirrors `vault_settings::validate_search_weights`'s bounds exactly
  // (finite, > 0, <= 5.0) — review round 1, Minor 6: Svelte's `bind:value`
  // on a `type="number"` input writes `null` for an empty/unparseable
  // field, silently defeating the `SearchWeights` TS type. Sending that
  // `null` through used to reach the backend, which stores `search_weights`
  // as ONE WHOLESALE STRUCT (`vault_settings.rs`'s `merge` does
  // `out.search_weights = Some(w)`, not a per-field merge) — so a cleared
  // `human` field didn't just fail to update `human`, it silently replaced
  // the entire stored weights (including any other previously-customized
  // field) with one where `human` reads back as the 1.25 default, while
  // this component still showed a plain "Saved" success toast. Catching it
  // HERE, before the request is ever sent, is what makes spec §8's
  // "reject, keep the previous value" promise true for this failure mode:
  // the backend is never even asked, so whatever was stored stays stored.
  function invalidWeightField(w: SearchWeights): WeightField | null {
    for (const f of WEIGHT_FIELDS) {
      const v = w[f]
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 5) return f
    }
    return null
  }
  let weightsError = $state<string | null>(null)

  // Fills the draft only — does NOT save. Consistent with every other
  // draft-then-Save control on this tab; the user still has to click Save
  // for "restore defaults" to actually take effect.
  // `attention` is deliberately carried over from the current draft instead
  // of being reset: this button restores the defaults of the four tier
  // weights it sits under, and `attention` has no control on this page at
  // all. Resetting a value the user can only have set by hand — and whose
  // interesting value is `0`, "turn attention weighting off" — from a button
  // that never mentions it would be the same silent wipe as final review I-2,
  // just via a different path.
  function onResetWeightsDraft() {
    weightsDraft = { ...DEFAULT_SEARCH_WEIGHTS, attention: weightsDraft.attention }
    weightsError = null
  }
  async function onSaveWeights() {
    weightsError = null
    const badField = invalidWeightField(weightsDraft)
    if (badField) {
      weightsError = t('search.weights.invalidError', { label: weightFieldLabel(badField) })
      return
    }
    weightsBusy = true
    try {
      await saveSearchWeights({ ...weightsDraft })
      weightsDraft = { ...vaultSettings.searchWeights }
      pushToast({ level: 'success', message: t('vaultSync.saved') })
    } catch (e) {
      // Backend rejection keeps the previously-stored value (design spec
      // §8) — reload the draft from it so the UI doesn't keep showing the
      // rejected numbers as if they were live. The client-side check above
      // is expected to catch the common case (a cleared input); this stays
      // as a backstop for whatever it can't (e.g. a stale draft racing a
      // concurrent write from another window).
      weightsDraft = { ...vaultSettings.searchWeights }
      pushToast({ level: 'error', message: t('vaultSync.saveFailed', { error: String(e) }), detail: String(e) })
    } finally {
      weightsBusy = false
    }
  }

  // Design spec §7.4: the "Unlabeled" tier row is the designed exit from the
  // ×0.3 demotion. Surfaces the search panel (registering/showing it if it
  // isn't already), runs `origin:unlabeled`, and closes this dialog so the
  // results are actually visible — same `open = false` idiom the Done
  // button and overlay-click handler below use, not `closeSettings()` (see
  // that function's doc comment on why the hot close path writes the
  // bindable prop directly).
  async function onUnlabeledTierClick() {
    await setActiveView('left', 'vault-search')
    await setSideVisible('left', true)
    open = false
    await searchStore.run('origin:unlabeled', { deep: true })
  }

  type CliStatus = { installed: boolean; path: string | null; target_valid: boolean }
  let cliStatus = $state<CliStatus | null>(null)
  let cliBusy = $state(false)
  let cliError = $state<string | null>(null)

  let updaterBusy = $state(false)
  let updaterMessage = $state<string | null>(null)

  async function handleCheckUpdate() {
    updaterBusy = true
    updaterMessage = null
    try {
      await updaterRunCheck({ forceFresh: true })
      if (updaterState.state === 'uptodate') {
        updaterMessage = t('settings.update.upToDate')
      } else if (updaterState.state === 'available') {
        updaterMessage = t('settings.update.foundNew', { version: updaterState.latestVersion ?? '' })
      }
    } catch (e) {
      updaterMessage = e instanceof Error ? e.message : String(e)
    } finally {
      updaterBusy = false
    }
  }

  async function handleUpdateNow() {
    updaterBusy = true
    updaterMessage = null
    try {
      await updaterDownloadAndInstall()
    } catch (e) {
      updaterMessage = e instanceof Error ? e.message : String(e)
    } finally {
      updaterBusy = false
    }
  }

  async function handleRestart() {
    try {
      await updaterRestart()
    } catch (e) {
      updaterMessage = e instanceof Error ? e.message : String(e)
    }
  }

  async function onCheckOnStartupToggle(e: Event) {
    await setCheckOnStartup((e.currentTarget as HTMLInputElement).checked)
  }

  function formatLastChecked(iso: string | null): string {
    if (!iso) return t('time.never')
    const ms = Date.parse(iso)
    if (!Number.isFinite(ms)) return iso
    const d = new Date(ms)
    return d.toLocaleString()
  }

  async function refreshCliStatus() {
    try {
      cliStatus = await invoke<CliStatus>('cli_install_status')
    } catch (e) {
      console.warn('[SettingsDialog] cli_install_status:', e)
      cliStatus = { installed: false, path: null, target_valid: false }
    }
  }

  async function handleCliInstall() {
    cliBusy = true
    cliError = null
    try {
      const candidates = await invoke<string[]>('cli_install_candidates')
      const { ask } = await import('@tauri-apps/plugin-dialog')
      for (const dir of candidates) {
        const ok = await ask(`Install 'notemd' into ${dir}?`, {
          title: "Install 'notemd' Command",
          kind: 'info',
        })
        if (ok) {
          await invoke('cli_install', { dir })
          break
        }
      }
    } catch (e) {
      cliError = e instanceof Error ? e.message : String(e)
    } finally {
      cliBusy = false
      await refreshCliStatus()
    }
  }

  async function handleCliUninstall() {
    if (!cliStatus?.installed || !cliStatus.path) return
    cliBusy = true
    cliError = null
    try {
      const dir = cliStatus.path.replace(/\/(?:notemd|mdedit)$/, '')
      await invoke('cli_uninstall', { dir })
    } catch (e) {
      cliError = e instanceof Error ? e.message : String(e)
    } finally {
      cliBusy = false
      await refreshCliStatus()
    }
  }

  async function refreshCapabilities() {
    try {
      const value = await loadDesktopCapabilities()
      recoverUpdaterCapabilityError()
      if (value.cliInstall) await refreshCliStatus()
    } catch { /* The shared capability state renders the retryable error. */ }
  }

  onMount(async () => {
    void refreshCapabilities()
    try {
      const manifests = await invoke<PluginManifest[]>('get_plugin_manifests')
      // Defensive guard: no shipped manifest contributes a share settings tab
      // anymore (share is core), but filter regardless so a stray external
      // 'share' plugin can't duplicate the core Share tab.
      pluginTabs = [coreShareSettingsTab(), ...collectSettingsTabs(manifests.filter((m) => m.id !== 'share'))]
    } catch (e) {
      console.warn('[SettingsDialog] manifest load:', e)
      pluginTabs = [coreShareSettingsTab()]
    }
  })

  $effect(() => {
    void pluginScopedVersion.value
    if (!open || pluginTabs.length === 0) return
    for (const tab of pluginTabs) {
      const all = getPluginScopedAll(tab.pluginId)
      const stripped: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(all)) {
        stripped[k.slice(tab.pluginId.length + 1)] = v
      }
      pluginValues[tab.pluginId] = stripped
    }
  })

  // Everything the Search & Index tab needs on entry, in ONE place keyed on
  // "the tab is showing" — deliberately not split between here and the tab
  // strip's `onclick`. That split is what made the gear button in
  // `SearchPanel.svelte` (which routes through `openSettings('search')` →
  // `pendingSettingsTab` → `selectedTab`, never touching the tab button)
  // render a fully built index as "— / — / Last built: Never / no files are
  // currently skipped" — an affirmative false claim on the very panel built
  // to explain why a file is missing from search. Any future entry point
  // that lands on this tab gets the data load for free.
  //
  //  - `refresh()`: initial snapshot (stats + a poll of `progress()` so a
  //    page opened mid-rebuild isn't blank until the next event).
  //  - `searchThresholdDraft`: re-derived on every entry, not only when the
  //    dialog first opens — otherwise editing the git gate on the Vault tab
  //    and switching here (without closing the dialog) shows a stale
  //    effective value that contradicts the hint text under the input.
  //    Reading `vaultSettings.searchLargeFileThresholdMb` here also makes
  //    that the effect's dependency, so the draft follows a live change to
  //    the gate while the tab is already open.
  //  - the returned unsubscribe: live `search://progress` /
  //    `search://index-updated` while the tab is showing, torn down whenever
  //    `selectedTab` moves away or the dialog closes (the whole `{#if open}`
  //    block unmounts) — same $effect-return-cleanup idiom as
  //    `SearchPanel.svelte`'s own event subscription.
  $effect(() => {
    if (selectedTab !== 'search') return
    void indexStatus.refresh()
    searchThresholdDraft = vaultSettings.searchLargeFileThresholdMb
    return indexStatus.subscribe()
  })

  function formatBytes(n: number): string {
    if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
    if (n >= 1024) return `${Math.round(n / 1024)} KB`
    return `${n} B`
  }

  const PHASE_LABEL_KEYS: Record<string, keyof Messages> = {
    walking: 'search.index.phase.walking',
    indexing: 'search.index.phase.indexing',
    removing: 'search.index.phase.removing',
  }
  // `phase` is typed as a closed union in `SearchProgress`, but the payload
  // crosses an IPC boundary from Rust — falling back to the raw string for
  // an unrecognized value is safer than throwing away the whole progress
  // block over a label lookup miss.
  function phaseLabel(phase: SearchProgress['phase']): string {
    const key = PHASE_LABEL_KEYS[phase]
    return key ? t(key) : phase
  }

  function progressPercent(p: SearchProgress): number {
    if (p.total <= 0) return 0
    return Math.min(100, Math.round((p.done / p.total) * 100))
  }

  // Confirmation text must say plainly: full rebuild, search unavailable
  // meanwhile, roughly how long, and — the part a user would otherwise
  // reasonably fear — that no notes are lost (the index is a disposable
  // derivative of the markdown files, not the files themselves). Uses the
  // codebase's existing `confirm()` dialog pattern (see e.g.
  // `cmdMdblockReset` in lib/mdblock/commands.ts) rather than a hand-rolled
  // modal.
  async function onRebuildIndex() {
    await indexStatus.requestRebuild(async () => {
      const { confirm } = await import('@tauri-apps/plugin-dialog')
      const files = indexStatus.stats?.files
      const body = files != null
        ? t('search.index.rebuildConfirmBody', { files, seconds: estimateRebuildSeconds(files) })
        : t('search.index.rebuildConfirmBodyUnknown')
      return await confirm(body, { title: t('search.index.rebuildConfirmTitle'), kind: 'warning' })
    })
  }

  // Design spec §5/§6.1/§7: jump to the log window pre-filtered to the
  // `search` category. `open_search_logs_window` is the thin frontend-facing
  // wrapper around the host's existing `open_logs_window(app, filter)`
  // (see `src-tauri/src/lib.rs`) — a failure (window can't be built) must
  // not block the rest of the settings page, so it's a toast, not a thrown
  // error left for the caller.
  async function onViewSearchLogs() {
    try {
      await invoke('open_search_logs_window')
    } catch (e) {
      pushToast({ level: 'error', message: t('search.index.viewLogsFailed', { error: String(e) }), detail: String(e) })
    }
  }

  function isPluginFieldVisible(ptab: SettingsTab, field: SettingsField): boolean {
    const cond = field.visibleWhen
    if (!cond) return true
    const depLocalKey = cond.key.startsWith(`${ptab.pluginId}.`)
      ? cond.key.slice(ptab.pluginId.length + 1)
      : cond.key
    const depField = ptab.schema.find((f) => f.key === cond.key)
    const fallback = depField && 'default' in depField ? depField.default : undefined
    const current = pluginValues[ptab.pluginId]?.[depLocalKey] ?? fallback
    return String(current ?? '') === cond.equals
  }

  async function savePluginField(pluginId: string, key: string, value: unknown) {
    pluginValues[pluginId] = { ...(pluginValues[pluginId] ?? {}), [key]: value }
    settingsSaveBusy++
    try {
      await setPluginScopedValue(pluginId, key, value)
      delete pluginSaveErrors[`${pluginId}.${key}`]
    } catch (error) {
      pluginSaveErrors[`${pluginId}.${key}`] = t('vaultSync.saveFailed', { error: String(error) })
    } finally { settingsSaveBusy-- }
  }

  async function savePluginNumberField(pluginId: string, key: string, input: HTMLInputElement) {
    const value = input.valueAsNumber
    if (!Number.isFinite(value) || !input.checkValidity()) return
    await savePluginField(pluginId, key, value)
  }

  // The 22 categories cover every extension our editor supports as a document type.
  // These must match the `fileAssociations` in src-tauri/tauri.conf.json — that's
  // what tells macOS that note.md is a legitimate handler for these UTIs in the first place.
  const FILE_GROUPS: { label: string; exts: string[] }[] = [
    { label: 'Markdown',      exts: ['md', 'markdown', 'mdown', 'mkd'] },
    // NOTE: intentionally NOT registering html/htm here. Setting note.md as the
    // default handler for public.html makes macOS treat it as a web-browser
    // candidate and lets it hijack the default browser. Passive "Open With"
    // support (Info.plist) stays, but we never claim the default role.
    // 只剩 Markdown + 纯文本。此前还登记了 20 类代码/配置扩展名(py/rs/go/
    // sql/…),让 note.md 挤进每个源码文件的「打开方式」——对代码文件是打扰
    // 不是价值。要用 note.md 开这些文件,拖进窗口或「打开方式 → 其他」仍可以。
    { label: 'Plain text',    exts: ['txt', 'text'] },
  ]
  const ALL_EXTS = FILE_GROUPS.flatMap((g) => g.exts)

  type ExtResult = {
    ext: string
    uti: string | null
    ok: boolean
    error: string | null
  }

  let busy = $state(false)
  let resultText = $state<string | null>(null)
  let resultDetails = $state<ExtResult[] | null>(null)

  async function handleSetDefault() {
    const ok = await ask(
      `This will register note.md as the macOS default application for ${ALL_EXTS.length} ` +
        `file extensions across ${FILE_GROUPS.length} categories.\n\n` +
        `From then on, double-clicking any of these file types in Finder will open them in note.md instead of your current default editor.\n\n` +
        `Categories: ${FILE_GROUPS.map((g) => g.label).join(', ')}.\n\n` +
        `You can revert this for any single type later: in Finder, select a file → Get Info → "Open with" → choose another app → click "Change All…".\n\n` +
        `Continue?`,
      {
        title: 'Set note.md as default for text & code files',
        kind: 'warning',
        okLabel: 'Set as default',
        cancelLabel: 'Cancel',
      },
    )
    if (!ok) return
    busy = true
    resultText = null
    resultDetails = null
    try {
      const results = await invoke<ExtResult[]>('set_default_app_for_extensions', {
        exts: ALL_EXTS,
      })
      resultDetails = results
      const successes = results.filter((r) => r.ok).length
      const failures = results.filter((r) => !r.ok)
      if (failures.length === 0) {
        resultText = t('settings.defaultApp.resultOk', { count: successes })
      } else {
        resultText = t('settings.defaultApp.resultPartial', {
          ok: successes,
          total: results.length,
          failed: failures.map((f) => `.${f.ext}`).join(', '),
        })
      }
    } catch (e) {
      resultText = t('settings.defaultApp.resultError', { error: e instanceof Error ? e.message : String(e) })
    } finally {
      busy = false
    }
  }

  async function onToggle(e: Event) {
    settings.autoSave = (e.currentTarget as HTMLInputElement).checked
    await saveSettings()
  }

  let importReport = $state<unknown | null>(null)
  let importBusy = $state(false)
  let fontStatus = $state<{ installed: number; total: number } | null>(null)
  let fontBusy = $state(false)
  let fontError = $state<string | null>(null)
  const fontText = {
    en: { download: 'Download offline fonts', downloading: 'Downloading fonts…', installed: 'Installed' },
    zh: { download: '下载离线字体', downloading: '正在下载字体…', installed: '已安装' },
    ja: { download: 'オフラインフォントをダウンロード', downloading: 'フォントをダウンロード中…', installed: 'インストール済み' },
    de: { download: 'Offline-Schriftarten laden', downloading: 'Schriftarten werden geladen…', installed: 'Installiert' },
  } satisfies Record<Locale, { download: string; downloading: string; installed: string }>

  $effect(() => {
    if (!desktopCapabilities.value?.themeFontInstall || !open || (settings.theme.light !== 'effie' && settings.theme.dark !== 'effie')) return
    let active = true
    void invoke<{ installed: number; total: number }>('theme_font_status')
      .then((status) => { if (active) { fontStatus = status; fontError = null } })
      .catch((error) => { if (active) { fontStatus = null; fontError = String(error) } })
    return () => { active = false }
  })

  async function downloadThemeFonts() {
    if (fontBusy) return
    fontBusy = true
    fontError = null
    try {
      fontStatus = await invoke<{ installed: number; total: number }>('theme_font_download')
      const errors = await invoke<string[]>('theme_recompile_all')
      if (errors.length) throw new Error(errors.join('\n'))
      await reloadThemes()
    } catch (error) {
      fontError = String(error)
    } finally {
      fontBusy = false
    }
  }

  // ── git proxy ────────────────────────────────────────────────────────────
  // Machine-local, so it lives in shared.json rather than the vault's own
  // settings (which sync). Loaded lazily the first time the dialog opens.
  let gitProxyInput = $state('')
  let gitProxyBusy = $state(false)
  let gitProxyError = $state<string | null>(null)
  let gitProxySaved = $state(false)
  let gitProxyLoaded = false

  $effect(() => {
    if (!open || gitProxyLoaded || isIOSPlatform) return
    gitProxyLoaded = true
    void (async () => {
      const { getGitProxy } = await import('../lib/shared-config')
      gitProxyInput = await getGitProxy().catch(() => '')
    })()
  })

  async function onSaveGitProxy() {
    gitProxyBusy = true
    gitProxyError = null
    gitProxySaved = false
    try {
      const { setGitProxy } = await import('../lib/shared-config')
      // The host returns the normalized value, so the field shows exactly what
      // was stored (trimmed) rather than what was typed.
      gitProxyInput = await setGitProxy(gitProxyInput)
      gitProxySaved = true
    } catch (e) {
      // Surfaced verbatim: the host writes these to be read by a human
      // ("unsupported proxy scheme 'ftp' — use http, https, socks5 or socks5h").
      gitProxyError = typeof e === 'string' ? e : String(e)
    } finally {
      gitProxyBusy = false
    }
  }

  // Mirror the App.svelte drag-drop bus: when a .zip is dropped, App stuffs
  // the prepared ImportReport into pendingThemeImport.report; we surface it
  // here so the ThemeImportDialog modal renders.
  $effect(() => {
    if (pendingThemeImport.report) {
      importReport = pendingThemeImport.report
      pendingThemeImport.report = null
    }
  })

  async function onLightThemeChange(e: Event) {
    settings.theme.light = (e.currentTarget as HTMLSelectElement).value
    await saveSettings()
  }
  async function onDarkThemeChange(e: Event) {
    settings.theme.dark = (e.currentTarget as HTMLSelectElement).value
    await saveSettings()
  }
  async function onFollowSystemToggle(e: Event) {
    settings.theme.followSystem = !(e.currentTarget as HTMLInputElement).checked
    // Note: the *checkbox label* says "Always use light theme", so
    // checked means !followSystem.
    await saveSettings()
  }

  async function handleImportTheme() {
    try {
      const selection = await openFilePicker({
        multiple: false,
        directory: false,
        filters: [{ name: 'Typora theme zip', extensions: ['zip'] }],
      })
      if (!selection || Array.isArray(selection)) return
      importBusy = true
      importReport = await invoke('theme_import', { zipPath: selection })
    } catch (e) {
      pushToast({ level: 'error', message: t('settings.importTypora'), detail: String(e) })
      importReport = { themes: [], asset_dirs: [], errors: [{ file: '?', message: String(e) }], staging_dir: '' }
    } finally {
      importBusy = false
    }
  }

  async function handleRevealThemes() {
    try { await invoke('theme_reveal') }
    catch (e) { pushToast({ level: 'error', message: t('settings.revealThemes'), detail: String(e) }) }
  }

  async function handleReloadThemes() {
    await reloadThemes()
  }

  async function handleRestoreBuiltins() {
    try { await invoke('theme_restore_builtins') }
    catch (e) { pushToast({ level: 'error', message: t('settings.restoreBuiltins'), detail: String(e) }) }
    await reloadThemes()
  }

  $effect(() => { void loadThemes() })

  // Outline shortcut rebinding
  const isMac = typeof navigator !== 'undefined' && navigator.platform.includes('Mac')
  let recording = $state<OutlineCommandId | null>(null)
  let conflictMsg = $state('')
  let resolvedOutline = $derived(resolveShortcuts(outlineShortcuts.overrides))

  const OUTLINE_CMD_LABELS: Record<OutlineCommandId, keyof Messages> = {
    'outline.indent': 'outline.cmd.indent',
    'outline.outdent': 'outline.cmd.outdent',
    'outline.toggleCollapse': 'outline.cmd.toggleCollapse',
    'outline.moveUp': 'outline.cmd.moveUp',
    'outline.moveDown': 'outline.cmd.moveDown',
    'outline.bold': 'outline.cmd.bold',
    'outline.italic': 'outline.cmd.italic',
  }

  async function onRecordKey(e: KeyboardEvent, id: OutlineCommandId) {
    e.preventDefault(); e.stopPropagation()
    if (e.key === 'Escape') { recording = null; conflictMsg = ''; return }
    const sc = eventToShortcut(e)
    if (!sc) return
    const trial = resolveShortcuts({ ...outlineShortcuts.overrides, [id]: sc })
    const conflict = findConflict(trial, id)
    if (conflict) { conflictMsg = t('outline.shortcutConflict', { other: t(OUTLINE_CMD_LABELS[conflict]) }); return }
    conflictMsg = ''
    await setShortcutOverride(id, sc)
    recording = null
  }
</script>

{#snippet vaultCollection()}
  <section class="block">
    <h3>{t('vaultManage.collectHeading')}</h3>
          <div class="row">
            <label class="lbl" for="settings-sync-dir">{t('vaultSync.relPath')}</label>
            <input id="settings-sync-dir" type="text" bind:value={syncDirDraft}
              placeholder={DEFAULT_SYNC_DIR}
              disabled={!vaultSettings.vaultPath || syncDirBusy || vaultBusy} />
            <button onclick={onSaveSyncDir}
              disabled={!vaultSettings.vaultPath || syncDirBusy || vaultBusy}>{t('vaultSync.save')}</button>
          </div>
  </section>
{/snippet}

{#snippet vaultAdvanced()}
          <div class="row">
            <label class="lbl" for="settings-file-threshold">{t('vaultSync.largeFileThreshold')}</label>
            <input id="settings-file-threshold" type="number" min="1" step="1" bind:value={thresholdDraft}
              disabled={!vaultSettings.vaultPath || thresholdBusy || vaultBusy} />
            <button onclick={onSaveThreshold}
              disabled={!vaultSettings.vaultPath || thresholdBusy || vaultBusy}>{t('vaultSync.save')}</button>
          </div>
          {#if agentsSectionMissing}
            <div class="row" style="align-items: flex-start;">
              <span class="lbl"></span>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                <p class="desc" style="margin: 0;">{t('search.agentsHint')}</p>
                <button onclick={onAddAgentsSearchSection}
                  style="align-self: flex-start;"
                  disabled={agentsSectionBusy || vaultBusy}>{t('search.agentsAdd')}</button>
              </div>
            </div>
          {/if}
{/snippet}

{#if open}
  <div
    class="overlay"
    role="presentation"
    onclick={(event) => { if (event.target === event.currentTarget) closeDialog() }}
  >
    <div class="dialog ui-surface" role="dialog" aria-modal="true" aria-labelledby="settings-dialog-title" tabindex="-1"
      use:modalFocus={{ onClose: closeDialog, canClose }}>
      <header class="dialog-header">
        <h2 id="settings-dialog-title">{t('settings.title')}</h2>
        <span class="current-page">{selectedTabLabel}</span>
      </header>

      <div class="settings-layout">
      <nav class="tab-strip" aria-label={t('settings.title')} inert={vaultBusy || syncDirBusy || thresholdBusy || agentsSectionBusy}>
        <button aria-current={selectedTab === 'core' ? 'page' : undefined} data-initial-focus={selectedTab === 'core' ? '' : undefined} class:active={selectedTab === 'core'} onclick={() => selectedTab = 'core'}>{t('settings.tab.core')}</button>
        <button aria-current={selectedTab === 'vault' ? 'page' : undefined} data-initial-focus={selectedTab === 'vault' ? '' : undefined} class:active={selectedTab === 'vault'} onclick={() => selectedTab = 'vault'}>{t('settings.tab.vault')}</button>
        <button aria-current={selectedTab === 'block' ? 'page' : undefined} data-initial-focus={selectedTab === 'block' ? '' : undefined} class:active={selectedTab === 'block'} onclick={() => selectedTab = 'block'}>{t('settings.tab.block')}</button>
        {#if !isIOSPlatform}
          {#if desktopCapabilities.value?.cliInstall}
          <button aria-current={selectedTab === 'cli' ? 'page' : undefined} data-initial-focus={selectedTab === 'cli' ? '' : undefined} class:active={selectedTab === 'cli'} onclick={() => { selectedTab = 'cli'; void refreshCliStatus() }}>{t('settings.tab.cli')}</button>
          {/if}
          <button aria-current={selectedTab === 'updates' ? 'page' : undefined} data-initial-focus={selectedTab === 'updates' ? '' : undefined} class:active={selectedTab === 'updates'} onclick={() => { selectedTab = 'updates' }}>{t('settings.tab.updates')}</button>
        {/if}
        {#if !isIOSPlatform}
          <!-- iOS registers no search commands at all (see the `#[cfg(not(
               target_os = "ios"))]` gates in src-tauri) and
               `open_search_logs_window` doesn't exist there either, so this
               tab could only ever show a no-vault message plus a View-logs
               button that errors on click. Gated like CLI/Updates above.
               Data loading lives in the `selectedTab === 'search'` $effect,
               not here — see its comment for why. -->
          <button aria-current={selectedTab === 'search' ? 'page' : undefined} data-initial-focus={selectedTab === 'search' ? '' : undefined} class:active={selectedTab === 'search'} onclick={() => selectedTab = 'search'}>
            {t('settings.tab.search')}
          </button>
          <button aria-current={selectedTab === 'enhance' ? 'page' : undefined} data-initial-focus={selectedTab === 'enhance' ? '' : undefined} class:active={selectedTab === 'enhance'} onclick={() => selectedTab = 'enhance'}>
            {t('settings.tab.enhance')}
          </button>
        {/if}
        <button aria-current={selectedTab === 'outline-notes' ? 'page' : undefined} data-initial-focus={selectedTab === 'outline-notes' ? '' : undefined} class:active={selectedTab === 'outline-notes'} onclick={() => selectedTab = 'outline-notes'}>{t('settings.tab.outline')}</button>
        {#each pluginTabs as ptab (ptab.pluginId)}
          <button aria-current={selectedTab === ptab.pluginId ? 'page' : undefined} data-initial-focus={selectedTab === ptab.pluginId ? '' : undefined} class:active={selectedTab === ptab.pluginId} onclick={() => selectedTab = ptab.pluginId}>{pluginTabLabel(ptab.manifest, ptab.label)}</button>
        {/each}
      </nav>

      <div class="settings-content" role="region" aria-label={selectedTabLabel} tabindex="-1" bind:this={contentPane}>
      {#if desktopCapabilities.error}
        <section class="block" role="alert">
          <p class="result fail">{t('settings.capabilities.error', { error: desktopCapabilities.error })}</p>
          <button onclick={refreshCapabilities} disabled={desktopCapabilities.loading}>{t('settings.capabilities.retry')}</button>
        </section>
      {/if}
      {#if selectedTab === 'core'}
        <section class="block">
          <label class="row">
            <span class="lbl">{t('settings.language')}</span>
            <select value={i18n.locale} onchange={(e) => onLocaleChange((e.currentTarget as HTMLSelectElement).value as Locale)}>
              {#each availableLocales as loc (loc.code)}
                <option value={loc.code}>{loc.label}</option>
              {/each}
            </select>
          </label>
          {#if localeSaveError}
            <div class="field-save-error" role="alert">
              <p class="result fail">{localeSaveError}</p>
              <button onclick={() => onLocaleChange(i18n.locale)} disabled={settingsSaveBusy > 0}>{t('vaultSync.save')}</button>
            </div>
          {/if}
        </section>

        <section class="block">
          <h3>{t('settings.themes')}</h3>
          {#snippet themeFontControl()}
            <div class="row">
              {#if fontStatus && fontStatus.total > 0 && fontStatus.installed >= fontStatus.total}
                <span>{fontText[i18n.locale].installed} {fontStatus.installed}/{fontStatus.total}</span>
              {:else}
                <button onclick={downloadThemeFonts} disabled={fontBusy}>
                  {fontBusy ? fontText[i18n.locale].downloading : fontText[i18n.locale].download}
                </button>
                {#if fontStatus}<span>{fontStatus.installed}/{fontStatus.total}</span>{/if}
              {/if}
            </div>
          {/snippet}
          <label class="row">
            <span class="lbl">{t('settings.lightTheme')}</span>
            <select value={settings.theme.light} onchange={onLightThemeChange}>
              {#each themes.list as th (th.id)}
                <option value={th.id}>{th.name}</option>
              {/each}
            </select>
          </label>
          {#if desktopCapabilities.value?.themeFontInstall && settings.theme.light === 'effie' && fontStatus?.total}{@render themeFontControl()}{/if}
          <label class="row">
            <span class="lbl">{t('settings.darkTheme')}</span>
            <select value={settings.theme.dark} onchange={onDarkThemeChange}>
              {#each themes.list as th (th.id)}
                <option value={th.id}>{th.name}</option>
              {/each}
            </select>
          </label>
          {#if desktopCapabilities.value?.themeFontInstall && settings.theme.dark === 'effie' && fontStatus?.total}{@render themeFontControl()}{/if}
          {#if fontError && (settings.theme.light === 'effie' || settings.theme.dark === 'effie')}
            <p class="desc" role="alert">{fontError}</p>
          {/if}
          <label class="row" style="margin-top: 6px;">
            <input
              type="checkbox"
              checked={!settings.theme.followSystem}
              onchange={onFollowSystemToggle}
            />
            {t('settings.alwaysLight')}
          </label>
          <div class="row" style="gap: 8px; flex-wrap: wrap; margin-top: 8px;">
            <button onclick={handleImportTheme} disabled={importBusy}>
              {importBusy ? t('themeImport.importing') : t('settings.importTypora')}
            </button>
            <button onclick={handleRevealThemes}>{t('settings.revealThemes')}</button>
            <button onclick={handleReloadThemes}>{t('settings.reloadThemes')}</button>
            <button onclick={handleRestoreBuiltins}>{t('settings.restoreBuiltins')}</button>
          </div>
          {#if themes.error}
            <p class="desc" style="color: tomato;">{t('settings.themesLoadFailed', { error: themes.error })}</p>
          {/if}
        </section>

        {#if importReport}
          <ThemeImportDialog
            report={importReport as never}
            onClose={() => { importReport = null; reloadThemes() }}
          />
        {/if}

        <section class="block">
          <h3>{t('settings.editor')}</h3>
          <label class="row">
            <input
              type="checkbox"
              bind:checked={settings.hideRichFrontmatter}
              aria-describedby="rich-frontmatter-hint"
              onchange={() => saveSettings('hideRichFrontmatter')}
            />
            {t('settings.hideRichFrontmatter')}
          </label>
          <p class="desc" id="rich-frontmatter-hint">{t('settings.hideRichFrontmatterHint')}</p>
          <label class="row">
            <input
              type="checkbox"
              bind:checked={settings.showDiagramToolbar}
              aria-describedby="diagram-toolbar-hint"
              onchange={() => saveSettings('showDiagramToolbar')}
            />
            {t('settings.showDiagramToolbar')}
          </label>
          <p class="desc" id="diagram-toolbar-hint">{t('settings.showDiagramToolbarHint')}</p>
          <label class="row">
            <input type="checkbox" checked={settings.autoSave} onchange={onToggle} />
            {t('settings.autoSaveLabel')}
          </label>
          {#if !isIOSPlatform}
            <label class="row">
              <input
                type="checkbox"
                bind:checked={settings.dailyNotes.enabled}
                onchange={() => saveSettings('dailyNotes', () => invoke('set_daily_notes_enabled', { enabled: settings.dailyNotes.enabled }))}
              />
              {t('settings.dailyNotes.label')}
            </label>
          {/if}
        </section>

        {#if isLinuxPlatform}
          <section class="block">
            <h3>{t('settings.linux.title')}</h3>
            <label class="row">
              <span class="lbl">{t('settings.linux.decorations')}</span>
              <select aria-label={t('settings.linux.decorations')} value={settings.linuxWindowDecorations === null ? 'auto' : settings.linuxWindowDecorations ? 'on' : 'off'} onchange={changeLinuxDecorations} disabled={linuxPolicyBusy}>
                <option value="auto">{t('settings.linux.auto')}</option>
                <option value="on">{t('settings.linux.on')}</option>
                <option value="off">{t('settings.linux.off')}</option>
              </select>
            </label>
            <p class="desc">{t('settings.linux.decorationsHint')}</p>
            {#if desktopCapabilities.value && !desktopCapabilities.value.globalShortcuts}
              <p class="desc">{t('settings.linux.shortcutsHint')}</p>
              <textarea readonly rows="4" aria-label={t('settings.linux.bindings')}>{hyprlandBindings}</textarea>
              <button onclick={copyHyprlandBindings}>{t('settings.linux.copy')}</button>
            {/if}
            {#if linuxPolicyFailures.length > 0}
              <div role="alert">
                <p class="desc">{t('settings.linux.partialApply')}</p>
                <details>
                  <summary>{t('settings.linux.failureDetails')}</summary>
                  {#each linuxPolicyFailures as failure}
                    <p class="desc"><code>{failure.label}</code>: {failure.error}</p>
                  {/each}
                </details>
                <button onclick={() => applyLinuxDecorations(settings.linuxWindowDecorations)} disabled={linuxPolicyBusy}>{t('settings.linux.retryApply')}</button>
              </div>
            {/if}
            {#if linuxPolicyError}<p class="desc" role="alert">{linuxPolicyError}</p>{/if}
          </section>
        {/if}

        {#if isIOSPlatform}
          <section class="block">
            <h3>{t('vaultSync.title')}</h3>
            <p class="desc">{t('vaultSync.desc')}</p>
            <label class="row"><span class="lbl">{t('vaultSync.vaultPath')}</span><input type="text" readonly value={vaultSettings.vaultPath ?? t('vaultSync.notConfigured')} /></label>
            {@render vaultCollection()}
            {@render vaultAdvanced()}
          </section>
        {/if}

        {#if !isIOSPlatform}
          {#if desktopCapabilities.value?.setDefaultApp}
          <section class="block">
            <h3>{t('settings.defaultApp.heading')}</h3>
            <p class="desc">{@html t('settings.defaultApp.desc1')}</p>
            <p class="desc">{@html t('settings.defaultApp.desc2', { exts: ALL_EXTS.length, groups: FILE_GROUPS.length })}</p>
            <details class="ext-list">
              <summary>{t('settings.defaultApp.showTypes', { count: ALL_EXTS.length })}</summary>
              <ul>
                {#each FILE_GROUPS as g}
                  <li><strong>{g.label}</strong> — {g.exts.map((e) => `.${e}`).join(', ')}</li>
                {/each}
              </ul>
            </details>
            <button class="primary" onclick={handleSetDefault} disabled={busy}>
              {busy ? t('settings.defaultApp.setting') : t('settings.defaultApp.setDefault', { count: ALL_EXTS.length })}
            </button>
            {#if resultText}
              <p
                class="result"
                class:ok={resultDetails?.every((r) => r.ok)}
                class:partial={resultDetails && resultDetails.some((r) => !r.ok) && resultDetails.some((r) => r.ok)}
                class:fail={resultDetails && resultDetails.every((r) => !r.ok)}
              >
                {resultText}
              </p>
            {/if}
            <p class="undo-note">{@html t('settings.defaultApp.undoNote')}</p>
          </section>
          {/if}

          <section class="block">
            <h3>{t('settings.proxy.title')}</h3>
            <p class="desc">{t('settings.proxy.desc')}</p>
            <div class="row" style="gap: 8px;">
              <input
                id="git-proxy"
                aria-label={t('settings.proxy.title')}
                type="text"
                style="flex: 1;"
                placeholder="http://127.0.0.1:1080"
                bind:value={gitProxyInput}
                onkeydown={(e) => { if (e.key === 'Enter') void onSaveGitProxy() }}
              />
              <button onclick={() => void onSaveGitProxy()} disabled={gitProxyBusy}>
                {gitProxyBusy ? t('settings.proxy.saving') : t('settings.proxy.save')}
              </button>
            </div>
            {#if gitProxyError}
              <p class="result fail">{gitProxyError}</p>
            {:else if gitProxySaved}
              <p class="result ok">{t('settings.proxy.saved')}</p>
            {/if}
            <p class="undo-note">{t('settings.proxy.sshNote')}</p>
          </section>
        {/if}
      {:else if selectedTab === 'block'}
        <section class="block">
          <label class="row">
            <input type="checkbox" bind:checked={settings.mdblock.enabled} onchange={() => saveSettings()} />
            {t('settings.block.enable')}
          </label>
          <p class="desc">{@html t('settings.block.enableDesc')}</p>
        </section>

        <section class="block">
          <p class="desc">{@html t('settings.block.savingDesc')}</p>
          <label class="row">
            <input type="checkbox"
                   bind:checked={settings.mdblock.injectAiHint}
                   disabled={!settings.mdblock.enabled}
                   onchange={() => saveSettings()} />
            {@html t('settings.block.injectHint')}
          </label>
        </section>

        <section class="block">
          <h3>{t('settings.chunk.heading')}</h3>
          <label class="row">
            <span class="lbl">{t('settings.chunk.strategy')}</span>
            <select bind:value={settings.mdblock.chunkStrategy}
                    disabled={!settings.mdblock.enabled}
                    onchange={() => saveSettings()}>
              <option value="section">{t('settings.chunk.sectionFirst')}</option>
              <option value="size">{t('settings.chunk.sizeFirst')}</option>
            </select>
          </label>
          <p class="desc">{@html t('settings.chunk.sectionDesc')}</p>
          <label class="row" style:opacity={settings.mdblock.chunkStrategy === 'section' ? 1 : 0.5}>
            <span class="lbl">{t('settings.chunk.sectionCutLevel')}</span>
            <select bind:value={settings.mdblock.sectionCutLevel}
                    disabled={!settings.mdblock.enabled || settings.mdblock.chunkStrategy !== 'section'}
                    onchange={() => saveSettings()}>
              <option value={1}>{t('settings.chunk.h1opt')}</option>
              <option value={2}>{t('settings.chunk.h2opt')}</option>
              <option value={3}>{t('settings.chunk.h3opt')}</option>
            </select>
          </label>
          <label class="row" style:opacity={settings.mdblock.chunkStrategy === 'section' ? 1 : 0.5}>
            <span class="lbl">{t('settings.chunk.minChars')}</span>
            <input type="number" min="0" max="5000" step="50"
                   bind:value={settings.mdblock.sectionMinChars}
                   disabled={!settings.mdblock.enabled || settings.mdblock.chunkStrategy !== 'section'}
                   onchange={() => saveSettings()} />
          </label>
          <label class="row">
            <span class="lbl">{t('settings.chunk.maxChars')}</span>
            <input type="number" min="200" max="20000" step="100"
                   bind:value={settings.mdblock.chunkSizeChars}
                   disabled={!settings.mdblock.enabled}
                   onchange={() => saveSettings()} />
          </label>
          <p class="desc">{t('settings.chunk.maxCharsDesc')}</p>
          <label class="row">
            <span class="lbl">{t('settings.chunk.similarity')}</span>
            <input type="number" min="0" max="1" step="0.05"
                   bind:value={settings.mdblock.similarityThreshold}
                   disabled={!settings.mdblock.enabled}
                   onchange={() => saveSettings()} />
          </label>
        </section>

        <p class="desc">{@html t('settings.chunk.affectNote')}</p>

        <section class="block">
          <h3>{t('settings.viz.heading')}</h3>
          <p class="desc">{t('settings.viz.desc')}</p>
          <label class="row">
            <input type="checkbox"
                   bind:checked={settings.mdblock.hover.showSourceGutter}
                   disabled={!settings.mdblock.enabled}
                   onchange={() => saveSettings()} />
            {t('settings.viz.sourceMarkers')}
          </label>
          <label class="row">
            <input type="checkbox"
                   bind:checked={settings.mdblock.hover.showRichOverlay}
                   disabled={!settings.mdblock.enabled}
                   onchange={() => saveSettings()} />
            {t('settings.viz.richGutter')}
          </label>
        </section>
      {:else if selectedTab === 'cli' && desktopCapabilities.value?.cliInstall}
        <section class="block">
          <h3>{t('settings.cli.heading')}</h3>
          <p class="desc">{@html t('settings.cli.desc')}</p>
          {#if cliStatus === null}
            <p class="desc">{t('settings.cli.loading')}</p>
          {:else if cliStatus.installed}
            <p class="desc">
              {t('settings.cli.installedAtLabel')} <code>{cliStatus.path}</code>
              {#if !cliStatus.target_valid}
                <br />
                <span style="color: tomato;">{t('settings.cli.symlinkMismatch')}</span>
              {/if}
            </p>
            <div class="row" style="gap: 8px; flex-wrap: wrap;">
              <button onclick={handleCliInstall} disabled={cliBusy}>
                {cliBusy ? t('settings.cli.working') : t('settings.cli.reinstall')}
              </button>
              <button onclick={handleCliUninstall} disabled={cliBusy}>
                {cliBusy ? t('settings.cli.working') : t('settings.cli.uninstall')}
              </button>
            </div>
          {:else}
            <p class="desc">{t('settings.cli.notInstalled')}</p>
            <button class="primary" onclick={handleCliInstall} disabled={cliBusy}>
              {cliBusy ? t('settings.cli.installing') : t('settings.cli.install')}
            </button>
          {/if}
          {#if cliError}
            <p class="result fail">{t('settings.cli.error', { error: cliError })}</p>
          {/if}
          <p class="desc" style="margin-top: 12px;">{@html t('settings.cli.helpDesc')}</p>
        </section>
      {:else if selectedTab === 'updates'}
        <section class="block">
          <h3>{t('settings.update.heading')}</h3>
          <p class="desc">
            {t('settings.update.currentVersionLabel')}<strong>v{updaterState.currentVersion || '—'}</strong>
          </p>
          {#if desktopCapabilities.value}
          {#if desktopCapabilities.value.distributionChannel === 'package-manager'}
            <p class="desc">{t('settings.update.packageManager')}</p>
          {/if}
          <p class="desc">
            {t('settings.update.lastChecked', { time: formatLastChecked(updaterState.lastCheckedAt) })}
          </p>
          <label class="row" style="margin-top: 8px;">
            <input type="checkbox" checked={updaterState.checkOnStartup} onchange={onCheckOnStartupToggle} />
            {t('settings.update.autoCheck')}
          </label>
          <div class="row" style="gap: 8px; flex-wrap: wrap; margin-top: 10px;">
            <button onclick={handleCheckUpdate} disabled={updaterBusy || updaterState.state === 'checking' || updaterState.state === 'downloading'}>
              {updaterState.state === 'checking' ? t('settings.update.checking') : t('settings.update.checkNow')}
            </button>
            {#if hasUpdateForSettings() && updaterState.state !== 'downloading' && updaterState.state !== 'ready'}
              <button class="primary" onclick={handleUpdateNow} disabled={updaterBusy}>
                {t(desktopCapabilities.value.distributionChannel === 'package-manager' ? 'settings.update.viewDownloads' : 'settings.update.downloadInstall', { version: updaterState.latestVersion ?? '' })}
              </button>
            {/if}
            {#if updaterState.state === 'ready' && desktopCapabilities.value.distributionChannel === 'direct'}
              <button class="primary" onclick={handleRestart}>{t('settings.update.restartNow')}</button>
            {/if}
          </div>

          {#if updaterState.state === 'downloading'}
            <p class="desc" style="margin-top: 10px;">
              {t('settings.update.downloading')}
              {#if updaterState.contentLength}
                {Math.round((updaterState.downloaded / updaterState.contentLength) * 100)}%
              {:else}
                {(updaterState.downloaded / 1024 / 1024).toFixed(1)} MB
              {/if}
            </p>
          {/if}

          {#if updaterMessage || updaterState.error}
            <p class="result" class:ok={updaterState.state === 'uptodate'} class:fail={updaterState.state === 'error'}>
              {updaterMessage || updaterState.error}
            </p>
          {/if}

          {#if updaterState.state === 'available' && updaterState.notes}
            <details style="margin-top: 12px;">
              <summary>{t('settings.update.notes', { version: updaterState.latestVersion ?? '' })}</summary>
              <pre style="margin-top: 8px; white-space: pre-wrap; word-break: break-word; background: color-mix(in srgb, CanvasText 5%, transparent); padding: 8px; border-radius: 6px; font-size: 11px;">{updaterState.notes}</pre>
            </details>
          {/if}

          {#if desktopCapabilities.value.distributionChannel === 'direct'}
          <p class="desc" style="margin-top: 14px;">
            {t('settings.update.distNote')}
          </p>
          {/if}
          {/if}
        </section>
      {:else if selectedTab === 'vault'}
        {#if isIOSPlatform}
          <VaultSettingsTab onBusyChange={(value) => vaultBusy = value} />
        {:else}
          <DesktopVaultSettings onBusyChange={(value) => vaultBusy = value} externalBusy={syncDirBusy || thresholdBusy || agentsSectionBusy} collection={vaultCollection} advanced={vaultAdvanced} />
        {/if}
      {:else if selectedTab === 'search'}
        {#if !isIOSPlatform}
          <section class="block">
            <h3>{t('settings.mcp.title')}</h3>
            <label class="row" style="margin-top: 6px;">
              <input
                type="checkbox"
                bind:checked={settings.mcpServer.enabled}
                onchange={() => saveSettings('mcpServer', () => invoke('set_mcp_enabled', { enabled: settings.mcpServer.enabled }))}
              />
              {t('settings.mcp.enable')}
            </label>
            <p class="desc" style="margin-top: 4px;">{t('settings.mcp.hint')}</p>
            {#if isMacPlatform}
              <div class="row" style="margin-top: 4px;">
                <button onclick={copyMcpSetupText} disabled={!settings.mcpServer.enabled}>{t('settings.mcp.copySetup')}</button>
                {#if mcpSetupCopied}<span class="desc">{t('settings.mcp.copied')}</span>{/if}
              </div>
              <p class="desc">{t('settings.mcp.setupHint')}</p>
              {#if mcpSetupError}<p class="desc" role="alert" style="color: tomato;">{mcpSetupError}</p>{/if}
              <details ontoggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) loadMcpSetupText() }}>
                <summary class="desc">{t('settings.mcp.preview')}</summary>
                {#if mcpSetupText}<textarea class="mcp-setup-preview" readonly rows="12" aria-label={t('settings.mcp.preview')}>{mcpSetupText}</textarea>{/if}
              </details>
            {:else if mcpRegisterLine}
              <p class="desc">{t('settings.mcp.registerWith')} <code>{mcpRegisterLine}</code></p>
            {/if}
          </section>
        {/if}
        <section class="block">
          <h3>{t('smartSearch.windowTitle')}</h3>
          <label class="row">
            <span class="lbl">{t('smartSearch.resultLimit')}</span>
            <select value={settings.smartLookup.results.limit} onchange={(event) => {
              settings.smartLookup.results.limit = Number(event.currentTarget.value) as 20 | 50 | 100; void saveSettings()
            }}>
              <option value="20">20</option><option value="50">50</option><option value="100">100</option>
            </select>
          </label>
          <label class="row">
            <span class="lbl">{t('smartSearch.groupBy')}</span>
            <select value={settings.smartLookup.results.groupBy} onchange={(event) => {
              settings.smartLookup.results.groupBy = event.currentTarget.value as 'auto' | 'source' | 'date'; void saveSettings()
            }}>
              <option value="auto">{t('smartSearch.auto')}</option>
              <option value="source">{t('smartSearch.groupSource')}</option>
              <option value="date">{t('smartSearch.groupDate')}</option>
            </select>
          </label>
          <label class="row">
            <span class="lbl">{t('smartSearch.autoDeep')}</span>
            <input type="checkbox" checked={settings.smartLookup.results.autoDeepOnZero} onchange={(event) => {
              settings.smartLookup.results.autoDeepOnZero = event.currentTarget.checked; void saveSettings()
            }} />
          </label>
        </section>
        <section class="block">
          <h3>{t('settings.tab.search')}</h3>
          {#if !sotvaultStore.vaultRoot}
            <p class="desc">{t('search.index.noVault')}</p>
            <button onclick={() => void openVaultManagement()}>{t('vaultManage.setup')}</button>
          {:else}
            {#if indexStatus.notReady}
              <!-- Two very different situations used to render as one
                   sentence here, with the whole stats block (Rebuild button
                   included) hidden behind the `{:else}`: a scan that clears
                   itself in seconds-to-minutes, and an open that FAILED and
                   will never retry on its own. The failed case has to name
                   its reason and offer the one action that actually recovers
                   it — reopening, not rebuilding (a rebuild needs the index
                   handle the failed open never installed). Live progress for
                   the building case renders in its own section below, driven
                   by the startup build's progress callback. -->
              {#if indexStatus.openFailed}
                <p class="result fail">
                  {t('search.index.openFailed', { error: indexStatus.openState?.error ?? '' })}
                </p>
                <div class="row" style="margin-top: 10px;">
                  <span class="lbl"></span>
                  <button onclick={() => void indexStatus.requestReopen()}>{t('search.index.retryOpen')}</button>
                </div>
                {#if indexStatus.reopenError}
                  <p class="result fail">{t('search.index.reopenError', { error: indexStatus.reopenError })}</p>
                {/if}
              {:else}
                <p class="desc">{t('search.notReady')}</p>
                {#if !indexStatus.progress}
                  <!-- No progress event yet (the walk hasn't reported, or the
                       host predates the startup-build callback). Say what is
                       being waited on rather than leaving a bare sentence
                       that looks identical to a permanent failure. -->
                  <p class="desc">{t('search.index.buildingHint')}</p>
                {/if}
              {/if}
            {:else if indexStatus.error}
              <p class="result fail">{indexStatus.error}</p>
            {:else}
              <div class="row">
                <span class="lbl">{t('search.index.files')}</span>
                <span>{indexStatus.stats ? indexStatus.stats.files : (indexStatus.loading ? '…' : '—')}</span>
              </div>
              <div class="row">
                <span class="lbl">{t('search.index.blocks')}</span>
                <span>{indexStatus.stats ? indexStatus.stats.blocks : (indexStatus.loading ? '…' : '—')}</span>
              </div>
              <div class="row">
                <span class="lbl">{t('search.index.dbSize')}</span>
                <span>{indexStatus.stats ? formatBytes(indexStatus.stats.dbBytes) : (indexStatus.loading ? '…' : '—')}</span>
              </div>
              <div class="row">
                <span class="lbl">{t('search.index.builtAt')}</span>
                <span>{indexStatus.stats?.builtAt ?? (indexStatus.loading ? '…' : t('time.never'))}</span>
              </div>
              <div class="row">
                <span class="lbl">{t('search.index.tokenizer')}</span>
                <span>{indexStatus.stats ? indexStatus.stats.tokenizerId : (indexStatus.loading ? '…' : '—')}</span>
              </div>
              <div class="row" style="margin-top: 10px;">
                <span class="lbl"></span>
                <button onclick={() => void onRebuildIndex()} disabled={indexStatus.progress !== null}>
                  {t('search.rebuild')}
                </button>
              </div>
              {#if indexStatus.busyNotice}
                <p class="result">{t('search.index.busyNotice')}</p>
              {/if}
              {#if indexStatus.rebuildError}
                <p class="result fail">{t('search.index.rebuildError', { error: indexStatus.rebuildError })}</p>
              {/if}
            {/if}
            <!-- Independent of the notReady/error branches above — the log
                 window is exactly where you'd look to understand *why* the
                 index is stuck or erroring, so it must stay reachable there
                 too (design spec §7). -->
            <div class="row" style="margin-top: 10px;">
              <span class="lbl"></span>
              <button onclick={() => void onViewSearchLogs()}>{t('search.index.viewLogs')}</button>
            </div>
          {/if}
        </section>
        {#if sotvaultStore.vaultRoot}
          <section class="block">
            <h3>{t('search.index.tiersHeading')}</h3>
            {#if indexStatus.stats}
              {@const oc = indexStatus.stats.originCounts}
              {@const tc = indexStatus.stats.typeCounts}
              {@const namedDerivedTotal = Object.values(tc).reduce((a, b) => a + b, 0)}
              {@const untypedDerived = Math.max(0, oc.derived - namedDerivedTotal)}
              <div class="row">
                <span class="lbl">{t('search.group.human')}</span>
                <span>{oc.human}</span>
              </div>
              <div class="row">
                <span class="lbl">{t('search.index.tiersDerivedLabel')}</span>
                <span>{oc.derived}</span>
              </div>
              <!-- Named types are the raw `concept_type` string, deliberately
                   untranslated — same ruling as the search panel's middle-band
                   group headers (spec §5, `src/lib/search/grouping.ts`). -->
              {#each Object.entries(tc).sort((a, b) => b[1] - a[1]) as [type, n] (type)}
                <div class="row" style="padding-left: 16px;">
                  <span class="lbl">{type}</span>
                  <span>{n}</span>
                </div>
              {/each}
              {#if untypedDerived > 0}
                <div class="row" style="padding-left: 16px;">
                  <span class="lbl">{t('search.group.other')}</span>
                  <span>{untypedDerived}</span>
                </div>
              {/if}
              <div class="row">
                <span class="lbl">{t('search.group.source')}</span>
                <span>{oc.source}</span>
              </div>
              <!-- Design spec §7.4: the ONE clickable, actionable statistic
                   row — the designed exit from the ×0.3 demotion (spec §3.1).
                   `role="button"`/`tabindex`/`onkeydown` make it reachable
                   without a mouse; `class="tier-unlabeled"` is a dedicated
                   hook (component tests locate it directly rather than by
                   label text, since the row is also asserted as a plain
                   (label, value) pair like every other tier row above). -->
              <div
                class="row tier-unlabeled"
                role="button"
                tabindex="0"
                onclick={() => void onUnlabeledTierClick()}
                onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void onUnlabeledTierClick() } }}
              >
                <span class="lbl">{t('search.group.unlabeled')}</span>
                <span>{oc.unlabeled}</span>
              </div>
              <p class="desc" style="margin-top: 8px;">{t('search.index.tiersHint')}</p>
              <p class="desc">{t('search.index.tiersUnlabeledHint', { label: t('search.group.unlabeled') })}</p>
              <!-- Coverage row: ingestion "just not having run" has no visible
                   symptom anywhere else — search silently degrades to
                   unweighted results. This is the only discovery path, so it
                   must stay even though it's plain. `attentionAsOf === null`
                   means ingestion never ran on this index (row hidden,
                   nothing to report yet); once it has a value, the row shows
                   even when `attentionFiles` is 0 — that combination is the
                   most important diagnostic signal, not a case to hide. -->
              {#if indexStatus.stats.attentionAsOf}
                <div class="row">
                  <span class="lbl">{t('search.index.attentionLabel')}</span>
                  <span>{indexStatus.stats.attentionFiles} / {indexStatus.stats.files}</span>
                </div>
              {/if}
            {:else}
              <p class="desc">{indexStatus.loading ? '…' : '—'}</p>
            {/if}
          </section>
        {/if}
        {#if indexStatus.progress}
          {@const p = indexStatus.progress}
          {@const percent = progressPercent(p)}
          <section class="block">
            <h3>{t('search.index.progressHeading')}</h3>
            <p class="desc">{t('search.index.progressLine', { phase: phaseLabel(p.phase), done: p.done, total: p.total, percent })}</p>
            <div class="progress">
              <div class="bar" style:width={`${percent}%`}></div>
            </div>
            {#if p.current}
              <div class="row" style="margin-top: 8px;">
                <span class="lbl">{t('search.index.currentFile')}</span>
                <span title={p.current}>{elideMiddle(p.current)}</span>
              </div>
            {/if}
            <p class="desc" style="margin-top: 6px;">{t('search.index.elapsed', { time: formatElapsedMs(p.elapsedMs) })}</p>
          </section>
        {/if}
        {#if sotvaultStore.vaultRoot}
          <section class="block">
            <h3>{t('search.index.settingsHeading')}</h3>
            <div class="row" style="align-items: flex-start;">
              <label class="lbl" for="settings-search-excludes">{t('settings.searchExcludeDirs')}</label>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                <textarea id="settings-search-excludes" aria-describedby="settings-search-excludes-hint" rows="3" bind:value={searchExcludeDirsDraft}
                  disabled={!vaultSettings.vaultPath || searchExcludeDirsBusy}
                  style="width: 100%; font: inherit; padding: 6px; border-radius: 4px; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: Canvas; color: CanvasText; resize: vertical;"
                ></textarea>
                <p id="settings-search-excludes-hint" class="desc" style="margin: 0;">{t('settings.searchExcludeDirsHint')}</p>
                <button onclick={onSaveSearchExcludeDirs}
                  style="align-self: flex-start;"
                  disabled={!vaultSettings.vaultPath || searchExcludeDirsBusy}>{t('vaultSync.save')}</button>
              </div>
            </div>
            <div class="row" style="align-items: flex-start;">
              <label class="lbl" for="settings-search-threshold">{t('search.index.thresholdLabel')}</label>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                <div class="row" style="gap: 8px;">
                  <input id="settings-search-threshold" aria-describedby="settings-search-threshold-hint" type="number" min="1" step="1" bind:value={searchThresholdDraft}
                    disabled={!vaultSettings.vaultPath || searchThresholdBusy} />
                  <button onclick={onSaveSearchThreshold}
                    disabled={!vaultSettings.vaultPath || searchThresholdBusy}>{t('vaultSync.save')}</button>
                </div>
                <p id="settings-search-threshold-hint" class="desc" style="margin: 0;">{t('search.index.thresholdHint')}</p>
              </div>
            </div>
          </section>
          <section class="block">
            <h3>{t('settings.homeNewHeading')}</h3>
            <div class="row" style="align-items: flex-start;">
              <label class="lbl" for="settings-home-new-excludes">{t('settings.homeNewExcludeDirs')}</label>
              <textarea id="settings-home-new-excludes" aria-describedby="settings-home-new-hint" rows="3" bind:value={homeNewExcludeDraft}
                disabled={!vaultSettings.vaultPath || homeNewDirsBusy}
                style="width: 100%; font: inherit; padding: 6px; border-radius: 4px; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: Canvas; color: CanvasText; resize: vertical;"
              ></textarea>
            </div>
            <div class="row" style="align-items: flex-start;">
              <label class="lbl" for="settings-home-new-includes">{t('settings.homeNewIncludeDirs')}</label>
              <div style="flex: 1; display: flex; flex-direction: column; gap: 4px;">
                <textarea id="settings-home-new-includes" aria-describedby="settings-home-new-hint" rows="2" bind:value={homeNewIncludeDraft}
                  disabled={!vaultSettings.vaultPath || homeNewDirsBusy}
                  style="width: 100%; font: inherit; padding: 6px; border-radius: 4px; border: 1px solid color-mix(in srgb, CanvasText 25%, transparent); background: Canvas; color: CanvasText; resize: vertical;"
                ></textarea>
                <p id="settings-home-new-hint" class="desc" style="margin: 0;">{t('settings.homeNewDirsHint')}</p>
                <button onclick={onSaveHomeNewDirs}
                  style="align-self: flex-start;"
                  disabled={!vaultSettings.vaultPath || homeNewDirsBusy}>{t('vaultSync.save')}</button>
              </div>
            </div>
            {#if homeContentStore.automaticExcludedDirs.length}
              <div class="row">
                <span id="settings-home-new-auto-heading">{t('settings.homeNewAutomaticDirs')}</span>
              </div>
              <ul class="home-new-auto-dirs" aria-labelledby="settings-home-new-auto-heading">
                {#each homeContentStore.automaticExcludedDirs as directory (directory)}
                  <li class="row">
                    <code>{directory}</code>
                    <button type="button" onclick={() => void onRestoreHomeNewFolder(directory)}
                      aria-label={t('settings.homeNewRestoreDir', { directory })}
                      disabled={!vaultSettings.vaultPath || homeNewDirsBusy}>{t('settings.homeNewRestore')}</button>
                  </li>
                {/each}
              </ul>
            {/if}
          </section>
          <section class="block">
            <h3>{t('search.index.globsHeading')}</h3>
            <p class="desc">{t('search.index.globsHint')}</p>
            {#if globRows.length === 0}
              {#if vaultSettings.searchSourceGlobs === null}
                <!-- Review round 1, Important 3: an unconfigured vault is
                     NOT the same state as an explicitly-saved empty list —
                     it already has an effective pattern (the implicit
                     `<syncDir>/**` seed). Showing that here is what lets the
                     user see what they're about to replace before Save
                     silently un-seeds it. -->
                <p class="desc">{t('search.index.globsImplicitDefault', { pattern: effectiveDefaultGlob })}</p>
              {:else}
                <p class="result fail">{t('search.index.globsExplicitlyEmpty')}</p>
              {/if}
            {/if}
            {#each globRows as row, i (i)}
              <div class="row glob-row" style="gap: 8px; margin-bottom: 4px;">
                <input type="text" style="flex: 1;" value={row.pattern}
                  aria-label={`${t('search.index.globsHeading')} ${i + 1}`}
                  oninput={(e) => onGlobRowInput(i, e.currentTarget.value)}
                  onblur={() => onGlobRowBlur(i)}
                  placeholder={t('search.index.globsPatternPlaceholder')}
                  disabled={globSaveBusy} />
                <!-- Review round 1, Important 2: the SAVED list — what
                     actually ships into the index — must show the same
                     real-vault count the candidate ladder above already
                     shows, not just a silent zero-match warning. -->
                <span class="glob-count">{formatMatchCount(row.count)}</span>
                <button onclick={() => onRemoveGlobRow(i)} disabled={globSaveBusy}>{t('search.index.globsRemoveRow')}</button>
              </div>
              {#if row.count === 0}
                <p class="result fail" style="margin: 0 0 6px 0;">{t('search.index.globsZeroMatchWarning')}</p>
              {/if}
            {/each}
            <div class="row" style="gap: 8px; margin-top: 6px;">
              <button onclick={onAddGlobRow} disabled={globSaveBusy}>{t('search.index.globsAddRow')}</button>
              <button class="primary" onclick={() => void onSaveSourceGlobs()} disabled={globSaveBusy || !vaultSettings.vaultPath}>{t('vaultSync.save')}</button>
            </div>
            {#if globPatternBlankError}
              <p class="result fail">{globPatternBlankError}</p>
            {/if}
            <p class="desc" style="margin-top: 10px;">{t('search.index.globsRebuildNote')}</p>

            <h3 style="margin-top: 16px;">{t('search.index.globsSampleHeading')}</h3>
            <div class="row" style="gap: 8px;">
              <input type="text" style="flex: 1;" bind:value={globSampleDraft}
                aria-label={t('search.index.globsSampleHeading')}
                placeholder={t('search.index.globsSamplePlaceholder')} />
              <button onclick={onGenerateGlobCandidates} disabled={!globSampleDraft.trim()}>{t('search.index.globsSampleGenerate')}</button>
            </div>
            {#if globCandidates.length > 0}
              <div class="glob-candidates" style="margin-top: 8px; display: flex; flex-direction: column; gap: 6px;">
                {#each globCandidates as c (c.pattern)}
                  <label class="row" style="gap: 8px;">
                    <input type="radio" name="glob-candidate" value={c.pattern}
                      checked={globCandidateSelected === c.pattern}
                      onchange={() => (globCandidateSelected = c.pattern)} />
                    <code style="flex: 1;">{c.pattern}</code>
                    <span>{formatMatchCount(c.count)}</span>
                  </label>
                {/each}
                <button class="primary" style="align-self: flex-start;" onclick={onUseSelectedCandidate}>{t('search.index.globsCandidateUse')}</button>
              </div>
            {/if}
          </section>
          <section class="block">
            <h3>{t('search.weights.heading')}</h3>
            <p class="desc">{t('search.weights.hint')}</p>
            <div class="row">
              <label class="lbl" for="search-weight-human">{t('search.group.human')}</label>
              <input id="search-weight-human" type="number" min="0.01" max="5" step="0.05" bind:value={weightsDraft.human} oninput={() => (weightsError = null)} disabled={weightsBusy} />
            </div>
            <div class="row">
              <label class="lbl" for="search-weight-derived">{t('search.index.tiersDerivedLabel')}</label>
              <input id="search-weight-derived" type="number" min="0.01" max="5" step="0.05" bind:value={weightsDraft.derived} oninput={() => (weightsError = null)} disabled={weightsBusy} />
            </div>
            <div class="row">
              <label class="lbl" for="search-weight-source">{t('search.group.source')}</label>
              <input id="search-weight-source" type="number" min="0.01" max="5" step="0.05" bind:value={weightsDraft.source} oninput={() => (weightsError = null)} disabled={weightsBusy} />
            </div>
            <div class="row">
              <label class="lbl" for="search-weight-unlabeled">{t('search.group.unlabeled')}</label>
              <input id="search-weight-unlabeled" type="number" min="0.01" max="5" step="0.05" bind:value={weightsDraft.unlabeled} oninput={() => (weightsError = null)} disabled={weightsBusy} />
            </div>
            <div class="row" style="gap: 8px; margin-top: 8px;">
              <button onclick={onResetWeightsDraft} disabled={weightsBusy}>{t('search.weights.resetDefault')}</button>
              <button class="primary" onclick={() => void onSaveWeights()} disabled={weightsBusy || !vaultSettings.vaultPath}>{t('vaultSync.save')}</button>
            </div>
            {#if weightsError}
              <p class="result fail">{weightsError}</p>
            {/if}
            <p class="desc" style="margin-top: 8px;">{t('search.weights.rebuildContrastNote')}</p>
          </section>
          <section class="block">
            <h3>{t('search.index.skippedHeading')}</h3>
            {#if !indexStatus.stats || indexStatus.stats.skippedLarge.length === 0}
              <p class="desc">{t('search.index.skippedEmpty')}</p>
            {:else}
              {#each indexStatus.stats.skippedLarge as f (f.path)}
                <div class="row">
                  <span class="lbl" title={f.path}>{elideMiddle(f.path)}</span>
                  <span>{formatBytes(f.sizeBytes)}</span>
                </div>
              {/each}
              <p class="desc" style="margin-top: 4px;">{t('search.index.skippedNote')}</p>
            {/if}
          </section>
        {/if}
      {:else if selectedTab === 'enhance' && !isIOSPlatform}
        {@const enhance = settings.smartLookup.enhance}
        {#snippet keyRow(kind: KeyKind)}
          <div class="row" data-key-row={kind}>
            <span class="lbl">{t('settings.enhance.key')}</span>
            <span class="key-status">{enhanceKeys[kind] ? t('settings.enhance.keySaved') : t('settings.enhance.keyMissing')}</span>
            <input type="password" autocomplete="off" spellcheck="false" aria-label={t('settings.enhance.key')}
              bind:value={enhanceKeyDrafts[kind]} disabled={enhanceKeyBusy[kind]} />
            <button onclick={() => saveEnhanceKey(kind)} disabled={enhanceKeyBusy[kind] || !enhanceKeyDrafts[kind]}>
              {enhanceKeys[kind] ? t('settings.enhance.keyReplace') : t('settings.enhance.keySave')}
            </button>
            {#if enhanceKeys[kind]}
              <button onclick={() => clearEnhanceKey(kind)} disabled={enhanceKeyBusy[kind]}>{t('settings.enhance.keyClear')}</button>
            {/if}
            {#if enhanceKeyErrors[kind]}<span class="result fail" role="alert">{enhanceKeyErrors[kind]}</span>{/if}
          </div>
        {/snippet}
        {#snippet testRow(kind: KeyKind, insecure: boolean)}
          {#if insecure}<p class="result fail" role="alert">{t('settings.enhance.insecure')}</p>{/if}
          <div class="row">
            <span class="lbl"></span>
            <button onclick={() => testEnhanceConnection(kind)} disabled={insecure || enhanceTestBusy[kind]}>{t('settings.enhance.test')}</button>
            {#if enhanceTests[kind]}
              {@const result = enhanceTests[kind]!}
              <span class="result {result.status === 'ok' ? 'ok' : 'fail'}" role="status">{connectionMessage(result)}</span>
            {:else if enhanceTestErrors[kind]}
              <span class="result fail" role="status">{enhanceTestErrors[kind]}</span>
            {/if}
          </div>
        {/snippet}
        <section class="block">
          <label class="row">
            <input type="checkbox" checked={enhance.enabled} onchange={(event) => {
              enhance.enabled = event.currentTarget.checked; void saveSettings()
            }} />
            <span class="lbl">{t('settings.enhance.enabled')}</span>
          </label>
          <p class="desc">{t('settings.enhance.enabledHint')}</p>
        </section>
        <section class="block">
          <h3>{t('settings.enhance.jevTitle')}</h3>
          <label class="row">
            <span class="lbl">{t('settings.enhance.service')}</span>
            <select value={enhance.jev.preset} onchange={(event) => chooseJevPreset(event.currentTarget.value as JevPreset)}>
              <option value="official">{t('settings.enhance.presetOfficial')}</option>
              <option value="openrouter">{t('settings.enhance.presetOpenRouter')}</option>
              <option value="custom">{t('settings.enhance.presetCustom')}</option>
            </select>
          </label>
          <label class="row">
            <span class="lbl">{t('settings.enhance.url')}</span>
            <input type="url" spellcheck="false" maxlength={URL_MAX_LENGTH} value={enhance.jev.url}
              oninput={(event) => editJevUrl(event.currentTarget.value)} onchange={() => void saveSettings()} />
          </label>
          <label class="row">
            <span class="lbl">{t('settings.enhance.model')}</span>
            <input type="text" spellcheck="false" maxlength={MODEL_MAX_LENGTH} value={enhance.jev.model}
              oninput={(event) => { enhance.jev.model = event.currentTarget.value }} onchange={() => void saveSettings()} />
          </label>
          <label class="row">
            <span class="lbl">{t('settings.enhance.auth')}</span>
            <select value={enhance.jev.authMode} onchange={(event) => {
              enhance.jev.authMode = event.currentTarget.value as JevAuthMode; void saveSettings()
            }}>
              <option value="bearer">{t('settings.enhance.authBearer')}</option>
              <option value="none">{t('settings.enhance.authNone')}</option>
            </select>
          </label>
          {@render keyRow('jev')}
          {@render testRow('jev', jevInsecure)}
          <label class="row" data-consent>
            <!-- Withdrawing consent is always allowed; giving it needs a URL that does not send the key in clear text. -->
            <input type="checkbox" checked={jevConsented} disabled={jevHost === null || (jevInsecure && !jevConsented)}
              onchange={(event) => setJevConsent(event.currentTarget.checked)} />
            <span class="lbl">{t('settings.enhance.consent', { host: jevHost ?? '—' })}</span>
          </label>
          <p class="desc">{t('settings.enhance.consentHint')}</p>
          <p class="desc">{t('settings.enhance.budget')}</p>
          <details class="enhance-example">
            <summary class="desc">{t('settings.enhance.example')}</summary>
            <pre>{jevRequestExample}</pre>
          </details>
        </section>
        <section class="block">
          <h3>{t('settings.enhance.repairTitle')}</h3>
          <p class="desc">{t('settings.enhance.repairHint')}</p>
          <label class="row">
            <span class="lbl">{t('settings.enhance.url')}</span>
            <input type="url" spellcheck="false" maxlength={URL_MAX_LENGTH} value={enhance.chat.url}
              oninput={(event) => { enhance.chat.url = event.currentTarget.value }} onchange={() => void saveSettings()} />
          </label>
          <label class="row">
            <span class="lbl">{t('settings.enhance.model')}</span>
            <input type="text" spellcheck="false" maxlength={MODEL_MAX_LENGTH} value={enhance.chat.model}
              oninput={(event) => { enhance.chat.model = event.currentTarget.value }} onchange={() => void saveSettings()} />
          </label>
          {@render keyRow('chat')}
          {@render testRow('chat', chatInsecure)}
          <label class="row" data-chat-consent>
            <!-- As for Jev: withdrawing is always allowed; giving it needs a URL that does not send the key in clear text. -->
            <input type="checkbox" checked={chatConsented} disabled={chatHost === null || (chatInsecure && !chatConsented)}
              onchange={(event) => setChatConsent(event.currentTarget.checked)} />
            <span class="lbl">{t('settings.enhance.consent', { host: chatHost ?? '—' })}</span>
          </label>
          <p class="desc">{t('settings.enhance.chatConsentHint')}</p>
        </section>
      {:else if selectedTab === 'outline-notes'}
        <section class="block">
          <h3>{t('outline.shortcutsTitle')}</h3>
          {#each Object.keys(DEFAULT_SHORTCUTS) as id (id)}
            <div class="shortcut-row">
              <span class="shortcut-label">{t(OUTLINE_CMD_LABELS[id as OutlineCommandId])}</span>
              <button
                class="shortcut-input" class:recording={recording === id}
                aria-label={`${t(OUTLINE_CMD_LABELS[id as OutlineCommandId])}: ${recording === id ? t('outline.pressKeys') : displayShortcut(resolvedOutline[id as OutlineCommandId], isMac)}`}
                onclick={() => (recording = id as OutlineCommandId)}
                onkeydown={(e) => recording === id && onRecordKey(e, id as OutlineCommandId)}
                onblur={() => { if (recording === id) recording = null }}
              >
                {recording === id ? t('outline.pressKeys') : displayShortcut(resolvedOutline[id as OutlineCommandId], isMac)}
              </button>
              {#if outlineShortcuts.overrides[id as OutlineCommandId]}
                <button class="shortcut-reset" aria-label={`${t('search.weights.resetDefault')}: ${t(OUTLINE_CMD_LABELS[id as OutlineCommandId])}`} onclick={() => void setShortcutOverride(id as OutlineCommandId, null)}>↺</button>
              {/if}
            </div>
          {/each}
          {#if conflictMsg}<p class="shortcut-conflict">{conflictMsg}</p>{/if}
        </section>
        <section class="block">
          <h3>{t('outline.dirsTitle')}</h3>
          <div class="field-row">
            <label for="wikipage-dir">{t('outline.wikipageDir')}</label>
            <input id="wikipage-dir" type="text" value={outlineDirs.wikipage}
              onchange={(e) => void onSetOutlineDir('wikipage', (e.currentTarget as HTMLInputElement).value)} />
          </div>
          <div class="field-row">
            <label for="dailynote-dir">{t('outline.dailynoteDir')}</label>
            <input id="dailynote-dir" type="text" value={outlineDirs.dailynote}
              onchange={(e) => void onSetOutlineDir('dailynote', (e.currentTarget as HTMLInputElement).value)} />
          </div>
          <div class="field-row">
            <label for="inbox-dir">{t('quickNote.inboxDir')}</label>
            <input id="inbox-dir" type="text" value={inboxDir.value}
              onchange={(e) => void onSetInboxDir((e.currentTarget as HTMLInputElement).value)} />
          </div>
        </section>
      {:else}
        {#each pluginTabs as ptab (ptab.pluginId)}
          {#if selectedTab === ptab.pluginId}
            <div class="plugin-settings">
              {#each ptab.schema as field (field.key)}
                {#if isPluginFieldVisible(ptab, field)}
                  {@const localKey = field.key.slice(ptab.pluginId.length + 1)}
                  {@const hint = pluginFieldHint(ptab.manifest, field.key, field.hint)}
                  <label class="plugin-field">
                    <span class="lbl">{pluginFieldLabel(ptab.manifest, field.key, field.label)}</span>
                    {#if field.type === 'string'}
                      <input type="text"
                        value={(pluginValues[ptab.pluginId]?.[localKey] as string) ?? field.default ?? ''}
                        placeholder={field.placeholder ?? ''}
                        onchange={(e) => savePluginField(ptab.pluginId, localKey, (e.currentTarget as HTMLInputElement).value)} />
                    {:else if field.type === 'secret'}
                      <input type="password"
                        value={(pluginValues[ptab.pluginId]?.[localKey] as string) ?? ''}
                        onchange={(e) => savePluginField(ptab.pluginId, localKey, (e.currentTarget as HTMLInputElement).value)} />
                    {:else if field.type === 'select'}
                      <select
                        value={(pluginValues[ptab.pluginId]?.[localKey] as string) ?? field.default ?? ''}
                        onchange={(e) => savePluginField(ptab.pluginId, localKey, (e.currentTarget as HTMLSelectElement).value)}>
                        {#each field.options as opt}
                          <option value={opt}>{pluginOptionLabel(ptab.manifest, field.key, opt)}</option>
                        {/each}
                      </select>
                    {:else if field.type === 'boolean'}
                      <input type="checkbox"
                        checked={(pluginValues[ptab.pluginId]?.[localKey] as boolean) ?? field.default ?? false}
                        onchange={(e) => savePluginField(ptab.pluginId, localKey, (e.currentTarget as HTMLInputElement).checked)} />
                    {:else if field.type === 'number'}
                      <input type="number"
                        value={(pluginValues[ptab.pluginId]?.[localKey] as number) ?? field.default ?? ''}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        onchange={(e) => savePluginNumberField(ptab.pluginId, localKey, e.currentTarget as HTMLInputElement)} />
                    {/if}
                  </label>
                  {#if hint}
                    <p class="desc plugin-field-hint">{hint}</p>
                  {/if}
                  {#if pluginSaveErrors[field.key]}
                    <div class="field-save-error" role="alert">
                      <p class="result fail">{pluginSaveErrors[field.key]}</p>
                      <button onclick={() => savePluginField(ptab.pluginId, localKey, pluginValues[ptab.pluginId]?.[localKey])}>{t('vaultSync.save')}</button>
                    </div>
                  {/if}
                {/if}
              {/each}
            </div>
          {/if}
        {/each}
      {/if}
      </div>
      </div>

      <div class="actions">
        {#each Object.entries(settingsSaveErrors) as [task, message] (task)}
          <div class="save-feedback" role="alert">
            <span>{message}</span>
            <button onclick={() => settingRetries.get(task)?.()} disabled={settingsSaveBusy > 0}>{t('vaultSync.save')}</button>
          </div>
        {/each}
        <button onclick={closeDialog} disabled={!canClose()}>{t('settings.done')}</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed; inset: 0;
    background: rgba(0,0,0,0.3);
    display: flex; align-items: center; justify-content: center;
    z-index: 100;
  }
  .dialog {
    width: min(920px, calc(100vw - 48px));
    height: min(780px, calc(100dvh - 48px));
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--ui-surface, Canvas);
    color: CanvasText;
    border: 1px solid var(--ui-separator);
    border-radius: 12px;
    box-shadow: 0 12px 40px rgba(0,0,0,0.25);
  }
  .dialog-header { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px 16px; padding: 18px 22px; border-bottom: 1px solid var(--ui-separator); flex-shrink: 0; }
  h2 { margin: 0; font-size: 17px; font-weight: 600; }
  .current-page { color: var(--ui-secondary); font-size: 13px; overflow-wrap: anywhere; }
  .settings-layout { display: grid; grid-template-columns: 182px minmax(0, 1fr); flex: 1; min-height: 0; }
  .settings-content { min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 22px 26px; scrollbar-gutter: stable; }
  h3 {
    margin: 0 0 12px 0;
    font-size: 13px;
    font-weight: 600;
  }
  .block {
    padding: 20px 0;
    border-top: 1px solid var(--ui-separator);
  }
  .block:first-of-type { border-top: 0; padding-top: 0; }
  .row { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; font-size: 13px; min-width: 0; margin-top: 8px; }
  .row:first-child { margin-top: 0; }
  /* Keep the control with its label. Wrapping the anonymous label text as a
     separate flex item otherwise pushes the checkbox onto its own line. */
  .row:has(> input[type="checkbox"]), .row:has(> input[type="radio"]),
  .plugin-field:has(> input[type="checkbox"]) { flex-wrap: nowrap; align-items: flex-start; }
  .row:has(> input[type="checkbox"]) .lbl,
  .plugin-field:has(> input[type="checkbox"]) .lbl { flex: 1; width: auto; }
  .row > input[type="checkbox"], .row > input[type="radio"],
  .plugin-field > input[type="checkbox"] { flex: 0 0 auto; margin-top: 3px; }
  .row > div, .row > span, .row code { min-width: 0; overflow-wrap: anywhere; }
  .row .lbl {
    width: 160px;
    flex-shrink: 0;
    overflow-wrap: anywhere;
  }
  .row select, .row input:not([type="checkbox"]):not([type="radio"]), .row textarea {
    min-width: 0;
    min-height: 32px;
    padding: 6px 9px;
    border-radius: 6px;
    border: 1px solid var(--ui-control-border);
    background: var(--ui-surface, Canvas);
    color: CanvasText;
    font-size: 13px;
    flex: 1;
    max-width: 100%;
  }
  .enhance-example pre {
    margin: 4px 0 0 0;
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--ui-bg);
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'JetBrains Mono', 'DejaVu Sans Mono', monospace;
    font-size: 12px;
    line-height: 1.45;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .home-new-auto-dirs { margin: 8px 0 0; padding: 0; list-style: none; }
  .row .result { margin: 0; }
  .key-status { color: var(--ui-secondary); }
  .mcp-setup-preview { display: block; width: 100%; box-sizing: border-box; resize: vertical; }
  .row input[type="number"] { flex: 0 1 120px; width: 120px; }
  .row input[readonly] { color: var(--ui-secondary); background: var(--ui-bg); }
  .desc {
    font-size: 12px;
    line-height: 1.5;
    margin: 0 0 8px 0;
    color: var(--ui-secondary);
    overflow-wrap: anywhere;
  }
  .ext-list {
    margin: 8px 0;
    font-size: 12px;
  }
  .ext-list summary {
    cursor: pointer;
    color: var(--ui-secondary);
    user-select: none;
  }
  .ext-list ul {
    margin: 8px 0 0 0;
    padding-left: 18px;
    line-height: 1.7;
    color: var(--ui-secondary);
  }
  .ext-list li { font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'JetBrains Mono', 'CaskaydiaMono Nerd Font', 'DejaVu Sans Mono', monospace; font-size: 12px; overflow-wrap: anywhere; }
  .ext-list li strong { font-family: -apple-system, system-ui, sans-serif; font-size: 12px; }
  .actions { display: flex; justify-content: flex-end; align-items: center; gap: 16px; padding: 12px 22px; border-top: 1px solid var(--ui-separator); flex-shrink: 0; max-height: 35%; overflow: auto; }
  .save-feedback { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-right: auto; color: var(--ui-danger); font-size: 12px; min-width: 0; overflow-wrap: anywhere; }
  .field-save-error { display: flex; align-items: center; gap: 8px; }
  .field-save-error .result { margin: 0; flex: 1; }
  button {
    min-height: 32px;
    padding: 6px 12px;
    border-radius: 6px;
    border: 1px solid var(--ui-control-border);
    background: var(--ui-surface, Canvas);
    color: CanvasText;
    cursor: pointer;
    font-size: 13px;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  button:not(:disabled):hover { background: var(--ui-hover); }
  button:disabled { opacity: 0.5; cursor: progress; }
  .primary {
    background: var(--ui-accent);
    color: var(--ui-accent-foreground, white);
    border-color: var(--ui-accent);
    font-weight: 500;
  }
  button.primary:not(:disabled):hover { background: color-mix(in srgb, var(--ui-accent) 88%, black); }
  .result {
    margin: 10px 0 0 0;
    padding: 8px 10px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.45;
    background: var(--ui-bg);
    overflow-wrap: anywhere;
  }
  .result.ok {
    background: color-mix(in srgb, var(--ui-success) 8%, var(--ui-surface));
    color: var(--ui-success);
  }
  .result.partial {
    background: color-mix(in srgb, var(--ui-warning) 8%, var(--ui-surface));
    color: var(--ui-warning);
  }
  .result.fail {
    background: color-mix(in srgb, var(--ui-danger) 8%, var(--ui-surface));
    color: var(--ui-danger);
  }
  /* Design spec §7.4: the only clickable statistic row — the exit from the
     unlabeled tier's ×0.3 demotion. */
  .tier-unlabeled {
    cursor: pointer;
    border-radius: 4px;
    margin: 0 -6px;
    padding: 2px 6px;
  }
  .tier-unlabeled:hover, .tier-unlabeled:focus-visible {
    background: var(--ui-hover);
  }
  .glob-row input[type="text"] {
    padding: 6px;
    border-radius: 4px;
    border: 1px solid color-mix(in srgb, CanvasText 25%, transparent);
    background: Canvas;
    color: CanvasText;
    font-size: 13px;
  }
  .undo-note {
    margin: 10px 0 0 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--ui-secondary);
    overflow-wrap: anywhere;
  }
  .progress {
    height: 8px;
    margin-top: 8px;
    background: color-mix(in srgb, CanvasText 12%, transparent);
    border-radius: 999px;
    overflow: hidden;
  }
  .progress .bar {
    height: 100%;
    background: var(--ui-accent);
    transition: width 0.2s ease-out;
  }
  .tab-strip {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 12px;
    border-right: 1px solid var(--ui-separator);
    background: var(--ui-bg);
  }
  .tab-strip button {
    background: transparent;
    border: 0;
    padding: 9px 12px;
    text-align: start;
    flex-shrink: 0;
    cursor: pointer;
    font-size: 13px;
    color: CanvasText;
    border-radius: 7px;
  }
  .tab-strip button.active {
    background: var(--ui-selection);
    font-weight: 600;
  }
  .plugin-settings { display: flex; flex-direction: column; gap: 12px; padding: 4px 0; }
  .plugin-field { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; font-size: 13px; min-width: 0; }
  .plugin-field .lbl { width: 160px; flex-shrink: 0; }
  .plugin-field-hint { margin: -6px 0 0 172px; }
  .plugin-field input[type="text"],
  .plugin-field input[type="password"],
  .plugin-field input[type="number"],
  .plugin-field select {
    flex: 1;
    min-width: 0;
    min-height: 32px;
    padding: 6px;
    border-radius: 4px;
    border: 1px solid var(--ui-control-border);
    background: var(--ui-surface, Canvas);
    color: CanvasText;
    font-size: 13px;
  }
  .shortcut-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 6px;
    font-size: 13px;
  }
  .shortcut-label {
    flex: 1 1 160px;
  }
  .shortcut-input {
    font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'JetBrains Mono', 'CaskaydiaMono Nerd Font', 'DejaVu Sans Mono', monospace;
    font-size: 12px;
    padding: 4px 8px;
    min-width: 120px;
    text-align: center;
  }
  .shortcut-input.recording {
    outline: 1px solid AccentColor;
    color: AccentColor;
  }
  .shortcut-reset {
    padding: 4px 8px;
    font-size: 13px;
    color: var(--ui-secondary);
  }
  .shortcut-reset:hover { opacity: 1; }
  .field-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    margin-bottom: 6px;
    font-size: 13px;
  }
  .field-row label {
    width: 140px;
    flex-shrink: 0;
  }
  .field-row input[type="text"] {
    flex: 1;
    min-width: 0;
    padding: 4px 8px;
    border-radius: 4px;
    border: 1px solid color-mix(in srgb, CanvasText 25%, transparent);
    background: Canvas;
    color: CanvasText;
    font-size: 13px;
    max-width: 100%;
  }
  .shortcut-conflict {
    color: var(--ui-danger);
    font-size: 12px;
    margin: 4px 0 0 0;
  }
  @media (max-width: 560px) {
    .dialog { width: calc(100vw - 24px); height: calc(100dvh - 24px); }
    .dialog-header { padding: 14px 16px; }
    .settings-layout { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 124px) minmax(0, 1fr); }
    .tab-strip { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; align-content: start; padding: 8px; border-right: 0; border-bottom: 1px solid var(--ui-separator); }
    .tab-strip button { min-width: 0; }
    .settings-content { padding: 18px 16px; }
    .row .lbl, .plugin-field .lbl, .field-row label { width: 100%; flex-basis: 100%; }
    .plugin-field-hint { margin-left: 0; }
    .actions { padding: 12px 16px; }
  }
  @media (max-height: 440px) and (max-width: 560px) {
    .settings-layout { grid-template-rows: minmax(0, 78px) minmax(0, 1fr); }
  }
</style>
