// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { history } from 'prosemirror-history'
import { ReplaceStep, AttrStep } from 'prosemirror-transform'
import { createSchema } from '@moraya/core'
import { BrowserMediaResolver } from '@moraya/core/adapters/browser-media-resolver'
import { Plugin, type Transaction } from 'prosemirror-state'
import { withBlockIdentitySchema, BLOCK_ID_ATTR } from './identity'
import { createFileController } from './file-controller'
import { sha256Sync } from '../lib/share-merge/hash'
import * as hashModule from '../lib/share-merge/hash'
import { tabs, activeId, isDirty, setContent } from '../lib/tabs.svelte'
import { mountRichEditor } from '../lib/editor-bridge'
import { fileEditorSession, closeFileEditorSession, captureFileSave } from '../lib/file-editor-sessions'
import { recoveryFromSnapshot } from './file-recovery'

function makeController(raw: string, strictValidate: boolean, extraPlugins: Plugin[] = []) {
  let idN = 0
  const ids = { blockId: () => `b${++idN}`, lineage: () => `l${++idN}`, tableId: () => `t${++idN}` }
  const schema = withBlockIdentitySchema(createSchema({ mediaResolver: new BrowserMediaResolver() }))
  return createFileController({
    raw,
    authority: 'p1-1-test',
    schema,
    ids,
    plugins: [history(), ...extraPlugins],
    strictValidate,
  })
}

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  for (const tab of [...tabs]) {
    await closeFileEditorSession(tab.id).catch(() => {})
  }
  tabs.splice(0)
  activeId.value = null
  document.body.replaceChildren()
})

describe('P1-1: lazy FileState.sourceHash & history invariants', () => {
  it('defers full-document sha256Sync during continuous typing and computes exact hash on demand', () => {
    const raw = '# Title\n\n' + 'Paragraph content for lazy hash verification. '.repeat(40) + '\n'
    const shaSpy = vi.spyOn(hashModule, 'sha256Sync')
    const ctrl = makeController(raw, false)
    // Initial construction without recovery should not hash the full document.
    expect(shaSpy.mock.calls.filter(([s]) => s.length > 100)).toHaveLength(0)

    for (let i = 0; i < 15; i++) {
      expect(ctrl.dispatch(ctrl.state.tr.insertText('a', 12 + i))).toBe(true)
    }
    // During continuous text typing, only tiny lazy:<lineage>:<len> strings are hashed, never the full doc.
    const fullDocHashesDuringTyping = shaSpy.mock.calls.filter(([s]) => s.length > 100)
    expect(fullDocHashesDuringTyping).toHaveLength(0)

    // Reading snapshot.sourceHash or recoveryFromSnapshot computes & caches the real SHA-256.
    const snap = ctrl.snapshot()
    const expectedHash = sha256Sync(snap.raw)
    shaSpy.mockClear()
    expect(snap.sourceHash).toBe(expectedHash)
    expect(shaSpy).toHaveBeenCalledTimes(1)
    // Second read hits WeakMap cache with zero extra sha256Sync work.
    expect(ctrl.snapshot().sourceHash).toBe(expectedHash)
    expect(recoveryFromSnapshot(snap).sourceHash).toBe(expectedHash)
    expect(shaSpy).toHaveBeenCalledTimes(1)
  })

  it('preserves full undo/redo across lazy history steps and structural binding changes', () => {
    const initial = 'Alpha\n\nBeta\n'
    const ctrl = makeController(initial, false)
    // Inline typing (lazy hash)
    expect(ctrl.dispatch(ctrl.state.tr.insertText('1', 2))).toBe(true)
    expect(ctrl.dispatch(ctrl.state.tr.insertText('2', 3))).toBe(true)
    expect(ctrl.snapshot().raw).toBe('A12lpha\n\nBeta\n')
    // Undo & redo
    expect(ctrl.runHistory('undo', true)).toBe(true)
    expect(ctrl.snapshot().raw).toBe(initial)
    expect(ctrl.runHistory('redo', true)).toBe(true)
    expect(ctrl.snapshot().raw).toBe('A12lpha\n\nBeta\n')
    // Structural replaceSource (real hash) + undo + redo
    const replaced = ctrl.replaceSource({
      expectedGeneration: ctrl.snapshot().generation,
      value: 'Alpha\n\nGamma\n\nDelta\n',
    })
    expect(replaced.ok).toBe(true)
    expect(ctrl.snapshot().bindings.length).toBe(3)
    expect(ctrl.runHistory('undo', true)).toBe(true)
    expect(ctrl.snapshot().raw).toBe('A12lpha\n\nBeta\n')
    expect(ctrl.snapshot().bindings.length).toBe(2)
    expect(ctrl.runHistory('redo', true)).toBe(true)
    expect(ctrl.snapshot().raw).toBe('Alpha\n\nGamma\n\nDelta\n')
    expect(ctrl.snapshot().sourceHash).toBe(sha256Sync('Alpha\n\nGamma\n\nDelta\n'))
  })
})

