import { t } from './i18n/store.svelte'
import type { Messages } from './i18n/en'
import type { Platform } from './platform.svelte'
import { pushToast } from './toast.svelte'

/** Native OS label key for revealing a file or folder in the file browser. */
export function revealInFileManagerLabelKey(os: Platform): keyof Messages {
  if (os === 'windows') return 'filePath.revealExplorer'
  if (os === 'linux') return 'filePath.revealFileManager'
  return 'folderView.reveal'
}

/** Copy an absolute filesystem path to the clipboard with toast feedback. */
export async function copyAbsolutePath(path: string): Promise<void> {
  if (!path) return
  try {
    const { writeText } = await import('@tauri-apps/plugin-clipboard-manager')
    await writeText(path)
    pushToast({ level: 'success', message: t('filePath.copied'), detail: path })
  } catch (e) {
    pushToast({ level: 'error', message: t('filePath.copyFailed'), detail: String(e) })
  }
}

/** Reveal a file or folder in the native OS file manager with error feedback. */
export async function revealPathInFileManager(path: string): Promise<void> {
  if (!path) return
  try {
    const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
    await revealItemInDir(path)
  } catch (e) {
    pushToast({ level: 'error', message: t('filePath.revealFailed'), detail: String(e) })
  }
}
