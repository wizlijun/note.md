<script lang="ts">
  import { onMount } from 'svelte'
  import { reportFileInputBlocked } from '../lib/file-input-feedback'
  import { tabs, activeId, activeTab, isDirty, activate, activateHome, closeTab, closeTabs } from '../lib/tabs.svelte'
  import { formFactor, platform, type Platform } from '../lib/platform.svelte'
  import { copyAbsolutePath, revealInFileManagerLabelKey, revealPathInFileManager } from '../lib/file-path-actions'
  import { confirmDirtyClose, showError } from '../lib/dialogs'
  import { t } from '../lib/i18n/store.svelte'
  import ModeToggle from './ModeToggle.svelte'
  import {
    collectMenuItems, evaluateEnabled, type CollectedItem,
  } from '../lib/plugins/menu-registry'
  import { pluginRuntime, dispatchPluginCommand } from '../lib/plugins/runtime.svelte'
  import type { CommandId } from '../lib/commands'
  import { getPluginScopedAll, pluginScopedVersion } from '../lib/settings.svelte'
  import type { EnabledWhenContext } from '../lib/plugins/types'
  import { sotvaultStore, isMirroredSource } from '../lib/sotvault.svelte'
  import { displayTitleForDocument, SYNC_MARK } from '../lib/window-title'

  function onHome() { void activateHome().catch(() => {}) }

  async function onClose(e: MouseEvent, id: string) {
    e.stopPropagation()
    try { await closeTab(id, confirmDirtyClose) } catch (error) {
      if (!reportFileInputBlocked(error)) void showError(String(error))
    }
  }

  let active = $derived(activeTab())

  /** Is this tab's file a vault-mirrored source? Reads `tick` so the marker
   *  appears the moment a first sync completes. */
  function mirrored(path: string): boolean {
    void sotvaultStore.tick
    return isMirroredSource(path)
  }

  let currentPlatform = $state<Platform>('macos')
  onMount(() => {
    void platform().then((p) => { currentPlatform = p })
  })

  // Right-click context menu state.
  type CloseAction = 'close' | 'close-left' | 'close-all'
  type CtxState = {
    open: boolean
    x: number
    y: number
    tabId: string | null
    filePath: string
    items: { item: CollectedItem; enabled: boolean }[]
  }
  let ctx = $state<CtxState>({ open: false, x: 0, y: 0, tabId: null, filePath: '', items: [] })
  const closeActions = [
    { id: 'close', label: 'common.close' },
    { id: 'close-left', label: 'tabBar.closeLeft' },
    { id: 'close-all', label: 'tabBar.closeAll' },
  ] as const

  let allTabContextItems = $derived([
    {
      id: 'core:share-tab', pluginId: 'share', command: 'share',
      label: t('share.tabShare'), enabledWhen: 'currentTab.hasContent',
    } as CollectedItem,
    ...collectMenuItems(pluginRuntime.manifests).tabContext,
  ])

  function buildEwContext(tabId: string): EnabledWhenContext {
    const tab = tabs.find((t) => t.id === tabId)
    return {
      currentTab: tab
        ? {
            path: tab.filePath || null,
            filename: tab.title || null,
            extension: tab.filePath ? (tab.filePath.split('.').pop() ?? null) : null,
            kind: tab.kind === 'image' ? null : tab.kind,
            hasContent: tab.kind === 'image' ? !!tab.filePath : (tab.currentContent ?? '').length > 0,
            isDirty: tab.currentContent !== tab.initialContent,
            isUntitled: !tab.filePath,
          }
        : null,
      // Settings reactivity: read pluginScopedVersion to make this dependent on
      // plugin settings changes (so a re-evaluation after settings.merge picks
      // up the latest values).
      settings: {} as Record<string, unknown>,
      vaultConfigured: sotvaultStore.vaultRoot !== null,
    }
  }

  function openTabContextMenu(e: MouseEvent, tabId: string) {
    e.preventDefault()
    // Pre-compute enabled state per item with each item's own plugin scoped
    // settings (mirrors App.svelte's top-level menu evaluation).
    void pluginScopedVersion.value
    const items = allTabContextItems.map((item) => {
      const ctxObj = buildEwContext(tabId)
      ctxObj.settings = getPluginScopedAll(item.pluginId)
      return { item, enabled: evaluateEnabled(item, ctxObj) }
    })
    const tab = tabs.find((t) => t.id === tabId)
    // First, switch the active tab so dispatch builds the snapshot from the
    // right tab. (Plugin commands use activeTab() inside dispatch.)
    activate(tabId)
    ctx = { open: true, x: e.clientX, y: e.clientY, tabId, filePath: tab?.filePath ?? '', items }
  }

  function closeCtxMenu() {
    ctx = { open: false, x: 0, y: 0, tabId: null, filePath: '', items: [] }
  }

  async function onCopyPath() {
    const filePath = ctx.filePath
    closeCtxMenu()
    if (!filePath) return
    await copyAbsolutePath(filePath)
  }

  async function onRevealPath() {
    const filePath = ctx.filePath
    closeCtxMenu()
    if (!filePath) return
    await revealPathInFileManager(filePath)
  }

  function canCloseLeft(tabId: string | null): boolean {
    return tabId !== null && tabs.findIndex((tab) => tab.id === tabId) > 0
  }

  async function onCloseAction(action: CloseAction) {
    const tabId = ctx.tabId
    const index = tabId === null ? -1 : tabs.findIndex((tab) => tab.id === tabId)
    if (tabId === null || index < 0) return
    const ids = action === 'close'
      ? [tabId]
      : action === 'close-left'
        ? tabs.slice(0, index).map((tab) => tab.id)
        : tabs.map((tab) => tab.id)
    closeCtxMenu()
    try { await closeTabs(ids, confirmDirtyClose) } catch (error) {
      if (!reportFileInputBlocked(error)) void showError(String(error))
    }
  }

  async function onCtxItemClick(item: CollectedItem, enabled: boolean) {
    if (!enabled) return
    closeCtxMenu()
    if (item.id.startsWith('core:')) {
      try {
        const { dispatch } = await import('../lib/commands')
        await dispatch(item.command as CommandId)
      } catch (e) {
        console.warn('[TabBar] context menu dispatch failed:', e)
      }
      return
    }
    try {
      await dispatchPluginCommand(item.pluginId, item.command, 'tab-context')
    } catch (e) {
      console.warn('[TabBar] context menu dispatch failed:', e)
    }
  }

  function onWindowMouseDown(e: MouseEvent) {
    // Close on click outside the menu.
    if (!ctx.open) return
    const target = e.target as HTMLElement | null
    if (target?.closest('.tab-ctx-menu')) return
    closeCtxMenu()
  }

  function onWindowKeyDown(e: KeyboardEvent) {
    if (ctx.open && e.key === 'Escape') {
      e.preventDefault()
      closeCtxMenu()
    }
  }

  let tabsContainer: HTMLDivElement | undefined = $state()

  $effect(() => {
    const id = activeId.value
    if (!id || !tabsContainer) return
    queueMicrotask(() => {
      const el = tabsContainer?.querySelector(`[class*="active"]`) as HTMLElement | null
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
    })
  })
