const MENU_PREVIEW_SELECTION = 'notemd-preview-selection'

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_PREVIEW_SELECTION,
      title: '用 note.md 预览选中的 Markdown',
      contexts: ['selection'],
    })
  })
}

chrome.runtime.onInstalled.addListener(() => {
  registerContextMenus()
})

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus()
})

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_PREVIEW_SELECTION || !tab?.id) return
  const tabId = tab.id
  const frameId = typeof info.frameId === 'number' ? info.frameId : 0
  try {
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['content/selection-preview.js'],
    })
    await chrome.tabs.sendMessage(
      tabId,
      {
        type: 'notemd:preview-selection',
        fallbackText: info.selectionText ?? '',
      },
      { frameId },
    )
  } catch (err) {
    console.warn('[note.md reader] selection preview failed:', err)
  }
})

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-view') return
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  if (!tab?.id) return
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'notemd:toggle-raw' })
  } catch {
    // Active tab is not a rendered Markdown page.
  }
})

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false

  if (message.type === 'notemd:inject-renderer') {
    const tabId = message.tabId ?? sender.tab?.id
    if (typeof tabId !== 'number') {
      sendResponse({ ok: false, error: 'missing-tab-id' })
      return false
    }
    chrome.scripting
      .executeScript({
        target: { tabId, frameIds: [0] },
        files: ['content/renderer.js'],
      })
      .then(() => sendResponse({ ok: true }))
      .catch(err => sendResponse({ ok: false, error: String(err) }))
    return true
  }

  if (message.type === 'notemd:open-options') {
    chrome.runtime.openOptionsPage()
    sendResponse({ ok: true })
    return false
  }

  if (message.type === 'notemd:is-file-allowed') {
    chrome.extension.isAllowedFileSchemeAccess(allowed => {
      sendResponse({ allowed })
    })
    return true
  }

  return false
})
