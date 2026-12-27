import { isApplePlatformSync } from './platform-sync'
import { hasPrimaryModifier } from './primary-modifier'

type KeyEvent = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'repeat' | 'defaultPrevented'> & Partial<Pick<KeyboardEvent, 'keyCode' | 'code'>>
export type ApplicationShortcut = 'new' | 'find' | 'replace' | 'open' | 'save' | 'save-as' | 'close' | 'toggle-mode' | 'refresh-blocks'

/**
 * Window commands follow desktop OS conventions:
 * - macOS: Command primary modifier; `Cmd+Option+F` opens Find & Replace;
 *   `Cmd+H` / `Cmd+Option+H` / `Cmd+M` / `Cmd+Q` are reserved for native Cocoa menu items.
 * - Windows / Linux: Control primary modifier; `Ctrl+H` opens Find & Replace.
 */
export function applicationShortcut(event: KeyEvent): ApplicationShortcut | null {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || !hasPrimaryModifier(event)) return null
  const isApple = isApplePlatformSync()
  const key = event.key.toLowerCase()
  if (event.altKey) {
    // macOS Find & Replace: Cmd+Option+F (Option+F produces `ƒ` in event.key on US layouts).
    if (isApple && !event.shiftKey && (key === 'f' || event.code === 'KeyF')) return 'replace'
    return null
  }
  if (event.shiftKey) {
    if (key === 'f') return 'replace'
    if (key === 's') return 'save-as'
    if (key === 'b') return 'refresh-blocks'
    return null
  }
  switch (key) {
    case 'n': return 'new'
    case 'f': return 'find'
    case 'h': return isApple ? null : 'replace'
    case 'o': return 'open'
    case 's': return 'save'
    case 'w': return 'close'
    case '/': return 'toggle-mode'
    default: return null
  }
}
