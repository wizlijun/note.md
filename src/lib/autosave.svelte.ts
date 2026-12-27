import { captureFileSave, fileEditorSession } from './file-editor-sessions'
import {
  tabs, isDirty, isReadOnlyTab, shouldSkipEmptySave, markdownWriteEpoch, isGuestUpdateBusy,
  persistMarkdownSnapshot, persistCanvasSnapshot,
} from './tabs.svelte'
import { settings } from './settings.svelte'

const DEBOUNCE_MS = 800
const timers = new Map<string, ReturnType<typeof setTimeout>>()

export function startAutoSaveWatcher(): () => void {
  const stop = $effect.root(() => {
    $effect(() => {
      if (!settings.autoSave) {
        for (const t of timers.values()) clearTimeout(t)
        timers.clear()
        return
      }
      for (const tab of tabs) {
        // Image files have no text content and are never dirty; skip entirely.
        if (tab.kind === 'image') continue
        // Managed projections and YAML mirrors are persisted by their source workflow.
        if (isReadOnlyTab(tab) || isGuestUpdateBusy(tab.filePath)) { const old = timers.get(tab.id); if (old) clearTimeout(old); timers.delete(tab.id); continue }
        // Auto-save is on hold while the user reconciles an external change;
        // resuming would silently overwrite either the disk or the buffer.
        if (tab.externalState !== 'fresh') {
          const t = timers.get(tab.id)
          if (t) { clearTimeout(t); timers.delete(tab.id) }
          continue
        }
        void tab.dirtyTick
        const content = tab.currentContent
        const id = tab.id
        const path = tab.filePath
        const epoch = markdownWriteEpoch(path)
        const dirty = isDirty(id)
        const existing = timers.get(id)
        if (existing) clearTimeout(existing)
        if (!dirty) continue
        if (shouldSkipEmptySave(tab)) continue
        const timer = setTimeout(async () => {
          try {
            const cur = tabs.find((x) => x.id === id)
            if (!cur || isReadOnlyTab(cur) || shouldSkipEmptySave(cur)) return
            if (cur.kind === 'canvas') {
              // The debounce captured both bytes and document identity. A Save
              // As completed before this timer fired means this is an obsolete
              // old-path snapshot, not a write for the newly bound document.
              if (cur.filePath !== path) return
              await persistCanvasSnapshot(cur, content, false, path)
              return
            }
            const session = fileEditorSession(id)
            if (session && cur.dirtyHint) {
              await session.owner.flush()
            }
            const saveContent = cur.currentContent
            const fileSave = captureFileSave(id, saveContent)
            // Naming shares the save queue; obsolete temporary paths must not
            // be recreated by a debounce that was waiting behind the rename.
            const savedPath = await persistMarkdownSnapshot(cur, saveContent, true, path, fileSave, epoch)
            if (savedPath && cur.currentContent === saveContent) {
              // 自动保存也要同步到 vault 影子——否则 autosave 的静默写会绕过 save-push,
              // 且它让 tab 保持非脏,导致关闭/退出走 discard 而永不同步(见 tabs.saveActive)。
              if (savedPath.endsWith('.md')) {
                const { pushSourceToVaultIfTracked } = await import('./sotvault.svelte')
                await pushSourceToVaultIfTracked(savedPath)
              }
            }
          } catch (e) {
            console.warn('[autosave] failed:', path, e)
          }
        }, DEBOUNCE_MS)
        timers.set(id, timer)
      }
    })
  })

  return () => {
    for (const t of timers.values()) clearTimeout(t)
    timers.clear()
    stop()
  }
}
