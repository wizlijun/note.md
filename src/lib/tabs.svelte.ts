import { reportFileInputBlocked } from './file-input-feedback'
import { tick } from 'svelte'
import { invoke } from '@tauri-apps/api/core'
import { sumiPageIdentity } from './sumi/files'
import {
  readMd, writeMd, basename, classifyPath, isSupportedPath, looksBinary,
  isPermissionError, modeKeyFor, statFile, type FileKind,
} from './fs'
import { customEditorFor } from './plugins/custom-editors'
import { pluginRuntime } from './plugins/runtime.svelte'
import { t } from './i18n/store.svelte'
import { sha256Hex } from './hash'
import { pushRecentFile, getRecentMode, setRecentMode } from './settings.svelte'
import { startWatchingTab, stopWatchingTab, rebindTabPath } from './file-watcher.svelte'
import { maybeAutoRefresh } from './mdblock/auto-refresh'
import { quickNoteRenameTarget } from './quick-note-name'
import { isConfiguredMemoryProjectionPath } from './memory-projection'
import { isReadonlyMarkdownTab } from './readonly-document'
import type { CanvasDiskRevision, CanvasSaveResult } from './canvas/io'
import { resetFileViewSelection } from './plugins/file-view-selection.svelte'
import { formatJsonSource } from './json-format'
import { sotvaultStore } from './sotvault.svelte'
import { fileEditorSessionClosing, fileSourceGuard, fileEditorSession, closeFileEditorSession, captureFileSave, acknowledgeFileSave, type FileSaveRequest } from './file-editor-sessions'
import { SUMI_PLUGIN_ID, sumiOwner, settleSumiOwner, openSumiOwner, flushSumiNative, saveSumiSource, rebaseSumiDraft, refreshSumiOwner, closeSumiOwner, finishSumiHandoff, type SumiSnapshot, type ProjectionIdentity } from './sumi/session'

export type Mode = 'source' | 'rich'

export interface Tab {
  id: string
  filePath: string
  title: string
  initialContent: string
  currentContent: string
  mode: Mode
  kind: FileKind
  language?: string
  /** Custom-editor binding (子项目④), set only when `kind === 'custom'`.
   *  `CustomEditorIframe` loads `plugin://${editorPluginId}/${editorEntry}` and
   *  tags the doc channel messages with `editorId`. */
  editorId?: string
  editorPluginId?: string
  editorEntry?: string
  /** External-change state (see external-state.ts). */
  externalState: 'fresh' | 'changed' | 'deleted'
  /** True after the user clicks the banner's × until the next external event. */
  externalBannerDismissed: boolean
  /** mtime (ms) and sha256 of the disk version we last accepted. */
  lastKnownMtime: number
  lastKnownHash: string
  /** Cached new-content snapshot when externalState === 'changed'. */
  pendingExternal?: { mtime: number; hash: string; content: string }
  guestUpdateRecovery?: { path: string; content: string }
  /** Path-backed drafts such as quick notes should not create 0-byte files. */
  skipEmptySave?: boolean
  /** Exact disk identity used by the Canvas atomic compare-and-replace path. */
  canvasRevision?: CanvasDiskRevision
  /** O(1) dirty signal bumped on Rich typing before debounced currentContent sync. */
  dirtyTick?: number
  /** Immediate dirty flag during the 200ms Rich debounce window. */
  dirtyHint?: boolean
}

export const tabs = $state<Tab[]>([])
export const activeId = $state<{ value: string | null }>({ value: null })

/** Smallest valid JSON Canvas 1.0 document, used only for first creation. */
export const EMPTY_CANVAS_CONTENT = '{\n  "nodes": [],\n  "edges": []\n}\n'

export function activeTab(): Tab | null {
  return tabs.find((t) => t.id === activeId.value) ?? null
}

function managedSumiTab(tab: Tab): boolean {
  return tab.kind === 'markdown' && tab.filePath.endsWith('.writing.md')
    && pluginRuntime.manifests.some(manifest => manifest.id === SUMI_PLUGIN_ID
      && manifest.host_capabilities.includes('editor.native') && manifest.host_capabilities.includes('editor.write'))
}

export interface SumiPathChange { page_id: string; old_path: string }
const sumiPathRequests = new Map<string, object>()
/** Path is catalog metadata; never reinstall the editor's document or Source baseline. */
export async function reconcileSumiPath(change: SumiPathChange): Promise<void> {
  const matches = (tab: Tab) => {
    const owner = sumiOwner(tab.id)
    return owner ? owner.pageId === change.page_id
      : tab.filePath === change.old_path && sumiPageIdentity(tab.initialContent)?.pageId === change.page_id
  }
  if (!tabs.some(matches)) return
  const request = {}
  sumiPathRequests.set(change.page_id, request)
  try {
    const resolved = await invoke<{page_id: string; epoch: number; path: string; vault_root: string}>('sumi_page_path', { page_id: change.page_id, plugin_id: SUMI_PLUGIN_ID })
    if (resolved.page_id !== change.page_id) throw Error('Sumi path identity changed')
    const candidates = tabs.filter(matches)
    await Promise.all(candidates.map(async tab => {
      await waitForMarkdownSaves(tab.id)
      await settleSumiOwner(tab.id)
      await waitForMarkdownSaves(tab.id)
    }))
    if (sumiPathRequests.get(change.page_id) !== request) return
    const rebound: string[] = []
    for (const tab of candidates) {
      if (!tabs.includes(tab) || !matches(tab) || !tab.filePath.startsWith(resolved.vault_root + '/')) continue
      const accepted = sumiPageIdentity(tab.initialContent)
      if (accepted && accepted.epoch !== resolved.epoch) continue
      const owner = sumiOwner(tab.id)
      if (owner) owner.path = resolved.path
      if (tab.filePath === resolved.path) continue
      tab.filePath = resolved.path
      tab.title = basename(resolved.path)
      // Preserve unknown external drafts, but invalidate the old path's stat fast path.
      tab.lastKnownMtime = 0
      rebound.push(tab.id)
    }
    await Promise.all(rebound.map(id => rebindTabPath(id)))
  } finally {
    if (sumiPathRequests.get(change.page_id) === request) sumiPathRequests.delete(change.page_id)
  }
}

/** A durable projection ACK names exact bytes, never a later filesystem stat. */
export function acknowledgeSumiProjection(tab: Tab, revision: number, identity?: ProjectionIdentity | null): void {
  const owner=sumiOwner(tab.id)
  if(!owner || !identity || identity.path!==tab.filePath || revision<(owner.projectionRevision ?? 0))return
  owner.projectionRevision=revision
  tab.lastKnownHash=identity.sha256
  // Keep mtime unchanged: the next watcher read must establish its own bytes.
  // An external edit already observed after our write must keep its banner.
  if(!tab.pendingExternal || tab.pendingExternal.hash===identity.sha256) {
    tab.externalState='fresh';tab.externalBannerDismissed=false;tab.pendingExternal=undefined
  }
}

export async function acceptSumiSnapshot(tab: Tab, snapshot: SumiSnapshot): Promise<void> {
  if (!tabs.includes(tab)) return
  tab.currentContent = snapshot.raw
  tab.initialContent = snapshot.raw
  tab.dirtyHint = false
  if (snapshot.projected !== false) acknowledgeSumiProjection(tab,snapshot.revision,snapshot.projection_identity)
  else if (tab.pendingExternal) { tab.externalState='changed'; tab.externalBannerDismissed=false }
}

/** Explicit reload imports disk bytes through the CRDT owner before changing a projection. */
async function reloadSumiTab(tab: Tab): Promise<void> {
  const bound = sumiOwner(tab.id)
  if (bound) await reconcileSumiPath({ page_id: bound.pageId, old_path: tab.filePath })
  await waitForMarkdownSaves(tab.id)
  await flushMountedDocument(tab.id, true)
  await setMode(tab.id, 'source')
  if (tab.mode !== 'source') throw Error('Sumi 编辑尚未结束，无法重新加载。')
  fileSourceGuard(tab.id)?.check()
  const path=tab.filePath, draft=tab.currentContent
  const existing=sumiOwner(tab.id)
  const owner=existing ?? await openSumiOwner(tab.id,path,SUMI_PLUGIN_ID,sumiPageIdentity(tab.initialContent)?.pageId)
  const baseline=owner.sourceBaseRevision ?? owner.revision
  const snapshot=existing ? await refreshSumiOwner(owner) : owner
  try {
    if (!tabs.includes(tab) || tab.filePath !== path || tab.currentContent !== draft) {
      throw Error('Sumi 重新加载期间正文发生变化，已保留草稿。')
    }
    fileSourceGuard(tab.id)?.check()
    const session=fileEditorSession(tab.id)
    if (session) {
      if (session.owner.snapshot().raw !== draft) throw Error('Sumi 重新加载期间正文发生变化，已保留草稿。')
      const installed=session.owner.installBaseline({ documentId:path, authority:crypto.randomUUID(), raw:snapshot.raw })
      if (!installed.ok) throw Error(installed.reason)
    }
  } catch (error) {
    owner.sourceBaseRevision=baseline
    throw error
  }
  owner.sourceBaseRevision=undefined
  await acceptSumiSnapshot(tab,snapshot)
  if (typeof window !== 'undefined' && tab.currentContent === snapshot.raw) {
    window.dispatchEvent(new CustomEvent('notemd:auto-reloaded', {
      detail: { tabId:tab.id, oldContent:draft, newContent:snapshot.raw },
    }))
  }
}

async function flushMountedDocument(tabId: string, leaving = false): Promise<void> {
  const native = sumiOwner(tabId)
  if (native?.editor === 'native') {
    const before=tabs.find(tab=>tab.id===tabId)
    const snapshot=await flushSumiNative(native,leaving)
    if (!before || !tabs.includes(before) || before.filePath!==native.path) throw Error('Sumi document changed while flushing')
    if(snapshot) await acceptSumiSnapshot(before,snapshot)
    if(leaving || !native.surface)finishSumiHandoff(native)
    return
  }
  const session = fileEditorSession(tabId)
  if (session) {
    const before = tabs.find(tab=>tab.id===tabId), path=before?.filePath, identity=session.baselineIdentity, epoch=markdownWriteEpoch(path??'')
    const snapshot = await (leaving ? session.flushForDetach() : session.owner.flush())
    try { fileSourceGuard(tabId)?.check() } catch (error) {
      reportFileInputBlocked(error)
      throw error
    }
    const tab = tabs.find(tab => tab.id === tabId)
    if (tab!==before || tab?.filePath!==path || fileEditorSession(tabId)!==session || session.baselineIdentity!==identity || markdownWriteEpoch(path??'')!==epoch) throw Error('GUEST_TAB_CHANGED')
    if (tab) {
      tab.currentContent = snapshot.raw
      tab.dirtyHint = false
    }
    return
  }
  try { fileSourceGuard(tabId)?.check() } catch (error) {
    reportFileInputBlocked(error)
    throw error
  }
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('notemd:flush-doc', { detail: { tabId } }))
}