</script>

<svelte:window onmousedown={onWindowMouseDown} onkeydown={onWindowKeyDown} />

{#if formFactor.value !== 'phone'}
  {#if formFactor.value === 'desktop' ? tabs.length > 0 : tabs.length > 1 && active}
    <div class="bar">
      <div class="tabs" bind:this={tabsContainer}>
        {#if formFactor.value === 'desktop'}
          <button class="tab" class:active={activeId.value === null} data-home-tab onclick={onHome}>{t('tabBar.home')}</button>
        {/if}
        {#each tabs as tab (tab.id)}
          <button
            class="tab"
            class:active={tab.id === activeId.value}
            onclick={() => activate(tab.id)}
            oncontextmenu={(e) => openTabContextMenu(e, tab.id)}
            title={mirrored(tab.filePath) ? `${t('syncMark.tooltip')}\n${tab.filePath}` : tab.filePath}
          >
            {#if mirrored(tab.filePath)}<span class="sync-mark" aria-hidden="true">{SYNC_MARK}</span>{/if}
            <span class="title">{displayTitleForDocument(tab)}</span>
            {#if isDirty(tab.id)}<span class="dot" aria-label={t('tabBar.modified')}></span>{/if}
            <span class="close" role="button" onclick={(e) => onClose(e, tab.id)}>×</span>
          </button>
        {/each}
      </div>
      <div class="spacer"></div>
      {#if active}<div class="right">
        <ModeToggle tab={active} />
      </div>{/if}
    </div>
  {/if}

  {#if ctx.open}
    <div
      class="tab-ctx-menu menu-panel"
      role="menu"
      style="left: {ctx.x}px; top: {ctx.y}px"
    >
      {#each closeActions as action (action.id)}
        <button
          type="button"
          role="menuitem"
          data-tab-close-action={action.id}
          class="tab-ctx-item menu-row"
          class:disabled={action.id === 'close-left' && !canCloseLeft(ctx.tabId)}
          disabled={action.id === 'close-left' && !canCloseLeft(ctx.tabId)}
          onclick={() => onCloseAction(action.id)}
        >
          {t(action.label)}
        </button>
      {/each}
      <div class="menu-sep" role="separator"></div>
      <button
        type="button"
        role="menuitem"
        data-tab-path-action="copy-path"
        class="tab-ctx-item menu-row"
        class:disabled={!ctx.filePath}
        disabled={!ctx.filePath}
        onclick={onCopyPath}
      >
        {t('filePath.copyPath')}
      </button>
      {#if currentPlatform !== 'ios'}
        <button
          type="button"
          role="menuitem"
          data-tab-path-action="reveal"
          class="tab-ctx-item menu-row"
          class:disabled={!ctx.filePath}
          disabled={!ctx.filePath}
          onclick={onRevealPath}
        >
          {t(revealInFileManagerLabelKey(currentPlatform))}
        </button>
      {/if}
      {#if ctx.items.length > 0}<div class="menu-sep" role="separator"></div>{/if}
      {#each ctx.items as { item, enabled } (item.id)}
        <button
          type="button"
          role="menuitem"
          class="tab-ctx-item menu-row"
          class:disabled={!enabled}
          disabled={!enabled}
          onclick={() => onCtxItemClick(item, enabled)}
        >
          {item.label}
        </button>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .bar {
    display: flex;
    align-items: center;
    flex-shrink: 0;
    height: 36px;
    padding: 0 8px 0 0;
    box-sizing: border-box;
    border-bottom: 1px solid color-mix(in srgb, CanvasText 15%, transparent);
    background: color-mix(in srgb, Canvas 92%, CanvasText 8%);
  }
  .tabs {
    display: flex;
    height: 100%;
    overflow-x: auto;
    overflow-y: hidden;
    flex: 0 1 auto;
    min-width: 0;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar { display: none; }
  .spacer { flex: 1 1 auto; }
  .right { flex-shrink: 0; padding-right: 4px; }
  .tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 100%;
    padding: 0 10px 0 14px;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    font-size: 13px;
    border-right: 1px solid color-mix(in srgb, CanvasText 10%, transparent);
    white-space: nowrap;
  }
  .tab:hover {
    background: color-mix(in srgb, Canvas 80%, CanvasText 20%);
  }
  .tab.active {
    background: Canvas;
    font-weight: 500;
  }
  .title { max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  /* Kept out of .title so it can never be swallowed by the ellipsis or read as
     part of the filename. */
  .sync-mark { flex: none; opacity: 0.75; }
  .dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    opacity: 0.6;
  }
  .close {
    width: 18px;
    height: 18px;
    line-height: 16px;
    text-align: center;
    border-radius: 3px;
    opacity: 0.5;
  }
  .close:hover { opacity: 1; background: color-mix(in srgb, CanvasText 15%, transparent); }

  /* Chrome comes from the shared .menu-panel / .menu-row classes in app.css. */
  .tab-ctx-menu {
    position: fixed;
    z-index: 9998;
    min-width: 180px;
  }
  .tab-ctx-item {
    width: 100%;
    text-align: left;
    background: none;
    color: inherit;
    border: 0;
    font: inherit;
  }
</style>
