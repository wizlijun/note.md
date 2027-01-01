import { reportFileInputBlocked } from './file-input-feedback'
import {
  activeTab, saveActive, saveAs, exportCanvasCopy, openFile, closeTab, toggleMode, newCanvas,
} from './tabs.svelte'
import { confirmDirtyClose, pickOpenFile, pickSaveCanvasFile, pickSaveFile, showError } from './dialogs'
import { sharePublishCurrent, shareUnpublishCurrent, shareCopyLinkCurrent } from './share'
import { printActiveTab } from './print'
import { syncCurrentToVault, deviceSourceForVaultPath, revealVaultSource } from './sotvault.svelte'
import { toggleSideView } from './side-panel/registry.svelte'

export async function cmdOpen(): Promise<void> {
  const p = await pickOpenFile()
  if (!p) return
  try { await openFile(p) } catch (e) { await showError(String(e)) }
}

export async function cmdSave(): Promise<void> {
  const t = activeTab()
  if (!t) return
  if (t.kind === 'image') return  // images are read-only
  try { await saveActive() } catch (e) { if (!reportFileInputBlocked(e)) await showError(`Save failed: ${e}`) }
}

export async function cmdSaveAs(): Promise<void> {
  const t = activeTab()
  if (!t) return
  if (t.kind === 'image') return  // images are read-only
  const p = t.kind === 'canvas'
    ? await pickSaveCanvasFile(t.filePath || 'untitled.canvas')
    : await pickSaveFile(t.filePath)
  if (!p) return
  try {
    if (t.kind === 'canvas') {
      const { confirmCanvasSaveAsReferences } = await import('./canvas/save-as')
      if (!await confirmCanvasSaveAsReferences(t, p)) return
    }
    const useExportCopy = t.kind === 'canvas'
      && await import('./platform.svelte').then(({ isIOS }) => isIOS()).catch(() => false)
    if (useExportCopy) await exportCanvasCopy(t.id, p)
    else await saveAs(t.id, p)
  } catch (e) { if (!reportFileInputBlocked(e)) await showError(`Save As failed: ${e}`) }
}

export async function cmdPrint(): Promise<void> {
  await printActiveTab()
}

export async function cmdCloseActive(): Promise<void> {
  const t = activeTab()
  if (t) {
    try { await closeTab(t.id, confirmDirtyClose) } catch (error) {
      if (!reportFileInputBlocked(error)) void showError(String(error))
    }
    return
  }
  const { isIOS } = await import('./platform.svelte')
  if (await isIOS()) return
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const win = getCurrentWindow()
  // Ignore menu-event broadcasts triggered while a secondary window has focus.
  if (!await win.isFocused().catch(() => false)) return
  if (uiState.showSettings) {
    closeSettings()
    return
  }
  if (uiState.showProjectShare) {
    uiState.showProjectShare = false
    return
  }
  const { flushHomeContent } = await import('./home-content/store.svelte')
  await flushHomeContent().catch((error) => console.warn('[home-content] hide:', error))
  await win.hide()
}

export async function cmdNewCanvas(): Promise<void> {
  try { await newCanvas() } catch (e) { await showError(`Create Canvas failed: ${e}`) }
}

export function cmdToggleMode(): void {
  const t = activeTab()
  if (t && t.kind !== 'image' && t.kind !== 'canvas') toggleMode(t.id)
}

/** Reveal the Sync source of the current vault mirror in the OS file browser.
 *  No-op unless this device has a recorded source (menu item is gated the same
 *  way, so this guard only matters for keyboard/programmatic dispatch). */
export async function cmdViewSyncSource(): Promise<void> {
  if (activeTab()?.kind === 'canvas') return
  const src = deviceSourceForVaultPath(activeTab()?.filePath ?? null)
  if (src) await revealVaultSource(src)
}

export async function cmdSyncToVault(): Promise<void> {
  if (activeTab()?.kind === 'canvas') return
  await syncCurrentToVault()
}

import { uiState, openSettings, closeSettings, openProjectShare } from './ui-state.svelte'

export async function cmdProjectShare(): Promise<void> {
  const { isIOS } = await import('./platform.svelte')
  if (await isIOS()) return
  openProjectShare()
}

export type CommandId =
  | 'open'
  | 'new-canvas'
  | 'save'
  | 'save-as'
  | 'print'
  | 'close-tab'
  | 'toggle-mode'
  | 'preferences'
  | 'share'
  | 'project-share'
  | 'unshare'
  | 'copy-share-link'
  | 'docs'
  | 'sync-to-vault'
  | 'view-sync-source'
  | 'toggle-folder-view'
  | 'toggle-sidecar-notes'
  | 'toggle-table-of-contents'
  | 'toggle-git-history'
  | 'toggle-vault-search'

const handlers: Record<CommandId, () => void | Promise<void>> = {
  'open': cmdOpen,
  'new-canvas': cmdNewCanvas,
  'save': cmdSave,
  'save-as': cmdSaveAs,
  'print': cmdPrint,
  'close-tab': cmdCloseActive,
  'toggle-mode': cmdToggleMode,
  'preferences': openSettings,
  'share': sharePublishCurrent,
  'project-share': cmdProjectShare,
  'unshare': shareUnpublishCurrent,
  'copy-share-link': shareCopyLinkCurrent,
  'docs': () => {
    import('@tauri-apps/plugin-opener')
      .then(({ openUrl }) => openUrl('https://github.com/wizlijun/note.md'))
      .catch(() => {})
  },
  'sync-to-vault': cmdSyncToVault,
  'view-sync-source': cmdViewSyncSource,
  'toggle-folder-view': () => toggleSideView('folder-view'),
  'toggle-sidecar-notes': () => toggleSideView('outline-notes'),
  'toggle-table-of-contents': () => toggleSideView('table-of-contents'),
  'toggle-git-history': () => toggleSideView('git-history'),
  'toggle-vault-search': () => toggleSideView('vault-search'),
}

export function dispatch(id: CommandId): void | Promise<void> {
  const handler = handlers[id]
  if (!handler) {
    console.warn('[commands] unknown command id:', id)
    return
  }
  return handler()
}

/** Test-only: replace a handler. Used to wire share entries from share/index.ts. */
export function _registerHandler(id: CommandId, fn: () => void | Promise<void>) {
  handlers[id] = fn
}
