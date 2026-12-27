/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, unmount, tick } from 'svelte'
import SourceView from './SourceView.svelte'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null), convertFileSrc: (s: string) => s }))
vi.mock('@tauri-apps/plugin-os', () => ({ platform: () => 'macos', type: () => 'macos' }))
vi.mock('@tauri-apps/plugin-fs', () => ({ exists: async () => false, readTextFile: async () => '', writeTextFile: async () => {} }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: async () => null, save: async () => null }))

afterEach(() => vi.unstubAllGlobals())

describe('SourceView highlight & OS-reserved H shortcuts', () => {
  it('macOS Cmd+H does not highlight; Cmd+Shift+H wraps selection in ^^', async () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh' })
    let latest = 'hello world'
    const target = document.createElement('div')
    document.body.append(target)
    const comp = mount(SourceView, {
      target,
      props: { value: latest, tabId: 'tab-h-mac', oninput: (e: Event) => { latest = (e.target as HTMLTextAreaElement).value } },
    })
    try {
      await tick()
      const ta = target.querySelector('textarea')!
      ta.setSelectionRange(0, 5)

      const cmdH = new KeyboardEvent('keydown', { key: 'h', metaKey: true, bubbles: true, cancelable: true })
      ta.dispatchEvent(cmdH)
      await tick()
      expect(cmdH.defaultPrevented).toBe(false)
      expect(ta.value).toBe('hello world')

      const cmdShiftH = new KeyboardEvent('keydown', { key: 'H', metaKey: true, shiftKey: true, bubbles: true, cancelable: true })
      ta.dispatchEvent(cmdShiftH)
      await tick()
      expect(cmdShiftH.defaultPrevented).toBe(true)
      expect(ta.value).toBe('^^hello^^ world')
    } finally {
      await unmount(comp)
      target.remove()
    }
  })

  it('Windows/Linux Ctrl+H does not highlight; Ctrl+Shift+H wraps selection in ^^', async () => {
    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Windows NT 10.0' })
    let latest = 'hello world'
    const target = document.createElement('div')
    document.body.append(target)
    const comp = mount(SourceView, {
      target,
      props: { value: latest, tabId: 'tab-h-win', oninput: (e: Event) => { latest = (e.target as HTMLTextAreaElement).value } },
    })
    try {
      await tick()
      const ta = target.querySelector('textarea')!
      ta.setSelectionRange(0, 5)

      const ctrlH = new KeyboardEvent('keydown', { key: 'h', ctrlKey: true, bubbles: true, cancelable: true })
      ta.dispatchEvent(ctrlH)
      await tick()
      expect(ctrlH.defaultPrevented).toBe(false)
      expect(ta.value).toBe('hello world')

      const ctrlShiftH = new KeyboardEvent('keydown', { key: 'H', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })
      ta.dispatchEvent(ctrlShiftH)
      await tick()
      expect(ctrlShiftH.defaultPrevented).toBe(true)
      expect(ta.value).toBe('^^hello^^ world')
    } finally {
      await unmount(comp)
      target.remove()
    }
  })
})
