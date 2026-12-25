import { resolveColorScheme, type ExtensionPreferences } from '../core/preferences'
import { renderMarkdownDocument } from '../core/render'
import { loadPreferences } from '../core/storage'
import { BUILT_IN_THEMES, buildReaderStylesheet } from '../core/themes'

declare global {
  interface Window {
    __NOTEMD_SELECTION_LISTENER__?: boolean
  }
}

const MODAL_HOST_ID = 'notemd-selection-host'

const MODAL_SHELL_CSS = `
.notemd-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 2147483645;
  background: rgba(0, 0, 0, 0.45);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
}
.notemd-modal-card {
  width: min(860px, 100%);
  max-height: 86vh;
  display: flex;
  flex-direction: column;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--notemd-border);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
  background: var(--notemd-bg);
  color: var(--notemd-fg);
}
.notemd-modal-header {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--notemd-border);
  background: var(--notemd-surface);
  font-size: 13px;
}
.notemd-modal-title {
  font-weight: 600;
}
.notemd-modal-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}
.notemd-modal-actions select,
.notemd-modal-actions button {
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--notemd-border);
  background: var(--notemd-bg);
  color: var(--notemd-fg);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.notemd-modal-actions button:hover { background: var(--notemd-chip-bg); }
.notemd-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 28px 32px;
}
.notemd-modal-root {
  min-height: 0 !important;
  background: transparent !important;
}
`

async function openSelectionModal(markdown: string): Promise<void> {
  const existing = document.getElementById(MODAL_HOST_ID)
  if (existing) existing.remove()

  let prefs: ExtensionPreferences = await loadPreferences()
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches

  const host = document.createElement('div')
  host.id = MODAL_HOST_ID
  const shadow = host.attachShadow({ mode: 'open' })

  const styleEl = document.createElement('style')
  const root = document.createElement('div')
  root.className = 'notemd-reader-root notemd-modal-root'

  const backdrop = document.createElement('div')
  backdrop.className = 'notemd-modal-backdrop'

  const card = document.createElement('div')
  card.className = 'notemd-modal-card'
  card.setAttribute('role', 'dialog')
  card.setAttribute('aria-modal', 'true')
  card.setAttribute('aria-label', 'note.md Markdown 预览')

  const header = document.createElement('div')
  header.className = 'notemd-modal-header'
  const title = document.createElement('span')
  title.className = 'notemd-modal-title'
  title.textContent = 'note.md 选中内容预览'

  const actions = document.createElement('div')
  actions.className = 'notemd-modal-actions'

  const themeSelect = document.createElement('select')
  themeSelect.setAttribute('aria-label', '切换主题')
  for (const t of BUILT_IN_THEMES) {
    const opt = document.createElement('option')
    opt.value = t.id
    opt.textContent = t.name
    if (t.id === prefs.theme) opt.selected = true
    themeSelect.append(opt)
  }

  const copyHtmlBtn = document.createElement('button')
  copyHtmlBtn.type = 'button'
  copyHtmlBtn.textContent = '复制 HTML'

  const closeBtn = document.createElement('button')
  closeBtn.type = 'button'
  closeBtn.textContent = '关闭'

  actions.append(themeSelect, copyHtmlBtn, closeBtn)
  header.append(title, actions)

  const body = document.createElement('div')
  body.className = 'notemd-modal-body'
  const article = document.createElement('article')
  article.className = 'moraya-editor'
  body.append(article)

  card.append(header, body)
  backdrop.append(card)
  root.append(backdrop)
  shadow.append(styleEl, root)
  document.documentElement.append(host)

  const katexFontBaseUrl = typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL('assets/fonts')
    : undefined

  let renderedHtml = ''
  function paint(): void {
    const scheme = resolveColorScheme(prefs.appearance, systemDark)
    root.dataset.colorScheme = scheme
    root.dataset.theme = prefs.theme
    const rendered = renderMarkdownDocument(markdown, {
      scheme,
      baseUrl: window.location.href,
      renderMermaid: true,
    })
    renderedHtml = rendered.html
    article.innerHTML = rendered.html
    styleEl.textContent =
      buildReaderStylesheet(prefs, scheme, {
        katexFontBaseUrl,
        includeKatex: rendered.hasMath,
      }) + '\n' + MODAL_SHELL_CSS
  }

  function close(): void {
    window.removeEventListener('keydown', onKeyDown)
    host.remove()
  }

  function onKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
  }

  themeSelect.addEventListener('change', () => {
    prefs = { ...prefs, theme: themeSelect.value as ExtensionPreferences['theme'] }
    paint()
  })

  copyHtmlBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(renderedHtml)
      copyHtmlBtn.textContent = '已复制'
      setTimeout(() => { copyHtmlBtn.textContent = '复制 HTML' }, 1400)
    } catch {
      copyHtmlBtn.textContent = '复制失败'
      setTimeout(() => { copyHtmlBtn.textContent = '复制 HTML' }, 1400)
    }
  })

  closeBtn.addEventListener('click', close)
  backdrop.addEventListener('click', e => {
    if (e.target === backdrop) close()
  })
  window.addEventListener('keydown', onKeyDown)

  paint()
}

if (!window.__NOTEMD_SELECTION_LISTENER__) {
  window.__NOTEMD_SELECTION_LISTENER__ = true
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object' || msg.type !== 'notemd:preview-selection') return false
    // Prefer live DOM selection to preserve original newlines/formatting
    // (Chrome's contextMenus info.selectionText collapses line breaks).
    const liveText = window.getSelection()?.toString() ?? ''
    const source = liveText.trim() ? liveText : String(msg.fallbackText ?? '')
    if (source.trim()) {
      void openSelectionModal(source)
      sendResponse({ ok: true })
    } else {
      sendResponse({ ok: false, error: 'empty-selection' })
    }
    return false
  })
}