export function markTabDirtyTick(id: string, raw: string): void {
  const t = tabs.find((x) => x.id === id)
  if (!t || isReadOnlyTab(t)) return
  t.dirtyHint = raw !== t.initialContent
  t.dirtyTick = (t.dirtyTick ?? 0) + 1
}

function syncTabDirtyHint(tab: Tab): void {
  const session = fileEditorSession(tab.id)
  tab.dirtyHint = session ? session.owner.snapshot().raw !== tab.initialContent : false
}

export function isDirty(id: string): boolean {
  const t = tabs.find((x) => x.id === id)
  return t ? Boolean(t.dirtyHint) || t.currentContent !== t.initialContent : false
}

/** v2 USER/MEMORY projections are changed only by the Memory workflow. */
export function isManagedMemoryTab(
  tab: Pick<Tab, 'filePath'>,
): boolean {
  return isConfiguredMemoryProjectionPath(tab.filePath)
}

export function isReadOnlyTab(tab: Pick<Tab, 'filePath' | 'kind' | 'initialContent'>): boolean {
  return isGuestUpdateFrozen(tab.filePath) || documentPolicyReadOnly(tab)
}

export function documentPolicyReadOnly(tab: Pick<Tab, 'filePath' | 'kind' | 'initialContent'>): boolean {
  return isManagedMemoryTab(tab) || isReadonlyMarkdownTab(tab)
}
const guestUpdates = $state<Record<string, { token: symbol; frozen: boolean }>>({})
const guestUpdateRoots = $state<Record<string, { token: symbol; frozen: boolean }>>({})
function updateForPath(path: string) { return guestUpdates[path] ?? Object.entries(guestUpdateRoots).find(([root])=>path.startsWith(root+'/'))?.[1] }
const guestUpdateEpochs = new Map<string, number>()
export function isGuestUpdateBusy(path: string): boolean { return !!updateForPath(path) }
export function isGuestUpdateFrozen(path: string): boolean { return updateForPath(path)?.frozen ?? false }
export function markdownWriteEpoch(path: string): number { return guestUpdateEpochs.get(path) ?? 0 }

/** Delete only the confirmed path, keeping open buffers available for recovery. */
export async function deleteFileFromFolder(path: string): Promise<void> {
  if (isGuestUpdateBusy(path)) throw new Error(t('folderView.deleteBusy'))
  const token = Symbol('folder-delete')
  guestUpdates[path] = { token, frozen: false }
  guestUpdateEpochs.set(path, markdownWriteEpoch(path) + 1)
  try {
    await waitForMarkdownSaveTargets(target => target === path)
    // Canvas Save As can already be writing this path before rebinding its tab.
    // Drain existing Canvas operations as well as saves of the current file.
    await Promise.all([...canvasSaveQueues.values()].map(pending => pending.catch(() => undefined)))
    const { remove } = await import('@tauri-apps/plugin-fs')
    await remove(path)
    for (const tab of tabs) {
      if (tab.filePath !== path) continue
      tab.externalState = 'deleted'
      tab.externalBannerDismissed = false
      tab.pendingExternal = undefined
    }
  } finally {
    if (guestUpdates[path]?.token === token) delete guestUpdates[path]
  }
}

/** Received-only admission, sharing the ordinary save queue and real file owner. */
export async function withGuestFileUpdate<T>(paths: readonly string[], run: (check: () => Promise<void>) => Promise<{ value: T; writes: Record<string, string | null> }>, scope?: {root:string;managedPaths:readonly string[]}): Promise<T> {
  const unique = [...new Set(paths)], token = Symbol('guest-update')
  if (unique.some(isGuestUpdateBusy) || scope && guestUpdateRoots[scope.root]) throw Error('GUEST_UPDATE_BUSY')
  if (scope) guestUpdateRoots[scope.root]={token,frozen:false}
  for (const path of unique) { guestUpdates[path] = {token, frozen:false}; guestUpdateEpochs.set(path,markdownWriteEpoch(path)+1) }
  const included = (path:string) => unique.includes(path) || !!scope && path.startsWith(scope.root+'/')
  const capture = () => tabs.filter(tab=>included(tab.filePath)).map(tab=>({tab,path:tab.filePath,session:fileEditorSession(tab.id),identity:fileEditorSession(tab.id)?.baselineIdentity,
    mode:tab.mode, source:fileSourceGuard(tab.id), managed: !scope || scope.managedPaths.includes(tab.filePath), initial:tab.initialContent, raw:tab.currentContent, snapshot:fileEditorSession(tab.id)?.owner.snapshot()}))
  let identities: ReturnType<typeof capture> = []
  let prepared = false
  const check = () => {
    if (tabs.filter(tab=>included(tab.filePath)).some(tab=>!identities.some(item=>item.tab===tab))) throw Error('GUEST_TAB_CHANGED')
    for (const item of identities) {
      const {tab,session}=item
      if (fileEditorSessionClosing(tab.id) || !tabs.includes(tab) || tab.filePath!==item.path || fileEditorSession(tab.id)!==session || session?.baselineIdentity!==item.identity || tab.mode!==item.mode || fileSourceGuard(tab.id)!==item.source) throw Error('GUEST_TAB_CHANGED')
      if (prepared) item.source?.check()
      if (prepared && (tab.currentContent!==item.raw || item.managed && tab.initialContent!==item.raw || session && (session.owner.snapshot().raw!==item.raw || session.owner.snapshot().authority!==item.snapshot?.authority || session.owner.snapshot().generation!==item.snapshot?.generation))) throw Error('GUEST_INPUT_CHANGED')
    }
  }
  try {
    // Save As may already be writing here while its tab still belongs to another root.
    // Reserve admission first, then drain target tails before capturing rebound identities.
    await waitForMarkdownSaveTargets(included)
    identities=capture()
    for (const item of identities) {
      const {tab,session}=item
      if (!item.managed || tab.kind!=='markdown' && tab.kind!=='mdx') continue
      if (tab.externalState==='changed') throw Error('GUEST_WORK_CHANGED')
      if (!documentPolicyReadOnly(tab) && !session && !item.source && tab.kind!=='mdx') throw Error('GUEST_EDITOR_NOT_READY')
      if (!session) item.source?.check()
      if (session) {
        const snapshot=await session.owner.flush();check()
        tab.currentContent=snapshot.raw;item.raw=snapshot.raw;item.snapshot=snapshot
      }
    }
    // Flush may accept an IME/Source draft; freeze only after that exact content is known.
    if (scope) guestUpdateRoots[scope.root].frozen=true
    for (const path of unique) guestUpdates[path].frozen=true
    for (const item of identities) item.session?.owner.setReadOnly(true)
    await tick();check()
    for (const item of identities) {
      await waitForMarkdownSaves(item.tab.id);check()
      if (item.session && (item.session.owner.snapshot().raw!==item.raw || item.session.owner.snapshot().generation!==item.snapshot?.generation)) throw Error('GUEST_INPUT_CHANGED')
      if (item.tab.currentContent!==item.raw) throw Error('GUEST_INPUT_CHANGED')
      if (item.managed && (item.tab.kind==='markdown' || item.tab.kind==='mdx') && !documentPolicyReadOnly(item.tab) && item.tab.initialContent!==item.raw) {
        let disk: string
        try {disk=await readMd(item.path)} catch {
          item.tab.guestUpdateRecovery={path:item.path,content:item.raw};item.tab.externalState='changed';item.tab.externalBannerDismissed=false
          throw Error('GUEST_WORK_CHANGED')
        }
        check()
        if (disk!==item.tab.initialContent) {
          item.tab.pendingExternal={content:disk,hash:await sha256Hex(disk),mtime:(await statFile(item.path))?.mtime??0}
          check();item.tab.guestUpdateRecovery={path:item.path,content:item.raw};item.tab.externalState='changed';item.tab.externalBannerDismissed=false
          throw Error('GUEST_WORK_CHANGED')
        }
        const saved=await persistMarkdownSnapshot(item.tab,item.raw,false,item.path,captureFileSave(item.tab.id,item.raw),markdownWriteEpoch(item.path),token)
        check();if (saved!==item.path) throw Error('GUEST_SAVE_FAILED')
      }
    }
    // Non-text/readonly tabs do not enter Markdown persistence or owner reload.
    for (const item of identities) item.raw=item.tab.currentContent
    prepared=true;check()
    let outcome: { value: T; writes: Record<string, string | null> } | undefined
    const checkpoint=async()=>{
      check()
      for (const item of identities) if (item.managed && item.session) {
        const snapshot=await item.session.owner.flush();check()
        if (snapshot.raw!==item.raw || snapshot.authority!==item.snapshot?.authority || snapshot.generation!==item.snapshot?.generation) throw Error('GUEST_INPUT_CHANGED')
      }
    }
    try { await checkpoint();outcome=await run(checkpoint) }
    finally {
      // Even a backend error may follow rename. Read disk and preserve drafts on every failure.
      let reloadError: unknown
      for (const item of identities) {
        const {tab,session,path}=item
        if (!item.managed || tab.kind!=='markdown' && tab.kind!=='mdx') continue
        try {
          const stat=await statFile(path);check()
          if (outcome && Object.hasOwn(outcome.writes,path) && outcome.writes[path]===null && !stat) {tab.externalState='deleted';tab.externalBannerDismissed=false;tab.pendingExternal=undefined;continue}
          const content=await readMd(path), hash=await sha256Hex(content)
          tab.pendingExternal={content,mtime:stat?.mtime??0,hash}
          check()
          const expected = outcome?.writes[path] ?? await sha256Hex(item.raw)
          check()
          if (hash !== expected) throw Error('GUEST_WORK_CHANGED')
          if (session) {
            const flushed=await session.owner.flush();check()
            if (flushed.raw!==item.raw) throw Error('GUEST_INPUT_CHANGED')
            const installed=session.owner.installBaseline({documentId:path,authority:crypto.randomUUID(),raw:content})
            if (!installed.ok) throw Error(installed.reason)
            item.identity=session.baselineIdentity;item.snapshot=session.owner.snapshot()
            session.owner.setReadOnly(true)
          }
          const oldContent=tab.initialContent
          tab.initialContent=tab.currentContent=content;item.raw=content
          tab.guestUpdateRecovery=undefined
          tab.lastKnownMtime=stat?.mtime??0;tab.lastKnownHash=hash;tab.externalState='fresh';tab.pendingExternal=undefined;tab.externalBannerDismissed=false
          if (typeof window!=='undefined') window.dispatchEvent(new CustomEvent('notemd:auto-reloaded',{detail:{tabId:tab.id,oldContent,newContent:content}}))
        } catch (error) {
          tab.guestUpdateRecovery={path,content:item.raw}
          if (tab.filePath===path) tab.externalState='changed'
          else tab.pendingExternal=undefined
          tab.externalBannerDismissed=false
          reloadError ??= error
        }
      }
      if (reloadError) throw reloadError
    }
    return outcome!.value
  } finally {
    if (scope && guestUpdateRoots[scope.root]?.token===token) delete guestUpdateRoots[scope.root]
    for (const path of unique) if (guestUpdates[path]?.token===token) delete guestUpdates[path]
    for (const {tab,session} of identities) if (fileEditorSession(tab.id)===session) session?.owner.setReadOnly(documentPolicyReadOnly(tab))
  }
}

