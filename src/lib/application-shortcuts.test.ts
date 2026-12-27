import { afterEach, describe, expect, it, vi } from 'vitest'
import { applicationShortcut } from './application-shortcuts'
import { hasPrimaryModifier } from './primary-modifier'
const chord = (key: string, flags = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, isComposing: false, repeat: false, defaultPrevented: false, ...flags })
afterEach(() => vi.unstubAllGlobals())
describe('application shortcuts respect the desktop platform', () => {
  it.each([['n','new'],['f','find'],['h','replace'],['o','open'],['s','save'],['w','close'],['/','toggle-mode']])('Linux Ctrl+%s dispatches %s; Super does not', (key, action) => {
    vi.stubGlobal('navigator', { platform: 'Linux x86_64', userAgent: 'Linux' })
    expect(applicationShortcut(chord(key, { ctrlKey: true }))).toBe(action)
    expect(applicationShortcut(chord(key, { metaKey: true }))).toBeNull()
  })
  it('Windows follows Windows conventions: Ctrl+H opens Find & Replace, Win+H and Ctrl+Alt+F do not', () => {
    vi.stubGlobal('navigator', { platform: 'Win32', userAgent: 'Windows NT 10.0' })
    expect(applicationShortcut(chord('h', { ctrlKey: true }))).toBe('replace')
    expect(applicationShortcut(chord('h', { metaKey: true }))).toBeNull()
    expect(applicationShortcut(chord('f', { ctrlKey: true, altKey: true, code: 'KeyF' }))).toBeNull()
  })
  it.each([['f','replace'],['s','save-as'],['b','refresh-blocks']])('Linux Ctrl+Shift+%s has a distinct command', (key, action) => {
    vi.stubGlobal('navigator', { platform: 'Linux', userAgent: 'Linux' })
    expect(applicationShortcut(chord(key, { ctrlKey: true, shiftKey: true }))).toBe(action)
  })
  it.each([{altKey:true},{metaKey:true},{isComposing:true},{keyCode:229},{repeat:true},{defaultPrevented:true},{shiftKey:true}])('does not trigger new-file with extra modifiers or handled input: %j', flags => {
    vi.stubGlobal('navigator', { platform: 'Linux', userAgent: 'Linux' })
    expect(applicationShortcut(chord('n', { ctrlKey: true, ...flags }))).toBeNull()
  })
  it('Apple keeps Command, leaves Cmd+H/Option+H/M/Q to native macOS, and maps Cmd+Option+F to replace', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel', userAgent: 'Macintosh' })
    expect(applicationShortcut(chord('s', { metaKey: true }))).toBe('save')
    expect(applicationShortcut(chord('s', { ctrlKey: true }))).toBeNull()
    expect(hasPrimaryModifier(chord('s', { metaKey: true, ctrlKey: true }))).toBe(false)
    // Native macOS system shortcuts must never be intercepted by frontend window shortcuts.
    expect(applicationShortcut(chord('h', { metaKey: true }))).toBeNull()
    expect(applicationShortcut(chord('h', { metaKey: true, altKey: true }))).toBeNull()
    expect(applicationShortcut(chord('m', { metaKey: true }))).toBeNull()
    expect(applicationShortcut(chord('q', { metaKey: true }))).toBeNull()
    // macOS Find & Replace: Cmd+Option+F (including US layout Option+F -> `ƒ`).
    expect(applicationShortcut(chord('f', { metaKey: true, altKey: true, code: 'KeyF' }))).toBe('replace')
    expect(applicationShortcut(chord('ƒ', { metaKey: true, altKey: true, code: 'KeyF' }))).toBe('replace')
  })
})
