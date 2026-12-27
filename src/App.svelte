<script lang="ts">
  import { reportFileInputBlocked } from './lib/file-input-feedback'
  import { applicationShortcut } from './lib/application-shortcuts'
  import './styles/app.css'
  import './styles/editor-base.css'
  import 'mermaid-mini/style.css'
  import './styles/responsive.css'
  import { onMount } from 'svelte'
  import { observeFileHistoryRoute, routeFileHistory } from './lib/file-history-focus'
  import { getCurrentWindow } from '@tauri-apps/api/window'
  import { listen } from '@tauri-apps/api/event'
  import { invoke } from '@tauri-apps/api/core'
  import { onOpenUrl, getCurrent } from '@tauri-apps/plugin-deep-link'
  import TabBar from './components/TabBar.svelte'
  import EditorPane from './components/EditorPane.svelte'
  import HomeDocumentHost from './components/HomeDocumentHost.svelte'
  import EmptyState from './components/EmptyState.svelte'
  import ModeToggle from './components/ModeToggle.svelte'
  import { activeTab, tabs, reconcileSumiPath, type SumiPathChange, closeTab, openFile, replaceCurrentFile, newFile, isDirty, activate, setMode, saveTab } from './lib/tabs.svelte'
  import { sumiOwner } from './lib/sumi/session'
  import { focusSumiOwner } from './lib/sumi/focus'
  import { openPath } from './lib/open-path'
  import { createNewBase } from './lib/base/create'
  import { basename } from './lib/paths'
  import { loadSettings, settings } from './lib/settings.svelte'
  import { loadLocale, t, i18n } from './lib/i18n/store.svelte'
  import { cmdOpen, cmdSave, cmdSaveAs, cmdPrint, cmdCloseActive, cmdToggleMode, dispatch, type CommandId } from './lib/commands'
  import { cmdMdblockRefresh } from './lib/mdblock/commands'
  import { setMirrorSourceResolver } from './lib/outline/store.svelte'
  import { confirmDirtyClose, showError } from './lib/dialogs'
  import { startAutoSaveWatcher } from './lib/autosave.svelte'
  import { installFocusPoll } from './lib/file-watcher.svelte'
  import SettingsDialog from './components/SettingsDialog.svelte'
  import VaultOnboarding from './components/VaultOnboarding.svelte'
  import { vaultManagement, initializeVaultOnboarding, openVaultManagement, refreshVaultManagement } from './lib/vault-management.svelte'
  import OpenShareDialog from './components/share-guest/OpenShareDialog.svelte'
  import { guestState, receiveGuestUrl, closeGuestLink, finishGuestBootstrap, refreshGuests, retryGuests } from './lib/share-guest/state.svelte'
  import ProjectShareDialog from './components/ProjectShareDialog.svelte'
  import UpdateBanner from './components/UpdateBanner.svelte'
  import UpdateDialog from './components/UpdateDialog.svelte'
  import Toast from './components/Toast.svelte'
  import FindReplace from './components/FindReplace.svelte'
  import { openFind, openFindReplace } from './lib/find-replace.svelte'
  import { buildContext, type TabSnapshot } from './lib/plugins/host'
  import { renderTabAsInlineBody, buildPdfTitle } from './lib/plugins/host-render-html'
  import { renderFilenameTemplate } from './lib/plugins/prompt'
  import {
    collectMenuItems, evaluateEnabled, parsePluginMenuId, CORE_MENU_ENABLED_ITEMS,
    type CollectedItem, type CollectedItems,
  } from './lib/plugins/menu-registry'
  import { pluginRuntime, refreshPluginManifests, setPluginDispatcher, type PluginCommandSource } from './lib/plugins/runtime.svelte'
  import { initActivePluginIds } from './lib/plugins/registry'
  import { getPluginScopedAll, pluginScopedVersion } from './lib/settings.svelte'
  import { pushToast } from './lib/toast.svelte'
  import { launchPluginApp, pluginCommandEnabled, observeManualAppOpens } from './lib/plugins/app-launch'
  import { recordHomeAppUse } from './lib/home-apps/store.svelte'
  import { fileViewPresentation, matchingDeclaredFileView, selectFileView } from './lib/plugins/file-view-presentation.svelte'
  import { pluginMenuLabel, pluginName } from './lib/plugins/plugin-i18n'
  import type { PluginManifest, EnabledWhenContext, ToastLevel } from './lib/plugins/types'
  import { uiState, openSettings } from './lib/ui-state.svelte'
  import { OPEN_SETTINGS_TAB_EVENT, settingsTabFromEvent } from './lib/smart-search/settings'
  import MobileToolbar from './components/MobileToolbar.svelte'
  import DrawerNav from './components/DrawerNav.svelte'
  import SidePanel from './components/side-panel/SidePanel.svelte'
  import {
    loadSidePanels, registerBuiltinSideViews, toggleSideView, getSideView,
  } from './lib/side-panel/registry.svelte'
  import { loadFolderViewState, defaultRootToVault, setRootDir } from './lib/folder-view.svelte'
  import { loadOutlineGate } from './lib/outline/gate.svelte'
  import { loadHistoryGate, historyAppliesTo } from './lib/git-history/gate.svelte'
  import { loadOutlineDirs } from './lib/outline/dirs.svelte'
  import { platform, isIOS, formFactor, type Platform } from './lib/platform.svelte'
  import { vaultStore, refreshStatus, syncNow, attachStatusListener } from './lib/vault.svelte'
  import { canSyncActive, isTrackedVaultFile, deviceSourceForVaultPath, isMirroredSource, refreshSotvault, sotvaultStore, setVaultRootChangedHandler } from './lib/sotvault.svelte'
  import { indexStatus } from './lib/search/index-status.svelte'
  import { openAndRevealSearchHit, type SearchHitRevealRequest } from './lib/search/reveal-hit'
  import { requestReveal } from './lib/outline/reveal.svelte'
  import { displayTitleForDocument, windowTitleFor } from './lib/window-title'
  import { installRecentsSync, refreshRecentMenu } from './lib/recent-sync.svelte'
  import { installHomeContent, recordHomeEdit, flushHomeContent } from './lib/home-content/store.svelte'
  import { vaultDocumentRules } from './lib/vault-stats'
  import { maybeInstallTracker, shutdownTracker, onNativeUserEdit } from './lib/insights/tracker.svelte'
  import { ensureWikilinkBlocklist } from './lib/wikilink/blocklist-io.svelte'

  function pluginCommandContext(pluginId: string): EnabledWhenContext {
    const tab = activeTab()
    return {
      currentTab: tab ? {
        path: tab.filePath || null, filename: tab.title || null,
        extension: tab.filePath ? (tab.filePath.split('.').pop() ?? null) : null,
        kind: tab.kind === 'image' ? null : tab.kind,
        hasContent: tab.kind === 'image' ? !!tab.filePath : tab.currentContent.length > 0,
        isDirty: tab.currentContent !== tab.initialContent, isUntitled: !tab.filePath,
        canSyncToVault: canSyncActive(tab.filePath || null),
        isTrackedVaultFile: isTrackedVaultFile(tab.filePath || null),
        hasSyncSource: !!deviceSourceForVaultPath(tab.filePath || null) && syncSourceExists,
        isInVault: historyAppliesTo(tab, sotvaultStore.vaultRoot),
      } : null,
      settings: getPluginScopedAll(pluginId), vaultConfigured: sotvaultStore.vaultRoot !== null,
    }
  }
  const usageDeps = {
    recordUse: recordHomeAppUse,
    reportUsageError: (error: unknown) => console.warn('[home-apps] usage persistence failed:', error),
  }

  /** Open an in-memory read-only buffer received from the remote agent.
   *  The tab gets title "[remote] <basename>" and its content is pre-filled.
   *  No filePath → treated as untitled (won't auto-save or prompt for a path on
   *  first Cmd+S). read-only enforcement is a TODO: the Tab interface has no
   *  readOnly flag yet; for now the user CAN edit but the content is ephemeral.
   */
  function openRemoteBuffer(remotePath: string, content: string): void {
    const baseName = basename(remotePath)
    // Re-use an already-open remote tab for the same path if present.
    const existing = tabs.find((t) => t.title === `[remote] ${baseName}` && t.filePath === '')
    if (existing) {
      existing.currentContent = content
      existing.initialContent = content
      activate(existing.id)
      return
    }
    const tab = {
      id: crypto.randomUUID(),
      filePath: '',
      title: `[remote] ${baseName}`,
      initialContent: content,
      currentContent: content,
      mode: 'source' as const,
      kind: 'markdown' as const,
      language: undefined,
      externalState: 'fresh' as const,
      externalBannerDismissed: false,
      lastKnownMtime: 0,
      lastKnownHash: '',
      pendingExternal: undefined,
    }
    tabs.push(tab)
    activate(tab.id)
  }

  let platformName = $state<Platform>('unknown')
  let drawerOpen = $state(false)
  $effect(() => {
    platform().then((p) => { platformName = p })
  })

  $effect(() => {
    const root = sotvaultStore.vaultRoot
    const rules = vaultDocumentRules(pluginRuntime.manifests)
    if (platformName !== 'unknown' && platformName !== 'ios') return installHomeContent(root, rules)
  })

  let themeReady = $state(false)
  let showUpdateDialog = $state(false)
  let collectedItems = $derived<CollectedItems>(collectMenuItems(pluginRuntime.manifests))
  // Tracks last applied enabled state per menu-item id, so we only invoke the
  // Tauri command when something actually changes.
  const lastEnabledState = new Map<string, boolean>()
  // Bumped whenever the native menu is rebuilt (locale switch, plugin toggle,
  // daily-notes toggle). A rebuild resets every item to its build-time default,
  // so the enabled-sync effect must forget what it thinks it applied and
  // re-push. The effect reads this so bumping it forces a re-run.
  let menuRebuildTick = $state(0)
  function resyncMenuEnabled() {
    lastEnabledState.clear()
    menuRebuildTick++
  }

  // Keep the native menu bar in the user's language. Runs on mount (after the
  // locale hydrates) and on every switch; re-pushes recent files since the menu
  // rebuild resets that submenu. Best-effort — no native menu on iOS/web.
  $effect(() => {
    const locale = i18n.locale
    void (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('set_menu_locale', { locale })
        const { refreshRecentMenu } = await import('./lib/recent-sync.svelte')
        await refreshRecentMenu()
        // set_menu_locale rebuilt the menu → enabled states were reset to
        // build-time defaults. Drop the dedup cache so they get re-pushed.
        resyncMenuEnabled()
      } catch { /* no native menu on this platform */ }
    })()
  })

  onMount(() => {
    // 人写署名要在 ⌘N 这类同步热路径上同步取到(src/lib/okf/identity.ts)。
    void import('./lib/okf/identity').then(m => m.warmHumanActor())

    let stopAutoSave: (() => void) | undefined
    let stopThemes: (() => void) | undefined
    let stopVaultFirstVisible: (() => void) | undefined
    let disposed = false
    let dispatchPlugin: (pluginId: string, command: string, source?: PluginCommandSource) => Promise<void> = async () => {}

    const win = getCurrentWindow()
    let stopHistoryRoute: (() => void) | undefined
    if (win.label === 'main') void isIOS().then(async mobile => {
      if (mobile || disposed) return
      const epoch = await invoke<number>('set_file_history_route', { route: null })
      if (disposed) return
      let routeVersion = 0
      stopHistoryRoute = observeFileHistoryRoute(route => {
        void invoke('set_file_history_route', { route: { ...route, epoch, routeVersion: ++routeVersion } }).catch(error => console.warn('[file-history] route:', error))
      })
    }).catch(error => console.warn('[file-history] init:', error))

    const unlistenManualAppOpens = observeManualAppOpens(listen<string>, usageDeps)
    const unlistenContentEdit = listen<{ path: string; root: string }>('home-content-edit', event => {
      if (event.payload.root !== sotvaultStore.vaultRoot) return
      recordHomeEdit(event.payload.path, event.payload.root)
      onNativeUserEdit(event.payload.path)
    })

    const unlistenSumiPaths = listen<SumiPathChange>('sumi-path-changed', async event => {
      try { await reconcileSumiPath(event.payload) }
      catch (error) { pushToast({ level: 'error', message: String(error) }) }
    })
    const unlistenSumiFocus = listen<{ page_id: string; tab_id: string }>('sumi-focus-owner', async event => {
      try { await focusSumiOwner(event.payload) }
      catch (error) { pushToast({ level: 'error', message: String(error) }) }
    })

    // Register file-open listeners IMMEDIATELY (before any async work)
    // so we never miss events from Rust side.
    // `openPath`, not `openFile`: this channel also carries directories
    // (`notemd .`, a folder dropped on the dock icon), which open the folder
    // view instead of a tab.
    const unlistenOpenFile = listen<string>('open-file', async (e) => {
      try {
        await openPath(e.payload)
        win.show()
        win.setFocus()
      } catch (err) { console.warn('[App] open-file:', err); showError(String(err)) }
    })

    // Quick note: tray "New Markdown" item + system-wide Cmd+Ctrl+M both emit
    // `quick-note`. Create + open + focus a timestamped inbox file.
    const unlistenQuickNote = listen('quick-note', async () => {
      try {
        // Show + focus the window BEFORE creating the note: the editor mounts
        // and grabs focus on mount, which is dropped if the webview is still
        // hidden (app living in the tray). A visible window makes the mount-time
        // focus stick, so the note opens straight into edit state.
        await win.show()
        await win.setFocus()
        const { createQuickNote } = await import('./lib/quick-note.svelte')
        await createQuickNote()
      } catch (err) { console.warn('[App] quick-note:', err); showError(String(err)) }
    })

    // Vault-link resolution: chat window requests editor to focus + open a file.
    const unlistenOpenPath = listen<string>('editor://open-path', async (e) => {
      try {
        await openFile(e.payload)
        win.show()
        win.setFocus()
      } catch (err) { console.warn('[App] editor://open-path:', err); showError(String(err)) }
    })

    // The lookup window has no Settings of its own: it emits
    // `emitTo('main', OPEN_SETTINGS_TAB_EVENT, { tab: 'enhance' })` and the main
    // window opens Settings on that tab. Unknown tabs are ignored; the dialog
    // itself drops desktop-only tabs on iOS.
    const unlistenOpenSettingsTab = listen<unknown>(OPEN_SETTINGS_TAB_EVENT, async (e) => {
      if (win.label !== 'main') return
      const tab = settingsTabFromEvent(e.payload)
      if (!tab) return
      openSettings(tab)
      try {
        await win.show()
        await win.setFocus()
      } catch (err) { console.warn(`[App] ${OPEN_SETTINGS_TAB_EVENT}:`, err) }
    })

    const consumeVaultRequest = async () => {
      if (win.label !== 'main' || await isIOS()) return
      if (await invoke<boolean>('take_vault_management_request')) await openVaultManagement()
    }
    const unlistenVaultManagement = listen('vault-management-open', () => {
      void consumeVaultRequest().catch(error => console.warn('[vault] open:', error))
    })
    const unlistenVaultRoot = listen('vault-root-changed', () => {
      void (async () => {
        await refreshSotvault()
        await refreshVaultManagement()
        if (sotvaultStore.vaultRoot) await setRootDir(sotvaultStore.vaultRoot)
        await refreshRecentMenu()
      })().catch(error => console.warn('[vault] refresh:', error))
    })

    // File-view plugins can navigate to another matching file and retain their
    // declared view. The bridge supplies its authenticated plugin id; the host
    // still validates the target document against that view's selectors.
    const unlistenOpenFileView = listen<{
      path: string
      pluginId: string
      viewId: string
      replaceCurrentPath: string | null
    }>('editor://open-file-view', async (e) => {
      try {
        if (e.payload.replaceCurrentPath) {
          const source = tabs.find((tab) => tab.filePath === e.payload.replaceCurrentPath)
          const activeView = source ? fileViewPresentation(source, pluginRuntime.manifests).active : null
          const declaredView = source
            ? matchingDeclaredFileView(source, e.payload.pluginId, e.payload.viewId, pluginRuntime.manifests)
            : null
          if (!activeView || !declaredView
            || activeView.pluginId !== e.payload.pluginId || activeView.viewId !== e.payload.viewId
            || activeView.entry !== declaredView.entry) {
            throw new Error('发起导航的文件视图已经关闭或切换，未替换标签页。')
          }
          await replaceCurrentFile(e.payload.path, e.payload.replaceCurrentPath)
        } else await openFile(e.payload.path)
        const tab = activeTab()
        const view = tab
          ? matchingDeclaredFileView(tab, e.payload.pluginId, e.payload.viewId, pluginRuntime.manifests)
          : null
        if (tab && view) selectFileView(tab, view)
        else {
          const manifest = pluginRuntime.manifests.find((item) => item.id === e.payload.pluginId)
          pushToast({
            level: 'info',
            message: t('fileView.openMatchingFile', { name: manifest ? pluginName(manifest) : e.payload.viewId }),
          })
        }
        win.show()
        win.setFocus()
      } catch (err) { console.warn('[App] editor://open-file-view:', err); showError(String(err)) }
    })

    // Standalone smart-search window → main editor. Rust keeps every request
    // in a pending mailbox until this window has opened the file and installed
    // a path-targeted reveal. Register the event listener first, then replay the
    // mailbox so a newly recreated/main-still-loading webview cannot miss it.
    const searchRevealInFlight = new Set<string>()
    const completedSearchReveals = new Set<string>()
    let searchRevealQueue: Promise<void> = Promise.resolve()
    const handleSearchReveal = async (request: SearchHitRevealRequest) => {
      if (searchRevealInFlight.has(request.requestId) || completedSearchReveals.has(request.requestId)) return
      searchRevealInFlight.add(request.requestId)
      try {
        await openAndRevealSearchHit(request, {
          openFile,
          activePath: () => activeTab()?.filePath ?? null,
          reveal: requestReveal,
        })
        completedSearchReveals.add(request.requestId)
        try {
          await invoke<boolean>('acknowledge_search_reveal', { requestId: request.requestId })
        } catch (err) {
          // The editor jump already succeeded. Keep the in-memory completed id
          // as the dedupe fence and leave the Rust mailbox intact for a future
          // main-window recreation rather than misreporting the open as failed.
          console.warn('[App] acknowledge_search_reveal:', err)
        }
        await win.show()
        await win.setFocus()
      } catch (err) {
        // Do not acknowledge failures: the durable mailbox remains available
        // for a recreated main window instead of silently losing the jump.
        console.warn('[App] editor://reveal-search-hit:', err)
        await showError(String(err))
      } finally {
        searchRevealInFlight.delete(request.requestId)
      }
    }
    const enqueueSearchReveal = (request: SearchHitRevealRequest): Promise<void> => {
      // `activeTab()` is the authoritative final path after `openFile`; serialize
      // live clicks so another request cannot change it between those two steps.
      searchRevealQueue = searchRevealQueue.then(() => handleSearchReveal(request))
      return searchRevealQueue
    }
    const unlistenSearchReveal = listen<SearchHitRevealRequest>(
      'editor://reveal-search-hit',
      (e) => { void enqueueSearchReveal(e.payload) },
    )
    void unlistenSearchReveal.then(async () => {
      try {
        const pending = await invoke<SearchHitRevealRequest[]>('pending_search_reveals')
        for (const request of pending) await enqueueSearchReveal(request)
      } catch (err) {
        console.warn('[App] pending_search_reveals:', err)
      }
    })

    // Web-mode remote buffer: agent sends file content → open as untitled tab.
    const unlistenOpenRemoteBuffer = listen<{ remote_path: string; content: string }>(
      'editor://open-remote-buffer',
      (e) => {
        try {
          openRemoteBuffer(e.payload.remote_path, e.payload.content)
          win.show()
          win.setFocus()
        } catch (err) { console.warn('[App] editor://open-remote-buffer:', err) }
      },
    )

    // v2 plugin → frontend toast bridge (host_api.rs emits "plugin-toast").
    const unlistenPluginToast = listen<{ level: ToastLevel; message: string; detail?: string }>(
      'plugin-toast',
      (e) => { pushToast(e.payload) },
    )

    // Marketplace mutations reconcile the backend, native menu, tray, and
    // shortcuts before `plugins-changed` fires. Refresh frontend contributions,
    // then reload any mounted iframe owned by the replaced plugin.
    const unlistenPluginsChanged = listen<{
      pluginId?: string
      reloaded?: boolean
    }>('plugins-changed', async (event) => {
      const pluginId = event.payload?.pluginId
      const hadOpenView = !!pluginId && [...document.querySelectorAll<HTMLElement>('[data-plugin-view-id]')]
        .some((element) => element.dataset.pluginViewId === pluginId)
      try {
        await refreshPluginManifests()
        if (pluginId && event.payload?.reloaded) {
          window.dispatchEvent(new CustomEvent('notemd:plugin-reloaded', {
            detail: { pluginId },
          }))
          if (hadOpenView) {
            const manifest = pluginRuntime.manifests.find((item) => item.id === pluginId)
            const name = manifest ? pluginName(manifest) : pluginId
            pushToast({
              level: 'info',
              message: t('pluginMarket.openViewReloaded', { name }),
            })
          }
        }
      } catch (e) { console.warn('[App] plugins-changed refresh:', e) }
    })

    // A native menu rebuild (plugin install/toggle, daily-notes toggle, locale
    // switch) resets every item to its build-time enabled default. Drop the
    // enabled-sync dedup cache so the effect re-pushes the real runtime state.
    const unlistenMenuRebuilt = listen('menu-rebuilt', () => {
      resyncMenuEnabled()
      void refreshRecentMenu()
    })

    invoke<string[]>('drain_pending_files').then(async (paths) => {
      for (const p of paths) {
        try { await openPath(p) } catch (err) { console.warn('[App] drain_pending_files:', err); showError(String(err)) }
      }
    }).catch((err) => console.warn('[App] drain_pending_files:', err))

    const unlistenDeepLink = onOpenUrl((urls) => {
      for (const url of urls) {
        if (receiveGuestUrl(url)) continue
        let path = url
        if (path.startsWith('file://')) {
          try {
            const u = new URL(path)
            path = decodeURIComponent(u.pathname)
          } catch {
            // Fall through; openFile will reject if path is bad
          }
        }
        openFile(path).catch((err) => { console.warn('[App] deep-link openFile:', path, err); showError(String(err)) })
      }
    })

    void unlistenDeepLink.then(async () => {
      try { for (const url of await getCurrent() ?? []) receiveGuestUrl(url) }
      catch { guestState.error = 'GUEST_LINK_UNAVAILABLE' }
      finally { finishGuestBootstrap() }
    })
    const retryGuestOnline = () => { void retryGuests() }
    window.addEventListener('online', retryGuestOnline)

    ;(async () => {
      // Register built-in side views synchronously before any panel renders.
      registerBuiltinSideViews()

      // Phase 1 (critical first-frame path): hydrate independent settings & UI
      // chrome stores in parallel instead of serially awaiting 12+ calls.
      const [, , , , , , iosPlatform] = await Promise.all([
        loadSettings().catch(e => console.warn('[App] loadSettings:', e)),
        loadLocale().catch(e => console.warn('[App] loadLocale:', e)),
        loadFolderViewState().catch(e => console.warn('[App] loadFolderViewState:', e)),
        loadOutlineGate().catch(e => console.warn('[App] loadOutlineGate:', e)),
        loadHistoryGate().catch(e => console.warn('[App] loadHistoryGate:', e)),
        loadSidePanels().catch(e => console.warn('[App] loadSidePanels:', e)),
        isIOS().catch(() => false),
      ])
      if (disposed) return

      // Theme CSS is on the first-render path; plugin/sidebar background setup is not.
      try {
        const { initializeThemes } = await import('./lib/theme-controller.svelte')
        stopThemes = await initializeThemes()
        if (disposed) { stopThemes(); return }
      } catch (e) { console.warn('[App] theme init:', e) }
      if (disposed) return
      themeReady = true

      // Paint-then-show: wait one animation frame so themed DOM commits before
      // revealing the main window (Rust enforces --cli-background suppression
      // and an 800ms fallback if this never fires).
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      if (disposed) return
      if (!iosPlatform && win.label === 'main') {
        await invoke('reveal_main_window_ready').catch(() => {})
      }

      // Phase 2 (post-first-frame): run non-blocking host integrations in parallel.
      try {
        const { installHoverInvalidator } = await import('./lib/mdblock-hover/hover-store.svelte')
        installHoverInvalidator()
      } catch (e) { console.warn('[App] installHoverInvalidator:', e) }
      stopAutoSave = startAutoSaveWatcher()

      // Kick off auto-update check (1.5s delay built in, 20h cache).
      // Fire-and-forget — failures stay silent in the banner; Settings shows them.
      void (async () => {
        try {
          const { initUpdater } = await import('./lib/updater.svelte')
          await initUpdater()
        } catch (e) {
          console.warn('[App] updater init:', e)
        }
      })()

      await Promise.allSettled([
        // Plugin windows persist their own settings through a self-scoped Host
        // RPC; mirror those writes so a later global save cannot restore stale
        // plugin values from this window's memory.
        import('./lib/plugins/host-settings.svelte')
          .then(m => m.initPluginSettingsHost())
          .catch(e => console.warn('[App] initPluginSettingsHost:', e)),
        // Power Mode:配置从 settings 插件域读,并监听插件窗口经 RPC 推来的更新。
        import('./lib/power-mode/host-config.svelte')
          .then(m => m.initPowerModeHost())
          .catch(e => console.warn('[App] initPowerModeHost:', e)),
        loadOutlineDirs().catch(e => console.warn('[App] loadOutlineDirs:', e)),
        import('./lib/quick-note.svelte')
          .then(m => m.loadInboxDir())
          .catch(e => console.warn('[App] loadInboxDir:', e)),
        iosPlatform
          ? (async () => {
              pluginRuntime.manifests = []
              attachStatusListener()
              await refreshStatus()
              document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible' && vaultStore.configured) {
                  void syncNow()
                }
              })
            })()
          : Promise.allSettled([
              initActivePluginIds().catch(e => console.warn('[App] initActivePluginIds:', e)),
              refreshPluginManifests().catch(e => console.warn('[App] get_plugin_manifests:', e)),
            ]),
      ])
      if (disposed) return
      // CLI/background launches also own a hidden main webview. Onboarding
      // belongs to the first visible GUI session, ahead of the CLI nudge.
      let firstVisiblePromptStarted = false
      const firstVisiblePrompts = async () => {
        try {
          if (win.label !== 'main' || await isIOS() || !await win.isVisible()) return
          if (disposed || firstVisiblePromptStarted) return
          firstVisiblePromptStarted = true
          await unlistenVaultManagement
          await initializeVaultOnboarding()
          await consumeVaultRequest()
          if (vaultManagement.onboardingShownThisRun) return
          const { getCliPromptShown, setCliPromptShown } = await import('./lib/settings.svelte')
          if (await getCliPromptShown()) return
          const status = await invoke<{ installed: boolean; path: string | null }>('cli_install_status')
          if (status.installed) {
            // Already linked — mark prompt as resolved so we don't ask again.
            await setCliPromptShown(true)
            return
          }
          // Small delay so the main window finishes appearing before the dialog.
          await new Promise((r) => setTimeout(r, 1200))
          if (disposed || vaultManagement.onboardingShownThisRun || uiState.showSettings || !await win.isVisible()) return
          const { ask } = await import('@tauri-apps/plugin-dialog')
          const yes = await ask(
            t('cli.installPrompt'),
            { title: t('cli.installTitle'), kind: 'info' }
          )
          await setCliPromptShown(true)
          if (yes) {
            const candidates = await invoke<string[]>('cli_install_candidates')
            if (candidates.length > 0) {
              const dir = candidates[0]
              try {
                await invoke('cli_install', { dir })
                const { pushToast } = await import('./lib/toast.svelte')
                pushToast({ level: 'success', message: t('cli.installed', { dir }) })
              } catch (e) {
                const { pushToast } = await import('./lib/toast.svelte')
                pushToast({ level: 'error', message: t('cli.installFailed', { error: String(e) }) })
              }
            }
          }
        } catch (e) {
          console.warn('[App] cli first-launch prompt:', e)
        }
      }
      if (win.label === 'main' && !await isIOS()) {
        const stop = await win.onFocusChanged(event => { if (event.payload) void firstVisiblePrompts() })
        if (disposed) stop()
        else { stopVaultFirstVisible = stop; void firstVisiblePrompts() }
      }

      dispatchPlugin = async (pluginId: string, command: string, source: PluginCommandSource = 'menu') => {
        // Side-view toggles: folder-view / outline-notes / git-history and any
        // future registered side view all route through the registry. The
        // per-side "one active tab" model replaces the old outline↔history
        // mutual-exclusion special-casing.
        if (command === 'toggle' && getSideView(pluginId)) {
          await toggleSideView(pluginId)
          return
        }
        // Custom-editor fixture: "New .cef fixture" → pick save path → create
        // empty file → openFile (routes via custom-editor registry → iframe tab).
        if (pluginId === 'notemd.cef-fixture') {
          if (command === 'create') {
            try {
              const { pickSaveFile } = await import('./lib/dialogs')
              const { writeTextFile } = await import('@tauri-apps/plugin-fs')
              const path = await pickSaveFile('untitled.cef')
              if (!path) return
              await writeTextFile(path, '')
              await openFile(path)
            } catch (e) { showError(String(e)) }
          }
          return
        }
        // Resolve from the live registry: installing or updating a plugin
        // rebuilds the native menu without recreating this dispatcher.
        const m = pluginRuntime.manifests.find((manifest) => manifest.id === pluginId)
        if (!m) { console.warn('[App] unknown plugin', pluginId); return }
        if (!pluginCommandEnabled(m, command, pluginCommandContext(pluginId), source)) return
        const menu = source === 'menu' ? m.menus?.find((me) => me.command === command) : undefined
        const openPrompt = menu?.prompt?.kind === 'open-dialog' ? menu.prompt : undefined

        // File-view menu commands are implemented by the host. A display-only
        // plugin has no process to execute; the command selects its declared
        // view for the current file, or opens the ordinary file picker when no
        // document is active.
        try {
          const handled = await launchPluginApp(pluginId, command, {
            manifests: () => pluginRuntime.manifests,
            context: pluginCommandContext,
            openWindow: (pluginId, windowId) => invoke('plugin_v2_open_window', { pluginId, windowId }),
            ...usageDeps,
            fileView: {
              activeTab,
              pickOpenFile: async () => {
                const { pickOpenFile } = await import('./lib/dialogs')
                return pickOpenFile(openPrompt?.filters)
              },
              openFile,
              flush: (tabId) => window.dispatchEvent(new CustomEvent('notemd:flush-doc', { detail: { tabId } })),
              openView: (detail, complete) => {
                const tab = tabs.find((item) => item.id === detail.tabId)
                if (tab) selectFileView(tab, detail, complete)
                else complete?.(false)
              },
              unsupported: () => pushToast({
                level: 'info',
                message: t('fileView.openMatchingFile', {
                  name: menu ? pluginMenuLabel(m, command, menu.label) : pluginName(m),
                }),
              }),
            },
          }, source)
          if (handled) return
        } catch (e) {
          showError(String(e))
          return
        }

        const tab = activeTab()
        const snap = {
          path: tab?.filePath ?? null,
          filename: tab?.title ?? null,
          extension: tab?.filePath?.split('.').pop() ?? null,
          kind: tab?.kind === 'image' ? 'markdown' : (tab?.kind ?? 'markdown'),
          title: tab ? buildPdfTitle(tab) : 'Untitled',
          isDirty: tab ? tab.currentContent !== tab.initialContent : false,
          isUntitled: !tab?.filePath,
          content: tab?.currentContent ?? '',
        }

        // If the menu item declares a save-dialog prompt, ask the user where
        // to write before invoking. Cancel → silent return.
        let outputPath: string | undefined
        if (menu?.prompt?.kind === 'save-dialog') {
          const { save } = await import('@tauri-apps/plugin-dialog')
          const defaultPath = renderFilenameTemplate(menu.prompt.default_filename, snap.path)
          const picked = await save({ defaultPath, filters: menu.prompt.filters })
          if (!picked) return
          outputPath = picked.endsWith('.pdf') || menu.prompt.filters[0]?.extensions[0] !== 'pdf'
            ? picked
            : `${picked}.pdf`
        }

        const htmlBaker = async (snapshot: TabSnapshot) => {
          const t = tabs.find((tab) => tab.filePath === snapshot.path)
          if (!t) throw new Error('renderer.html: no matching open tab')
          // Image tabs have no HTML body to render (defensive — no surviving
          // renderer.html plugin targets image tabs).
          if (t.kind === 'image') return ''
          // Plugins (md2pdf, future) take just the inline body and wrap
          // it themselves.
          return renderTabAsInlineBody(t)
        }

        // The command executes on the plugin's resident runtime process, which
        // reports back through the plugin-toast event listener rather than
        // returning anything to render here.
        try {
          const { context } = await buildContext(m, snap, { htmlBaker, outputPath })
          await invoke('plugin_v2_execute', { pluginId: m.id, command, context })
        } catch (e) {
          pushToast({
            level: 'error',
            message: t('plugins.internalError', { name: m.name }),
            detail: String(e),
          })
        }
      }

      // Make dispatchPlugin reachable from other components (TabBar's right-click).
      setPluginDispatcher(dispatchPlugin)
      // Populate DrawerNav open history now that settings (recentFiles) and the
      // vault root are loaded. installRecentsSync deliberately skips this — it
      // can run before loadSettings finishes.
      void refreshSotvault().then(async () => {
        const { migrateMirrorMeta } = await import('./lib/sotvault.svelte')
        await Promise.allSettled([
          refreshGuests(sotvaultStore.vaultRoot),
          refreshRecentMenu(),
          migrateMirrorMeta(),
        ])
      }).catch((e) => console.warn('[App] recents init:', e))
    })()

    const sumiExitListeners = Promise.all([
      listen('sumi-before-exit', async () => {
        try {
          for (const tab of [...tabs]) if (sumiOwner(tab.id)) await saveTab(tab.id)
          await invoke('finish_sumi_exit', { ready: true })
        } catch (error) {
          await invoke('finish_sumi_exit', { ready: false }).catch(() => {})
          await win.show(); await win.setFocus()
          await showError(String(error))
        }
      }),
      listen<string>('sumi-lifecycle-error', event => { void showError(event.payload) }),
    ])

    const uninstallFocus = installFocusPoll()

    window.addEventListener('keydown', onKeyDown)

    let unlistenClose: (() => void) | Promise<() => void> | null = null
    ;(async () => {
      if (await isIOS()) return
      // Keep the window alive on close: hide instead of destroy so it can be
      // reopened from the dock. We MUST preventDefault here — without it the
      // webview's close proceeds and destroys the window (racing/overriding the
      // Rust-side prevent_close), after which the app has no window to re-show.
      unlistenClose = await win.onCloseRequested(async (event) => {
        event.preventDefault()
        try {
          while (tabs.length > 0) {
            const id = tabs[0].id
            if (!await closeTab(id, async () => isDirty(id) ? 'save' : 'discard')) return
          }
          await flushHomeContent().catch(error => console.warn('[home-content] close:', error))
          await win.hide()
        } catch (error) {
          if (!reportFileInputBlocked(error)) void showError(String(error))
        }
      })
    })()

    let cleanupRecents: (() => void) | null = null
    installRecentsSync().then((fn) => { cleanupRecents = fn })

    // reading-insights tracker: install is STATE-driven, not boot-order-driven.
    // Register a handler so every refreshSotvault() that lands on a DIFFERENT
    // vault root — at startup (post-plugin-init) or when the user configures a
    // vault mid-session — (re)installs the tracker idempotently. A refresh that
    // re-reads the same root does not fire it (see `setVaultRootChangedHandler`:
    // most refreshes are not vault switches, and everything below is a
    // per-vault cache reset). The direct calls after this line cover the case
    // where the root was already loaded before this handler was registered.
    // `indexStatus.reset()`: the index status cache is per-vault (file/block
    // counts, db size, built-at, the skipped-for-size list, and the whole
    // provenance-tier table). The backend
    // clears its own `SkippedState` on a vault switch precisely so one
    // vault's oversize files can never be attributed to another; keeping the
    // frontend snapshot would undo that at the display layer — the settings
    // page would describe the previous vault until something refreshed it.
    setVaultRootChangedHandler(() => {
      indexStatus.reset()
      void (async () => {
        await loadOutlineDirs()
        await (await import('./lib/quick-note.svelte')).loadInboxDir()
        await Promise.allSettled([
          refreshGuests(sotvaultStore.vaultRoot), maybeInstallTracker(),
          ensureWikilinkBlocklist(), defaultRootToVault(sotvaultStore.vaultRoot),
        ])
      })().catch(error => console.warn('[vault] root consumers:', error))
    })
    // 镜像的伴生笔记要在 front-matter 里记下源文件(OKF §5.1)。store 不直接依赖
    // sotvault(会成环),所以解析器在这里注入。
    setMirrorSourceResolver((mainPath) => deviceSourceForVaultPath(mainPath))
    void maybeInstallTracker().catch((e) => console.warn('[App] insights tracker init:', e))
    void ensureWikilinkBlocklist().catch((e) => console.warn('[App] wikilink blocklist init:', e))
    // 空白启动默认把文件夹视图的根指向 vault(直连补一次:root 可能已在本处理器
    // 注册前就被 refreshSotvault 装载好了)。守卫:仅当尚无根时才设。
    void defaultRootToVault(sotvaultStore.vaultRoot).catch((e) => console.warn('[App] folder default root:', e))

    const unlistenMenu = listen<string>('menu-event', async (e) => {
      const id = e.payload
      const plugin = parsePluginMenuId(id)
      if (plugin) {
        await dispatchPlugin(plugin.pluginId, plugin.command, 'menu')
        return
      }
      if (id.startsWith('open-latest:')) {
        try {
          await openFile(id.slice('open-latest:'.length))
        } catch (e) {
          await showError(String(e))
        }
        return
      }
      if (id.startsWith('open-continue:')) {
        try { await openFile(id.slice('open-continue:'.length)) }
        catch (error) { await showError(String(error)) }
        return
      }
      switch (id) {
        case 'file-undo': if (win.label === 'main') routeFileHistory('undo'); break
        case 'file-redo': if (win.label === 'main') routeFileHistory('redo'); break
        case 'new':         await newFile(); break
        case 'new-base':    await createNewBase(); break
        case 'new-canvas':  await dispatch('new-canvas'); break
        case 'open':        cmdOpen(); break
        case 'open-share-link': guestState.menuOpen = true; break
        case 'save':        cmdSave(); break
        case 'save-as':     cmdSaveAs(); break
        case 'print':       cmdPrint(); break
        case 'close-tab':   cmdCloseActive(); break
        case 'toggle-mode': cmdToggleMode(); break
        case 'find':        if (activeTab()?.kind !== 'canvas') openFind(); break
        case 'find-replace': if (activeTab()?.kind !== 'canvas') openFindReplace(); break
        // Custom item (not PredefinedMenuItem::select_all — see lib.rs): broadcast
        // to whichever editor is mounted, same convention as notemd:find-*.
        case 'select-all':  window.dispatchEvent(new CustomEvent('notemd:select-all')); break
        case 'zoom-in':
          if (activeTab()?.kind === 'canvas') window.dispatchEvent(new CustomEvent('notemd:canvas-view-command', { detail: 'in' }))
          else document.documentElement.style.fontSize = `${Math.min(200, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) + 2)}px`
          break
        case 'zoom-out':
          if (activeTab()?.kind === 'canvas') window.dispatchEvent(new CustomEvent('notemd:canvas-view-command', { detail: 'out' }))
          else document.documentElement.style.fontSize = `${Math.max(10, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) - 2)}px`
          break
        case 'zoom-reset':
          if (activeTab()?.kind === 'canvas') window.dispatchEvent(new CustomEvent('notemd:canvas-view-command', { detail: 'reset' }))
          else document.documentElement.style.fontSize = ''
          break
        case 'preferences': openSettings(); break
        case 'check-for-updates': {
          // Open the dialog first so the user sees "checking…" feedback,
          // then trigger a forced refresh that bypasses the 20h cache.
          showUpdateDialog = true
          void (async () => {
            try {
              const { runCheck } = await import('./lib/updater.svelte')
              await runCheck({ forceFresh: true })
            } catch (e) {
              console.warn('[App] manual update check:', e)
            }
          })()
          break
        }
        case 'docs':
          import('@tauri-apps/plugin-opener')
            .then(({ openUrl }) => openUrl('https://github.com/wizlijun/note.md'))
            .catch(() => {})
          break
        case 'cli-install': {
          const { invoke } = await import('@tauri-apps/api/core')
          const { ask } = await import('@tauri-apps/plugin-dialog')
          const candidates = await invoke<string[]>('cli_install_candidates')
          // Walk candidates; first acceptance installs there.
          for (const dir of candidates) {
            const ok = await ask(t('cli.installInto', { dir }), { title: t('cli.installTitle'), kind: 'info' })
            if (ok) {
              try {
                await invoke('cli_install', { dir })
                const { pushToast } = await import('./lib/toast.svelte')
                pushToast({ level: 'success', message: t('cli.installed', { dir }) })
              } catch (e) {
                const { pushToast } = await import('./lib/toast.svelte')
                pushToast({ level: 'error', message: t('cli.installFailed', { error: String(e) }) })
              }
              break
            }
          }
          break
        }
        case 'cli-uninstall': {
          const { invoke } = await import('@tauri-apps/api/core')
          const status = await invoke<{ installed: boolean; path: string | null }>('cli_install_status')
          if (!status.installed || !status.path) {
            const { pushToast } = await import('./lib/toast.svelte')
            pushToast({ level: 'info', message: t('cli.notInstalled') })
            break
          }
          const dir = status.path.replace(/\/(?:notemd|mdedit)$/, '')
          try {
            await invoke('cli_uninstall', { dir })
            const { pushToast } = await import('./lib/toast.svelte')
            pushToast({ level: 'success', message: t('cli.uninstalled', { dir }) })
          } catch (e) {
            const { pushToast } = await import('./lib/toast.svelte')
            pushToast({ level: 'error', message: t('cli.uninstallFailed', { error: String(e) }) })
          }
          break
        }
        default:
          // Central command dispatcher: the PRIMARY path for all core menu ids
          // (share/unshare/copy-share-link, sync-to-vault and side-panel
          // toggles) plus the iOS-port commands.
          await dispatch(id as CommandId)
          break
      }
    })

    const unlistenDrop = win.onDragDropEvent(async (event) => {
      if (event.payload.type === 'drop') {
        const canvasTab = activeTab()?.kind === 'canvas' ? activeTab() : null
        if (canvasTab) {
          // Tauri reports a PhysicalPosition while DOM/Svelte Flow consumes
          // logical client pixels. Only consume the drop when it actually hit
          // the Canvas surface; a Canvas consumes every file type (including
          // .zip/.canvas) as a file node, so host theme-import/open routing must
          // not also run for the same gesture.
          const scale = await win.scaleFactor().catch(() => 1)
          const position = {
            x: event.payload.position.x / scale,
            y: event.payload.position.y / scale,
          }
          const hit = document.elementFromPoint(position.x, position.y)
          if (hit instanceof Element && hit.closest('.canvas-surface')) {
            window.dispatchEvent(new CustomEvent('notemd:canvas-native-drop', {
              detail: {
                tabId: canvasTab.id,
                paths: event.payload.paths,
                position,
              },
            }))
            return
          }
        }
        for (const path of event.payload.paths) {
          if (path.toLowerCase().endsWith('.zip')) {
            try {
              const report = await invoke('theme_import', { zipPath: path })
              const { pendingThemeImport } = await import('./lib/theme-import-bus.svelte')
              pendingThemeImport.report = report
              openSettings()   // surface the SettingsDialog so its child dialog renders
            } catch (e) { console.warn('[App] drop theme_import:', e) }
            continue
          }
          try { await openFile(path) } catch (e) { console.warn('[App] drop openFile:', e); showError(String(e)) }
        }
      }
    })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      uninstallFocus()
      void sumiExitListeners.then(listeners => listeners.forEach(unlisten => unlisten()))
      if (unlistenClose) {
        if (typeof unlistenClose === 'function') unlistenClose()
        else unlistenClose.then((fn) => fn())
      }
      stopHistoryRoute?.()
      unlistenMenu.then((fn) => fn())
      unlistenDrop.then((fn) => fn())
      unlistenSumiFocus.then((fn) => fn())
      unlistenSumiPaths.then((fn) => fn())
      unlistenManualAppOpens.then((fn) => fn())
      unlistenContentEdit.then((fn) => fn())
      unlistenOpenFile.then((fn) => fn())
      unlistenQuickNote.then((fn) => fn())
      unlistenOpenPath.then((fn) => fn())
      unlistenOpenSettingsTab.then((fn) => fn())
      unlistenVaultManagement.then((fn) => fn())
      unlistenVaultRoot.then((fn) => fn())
      unlistenOpenFileView.then((fn) => fn())
      unlistenSearchReveal.then((fn) => fn())
      unlistenOpenRemoteBuffer.then((fn) => fn())
      unlistenPluginToast.then((fn) => fn())
      unlistenPluginsChanged.then((fn) => fn())
      unlistenMenuRebuilt.then((fn) => fn())
      window.removeEventListener('online', retryGuestOnline)
      unlistenDeepLink.then((fn) => fn())
      cleanupRecents?.()
      setVaultRootChangedHandler(null)
      void shutdownTracker()
      disposed = true
      stopThemes?.()
      stopVaultFirstVisible?.()
      stopAutoSave?.()
    }
  })

  function onKeyDown(e: KeyboardEvent) {
    const action = applicationShortcut(e)
    if (!action) return
    if (action === 'refresh-blocks' && !settings.mdblock.enabled) return
    e.preventDefault()
    const isCanvas = activeTab()?.kind === 'canvas'
    switch (action) {
      case 'new': newFile(); break
      case 'find': if (!isCanvas) openFind(); break
      case 'replace': if (!isCanvas) openFindReplace(); break
      case 'open': cmdOpen(); break
      case 'save': cmdSave(); break
      case 'save-as': cmdSaveAs(); break
      case 'close': cmdCloseActive(); break
      case 'toggle-mode': if (!isCanvas) cmdToggleMode(); break
      case 'refresh-blocks': void cmdMdblockRefresh(); break
    }
  }

  let current = $derived(activeTab())

  // Whether the active mirror's this-device source file still exists on disk.
  // The "Reveal Sync Source" menu item is enabled ONLY when it does — matching
  // the SyncOriginBanner reveal affordance (revealing a missing file just
  // fails). Stays false until confirmed present, so it never wrongly enables.
  let syncSourceExists = $state(false)
  $effect(() => {
    const src = deviceSourceForVaultPath(current?.filePath || null)
    void sotvaultStore.tick
    syncSourceExists = false
    if (!src) return
    let cancelled = false
    import('@tauri-apps/plugin-fs')
      .then(({ exists }) => exists(src).catch(() => false))
      .then((ok) => { if (!cancelled) syncSourceExists = ok })
    return () => { cancelled = true }
  })

  // Window title: filename when single tab, plain "note.md" otherwise. A
  // vault-mirrored source gets the `↔` marker — with one tab there's no tab bar,
  // so this is the only place that says "you're editing the source".
  $effect(() => {
    const tabCount = tabs.length
    void sotvaultStore.tick
    const doc = tabCount === 1 && current ? displayTitleForDocument(current) : null
    const title = windowTitleFor(doc, isMirroredSource(current?.filePath || null))
    getCurrentWindow().setTitle(title).catch(() => {})
  })

  // Re-evaluate enabled_when expressions whenever the active tab, its content
  // (for hasContent/isDirty), or plugin-scoped settings change. Pushes the
  // result to the native menu via the Tauri command. Deduped so we only
  // invoke when state actually flips.
  $effect(() => {
    const tab = current
    // Read these so the effect re-runs on tab/content changes:
    const _tabCount = tabs.length
    const _settingsTick = pluginScopedVersion.value
    void _tabCount; void _settingsTick
    const _sotvaultTick = sotvaultStore.tick
    void _sotvaultTick
    // Re-run (and re-push, since resyncMenuEnabled() cleared the cache) after a
    // native menu rebuild reset every item to its build-time enabled default.
    const _menuRebuildTick = menuRebuildTick
    void _menuRebuildTick

    const ewTab: EnabledWhenContext['currentTab'] = tab
      ? {
          path: tab.filePath || null,
          filename: tab.title || null,
          extension: tab.filePath ? (tab.filePath.split('.').pop() ?? null) : null,
          kind: tab.kind === 'image' ? null : tab.kind,
          hasContent: tab.kind === 'image' ? !!tab.filePath : (tab.currentContent ?? '').length > 0,
          isDirty: tab.currentContent !== tab.initialContent,
          isUntitled: !tab.filePath,
          canSyncToVault: canSyncActive(tab.filePath || null),
          isTrackedVaultFile: isTrackedVaultFile(tab.filePath || null),
          hasSyncSource: !!deviceSourceForVaultPath(tab.filePath || null) && syncSourceExists,
          isInVault: historyAppliesTo(tab, sotvaultStore.vaultRoot),
        }
      : null

    const allItems: CollectedItem[] = [
      ...collectedItems.file,
      ...collectedItems.edit,
      ...collectedItems.view,
      ...collectedItems.window,
      ...collectedItems.help,
      ...collectedItems.plugins,
      ...CORE_MENU_ENABLED_ITEMS,
    ]

    for (const item of allItems) {
      if (!item.enabledWhen) continue  // always-enabled — no need to invoke
      const ctx: EnabledWhenContext = {
        currentTab: ewTab,
        settings: getPluginScopedAll(item.pluginId),
        vaultConfigured: sotvaultStore.vaultRoot !== null,
      }
      const enabled = evaluateEnabled(item, ctx)
      if (lastEnabledState.get(item.id) === enabled) continue
      lastEnabledState.set(item.id, enabled)
      invoke('set_plugin_menu_item_enabled', { id: item.id, enabled })
        .catch((e) => console.warn(`[App] set_plugin_menu_item_enabled ${item.id}:`, e))
    }
  })