/**
 * Fire-and-forget notification to the reading-insights tracker (when that plugin
 * is loaded). The dynamic import breaks the tabs⇄tracker static import cycle; the
 * empty catch swallows the circular-init TDZ that only surfaces in unit tests
 * (in the running app, App.svelte statically imports the tracker, so its module
 * graph is fully initialized before any of these calls fire). Engagement
 * analytics must never break the tab flow.
 */
function notifyInsights(method: 'onActiveDocChanged' | 'onModeChanged'): void {
  void import('./insights/tracker.svelte').then((m) => m[method]()).catch(() => {})
}

let navigationIntent = 0

/** Return home without saving, closing tabs or discarding mounted drafts. */
export async function activateHome(): Promise<void> {
  const intent = ++navigationIntent
  const previous = activeTab()
  if (!previous) return
  const path = previous.filePath
  try {
    await flushMountedDocument(previous.id, true)
  } catch (error) {
    const { showError } = await import('./dialogs')
    if (!reportFileInputBlocked(error)) void showError(String(error))
    throw error
  }
  if (intent !== navigationIntent || activeId.value !== previous.id
    || !tabs.includes(previous) || previous.filePath !== path) return
  activeId.value = null
  notifyInsights('onActiveDocChanged')
}

export async function activate(id: string): Promise<void> {
  ++navigationIntent
  if (tabs.some((t) => t.id === id)) {
    const previous = activeId.value
    if (previous && previous !== id) {
      try { await flushMountedDocument(previous, true) } catch (error) {
        if (!reportFileInputBlocked(error)) {
          const { showError } = await import('./dialogs')
          void showError(String(error))
        }
        return
      }
      if (activeId.value !== previous || !tabs.some(tab => tab.id === id)) return
    }
    activeId.value = id
    notifyInsights('onActiveDocChanged')
  }
}


/** File menu, keyboard, empty state and tray all create the same Vault note. */
export async function newFile(): Promise<void> {
  const { createQuickNote } = await import('./quick-note.svelte')
  await createQuickNote()
}

/** Create a unique temporary Canvas in the configured Vault without a panel. */
export async function newCanvas(): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core')
  const root = await invoke<string | null>('sotvault_vault_root')
  if (!root) throw new Error('请先设置 Vault 才能创建画布。')
  const { mkdir } = await import('@tauri-apps/plugin-fs')
  const { joinPath } = await import('./paths')
  const { canvasDocumentCreate, asCanvasDocumentError } = await import('./canvas/io')
  const dir = joinPath(root, 'canvas')
  await mkdir(dir, { recursive: true })
  for (let suffix = 1; suffix <= 999; suffix++) {
    const path = joinPath(dir, suffix === 1 ? 'untitled.canvas' : `untitled-${suffix}.canvas`)
    let created: CanvasSaveResult
    try {
      created = await canvasDocumentCreate(path, EMPTY_CANVAS_CONTENT)
    } catch (error) {
      if (asCanvasDocumentError(error)?.kind === 'conflict') continue
      throw error
    }
    await openFile(created.canonicalPath)
    return
  }
  throw new Error('Unable to allocate a unique Canvas filename')
}

/**
 * 打开一个绑定到 `path`、但磁盘上尚无文件的未保存大纲 tab（惰性创建）。
 * initialContent='' 故 tab 天然 dirty；首次 ⌘S/保存按钮才 writeMd 落盘。
 * 文件此刻不存在，startWatchingTab 会静默降级（focus-poll 兜底），保存后补挂。
 */
export async function openNewOutlineTab(path: string, content: string): Promise<void> {
  await openPathBackedMarkdownDraft(path, content, { mode: 'rich' })
}

export async function openPathBackedMarkdownDraft(
  path: string,
  content = '',
  options: { mode?: Mode; skipEmptySave?: boolean } = {},
): Promise<void> {
  const existing = tabs.find((t) => t.filePath === path)
  if (existing) { activate(existing.id); return }
  const tab: Tab = {
    id: crypto.randomUUID(),
    filePath: path,
    title: basename(path),
    initialContent: '',
    currentContent: content,
    // Same remembered-mode source as openFile, so a lazily-created draft opens
    // in whichever mode the user last chose for this file type.
    mode: options.mode ?? getRecentMode(modeKeyFor(path)) ?? 'rich',
    kind: 'markdown',
    language: undefined,
    externalState: 'fresh',
    externalBannerDismissed: false,
    lastKnownMtime: 0,
    lastKnownHash: '',
    pendingExternal: undefined,
    skipEmptySave: options.skipEmptySave,
  }
  tabs.push(tab)
  activate(tab.id)
  await startWatchingTab(tab).catch(() => {})
}

/**
 * Read a file's text, but when the read fails for lack of permission, prompt
 * the user to grant access and retry instead of surfacing a raw error. Loops
 * until the read succeeds or the user cancels (in which case the original error
 * is re-thrown so callers keep their existing failure handling).
 */
async function readTextWithPermissionPrompt(path: string): Promise<string> {
  for (;;) {
    try {
      return await readMd(path)
    } catch (e) {
      if (!isPermissionError(e)) throw e
      const { ask } = await import('@tauri-apps/plugin-dialog')
      const retry = await ask(
        `note.md doesn't have permission to open:\n${path}\n\n` +
          'Grant access under System Settings › Privacy & Security › ' +
          'Files and Folders (or Full Disk Access), then Retry.',
        { title: 'Permission needed', kind: 'warning', okLabel: 'Retry', cancelLabel: 'Cancel' },
      )
      if (!retry) throw e
    }
  }
}

/** Bare, lowercased extension of `path` (`'x/Foo.Base'` → `'base'`, none → ''). */
function extOf(path: string): string {
  const base = basename(path).toLowerCase()
  return base.includes('.') ? base.split('.').pop()! : ''
}

/**
 * Open a file whose extension the classifier doesn't recognise AND no plugin
 * claims, as a plain-text (`kind: 'code'`) tab instead of throwing
 * (file-over-app: e.g. a `.base` opens as text when the base plugin is absent).
 * Binary content is still refused. Mirrors the text path of `openFile`.
 */
async function openAsPlainText(path: string): Promise<void> {
  const existing = tabs.find((t) => t.filePath === path)
  if (existing) {
    await activate(existing.id)
    return
  }
  const content = await readTextWithPermissionPrompt(path)
  if (looksBinary(content)) {
    throw new Error(`Binary file not supported: ${path}`)
  }
  const stat = await statFile(path)
  const hash = await sha256Hex(content)
  const tab: Tab = {
    id: crypto.randomUUID(),
    filePath: path,
    title: basename(path),
    initialContent: content,
    currentContent: content,
    mode: getRecentMode(modeKeyFor(path)) ?? 'rich',
    kind: 'code',
    language: '',
    externalState: 'fresh',
    externalBannerDismissed: false,
    lastKnownMtime: stat?.mtime ?? 0,
    lastKnownHash: hash,
    pendingExternal: undefined,
  }
  tabs.push(tab)
  await activate(tab.id)
  await pushRecentFile(path)
  await startWatchingTab(tab)
}

