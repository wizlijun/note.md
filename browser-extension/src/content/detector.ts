import { detectRawMarkdownDocument } from '../core/detect'
import { isHostDisabled } from '../core/preferences'
import { loadPreferences } from '../core/storage'

declare global {
  interface Window {
    __NOTEMD_DETECTOR_INSTALLED__?: boolean
    __NOTEMD_READER_MOUNTED__?: boolean
  }
}

async function runDetector(): Promise<void> {
  if (window !== window.top || window.__NOTEMD_DETECTOR_INSTALLED__) return
  window.__NOTEMD_DETECTOR_INSTALLED__ = true

  const detected = detectRawMarkdownDocument(document, window.location.href)
  if (!detected.matched) return

  // Listen for popup status query / manual force-render even if currently disabled.
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false
    if (msg.type === 'notemd:get-status' && !window.__NOTEMD_READER_MOUNTED__) {
      sendResponse({
        isMarkdownPage: true,
        rendered: false,
        rawMode: true,
        isLocalFile: detected.isLocalFile,
        url: window.location.href,
      })
      return false
    }
    if (msg.type === 'notemd:force-render' && !window.__NOTEMD_READER_MOUNTED__) {
      chrome.runtime.sendMessage({ type: 'notemd:inject-renderer' })
      sendResponse({ ok: true })
      return false
    }
    return false
  })

  const prefs = await loadPreferences()
  if (isHostDisabled(prefs, window.location.href)) return

  chrome.runtime.sendMessage({ type: 'notemd:inject-renderer' })
}

void runDetector()