</script>

<main>
  {#if platformName === 'ios'}
    <MobileToolbar onOpenDrawer={() => (drawerOpen = true)} />
    <DrawerNav bind:open={drawerOpen} />
  {:else}
    <UpdateBanner onShowDetails={() => (showUpdateDialog = true)} />
  {/if}
  <TabBar />
  <Toast />
  <FindReplace />
  <section class="pane">
    {#if platformName !== 'ios'}
      <SidePanel side="left" tab={current ?? null} />
    {/if}
    <HomeDocumentHost {current} {tabs} ready={themeReady}>
      {#snippet children(document)}
        {#if tabs.length === 1 && platformName !== 'ios' && formFactor.value !== 'desktop'}
          <div class="single-tab-viewbar"><ModeToggle tab={document} /></div>
        {/if}
        {#if themeReady}<EditorPane tab={document} />{/if}
      {/snippet}
    </HomeDocumentHost>
    {#if !current}<EmptyState />{/if}
    {#if platformName !== 'ios'}
      <SidePanel side="right" tab={current ?? null} />
    {/if}
  </section>
  <SettingsDialog bind:open={uiState.showSettings} />
  <VaultOnboarding />
  {#if uiState.showProjectShare && platformName !== 'ios'}
    <ProjectShareDialog onClose={() => uiState.showProjectShare = false} />
  {/if}
  {#if guestState.error && platformName !== 'ios'}
    <div role="alert">{t(guestState.error === 'GUEST_INVALID_LINK' ? 'guest.invalidLink' : 'guest.failed')}<button onclick={() => guestState.error = ''}>{t('guest.cancel')}</button></div>
  {/if}
  {#if guestState.ready && (guestState.links.length || guestState.menuOpen) && platformName !== 'ios'}
    {#key guestState.links[0]}
      <OpenShareDialog link={guestState.links[0]} onClose={closeGuestLink} />
    {/key}
  {/if}
  <UpdateDialog bind:open={showUpdateDialog} />
</main>

<style>
  main {
    display: flex;
    flex-direction: column;
    height: 100vh;
    /* clip, not hidden: keep this from ever being a programmatically-scrollable
       container (focus()/scrollIntoView on a descendant would otherwise push the
       tab bar out of view with no way back). */
    overflow: clip;
  }
  .pane {
    position: relative;
    flex: 1;
    display: flex;
    overflow: hidden;
  }
  .pane :global(.empty),
  .pane :global(.src),
  .pane :global(.rich-wrap),
  .pane :global(.html-preview-wrap),
  .pane :global(.image-preview-wrap) {
    flex: 1;
    min-width: 0;
  }
  .single-tab-viewbar {
    display: flex;
    flex: 0 0 34px;
    align-items: center;
    justify-content: flex-end;
    padding: 0 28px;
    border-bottom: 1px solid color-mix(in srgb, CanvasText 10%, transparent);
    background: Canvas;
  }
</style>