export async function openFile(path: string): Promise<void> {
  const cls = classifyPath(path)
  // Custom-editor routing (子项目④): if a v2 plugin claims this extension, the
  // file opens in that plugin's iframe editor — even when classifyPath already
  // knows the kind (e.g. a `.base` with the base plugin installed). This takes
  // precedence over the built-in kind. When classifyPath returns null AND no
  // custom editor is registered, fall back to plain text (kind 'code') rather
  // than throwing — a `.base` with no plugin still opens as text (file-over-app).
  // `.canvas` is a reserved built-in document surface. Keep this runtime
  // guard even when manifest validation also rejects such a plugin claim.
  const editor = cls?.kind === 'canvas'
    ? null
    : customEditorFor(extOf(path), pluginRuntime.manifests)
  if (!cls && !editor) {
    // Unknown extension, no plugin → open as plain text instead of refusing.
    return openAsPlainText(path)
  }

  // 打开 vault 副本 → 改开其原始文件(编辑入口是原件,vault 是同步存储)。
  // 仅对有映射且原件仍存在的非 note 文件生效;note 文件保持原样。
  if (cls?.kind !== 'canvas' && !/\.notes?\.md$/i.test(path)) {
    const { sourceForVaultPath } = await import('./sotvault.svelte')
    const src = sourceForVaultPath(path)
    if (src && src !== path) {
      const { exists } = await import('@tauri-apps/plugin-fs')
      if (await exists(src).catch(() => false)) {
        return openFile(src)   // 递归开原件;src 非 vault_path 故不会再次重定向
      }
    }
  }

  const existing = tabs.find((t) => t.filePath === path)
  if (existing) {
    await activate(existing.id)
    return
  }

  // A registered custom editor wins over the built-in kind; otherwise use the
  // classifier's kind (cls is non-null here — the null+no-editor case returned
  // above via openAsPlainText).
  const kind: FileKind = editor ? 'custom' : cls!.kind

  // 打开主文档时就地迁移其旧后缀伴生文件(读文件之前,语义与一期挂载点一致)
  if (kind === 'markdown' && !/\.notes?\.md$/i.test(path)) {
    const { migrateLegacyCompanion } = await import('./outline/migrate')
    await migrateLegacyCompanion(path).catch(() => {})
  }

  let content = ''
  let stat = null
  let hash = ''
  let canvasRevision: CanvasDiskRevision | undefined

  if (kind === 'image') {
    // Image files: do not read text content; render via <img src=convertFileSrc(...)>
    // currentContent stays empty so isDirty() is always false
    stat = await statFile(path)
  } else if (kind === 'canvas') {
    const { canvasDocumentOpen, canvasMtimeMs } = await import('./canvas/io')
    const opened = await canvasDocumentOpen(path)
    path = opened.canonicalPath
    const canonicalExisting = tabs.find((t) => t.filePath === path)
    if (canonicalExisting) {
      await activate(canonicalExisting.id)
      return
    }
    content = opened.text
    canvasRevision = opened.revision
    stat = { mtime: canvasMtimeMs(opened.revision), size: opened.revision.size }
    hash = opened.revision.sha256
  } else {
    // Custom editors read the file as text too (the host owns document I/O and
    // hands the content to the iframe over the postMessage doc channel).
    content = await readTextWithPermissionPrompt(path)
    if (looksBinary(content)) {
      throw new Error(`Binary file not supported: ${path}`)
    }
    stat = await statFile(path)
    hash = await sha256Hex(content)
  }

  const mode = (kind === 'image' || kind === 'spreadsheet' || kind === 'base' || kind === 'canvas' || kind === 'custom')
    ? 'rich'
    : (getRecentMode(modeKeyFor(path)) ?? 'rich')
  const tab: Tab = {
    id: crypto.randomUUID(),
    filePath: path,
    title: basename(path),
    initialContent: content,
    currentContent: content,
    mode,
    kind,
    language: editor ? undefined : cls!.language,
    editorId: editor?.editorId,
    editorPluginId: editor?.pluginId,
    editorEntry: editor?.entry,
    externalState: 'fresh',
    externalBannerDismissed: false,
    lastKnownMtime: stat?.mtime ?? 0,
    lastKnownHash: hash,
    pendingExternal: undefined,
    canvasRevision,
  }
  tabs.push(tab)
  await activate(tab.id)
  await pushRecentFile(path)
  await startWatchingTab(tab)
  // Sync-to-Vault: if this is a tracked vault copy whose source changed, prompt.
  // No-op when the plugin is disabled or the file is untracked.
  if (kind !== 'canvas') {
    try {
      const { maybeCheckVaultUpdate } = await import('./sotvault.svelte')
      await maybeCheckVaultUpdate(tab)
    } catch (e) {
      console.warn('[tabs] sotvault check:', e)
    }
  }
}

/**
 * Replace a named source Markdown tab with another Markdown document while
 * keeping the same tab identity. File-view plugins use this for in-view navigation
 * (for example, moving between adjacent daily timelines) so navigation does
 * not grow the tab bar.
 *
 * The source editor is flushed before the dirty check. A dirty buffer is
 * never discarded implicitly. The destination is fully read and validated
 * before the current tab or its watcher is changed.
 */
export async function replaceCurrentFile(path: string, currentPath: string): Promise<void> {
  const current = tabs.find((tab) => tab.filePath === currentPath)
  if (!current) throw new Error('发起导航的标签页已关闭或路径已经变化，请重试。')
  if (current.kind !== 'markdown') throw new Error('当前标签页不是 Markdown 文件，无法在原标签页中替换。')

  const originalId = current.id
  const originalPath = current.filePath
  await flushMountedDocument(originalId, !!sumiOwner(originalId))
  if (isDirty(originalId)) {
    throw new Error('当前标签页有未保存的修改，无法替换打开的文件。请先保存或放弃修改。')
  }
  await waitForMarkdownSaves(originalId)
  const settledSource = tabs.find((tab) => tab.id === originalId)
  if (!settledSource || settledSource.filePath !== originalPath || isDirty(originalId)) {
    throw new Error('当前标签页在导航期间发生了变化，请重试。')
  }
  if (path === originalPath) {
    activate(originalId)
    return
  }

  const cls = classifyPath(path)
  const editor = customEditorFor(extOf(path), pluginRuntime.manifests)
  if (cls?.kind !== 'markdown' || editor) {
    throw new Error('原标签页替换仅支持由宿主打开的 Markdown 文件。')
  }

  // Keep the same Vault-mirror semantics as openFile. Canonical Note files
  // remain in the Vault; other mirrored Markdown files follow their source.
  if (!/\.notes?\.md$/i.test(path)) {
    const { sourceForVaultPath } = await import('./sotvault.svelte')
    const source = sourceForVaultPath(path)
    if (source && source !== path) {
      const { exists } = await import('@tauri-apps/plugin-fs')
      if (await exists(source).catch(() => false)) {
        const stillCurrent = tabs.find((tab) => tab.id === originalId)
        if (!stillCurrent || stillCurrent.id !== originalId || stillCurrent.filePath !== originalPath || isDirty(originalId)) {
          throw new Error('当前标签页在导航期间发生了变化，请重试。')
        }
        return replaceCurrentFile(source, originalPath)
      }
    }
  }

  const alreadyOpen = tabs.find((tab) => tab.filePath === path)
  if (alreadyOpen) {
    await waitForMarkdownSaves(originalId)
    const readySource = tabs.find((tab) => tab.id === originalId)
    if (!readySource || readySource.filePath !== originalPath || isDirty(originalId)) {
      throw new Error('当前标签页在导航期间发生了变化，请重试。')
    }
    const closed = await closeTab(originalId, async () => 'cancel')
    if (!closed) throw new Error('当前标签页在导航期间产生了未保存修改，请先保存或放弃修改。')
    activate(alreadyOpen.id)
    return
  }

  // Match openFile's Markdown preparation and snapshot fields.
  await import('./outline/migrate').then(({ migrateLegacyCompanion }) => (
    migrateLegacyCompanion(path).catch(() => {})
  ))
  const content = await readTextWithPermissionPrompt(path)
  if (looksBinary(content)) throw new Error(`Binary file not supported: ${path}`)
  const [stat, hash] = await Promise.all([statFile(path), sha256Hex(content)])

  // Reading and hashing cross async boundaries. Refuse to overwrite a tab that
  // the user switched, edited, or rebound while the destination was loading.
  const latest = tabs.find((tab) => tab.id === originalId)
  if (!latest || latest.id !== originalId || latest.filePath !== originalPath || isDirty(originalId)) {
    throw new Error('当前标签页在导航期间发生了变化，请重试。')
  }
  await waitForMarkdownSaves(originalId)
  const readySource = tabs.find((tab) => tab.id === originalId)
  if (!readySource || readySource.filePath !== originalPath || isDirty(originalId)) {
    throw new Error('当前标签页在导航期间发生了变化，请重试。')
  }
  const duplicate = tabs.find((tab) => tab.id !== originalId && tab.filePath === path)
  if (duplicate) {
    const closed = await closeTab(originalId, async () => 'cancel')
    if (!closed) throw new Error('当前标签页在导航期间产生了未保存修改，请先保存或放弃修改。')
    activate(duplicate.id)
    return
  }

  const replacement: Tab = {
    id: originalId,
    filePath: path,
    title: basename(path),
    initialContent: content,
    currentContent: content,
    mode: getRecentMode(modeKeyFor(path)) ?? 'rich',
    kind: 'markdown',
    language: cls.language,
    editorId: undefined,
    editorPluginId: undefined,
    editorEntry: undefined,
    externalState: 'fresh',
    externalBannerDismissed: false,
    lastKnownMtime: stat?.mtime ?? 0,
    lastKnownHash: hash,
    pendingExternal: undefined,
    skipEmptySave: undefined,
    canvasRevision: undefined,
  }
  const index = tabs.findIndex((tab) => tab.id === originalId)
  if (index < 0) throw new Error('当前标签页在导航期间已关闭，请重试。')
  const session = fileEditorSession(originalId)
  if (session) {
    const installed = session.owner.installBaseline({ documentId: path, authority: crypto.randomUUID(), raw: content })
    if (!installed.ok) throw new Error(installed.reason)
  }
  await closeSumiOwner(originalId)
  await stopWatchingTab(originalId)
  resetFileViewSelection(originalId)
  tabs[index] = replacement
  activate(originalId)
  await pushRecentFile(path)
  await startWatchingTab(replacement)
  try {
    const { maybeCheckVaultUpdate } = await import('./sotvault.svelte')
    await maybeCheckVaultUpdate(replacement)
  } catch (error) {
    console.warn('[tabs] sotvault check:', error)
  }
}

/** Re-read `path` from disk into its open tab (used after a vault apply-update). */
export async function reloadTabFromDisk(path: string, options?: { expectedContent: string }): Promise<void> {
  const t = tabs.find((x) => x.filePath === path)
  if (!t) return
  if (sumiOwner(t.id) || managedSumiTab(t)) {
    if (options && (t.currentContent !== options.expectedContent || isDirty(t.id))) {
      t.externalState='changed'
      t.externalBannerDismissed=false
      return
    }
    await reloadSumiTab(t)
    return
  }
  let content: string
  let mtime: number
  let hash: string
  if (t.kind === 'canvas') {
    const { canvasDocumentOpen, canvasMtimeMs } = await import('./canvas/io')
    const opened = await canvasDocumentOpen(path)
    content = opened.text
    mtime = canvasMtimeMs(opened.revision)
    hash = opened.revision.sha256
    t.canvasRevision = opened.revision
    t.filePath = opened.canonicalPath
    t.title = basename(opened.canonicalPath)
  } else {
    content = await readMd(path)
    const stat = await statFile(path)
    mtime = stat?.mtime ?? 0
    hash = await sha256Hex(content)
  }
  if (options && (t.currentContent !== options.expectedContent || isDirty(t.id))) {
    t.externalState = 'changed'
    t.externalBannerDismissed = false
    return
  }
  const oldContent = t.initialContent
  const session = fileEditorSession(t.id)
  if (session) {
    await flushMountedDocument(t.id)
    const installed = session.owner.installBaseline({ documentId: path, authority: crypto.randomUUID(), raw: content })
    if (!installed.ok) throw new Error(installed.reason)
  }
  t.initialContent = content
  t.currentContent = content
  t.dirtyHint = false
  t.lastKnownMtime = mtime
  t.lastKnownHash = hash
  t.externalState = 'fresh'
  t.externalBannerDismissed = false
  t.pendingExternal = undefined
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notemd:auto-reloaded', {
      detail: { tabId: t.id, oldContent, newContent: content },
    }))
  }
}

