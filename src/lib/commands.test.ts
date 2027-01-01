import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const tab = {
  id: 'canvas-tab',
  kind: 'canvas',
  filePath: '/tmp/board.canvas',
  currentContent: '{"nodes":[],"edges":[]}',
}
let currentTab: typeof tab | null = tab
const saveAs = vi.fn(async () => {})
const exportCanvasCopy = vi.fn(async () => {})
const closeTab = vi.fn(async () => true)
const isIOS = vi.fn(async () => false)
const pickSaveCanvasFile = vi.fn(async () => '/tmp/copy.canvas')
const confirmCanvasSaveAsReferences = vi.fn(async () => true)
const toggleSideView = vi.fn(async () => {})
const openProjectShare = vi.fn()
const closeSettings = vi.fn(() => { uiState.showSettings = false })
const uiState = { showSettings: false, showProjectShare: false, pendingSettingsTab: null as string | null }
const winIsFocused = vi.fn(async () => true)
const winHide = vi.fn(async () => {})
const flushHomeContent = vi.fn(async () => {})

vi.mock('./tabs.svelte', () => ({
  activeTab: () => currentTab,
  saveActive: vi.fn(),
  saveAs,
  exportCanvasCopy,
  openFile: vi.fn(),
  closeTab,
  toggleMode: vi.fn(),
  newCanvas: vi.fn(),
}))

vi.mock('./dialogs', () => ({
  confirmDirtyClose: vi.fn(),
  pickOpenFile: vi.fn(),
  pickSaveCanvasFile,
  pickSaveFile: vi.fn(),
  showError: vi.fn(),
}))

vi.mock('./platform.svelte', () => ({ isIOS }))
vi.mock('./canvas/save-as', () => ({ confirmCanvasSaveAsReferences }))
vi.mock('./share', () => ({
  sharePublishCurrent: vi.fn(), shareUnpublishCurrent: vi.fn(), shareCopyLinkCurrent: vi.fn(),
}))
vi.mock('./print', () => ({ printActiveTab: vi.fn() }))
vi.mock('./sotvault.svelte', () => ({
  syncCurrentToVault: vi.fn(), deviceSourceForVaultPath: vi.fn(), revealVaultSource: vi.fn(),
}))
vi.mock('./side-panel/registry.svelte', () => ({ toggleSideView }))
vi.mock('./ui-state.svelte', () => ({ uiState, openSettings: vi.fn(), closeSettings, openProjectShare }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ isFocused: winIsFocused, hide: winHide }),
}))
vi.mock('./home-content/store.svelte', () => ({ flushHomeContent }))

beforeEach(() => {
  vi.clearAllMocks()
  currentTab = tab
  uiState.showSettings = false
  uiState.showProjectShare = false
  isIOS.mockResolvedValue(false)
  winIsFocused.mockResolvedValue(true)
  winHide.mockResolvedValue(undefined)
  flushHomeContent.mockResolvedValue(undefined)
  pickSaveCanvasFile.mockResolvedValue('/tmp/copy.canvas')
  confirmCanvasSaveAsReferences.mockResolvedValue(true)
})

describe('Canvas Save As command', () => {
  it('exports a copy on iOS without rebinding the current tab', async () => {
    isIOS.mockResolvedValueOnce(true)
    const { cmdSaveAs } = await import('./commands')

    await cmdSaveAs()

    expect(exportCanvasCopy).toHaveBeenCalledWith('canvas-tab', '/tmp/copy.canvas')
    expect(saveAs).not.toHaveBeenCalled()
  })

  it('keeps identity-changing Save As on desktop', async () => {
    const { cmdSaveAs } = await import('./commands')

    await cmdSaveAs()

    expect(saveAs).toHaveBeenCalledWith('canvas-tab', '/tmp/copy.canvas')
    expect(exportCanvasCopy).not.toHaveBeenCalled()
  })
})

describe('Table of contents command', () => {
  it('opens the registered table-of-contents side view', async () => {
    const { dispatch } = await import('./commands')
    await dispatch('toggle-table-of-contents')
    expect(toggleSideView).toHaveBeenCalledWith('table-of-contents')
  })
})


describe('Project sharing command', () => {
  it('opens the host dialog from the native project-share id', async () => {
    const { dispatch } = await import('./commands')
    await dispatch('project-share')
    expect(openProjectShare).toHaveBeenCalledOnce()
  })
  it('does not invoke the unsupported project host on iOS', async () => {
    isIOS.mockResolvedValueOnce(true)
    const { dispatch } = await import('./commands')
    await dispatch('project-share')
    expect(openProjectShare).not.toHaveBeenCalled()
  })
})

describe('Close active command (Cmd/Ctrl+W)', () => {
  it('closes the active tab when a document tab is open', async () => {
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(closeTab).toHaveBeenCalledWith('canvas-tab', expect.any(Function))
    expect(winHide).not.toHaveBeenCalled()
  })

  it('flushes home content and hides the focused main window when on Home', async () => {
    currentTab = null
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(closeTab).not.toHaveBeenCalled()
    expect(flushHomeContent).toHaveBeenCalledOnce()
    expect(winHide).toHaveBeenCalledOnce()
  })

  it('still hides the window if flushHomeContent rejects', async () => {
    currentTab = null
    flushHomeContent.mockRejectedValueOnce(new Error('flush failed'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(winHide).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('does not hide the window on iOS', async () => {
    currentTab = null
    isIOS.mockResolvedValueOnce(true)
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(winIsFocused).not.toHaveBeenCalled()
    expect(winHide).not.toHaveBeenCalled()
  })

  it('does not hide an unfocused main window when a secondary window triggers close-tab', async () => {
    currentTab = null
    winIsFocused.mockResolvedValueOnce(false)
    uiState.showSettings = true
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(closeSettings).not.toHaveBeenCalled()
    expect(flushHomeContent).not.toHaveBeenCalled()
    expect(winHide).not.toHaveBeenCalled()
  })

  it('closes open Preferences or Project Share modal before hiding Home', async () => {
    currentTab = null
    uiState.showSettings = true
    const { cmdCloseActive } = await import('./commands')
    await cmdCloseActive()
    expect(closeSettings).toHaveBeenCalledOnce()
    expect(uiState.showSettings).toBe(false)
    expect(winHide).not.toHaveBeenCalled()

    vi.clearAllMocks()
    winIsFocused.mockResolvedValue(true)
    uiState.showProjectShare = true
    await cmdCloseActive()
    expect(uiState.showProjectShare).toBe(false)
    expect(winHide).not.toHaveBeenCalled()
  })

  it('declares core:window:allow-hide in Tauri default capabilities so win.hide() is permitted', () => {
    const capPath = resolve(process.cwd(), 'src-tauri/capabilities/default.json')
    const cap = JSON.parse(readFileSync(capPath, 'utf8')) as { permissions: unknown[] }
    expect(cap.permissions).toContain('core:window:allow-hide')
  })
})
