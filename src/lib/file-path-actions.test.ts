import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  writeText: vi.fn(async () => {}),
  revealItemInDir: vi.fn(async () => {}),
  pushToast: vi.fn(),
}))

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ writeText: mocks.writeText }))
vi.mock('@tauri-apps/plugin-opener', () => ({ revealItemInDir: mocks.revealItemInDir }))
vi.mock('./toast.svelte', () => ({ pushToast: mocks.pushToast }))

import { i18n } from './i18n/store.svelte'
import {
  copyAbsolutePath,
  revealInFileManagerLabelKey,
  revealPathInFileManager,
} from './file-path-actions'

describe('file-path-actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    i18n.locale = 'zh'
  })

  it('selects OS-native reveal label keys', () => {
    expect(revealInFileManagerLabelKey('macos')).toBe('folderView.reveal')
    expect(revealInFileManagerLabelKey('windows')).toBe('filePath.revealExplorer')
    expect(revealInFileManagerLabelKey('linux')).toBe('filePath.revealFileManager')
    expect(revealInFileManagerLabelKey('unknown')).toBe('folderView.reveal')
  })

  it('copies the absolute path and pushes a success toast', async () => {
    await copyAbsolutePath('/vault/notes/demo.md')
    expect(mocks.writeText).toHaveBeenCalledExactlyOnceWith('/vault/notes/demo.md')
    expect(mocks.pushToast).toHaveBeenCalledWith({
      level: 'success',
      message: '✅ 已复制绝对路径',
      detail: '/vault/notes/demo.md',
    })
  })

  it('reports clipboard write failures via error toast', async () => {
    mocks.writeText.mockRejectedValueOnce(new Error('clipboard locked'))
    await copyAbsolutePath('/vault/notes/demo.md')
    expect(mocks.pushToast).toHaveBeenCalledWith({
      level: 'error',
      message: '❌ 复制路径失败',
      detail: 'Error: clipboard locked',
    })
  })

  it('reveals the file in the OS file manager and reports failures via error toast', async () => {
    await revealPathInFileManager('/vault/notes/demo.md')
    expect(mocks.revealItemInDir).toHaveBeenCalledExactlyOnceWith('/vault/notes/demo.md')
    expect(mocks.pushToast).not.toHaveBeenCalled()

    mocks.revealItemInDir.mockRejectedValueOnce(new Error('No such file'))
    await revealPathInFileManager('/vault/notes/missing.md')
    expect(mocks.pushToast).toHaveBeenCalledWith({
      level: 'error',
      message: '❌ 打开文件位置失败',
      detail: 'Error: No such file',
    })
  })

  it('no-ops on empty paths', async () => {
    await copyAbsolutePath('')
    await revealPathInFileManager('')
    expect(mocks.writeText).not.toHaveBeenCalled()
    expect(mocks.revealItemInDir).not.toHaveBeenCalled()
    expect(mocks.pushToast).not.toHaveBeenCalled()
  })
})