let questionCapture: typeof import('./outline/question-capture') | null = null

export function setContent(id: string, md: string, userEdit = false): void {
  const t = tabs.find((x) => x.id === id)
  if (!t || isReadOnlyTab(t)) return
  const session = fileEditorSession(id)
  if (session && session.owner.snapshot().raw !== md) {
    const accepted = session.owner.restoreContent(md)
    if (!accepted.ok) return
    md = accepted.snapshot.raw
  }
  const changed = t.currentContent !== md
  t.currentContent = md
  t.dirtyHint = false
  if (changed && userEdit && t.filePath) {
    const path = t.filePath, root = sotvaultStore.vaultRoot
    void import('./home-content/store.svelte').then(m => m.recordHomeEdit(path, root)).catch(() => {})
  }
  if (!t.filePath || t.kind === 'canvas') return
  // 提问捕获:模块加载后无条件调用(schedule 自带在途取消,批注整体删除也能撤回);
  // 首次加载仍由 {>> 门卫触发——加载前不存在在途 timer
  if (questionCapture) {
    questionCapture.scheduleQuestionCapture(t.filePath, md)
  } else if (md.includes('{>>')) {
    void import('./outline/question-capture').then((m) => {
      questionCapture = m
      m.scheduleQuestionCapture(t.filePath, md)
    })
  }
}

/**
 * Restore the tab's file to a previous `content` (a git version): persist it to
 * disk and refresh every editor view immediately — no manual ⌘S. Reuses the
 * auto-reload path (`reloadTabFromDisk`) so Rich/Source/Outline all rebuild from
 * the new bytes and the tab lands clean (initialContent === currentContent).
 * OutlineEditor in particular only rebuilds on `notemd:auto-reloaded`, which a
 * bare `setContent` never fires — hence going through disk here.
 */
export async function restoreVersion(id: string, content: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || !t.filePath || isReadOnlyTab(t) || isGuestUpdateBusy(t.filePath)) return
  if (sumiOwner(id) || managedSumiTab(t)) {
    await setMode(id, 'source')
    if (t.mode !== 'source') throw new Error('Sumi 编辑尚未结束，无法恢复版本。')
    await prepareFileViewTransition(id)
    const web=fileEditorSession(id)
    if (web) {
      const restored=web.owner.restoreContent(content)
      if (!restored.ok) throw Error(restored.reason)
      t.currentContent=restored.snapshot.raw
    } else setContent(id, content)
    await saveTab(id)
    return
  }
  const session = fileEditorSession(id)
  if (session) {
    await flushMountedDocument(id)
    const restored = session.owner.restoreContent(content)
    if (!restored.ok) throw new Error(restored.reason)
    t.currentContent = restored.snapshot.raw
    await saveTab(id)
    return
  }
  if (t.kind === 'canvas') await persistCanvasSnapshot(t, content)
  else await writeMd(t.filePath, content)
  await reloadTabFromDisk(t.filePath)
}

export function toggleMode(id: string): void {
  const t = tabs.find((x) => x.id === id)
  if (!t || t.kind === 'canvas') return
  setMode(id, t.mode === 'source' ? 'rich' : 'source')
}

export async function setMode(id: string, mode: Mode): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || t.kind === 'canvas' || t.mode === mode || isGuestUpdateBusy(t.filePath)) return
  const native=sumiOwner(id)
  if(native?.editor === 'native') {
    try { await flushMountedDocument(id,true) } catch(error) {
      const {showError}=await import('./dialogs');if (!reportFileInputBlocked(error)) void showError(String(error));return
    }
    if(!tabs.includes(t) || t.filePath!==native.path)return
  }
  if(native && !native.surface && t.mode==='source') {
    try {
      fileSourceGuard(id)?.check()
      if(isDirty(id))await saveTab(id)
      if(isDirty(id))return
    } catch(error) { const {showError}=await import('./dialogs');if (!reportFileInputBlocked(error)) void showError(String(error));return }
  }
  const session = fileEditorSession(id)
  try {
    if (session && !await session.setMode(mode)) return
    if (!session) fileSourceGuard(id)?.check()
  } catch (error) {
    if (!reportFileInputBlocked(error)) {
      const { showError } = await import('./dialogs')
      void showError(String(error))
    }
    return
  }
  if (mode === 'source'
    && t.kind === 'code'
    && t.filePath.toLowerCase().endsWith('.json')
    && !isReadOnlyTab(t)) {
    const formatted = formatJsonSource(t.currentContent)
    if (formatted !== null && formatted !== t.currentContent) setContent(id, formatted)
  }
  t.mode = mode
  notifyInsights('onModeChanged')
  setRecentMode(modeKeyFor(t.filePath), mode).catch((e) => console.warn(e))
}

/** Finish the current editable surface before a native/ordinary file-view switch. */
export async function prepareFileViewTransition(id: string, closeWebOwner = false): Promise<void> {
  const tab=tabs.find(item=>item.id===id)
  if(!tab)throw Error('Document closed')
  const path=tab.filePath
  await waitForMarkdownSaves(id)
  if (sumiOwner(id)?.editor === 'web' && !managedSumiTab(tab)) await closeSumiOwner(id)
  await flushMountedDocument(id,true)
  if (sumiOwner(id) && !managedSumiTab(tab)) await closeSumiOwner(id)
  if(isDirty(id))await saveTab(id)
  if(!tabs.includes(tab) || tab.filePath!==path || isDirty(id))throw Error('Document changed while switching editors')
  fileSourceGuard(id)?.check()
  const session=fileEditorSession(id)
  // Close only after the replacement native component has mounted. Toolbar
  // intents may be superseded while saving; closing early leaves the still
  // displayed Rich component attached to a destroyed owner.
  if(closeWebOwner && session)await closeFileEditorSession(id,{session,identity:session.baselineIdentity,raw:tab.initialContent})
}

/**
 * A temporary note is named on save from its H1, or the current time when a
 * new untitled note has no title. It renames once — a named note is left alone, so
 * later title edits never move the path out from under existing links.
 *
 * Failures are non-fatal: the note stays under its generated name rather than
 * the save appearing to fail.
 *
 * `requireFinishedTitle` is set by auto-save so a heading that is still being
 * typed does not name the file; an explicit save takes the title as it stands.
 */
export async function renameAutoQuickNoteIfTitled(
  t: Tab,
  requireFinishedTitle = false,
  content = t.currentContent,
): Promise<void> {
  if (!t.filePath) return
  const name = basename(t.filePath)
  const target = quickNoteRenameTarget(name, content, requireFinishedTitle)
  if (!target) return

  await renameAutoNamedTab(t, target, content)
}

// Different tabs may acquire the same title on the same second. Keep the
// existence check and rename together across all automatic document names.
let autoRenameQueue: Promise<void> = Promise.resolve()

function renameAutoNamedTab(t: Tab, target: string, content = t.currentContent): Promise<void> {
  const from = t.filePath
  const operation = autoRenameQueue.then(async () => {
    if (t.filePath !== from || isGuestUpdateBusy(from)) return
    const dir = from.slice(0, from.length - basename(from).length)
    const { rename, exists } = await import('@tauri-apps/plugin-fs')
    let candidate = target
    for (let n = 2; await exists(dir + candidate); n++) {
      if (n > 999) throw new Error('Unable to allocate a unique document filename')
      candidate = target.replace(/(\.(?:md|canvas))$/i, `-${n}$1`)
    }
    const to = dir + candidate
    if (t.filePath !== from || isGuestUpdateBusy(from) || isGuestUpdateBusy(to)) return
    try {
      await rename(from, to)
    } catch (error) {
      console.warn('[auto-name] rename failed:', from, '→', to, error)
      return
    }
    await updateTabPath(from, to)
    // A same-directory rename preserves the Canvas revision returned by its
    // atomic save. Markdown uses its existing watcher baseline refresh.
    if (t.kind !== 'canvas') await recordOurWrite(t, content)
  })
  autoRenameQueue = operation.catch(() => {})
  return operation
}

const markdownSaveQueues = new Map<string, { tail: Promise<string | undefined>; targets: Set<string> }>()

async function waitForMarkdownSaves(tabId: string): Promise<void> {
  // A save can enqueue its successor before settling. Follow the current tail
  // until the queue is empty so it cannot re-install the old path's watcher
  // after a file-view navigation has rebound this tab identity.
  for (;;) {
    const pending = markdownSaveQueues.get(tabId)
    if (!pending) return
    await pending.tail.catch(() => undefined)
    if (markdownSaveQueues.get(tabId) === pending) return
  }
}

async function waitForMarkdownSaveTargets(included: (path: string) => boolean): Promise<void> {
  for (;;) {
    const pending=[...markdownSaveQueues.values()].filter(queue=>[...queue.targets].some(included))
    if (!pending.length) return
    await Promise.all(pending.map(queue=>queue.tail.catch(()=>undefined)))
  }
}

/** Keep each saved snapshot and its automatic rename ahead of the next write. */
export function persistMarkdownSnapshot(
  t: Tab,
  content: string,
  requireFinishedTitle = false,
  expectedPath?: string,
  fileSave: FileSaveRequest | undefined = captureFileSave(t.id, content),
  expectedEpoch = markdownWriteEpoch(t.filePath),
  guestToken?: symbol,
): Promise<string | undefined> {
  return enqueueMarkdownSave(t, expectedPath ?? t.filePath, trackTarget =>
    persistMarkdownSnapshotNow(t, content, requireFinishedTitle, expectedPath, fileSave, expectedEpoch, guestToken, trackTarget))
}