describe('P1-1: production localized validation parity & tamper resistance', () => {
  it('produces identical results in strict and production modes across typing, undo/redo, and tables', () => {
    const raw = '# Head\n\nHello world\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n'
    const strict = makeController(raw, true)
    const prod = makeController(raw, false)

    for (const ch of ['!', '?', ' ']) {
      const sTr = strict.state.tr.insertText(ch, 12)
      const pTr = prod.state.tr.insertText(ch, 12)
      expect(strict.dispatch(sTr)).toBe(true)
      expect(prod.dispatch(pTr)).toBe(true)
      expect(prod.snapshot().raw).toBe(strict.snapshot().raw)
      expect(prod.snapshot().sourceHash).toBe(strict.snapshot().sourceHash)
      expect(prod.snapshot().bindings.map(b => b.rootOrdinal)).toEqual(strict.snapshot().bindings.map(b => b.rootOrdinal))
    }

    expect(strict.runHistory('undo', true)).toBe(true)
    expect(prod.runHistory('undo', true)).toBe(true)
    expect(prod.snapshot().raw).toBe(strict.snapshot().raw)
    expect(prod.snapshot().raw).toBe(raw)
    expect(prod.snapshot().sourceHash).toBe(strict.snapshot().sourceHash)
  })

  it('rejects step payload tampering between filterTransaction and apply in production mode', () => {
    let tampered = false
    const saboteur = new Plugin({
      filterTransaction(tr: Transaction) {
        if (!tampered && tr.steps.length > 0 && tr.steps[0] instanceof ReplaceStep) {
          tampered = true
          // Mutate ReplaceStep.from after file controller's filterTransaction sealed it.
          ;(tr.steps[0] as unknown as { from: number }).from += 1
        }
        return true
      },
    })
    const ctrl = makeController('Hello world\n', false, [saboteur])
    expect(ctrl.dispatch(ctrl.state.tr.insertText('X', 2))).toBe(false)
    expect(ctrl.snapshot().raw).toBe('Hello world\n')
  })

  it('rejects forged cdrBlockId AttrStep in production mode', () => {
    const ctrl = makeController('Hello world\n', false)
    const forged = ctrl.state.tr.step(new AttrStep(0, BLOCK_ID_ATTR, 'forged-id'))
    expect(ctrl.dispatch(forged)).toBe(false)
    expect(ctrl.snapshot().bindings[0].id).not.toBe('forged-id')
  })
})