async function persistMarkdownSnapshotNow(
  t: Tab, content: string, requireFinishedTitle: boolean, expectedPath: string | undefined,
  fileSave: FileSaveRequest | undefined, expectedEpoch: number, guestToken: symbol | undefined,
  trackTarget: (path: string) => void,
): Promise<string | undefined> {
  const path = t.filePath
  const internal = guestToken !== undefined && guestUpdates[path]?.token === guestToken
  if (!path || expectedEpoch !== markdownWriteEpoch(path) || (internal ? documentPolicyReadOnly(t) : isReadOnlyTab(t) || isGuestUpdateBusy(path)) || (expectedPath !== undefined && path !== expectedPath)) return
  trackTarget(path)
  const previousOwner=sumiOwner(t.id)
  if (previousOwner && !managedSumiTab(t)) {
    // Revoking a plugin cannot strand accepted native text or force new source
    // edits through a revoked capability. Cleanup remains bound to its old owner.
    if (previousOwner.editor === 'native') {
      await flushMountedDocument(t.id,true)
      content=t.currentContent
      if (t.externalState === 'changed') throw Error('外部文件存在未协调的修改，请保留草稿后重新加载。')
    }
    await closeSumiOwner(t.id)
  }
  if (sumiOwner(t.id) || managedSumiTab(t)) {
    fileSourceGuard(t.id)?.check()
    let owner=sumiOwner(t.id)
    if(!owner) {
      owner=await openSumiOwner(t.id,path,SUMI_PLUGIN_ID,sumiPageIdentity(t.initialContent)?.pageId)
      if(owner.raw!==t.initialContent)throw Error('Sumi source baseline changed; reload or preserve this draft before saving')
    }
    if(owner.path!==path)throw Error('Sumi page path changed')
    const native=owner.editor === 'native'
    const sourceBaseRevision=owner.sourceBaseRevision ?? owner.revision
    const snapshot=native ? await flushSumiNative(owner) : await saveSumiSource(owner,content)
    if(!snapshot)throw Error('Sumi editor detached during save')
    if(t.filePath!==path)return
    const webSession=fileEditorSession(t.id)
    let draft=webSession?.owner.snapshot().raw ?? t.currentContent
    const keepWebDraft=!native && draft!==content
    if (!native && snapshot.raw!==content) {
      try {
        // Rebase only typing that happened after this submitted snapshot. Using
        // the pre-save CRDT baseline again would replay our own accepted edits.
        while (true) {
          const rebased=draft===content ? snapshot.raw : await rebaseSumiDraft(owner,content,snapshot.raw,draft)
          if(t.filePath!==path)return
          const latest=webSession?.owner.snapshot().raw ?? t.currentContent
          if(latest!==draft){draft=latest;continue}
          if(webSession) {
            if(fileEditorSession(t.id)!==webSession)throw Error('Sumi 编辑会话已变化，已保留草稿。')
            const installed=webSession.owner.installBaseline({documentId:path,authority:crypto.randomUUID(),raw:rebased})
            if(!installed.ok)throw Error(installed.reason)
          }
          t.currentContent=rebased
          break
        }
      } catch(error) { owner.sourceBaseRevision=sourceBaseRevision;throw error }
    } else if (!keepWebDraft || native) t.currentContent=snapshot.raw
    owner.sourceBaseRevision=undefined
    t.initialContent=snapshot.raw
    syncTabDirtyHint(t)
    if(snapshot.raw===content)acknowledgeFileSave(t.id,content,fileSave)
    if(snapshot.projected!==false)acknowledgeSumiProjection(t,snapshot.revision,snapshot.projection_identity)
    await startWatchingTab(t)
    return path
  }
  await writeMd(path, content)
  if (t.filePath !== path) return
  t.initialContent = content
  syncTabDirtyHint(t)
  acknowledgeFileSave(t.id, content, fileSave)
  await recordOurWrite(t, content)
  await startWatchingTab(t)
  if (t.filePath !== path) return
  await renameAutoQuickNoteIfTitled(t, requireFinishedTitle, content)
  return t.filePath
}

/** Apply a file-view edit through the same owner and FIFO as ordinary Markdown saves. */
export async function saveFileViewEdit(
  id: string, path: string, expectedContent: string, content: string, isCurrent: () => boolean,
): Promise<void> {
  const tab = tabs.find(item => item.id === id)
  const epoch = markdownWriteEpoch(path)
  const check = () => {
    if (!tab || tabs.find(item => item.id === id) !== tab || tab.filePath !== path
      || tab.currentContent !== expectedContent || !isCurrent() || markdownWriteEpoch(path) !== epoch) {
      throw new Error('The document changed. Reopen the event before saving.')
    }
    if (tab.kind !== 'markdown' || isReadOnlyTab(tab) || isGuestUpdateBusy(path) || fileEditorSessionClosing(id)) {
      throw new Error('This document is read-only or busy.')
    }
    if (tab.externalState !== 'fresh') throw new Error('The file changed on disk. Reload it before saving.')
    fileSourceGuard(id)?.check()
  }
  check()
  await flushMountedDocument(id)
  check()
  const session = fileEditorSession(id), identity = session?.baselineIdentity
  const saved = await enqueueMarkdownSave(tab!, path, async trackTarget => {
    check()
    const baseline = tab!.initialContent
    const disk = await readMd(path)
    check()
    if (fileEditorSession(id) !== session || session && (session.baselineIdentity !== identity || session.owner.snapshot().raw !== expectedContent)) {
      throw new Error('The editor changed. Reopen the event before saving.')
    }
    if (disk !== baseline || tab!.initialContent !== baseline) {
      throw new Error('The file changed on disk. Reload it before saving.')
    }
    setContent(id, content)
    if (tab!.currentContent !== content) throw new Error('The editor could not accept this change.')
    // Failed persistence intentionally leaves the accepted draft dirty and recoverable.
    return persistMarkdownSnapshotNow(tab!, content, false, path, captureFileSave(id, content), epoch, undefined, trackTarget)
  })
  if (!saved) throw new Error('The document changed before it could be saved.')
  if (saved.endsWith('.md')) {
    const { pushSourceToVaultIfTracked } = await import('./sotvault.svelte')
    await pushSourceToVaultIfTracked(saved)
  }
}

function enqueueMarkdownSave(t: Tab, target: string, write: (trackTarget: (path: string) => void) => Promise<string | undefined>): Promise<string | undefined> {
  const previous=markdownSaveQueues.get(t.id)
  const targets=previous?.targets ?? new Set<string>()
  targets.add(target)
  const operation=(previous ? previous.tail.catch(()=>undefined) : Promise.resolve()).then(()=>write(path=>targets.add(path)))
  const tracked=operation.finally(()=>{if(markdownSaveQueues.get(t.id)?.tail===tracked) markdownSaveQueues.delete(t.id)})
  markdownSaveQueues.set(t.id,{tail:tracked,targets})
  return tracked
}

/** Save and name within the same identity queue used by autosave and Save As. */
function saveCanvasTab(t: Tab, content: string): Promise<void> {
  return enqueueCanvasOperation(t, async (identity) => {
    const saved = await persistCanvasSnapshotNow(t, identity, content)
    if (t.filePath !== saved.canonicalPath || !sameCanvasRevision(t.canvasRevision, saved.revision)) return
    const { canvasRenameTarget } = await import('./canvas/naming')
    const target = canvasRenameTarget(basename(t.filePath), content)
    if (target) await renameAutoNamedTab(t, target)
  })
}

export async function saveActive(): Promise<void> {
  const t = activeTab()
  if (!t) return
  await flushMountedDocument(t.id)
  if (!t.filePath) {
    const { pickSaveCanvasFile, pickSaveFile } = await import('./dialogs')
    const p = t.kind === 'canvas'
      ? await pickSaveCanvasFile('untitled.canvas')
      : await pickSaveFile('untitled.md')
    if (!p) return
    await saveAs(t.id, p)
    return
  }
  if (isReadOnlyTab(t) || isGuestUpdateBusy(t.filePath)) return
  if (t.externalState === 'changed') {
    throw new Error(
      `"${t.title}" was modified externally. Use the banner to Reload, Overwrite, or Save as…`,
    )
  }
  if (shouldSkipEmptySave(t)) return
  if (t.kind === 'canvas') {
    await saveCanvasTab(t, t.currentContent)
    await startWatchingTab(t)
    return
  }
  await persistMarkdownSnapshot(t, t.currentContent)
  setRecentMode(modeKeyFor(t.filePath), t.mode).catch((e) => console.warn(e))
  if (t.filePath.endsWith('.md')) {
    void maybeAutoRefresh(t.filePath)
    const { pushSourceToVaultIfTracked } = await import('./sotvault.svelte')
    await pushSourceToVaultIfTracked(t.filePath)   // await:关闭/退出时保存流程须等 vault 同步完再放行
  }
}

/** 按 id 保存指定 tab（不改变 active）；供大纲工具栏保存按钮在笔记以 tab 打开时调用。 */
export async function saveTab(id: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || !t.filePath || isReadOnlyTab(t) || isGuestUpdateBusy(t.filePath)) return
  if (fileEditorSession(id) || activeId.value === id) await flushMountedDocument(id)
  if (t.externalState === 'changed') {
    throw new Error(`"${t.title}" was modified externally. Use the banner to Reload, Overwrite, or Save as…`)
  }
  if (shouldSkipEmptySave(t)) return
  if (t.kind === 'canvas') {
    await saveCanvasTab(t, t.currentContent)
    await startWatchingTab(t)
    return
  }
  await persistMarkdownSnapshot(t, t.currentContent)
  if (t.filePath.endsWith('.md')) {
    const { pushSourceToVaultIfTracked } = await import('./sotvault.svelte')
    await pushSourceToVaultIfTracked(t.filePath)   // await:关闭/退出时保存流程须等 vault 同步完再放行
  }
}

/** 文件被应用内重命名后：更新 tab 身份，并把已打开 Canvas 的精确引用作为可撤销事务改写。 */
export async function updateTabPath(oldPath: string, newPath: string): Promise<void> {
  const t = tabs.find((x) => x.filePath === oldPath)
  if (t) {
    const wasCanvas = t.kind === 'canvas'
    t.filePath = newPath
    if (activeId.value === t.id) notifyInsights('onActiveDocChanged')
    t.title = basename(newPath)
    const cls = classifyPath(newPath)
    if (cls) { t.kind = cls.kind; t.language = cls.language }
    await rebindTabPath(t.id)
    await pushRecentFile(newPath)
    if (wasCanvas) {
      const { copyCanvasViewport } = await import('../components/canvas/canvas-view-state')
      await copyCanvasViewport(oldPath, newPath, true)
    }
  }
  const { renameHomeContent } = await import('./home-content/store.svelte')
  await renameHomeContent(oldPath, newPath, sotvaultStore.vaultRoot).catch(error => console.warn('[home-content] rename:', error))
  await rewriteOpenCanvasReferences(oldPath, newPath)
}

async function rewriteOpenCanvasReferences(oldPath: string, newPath: string): Promise<void> {
  const canvasTabs = tabs.filter((entry) => entry.kind === 'canvas')
  if (canvasTabs.length === 0) return
  const [paths, canvas, sotvault, folders] = await Promise.all([
    import('./paths'),
    import('./canvas'),
    import('./sotvault.svelte'),
    import('./folder-view.svelte'),
  ])
  const oldTarget = paths.normalize(oldPath)
  const rootFor = (canvasPath: string): string => {
    const vaultRoot = sotvault.sotvaultStore.vaultRoot
    if (vaultRoot && paths.relative(vaultRoot, canvasPath) !== null) return paths.normalize(vaultRoot)
    const folderRoot = folders.folderView.rootDir
    if (folderRoot && paths.relative(folderRoot, canvasPath) !== null) return paths.normalize(folderRoot)
    return paths.dirname(canvasPath)
  }

  for (const canvasTab of canvasTabs) {
    const decoded = canvas.decodeJsonCanvas(canvasTab.currentContent)
    if (!decoded.ok) continue
    const root = rootFor(canvasTab.filePath)
    const rewrite = (raw: string): string | null => {
      if (!raw || raw.includes('\0') || paths.isAbsolute(raw)) return null
      const resolved = paths.joinPath(root, paths.normalize(raw))
      if (paths.normalize(resolved) !== oldTarget) return null
      const next = paths.relative(root, paths.normalize(newPath))
      return next === null ? null : next.replaceAll('\\', '/')
    }
    const next = canvas.cloneCanvasDocument(decoded.document)
    let changed = false
    for (const entry of next.nodes) {
      if (!canvas.isKnownCanvasNode(entry)) continue
      if (entry.type === 'file') {
        const value = rewrite(entry.file)
        if (value !== null && value !== entry.file) { entry.file = value; changed = true }
      } else if (entry.type === 'group' && entry.background) {
        const value = rewrite(entry.background)
        if (value !== null && value !== entry.background) { entry.background = value; changed = true }
      }
    }
    if (!changed) continue
    const encoded = canvas.encodeJsonCanvas(next)
    const session = canvas.acquireCanvasUiSession(canvasTab.id, canvasTab.currentContent)
    session.history.record('更新文件引用', decoded.document, next)
    canvas.markCanvasUiSessionContent(canvasTab.id, encoded)
    canvasTab.currentContent = encoded
  }
}

export async function saveAs(id: string, newPath: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || isReadOnlyTab(t) || isGuestUpdateBusy(t.filePath) || isGuestUpdateBusy(newPath)) return
  if (sumiOwner(id) || managedSumiTab(t) || newPath.endsWith('.writing.md')) {
    throw new Error('玄霜写作页面包含独立的同步身份与时间记录，请通过玄霜写作新建页面；普通另存为暂不支持复制整页。')
  }
  if (fileEditorSession(id) || activeId.value === id) await flushMountedDocument(id)
  if (shouldSkipEmptySave(t)) return
  const targetIsCanvas = /\.canvas$/i.test(newPath)
  if (t.kind === 'canvas' && !targetIsCanvas) {
    throw new Error('Canvas documents must be saved with a .canvas extension')
  }
  if (t.kind !== 'canvas' && targetIsCanvas) {
    throw new Error('Only Canvas documents can be saved with a .canvas extension')
  }
  const content = t.currentContent
  if (t.kind === 'canvas') {
    await enqueueCanvasOperation(t, async (sourceIdentity) => {
      const {
        canvasDocumentCreate, canvasDocumentProbe, canvasDocumentSave, canvasMtimeMs,
      } = await import('./canvas/io')
      const targetPath = newPath
      const probe = await canvasDocumentProbe(targetPath)
      const saved = probe.kind === 'missing'
        ? await canvasDocumentCreate(targetPath, content)
        : await canvasDocumentSave(targetPath, content, probe.revision)

      // A file operation outside this coordinator (for example an external
      // reload) may have rebound the tab while the Save As panel/write was in
      // flight. The copy was still created, but it must never hijack that newer
      // document identity.
      if (!canvasIdentityMatches(t, sourceIdentity)) {
        throw new Error('Canvas changed identity while Save As was in progress; the saved copy was not opened')
      }

      const { copyCanvasViewport } = await import('../components/canvas/canvas-view-state')
      await copyCanvasViewport(sourceIdentity.path, saved.canonicalPath)

      t.filePath = saved.canonicalPath
      if (activeId.value === t.id) notifyInsights('onActiveDocChanged')
      t.title = basename(saved.canonicalPath)
      t.canvasRevision = saved.revision
      t.initialContent = content
      t.lastKnownMtime = canvasMtimeMs(saved.revision)
      t.lastKnownHash = saved.revision.sha256
      t.externalState = 'fresh'
      t.externalBannerDismissed = false
      t.pendingExternal = undefined
      await pushRecentFile(saved.canonicalPath)
      await rebindTabPath(id)
    }, newPath)
    return
  }
  const oldPath=t.filePath, epoch=markdownWriteEpoch(oldPath)
  await enqueueMarkdownSave(t,newPath,async()=>{
  if (t.filePath!==oldPath || epoch!==markdownWriteEpoch(oldPath) || isGuestUpdateBusy(oldPath) || isGuestUpdateBusy(newPath)) throw Error('GUEST_TAB_CHANGED')
  await writeMd(newPath, content)
  t.filePath = newPath
  if (activeId.value === t.id) notifyInsights('onActiveDocChanged')
  t.title = basename(newPath)
  t.initialContent = content
  // Re-classify in case user changed extension
  const cls = classifyPath(newPath)
  if (cls) {
    t.kind = cls.kind
    t.language = cls.language
  } else {
    console.warn(`[saveAs] unrecognised extension; retained old kind: ${newPath}`)
  }
  await pushRecentFile(newPath)
  setRecentMode(modeKeyFor(newPath), t.mode).catch((e) => console.warn(e))
  await recordOurWrite(t)
  await rebindTabPath(id)
  if (newPath.endsWith('.md')) {
    void maybeAutoRefresh(newPath)
  }
  return newPath
  })
}

/**
 * Write an independent Canvas copy without rebinding the open tab. This is
 * the mobile "Save As" semantic: the document picker exports bytes, while
 * the current tab keeps its path, revision, dirty baseline and UI session.
 */
export async function exportCanvasCopy(id: string, newPath: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || t.kind !== 'canvas' || isManagedMemoryTab(t)) return
  if (!/\.canvas$/i.test(newPath)) {
    throw new Error('Canvas documents must be exported with a .canvas extension')
  }
  const content = t.currentContent
  const targetPath = newPath
  await enqueueCanvasOperation(t, async (sourceIdentity) => {
    const { canvasDocumentCreate, canvasDocumentProbe, canvasDocumentSave } = await import('./canvas/io')
    const probe = await canvasDocumentProbe(targetPath)
    if (probe.canonicalPath === sourceIdentity.path) {
      throw new Error('Choose a different path when exporting a Canvas copy')
    }
    if (probe.kind === 'missing') await canvasDocumentCreate(targetPath, content)
    else await canvasDocumentSave(targetPath, content, probe.revision)
  }, newPath)
}

export type DirtyChoice = 'save' | 'discard' | 'cancel'

export async function closeTab(
  id: string,
  confirm: (name: string) => Promise<DirtyChoice>,
): Promise<boolean> {
  const idx = tabs.findIndex((t) => t.id === id)
  if (idx < 0) return false
  const tab = tabs[idx]
  if (isGuestUpdateBusy(tab.filePath)) return false
  const session = fileEditorSession(id), identity = session?.baselineIdentity
  let discard = false
  if (fileEditorSession(id) || activeId.value === id) await flushMountedDocument(id)
  if (isDirty(id)) {
    if (!tab.filePath) {
      // ── UNTITLED dirty file ──────────────────────────────────────────────
      // Go straight to the native NSSavePanel (no pre-ask).
      const { pickSaveCanvasFile, pickSaveFile } = await import('./dialogs')
      const p = tab.kind === 'canvas'
        ? await pickSaveCanvasFile('untitled.canvas')
        : await pickSaveFile()       // resolves to Documents/untitled.md
      if (p) {
        await saveAs(id, p)                // save to chosen path, then close
      } else {
        // User cancelled the save panel – offer discard
        const { ask } = await import('@tauri-apps/plugin-dialog')
        const doClose = await ask(t('dialog.discard.message'), {
          title: 'note.md',
          kind: 'warning',
          okLabel: t('dialog.dontSave'),
          cancelLabel: t('common.cancel'),
        })
        if (!doClose) return false
        discard = true
      }
    } else {
      // ── NAMED dirty file ─────────────────────────────────────────────────
      // Step 1: offer to save to the SAME path (not a "Save As" panel)
      const choice = await confirm(basename(tab.filePath))  // uses confirmDirtyClose
      if (choice === 'cancel') return false
      if (choice === 'save') {
        await saveTab(id)                   // saves to existing path, no dialog
      }
      discard = choice === 'discard'
    }
  }
  if (isGuestUpdateBusy(tab.filePath)) return false
  await closeFileEditorSession(id, !discard && session && identity ? { session, identity, raw: tab.initialContent } : undefined)
  await closeSumiOwner(id)
  tabs.splice(idx, 1)
  resetFileViewSelection(id)
  await stopWatchingTab(id)
  if (tab.kind === 'canvas') {
    const { releaseCanvasUiSession } = await import('./canvas/session')
    releaseCanvasUiSession(id)
  }
  if (activeId.value === id) {
    activeId.value = tabs[idx]?.id ?? tabs[idx - 1]?.id ?? null
    notifyInsights('onActiveDocChanged')
  }
  return true
}

/** Settle documents before changing the application's Vault root. Saved ordinary
 * tabs keep their absolute paths; only explicitly discarded drafts are closed. */
export async function prepareVaultChange(
  confirm: (name: string) => Promise<DirtyChoice>,
): Promise<boolean> {
  const ids = tabs.map(tab => tab.id)
  for (const id of ids) {
    await waitForMarkdownSaves(id)
    let tab = tabs.find(item => item.id === id)
    if (!tab) continue
    if (isGuestUpdateBusy(tab.filePath)) return false
    await flushMountedDocument(id)
    tab = tabs.find(item => item.id === id)
    if (!tab || !isDirty(id)) continue
    if (!tab.filePath) {
      if (!await closeTab(id, confirm)) return false
      continue
    }
    const choice = await confirm(basename(tab.filePath))
    if (choice === 'cancel') return false
    if (choice === 'discard') {
      if (!await closeTab(id, async () => 'discard')) return false
    } else {
      await saveTab(id)
      if (isDirty(id)) return false
    }
  }
  // A new edit/tab while the native prompt was open invalidates this attempt.
  return tabs.every(tab => ids.includes(tab.id) && !isDirty(tab.id) && !isGuestUpdateBusy(tab.filePath))
}