describe('P1-1: editor-bridge instant dirtyTick, 200ms debounce, and lossless sync flush', () => {
  it('marks tab dirty immediately via dirtyTick while debouncing onChange/currentContent by 200ms', async () => {
    vi.useFakeTimers()
    const target = document.createElement('div')
    document.body.append(target)
    const tab = {
      id: 'p1-1-debounce',
      filePath: '/vault/debounce.md',
      title: 'debounce.md',
      kind: 'markdown' as const,
      mode: 'rich' as const,
      currentContent: 'Hello\n',
      initialContent: 'Hello\n',
      externalState: 'fresh' as const,
      externalBannerDismissed: false,
      lastKnownMtime: 0,
      lastKnownHash: '',
    }
    tabs.push(tab)
    const liveTab = tabs[tabs.length - 1]
    activeId.value = liveTab.id

    const published: string[] = []
    const editor = await mountRichEditor(
      target,
      liveTab.currentContent,
      (md) => {
        published.push(md)
        setContent(liveTab.id, md)
      },
      undefined,
      new BrowserMediaResolver(),
      false,
      { tab: liveTab, plugins: [] },
    )

    // Burst 5 keystrokes within 50ms.
    for (let i = 0; i < 5; i++) {
      editor.view.dispatch(editor.view.state.tr.insertText(String(i), 6 + i))
      await Promise.resolve()
      vi.advanceTimersByTime(10)
    }

    // Immediate O(1) dirty signal is active, but heavy onChange / tab.currentContent has NOT fired yet.
    expect(isDirty(liveTab.id)).toBe(true)
    expect(liveTab.dirtyTick).toBeGreaterThanOrEqual(5)
    expect(published).toEqual([])
    expect(liveTab.currentContent).toBe('Hello\n')

    // After 200ms idle, exactly ONE coalesced onChange pushes full content.
    vi.advanceTimersByTime(210)
    expect(published).toEqual(['Hello01234\n'])
    expect(liveTab.currentContent).toBe('Hello01234\n')
    expect(isDirty(liveTab.id)).toBe(true)

    editor.destroy()
  })

  it('clears dirtyHint immediately when user undoes back to initialContent before 200ms', async () => {
    vi.useFakeTimers()
    const target = document.createElement('div')
    document.body.append(target)
    const tab = {
      id: 'p1-1-undo-clean',
      filePath: '/vault/undo.md',
      title: 'undo.md',
      kind: 'markdown' as const,
      mode: 'rich' as const,
      currentContent: 'Clean\n',
      initialContent: 'Clean\n',
      externalState: 'fresh' as const,
      externalBannerDismissed: false,
      lastKnownMtime: 0,
      lastKnownHash: '',
    }
    tabs.push(tab)
    activeId.value = tab.id

    const published: string[] = []
    const editor = await mountRichEditor(
      target,
      tab.currentContent,
      (md) => {
        published.push(md)
        setContent(tab.id, md)
      },
      undefined,
      new BrowserMediaResolver(),
      false,
      { tab, plugins: [] },
    )
    const session = fileEditorSession(tab.id)!

    editor.view.dispatch(editor.view.state.tr.insertText('!', 6))
    await Promise.resolve()
    expect(isDirty(tab.id)).toBe(true)

    expect(session.owner.undo()).toBe(true)
    await Promise.resolve()
    expect(isDirty(tab.id)).toBe(false)

    vi.advanceTimersByTime(250)
    expect(published).toEqual([])
    expect(isDirty(tab.id)).toBe(false)

    editor.destroy()
  })

  it('flushes pending debounced edits synchronously on owner.flush, mode switch, destroy, and baseline reload with zero dropped chars', async () => {
    vi.useFakeTimers()
    const target = document.createElement('div')
    document.body.append(target)
    const tab = {
      id: 'p1-1-lossless',
      filePath: '/vault/lossless.md',
      title: 'lossless.md',
      kind: 'markdown' as const,
      mode: 'rich' as const,
      currentContent: 'Start\n',
      initialContent: 'Start\n',
      externalState: 'fresh' as const,
      externalBannerDismissed: false,
      lastKnownMtime: 0,
      lastKnownHash: '',
    }
    tabs.push(tab)
    const liveTab = tabs[tabs.length - 1]
    activeId.value = liveTab.id

    const published: string[] = []
    const editor = await mountRichEditor(
      target,
      liveTab.currentContent,
      (md) => {
        published.push(md)
        setContent(liveTab.id, md)
      },
      undefined,
      new BrowserMediaResolver(),
      false,
      { tab: liveTab, plugins: [] },
    )
    const session = fileEditorSession(liveTab.id)!

    // 1. Type and immediately flush (simulates Cmd+S / saveTab / tab switch before 200ms).
    editor.view.dispatch(editor.view.state.tr.insertText('A', 6))
    await session.owner.flush()
    expect(liveTab.currentContent).toBe('StartA\n')
    expect(captureFileSave(liveTab.id, liveTab.currentContent)?.snapshot.raw).toBe('StartA\n')

    // 2. Type and immediately switch mode Rich -> Source (calls owner.flush internally).
    editor.view.dispatch(editor.view.state.tr.insertText('B', 7))
    expect(await session.setMode('source')).toBe(true)
    expect(liveTab.currentContent).toBe('StartAB\n')
    expect(await session.setMode('rich')).toBe(true)

    // 3. External baseline reload to new content, then edit back to previous string -> must still publish!
    const installed = session.owner.installBaseline({
      documentId: liveTab.filePath,
      authority: 'external-reload',
      raw: 'External\n',
    })
    expect(installed.ok).toBe(true)
    liveTab.initialContent = 'External\n'
    liveTab.currentContent = 'External\n'

    // Edit to 'StartAB\n' (matches old lastPublishedRaw from prior baseline) and destroy before 200ms.
    const restored = session.owner.restoreContent('StartAB\n')
    expect(restored.ok).toBe(true)
    editor.destroy()
    expect(liveTab.currentContent).toBe('StartAB\n')
    expect(published[published.length - 1]).toBe('StartAB\n')
  })

  it('handles concurrent burst edits + autosave without calling captureFileSave during typing and flushes all edits cleanly', async () => {
    vi.useFakeTimers()
    const target = document.createElement('div')
    document.body.append(target)
    const tab = {
      id: 'p1-1-concurrent-autosave',
      filePath: '/vault/concurrent.md',
      title: 'concurrent.md',
      kind: 'markdown' as const,
      mode: 'rich' as const,
      currentContent: 'Base\n',
      initialContent: 'Base\n',
      externalState: 'fresh' as const,
      externalBannerDismissed: false,
      lastKnownMtime: 0,
      lastKnownHash: '',
    }
    tabs.push(tab)
    const liveTab = tabs[tabs.length - 1]
    activeId.value = liveTab.id

    const editor = await mountRichEditor(
      target,
      liveTab.currentContent,
      (md) => setContent(liveTab.id, md),
      undefined,
      new BrowserMediaResolver(),
      false,
      { tab: liveTab, plugins: [] },
    )
    const session = fileEditorSession(liveTab.id)!
    const shaSpy = vi.spyOn(hashModule, 'sha256Sync')

    // Interleave rapid edits and an explicit flush mid-burst (concurrent save/switch).
    editor.view.dispatch(editor.view.state.tr.insertText('1', 5))
    await Promise.resolve()
    editor.view.dispatch(editor.view.state.tr.insertText('2', 6))
    await Promise.resolve()
    expect(isDirty(liveTab.id)).toBe(true)
    // No full-doc SHA-256 during typing burst before save/flush.
    expect(shaSpy.mock.calls.filter(([s]) => s === 'Base12\n')).toHaveLength(0)

    // Mid-burst synchronous flush captures exact 'Base12\n'.
    await session.owner.flush()
    expect(liveTab.currentContent).toBe('Base12\n')

    // Continuing edits after flush still mark dirty immediately and flush on debounce.
    editor.view.dispatch(editor.view.state.tr.insertText('3', 7))
    await Promise.resolve()
    expect(isDirty(liveTab.id)).toBe(true)
    expect(liveTab.currentContent).toBe('Base12\n')
    vi.advanceTimersByTime(210)
    expect(liveTab.currentContent).toBe('Base123\n')
    expect(captureFileSave(liveTab.id, liveTab.currentContent)?.snapshot.sourceHash).toBe(sha256Sync('Base123\n'))

    editor.destroy()
  })
})