/** Close a stable tab-id snapshot in order, preserving closeTab's dirty-file
 * prompts. Cancelling any one close leaves that tab and every later tab open. */
export async function closeTabs(
  ids: readonly string[],
  confirm: (name: string) => Promise<DirtyChoice>,
): Promise<boolean> {
  for (const id of [...ids]) {
    if (!tabs.some((tab) => tab.id === id)) continue
    if (!await closeTab(id, confirm)) return false
  }
  return true
}

/**
 * After a write that we initiated, capture the post-write mtime and hash so
 * the imminent watcher echo (or focus-poll re-stat) can be recognised as our
 * own and ignored. Also resets externalState back to 'fresh'.
 *
 * Exported so the autosave loop can call it after each silent write — without
 * this, every autosave would race the watcher and show a phantom external-
 * change banner while the user is still typing.
 */
export async function recordOurWrite(t: Tab, content = t.currentContent): Promise<void> {
  const wasDeleted = t.externalState === 'deleted'
  const path = t.filePath
  const [stat, hash] = await Promise.all([statFile(path), sha256Hex(content)])
  if (t.filePath !== path) return
  t.lastKnownMtime = stat?.mtime ?? Date.now()
  t.lastKnownHash = hash
  t.externalState = 'fresh'
  t.externalBannerDismissed = false
  t.pendingExternal = undefined
  // Recreate-on-Save: the original FSEvents subscription may be dead after
  // an external delete. Rebind so future external changes still notify us.
  if (wasDeleted) await rebindTabPath(t.id)
}

/**
 * Discard local edits and replace the buffer with whatever the watcher last
 * read from disk (`pendingExternal`). Clears banner state.
 *
 * Pre: tab.externalState === 'changed' && tab.pendingExternal != null.
 */
export async function reloadFromDisk(id: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || !t.pendingExternal || isGuestUpdateBusy(t.filePath)) return
  if (sumiOwner(id) || managedSumiTab(t)) {
    await reloadSumiTab(t)
    return
  }
  let p = t.pendingExternal
  if (t.kind === 'canvas') {
    const { canvasDocumentOpen, canvasMtimeMs } = await import('./canvas/io')
    const opened = await canvasDocumentOpen(t.filePath)
    t.canvasRevision = opened.revision
    t.filePath = opened.canonicalPath
    t.title = basename(opened.canonicalPath)
    p = {
      content: opened.text,
      hash: opened.revision.sha256,
      mtime: canvasMtimeMs(opened.revision),
    }
  }
  const session = fileEditorSession(id)
  if (session) {
    await flushMountedDocument(id)
    const installed = session.owner.installBaseline({ documentId: t.filePath, authority: crypto.randomUUID(), raw: p.content })
    if (!installed.ok) throw new Error(installed.reason)
  }
  const oldContent = t.currentContent
  t.initialContent = p.content
  t.currentContent = p.content
  t.lastKnownMtime = p.mtime
  t.lastKnownHash = p.hash
  t.externalState = 'fresh'
  t.externalBannerDismissed = false
  t.pendingExternal = undefined
  // 与 reloadTabFromDisk 一致地广播:OutlineEditor 只在这个事件上重建大纲树,
  // 少了它,横幅上点「重新加载」大纲不会刷新(RichEditor 另有 currentContent
  // 入站 effect 兜底,所以此前只有大纲这条链是断的)。
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('notemd:auto-reloaded', {
      detail: { tabId: t.id, oldContent, newContent: p.content },
    }))
  }
}

/**
 * Write the current buffer to disk, accepting the loss of the external
 * change. Clears banner state.
 */
export async function overwriteOnDisk(id: string): Promise<void> {
  const t = tabs.find((x) => x.id === id)
  if (!t || isReadOnlyTab(t) || isGuestUpdateBusy(t.filePath)) return
  if (fileEditorSession(id) || activeId.value === id) await flushMountedDocument(id)
  if (shouldSkipEmptySave(t)) return
  if (t.kind === 'canvas') {
    await persistCanvasSnapshot(t, t.currentContent, true)
    return
  }
  await persistMarkdownSnapshot(t,t.currentContent)
}

/**
 * Persist one immutable Canvas snapshot through the Rust revision-checked,
 * same-directory atomic writer. The returned revision always tracks the bytes
 * that reached disk; the tab is marked clean only if no newer edit appeared
 * while the async write was in flight.
 */
interface CanvasDocumentIdentity {
  readonly path: string
  readonly revision?: CanvasDiskRevision
}

const canvasSaveQueues = new Map<string, Promise<unknown>>()

function cloneCanvasRevision(revision: CanvasDiskRevision | undefined): CanvasDiskRevision | undefined {
  return revision ? { ...revision } : undefined
}

function sameCanvasRevision(
  left: CanvasDiskRevision | undefined,
  right: CanvasDiskRevision | undefined,
): boolean {
  if (!left || !right) return left === right
  return left.mtimeNs === right.mtimeNs && left.size === right.size && left.sha256 === right.sha256
}

function captureCanvasIdentity(t: Tab): CanvasDocumentIdentity {
  return Object.freeze({ path: t.filePath, revision: cloneCanvasRevision(t.canvasRevision) })
}

function canvasIdentityMatches(t: Tab, identity: CanvasDocumentIdentity): boolean {
  return t.filePath === identity.path && sameCanvasRevision(t.canvasRevision, identity.revision)
}

/** Serialize every Canvas file operation that may change one tab's identity. */
function enqueueCanvasOperation<T>(
  t: Tab,
  run: (identity: CanvasDocumentIdentity) => Promise<T>,
  targetPath = t.filePath,
): Promise<T> {
  const queueKey = t.id
  const sourcePath = t.filePath
  const sourceEpoch = markdownWriteEpoch(sourcePath), targetEpoch = markdownWriteEpoch(targetPath)
  const admitted = !isGuestUpdateBusy(sourcePath) && !isGuestUpdateBusy(targetPath)
  const previous = canvasSaveQueues.get(queueKey)
  const ready = previous ? previous.catch(() => undefined) : Promise.resolve()
  const operation = ready.then(() => {
    if (!admitted || isGuestUpdateBusy(sourcePath) || isGuestUpdateBusy(targetPath)
      || sourceEpoch !== markdownWriteEpoch(sourcePath) || targetEpoch !== markdownWriteEpoch(targetPath)) {
      throw new Error('The file changed before it could be saved')
    }
    return run(captureCanvasIdentity(t))
  })
  const tracked = operation.finally(() => {
    if (canvasSaveQueues.get(queueKey) === tracked) canvasSaveQueues.delete(queueKey)
  })
  canvasSaveQueues.set(queueKey, tracked)
  return tracked
}

export function persistCanvasSnapshot(
  t: Tab,
  content: string,
  force = false,
  expectedPath?: string,
): Promise<CanvasSaveResult | undefined> {
  const immutableExpectedPath = expectedPath
  return enqueueCanvasOperation(t, (identity) => {
    if (immutableExpectedPath !== undefined && (identity.path !== immutableExpectedPath || t.externalState !== 'fresh')) return Promise.resolve(undefined)
    return persistCanvasSnapshotNow(t, identity, content, force)
  })
}

async function persistCanvasSnapshotNow(
  t: Tab,
  identity: CanvasDocumentIdentity,
  content: string,
  force = false,
): Promise<CanvasSaveResult> {
  if (t.kind !== 'canvas' || !identity.path) throw new Error('Canvas save requires a path-backed Canvas tab')
  const {
    canvasDocumentCreate, canvasDocumentProbe, canvasDocumentSave, canvasMtimeMs,
  } = await import('./canvas/io')
  const wasDeleted = t.externalState === 'deleted'
  let saved: CanvasSaveResult
  try {
    if (wasDeleted) {
      saved = await canvasDocumentCreate(identity.path, content)
    } else {
      let revision = identity.revision
      if (!revision) {
        const probe = await canvasDocumentProbe(identity.path)
        if (probe.kind === 'missing') saved = await canvasDocumentCreate(identity.path, content)
        else {
          revision = probe.revision
          saved = await canvasDocumentSave(identity.path, content, revision, force)
        }
      } else {
        saved = await canvasDocumentSave(identity.path, content, revision, force)
      }
    }
  } catch (error) {
    const { asCanvasDocumentError, canvasDocumentOpen, canvasMtimeMs } = await import('./canvas/io')
    const detail = asCanvasDocumentError(error)
    if (detail?.kind === 'conflict' && canvasIdentityMatches(t, identity)) {
      if (detail.actual?.kind === 'missing') {
        t.externalState = 'deleted'
      } else {
        try {
          const disk = await canvasDocumentOpen(identity.path)
          t.externalState = 'changed'
          t.pendingExternal = {
            content: disk.text,
            hash: disk.revision.sha256,
            mtime: canvasMtimeMs(disk.revision),
          }
        } catch { /* preserve the original conflict */ }
      }
      t.externalBannerDismissed = false
    }
    throw error
  }
  // Do not let a completion for an identity that was rebound outside this
  // queue restore the old path/revision over the newer identity.
  if (canvasIdentityMatches(t, identity)) {
    t.canvasRevision = saved.revision
    t.filePath = saved.canonicalPath
    t.title = basename(saved.canonicalPath)
    t.lastKnownMtime = canvasMtimeMs(saved.revision)
    t.lastKnownHash = saved.revision.sha256
    t.externalState = 'fresh'
    t.externalBannerDismissed = false
    t.pendingExternal = undefined
    t.initialContent = content
    if (wasDeleted) await rebindTabPath(t.id)
  }
  return saved
}

export function shouldSkipEmptySave(t: Tab): boolean {
  // 快速笔记草稿预置了 OKF 概念头,所以"空"= 去掉首部 frontmatter 后没有正文。
  return t.skipEmptySave === true && t.currentContent.replace(FM_BLOCK, '').trim().length === 0
}

/** 首部 YAML frontmatter 块(与 share-baker 同一形状)。 */
const FM_BLOCK = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/

/**
 * Hide the banner without resolving the change. State stays non-fresh; the
 * banner reappears on the next external event.
 */
export function dismissExternalBanner(id: string): void {
  const t = tabs.find((x) => x.id === id)
  if (t) t.externalBannerDismissed = true
}
