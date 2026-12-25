import { detectRawMarkdownDocument } from '../core/detect'
import {
  DEFAULT_PREFERENCES,
  isHostDisabled,
  resolveColorScheme,
  type ColorScheme,
  type ExtensionPreferences,
  type ThemeId,
} from '../core/preferences'
import { renderMarkdownDocument, type RenderedMarkdown } from '../core/render'
import { loadPreferences, savePreferences, subscribePreferences } from '../core/storage'
import { BUILT_IN_THEMES, buildReaderStylesheet } from '../core/themes'

declare global {
  interface Window {
    __NOTEMD_READER_MOUNTED__?: boolean
  }
}

const HOST_ID = 'notemd-reader-host'

function fileDisplayLabel(href: string): string {
  try {
    const url = new URL(href)
    const parts = url.pathname.split('/').filter(Boolean)
    const last = parts[parts.length - 1] || url.hostname || href
    return decodeURIComponent(last)
  } catch {
    return href
  }
}

async function mountReader(): Promise<void> {
  if (window.__NOTEMD_READER_MOUNTED__) return
  const detected = detectRawMarkdownDocument(document, window.location.href)
  if (!detected.matched || !detected.preElement) return
  window.__NOTEMD_READER_MOUNTED__ = true

  const pre = detected.preElement
  const isLocalFile = detected.isLocalFile
  let rawSource = detected.source
  let rawMode = false
  let popoverOpen = false
  let prefs: ExtensionPreferences = await loadPreferences()
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
  let currentScheme: ColorScheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
  let lastRendered: RenderedMarkdown | null = null
  let refreshTimer: ReturnType<typeof setInterval> | null = null

  const origHtmlMargin = document.documentElement.style.margin
  const origBodyMargin = document.body.style.margin
  const origBodyPadding = document.body.style.padding
  const origTitle = document.title

  const host = document.createElement('div')
  host.id = HOST_ID
  const shadow = host.attachShadow({ mode: 'open' })

  const styleEl = document.createElement('style')
  const rootEl = document.createElement('div')
  rootEl.className = 'notemd-reader-root'

  const layoutEl = document.createElement('div')
  layoutEl.className = 'notemd-layout'

  const tocAside = document.createElement('aside')
  tocAside.className = 'notemd-toc'
  tocAside.setAttribute('aria-label', '文档目录')

  const mainEl = document.createElement('main')
  mainEl.className = 'notemd-main'
  const shellEl = document.createElement('div')
  shellEl.className = 'notemd-shell'
  const metaHeader = document.createElement('header')
  metaHeader.className = 'notemd-doc-meta'
  const metaPath = document.createElement('span')
  metaPath.className = 'notemd-doc-meta-path'
  metaPath.textContent = fileDisplayLabel(window.location.href)
  metaPath.title = window.location.href
  const metaBadge = document.createElement('span')
  metaBadge.textContent = isLocalFile ? '本地 Markdown' : 'note.md Reader'
  metaHeader.append(metaPath, metaBadge)

  const articleEl = document.createElement('article')
  articleEl.className = 'moraya-editor'
  shellEl.append(metaHeader, articleEl)
  mainEl.append(shellEl)
  layoutEl.append(tocAside, mainEl)

  // Floating toolbar
  const toolbarEl = document.createElement('div')
  toolbarEl.className = 'notemd-toolbar'
  toolbarEl.setAttribute('role', 'toolbar')
  toolbarEl.setAttribute('aria-label', 'note.md 阅读工具栏')

  const tocBtn = document.createElement('button')
  tocBtn.type = 'button'
  tocBtn.className = 'notemd-tb-btn'
  tocBtn.textContent = '目录'

  const rawBtn = document.createElement('button')
  rawBtn.type = 'button'
  rawBtn.className = 'notemd-tb-btn'
  rawBtn.textContent = '源码'
  rawBtn.title = '切换渲染 / 源码视图 (Alt+M)'

  const styleBtn = document.createElement('button')
  styleBtn.type = 'button'
  styleBtn.className = 'notemd-tb-btn'
  styleBtn.textContent = '外观'

  const copyBtn = document.createElement('button')
  copyBtn.type = 'button'
  copyBtn.className = 'notemd-tb-btn'
  copyBtn.textContent = '复制'
  copyBtn.title = '复制 Markdown 原文'

  const sep = document.createElement('span')
  sep.className = 'notemd-tb-sep'
  toolbarEl.append(tocBtn, rawBtn, sep, styleBtn, copyBtn)

  const popoverEl = document.createElement('div')
  popoverEl.className = 'notemd-popover'
  popoverEl.hidden = true

  const noteTipEl = document.createElement('div')
  noteTipEl.className = 'notemd-note-tip'
  noteTipEl.hidden = true

  rootEl.append(layoutEl, toolbarEl, popoverEl, noteTipEl)
  shadow.append(styleEl, rootEl)
  document.body.append(host)

  const katexFontBaseUrl = typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL('assets/fonts')
    : undefined

  function applyBodyMode(): void {
    if (rawMode) {
      host.style.display = 'block'
      layoutEl.style.display = 'none'
      popoverEl.hidden = true
      popoverOpen = false
      styleBtn.setAttribute('aria-pressed', 'false')
      pre.hidden = false
      pre.style.display = ''
      document.documentElement.style.margin = origHtmlMargin
      document.body.style.margin = origBodyMargin
      document.body.style.padding = origBodyPadding
      rawBtn.textContent = '渲染'
      rawBtn.setAttribute('aria-pressed', 'true')
      tocBtn.hidden = true
      styleBtn.hidden = true
    } else {
      host.style.display = 'block'
      layoutEl.style.display = 'flex'
      pre.hidden = true
      pre.style.display = 'none'
      document.documentElement.style.margin = '0'
      document.body.style.margin = '0'
      document.body.style.padding = '0'
      rawBtn.textContent = '源码'
      rawBtn.setAttribute('aria-pressed', 'false')
      tocBtn.hidden = false
      styleBtn.hidden = false
    }
  }

  function renderToc(rendered: RenderedMarkdown): void {
    tocAside.innerHTML = ''
    if (rendered.toc.length === 0) {
      tocAside.hidden = true
      tocBtn.setAttribute('aria-pressed', 'false')
      tocBtn.disabled = true
      tocBtn.style.opacity = '0.45'
      return
    }
    tocBtn.disabled = false
    tocBtn.style.opacity = ''
    tocAside.hidden = !prefs.tocOpen
    tocBtn.setAttribute('aria-pressed', String(prefs.tocOpen))

    const title = document.createElement('div')
    title.className = 'notemd-toc-title'
    title.textContent = '目录'
    const ul = document.createElement('ul')
    ul.className = 'notemd-toc-list'

    for (const item of rendered.toc) {
      const li = document.createElement('li')
      li.className = 'notemd-toc-item'
      li.dataset.level = String(item.level)
      const a = document.createElement('a')
      a.href = `#${item.id}`
      a.textContent = item.text
      a.title = item.text
      a.addEventListener('click', e => {
        e.preventDefault()
        const target = articleEl.querySelector(`#${CSS.escape(item.id)}`)
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' })
          for (const link of ul.querySelectorAll('a.active')) link.classList.remove('active')
          a.classList.add('active')
        }
      })
      li.append(a)
      ul.append(li)
    }
    tocAside.append(title, ul)
  }

  function updateStyles(): void {
    currentScheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
    rootEl.dataset.colorScheme = currentScheme
    rootEl.dataset.theme = prefs.theme
    styleEl.textContent = buildReaderStylesheet(prefs, currentScheme, {
      katexFontBaseUrl,
      includeKatex: lastRendered?.hasMath ?? true,
    })
  }

  function renderContent(): void {
    const prevScheme = currentScheme
    currentScheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
    const rendered = renderMarkdownDocument(rawSource, {
      scheme: currentScheme,
      baseUrl: window.location.href,
      renderMermaid: true,
    })
    lastRendered = rendered
    articleEl.innerHTML = rendered.html
    document.title = rendered.title ? `${rendered.title} — note.md` : (origTitle || fileDisplayLabel(window.location.href))
    updateStyles()
    renderToc(rendered)
    void prevScheme
  }

  function renderPopover(): void {
    popoverEl.innerHTML = ''

    // Theme selector
    const themeGroup = document.createElement('div')
    themeGroup.className = 'notemd-pop-group'
    themeGroup.innerHTML = `<div class="notemd-pop-label"><span>主题</span><span>${BUILT_IN_THEMES.find(t => t.id === prefs.theme)?.name ?? prefs.theme}</span></div>`
    const themeSeg = document.createElement('div')
    themeSeg.className = 'notemd-seg'
    for (const theme of BUILT_IN_THEMES) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = theme.name
      if (prefs.theme === theme.id) b.className = 'active'
      b.addEventListener('click', () => void updatePref({ theme: theme.id as ThemeId }))
      themeSeg.append(b)
    }
    themeGroup.append(themeSeg)

    // Appearance selector
    const appGroup = document.createElement('div')
    appGroup.className = 'notemd-pop-group'
    appGroup.innerHTML = `<div class="notemd-pop-label"><span>外观</span></div>`
    const appSeg = document.createElement('div')
    appSeg.className = 'notemd-seg'
    for (const [mode, label] of [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']] as const) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      if (prefs.appearance === mode) b.className = 'active'
      b.addEventListener('click', () => void updatePref({ appearance: mode }))
      appSeg.append(b)
    }
    appGroup.append(appSeg)

    // Font size slider
    const fontGroup = document.createElement('div')
    fontGroup.className = 'notemd-pop-group'
    fontGroup.innerHTML = `<div class="notemd-pop-label"><span>正文字号</span><strong>${prefs.fontSize}px</strong></div>`
    const fontWrap = document.createElement('div')
    fontWrap.className = 'notemd-stepper'
    const fontRange = document.createElement('input')
    fontRange.type = 'range'
    fontRange.min = '13'
    fontRange.max = '22'
    fontRange.step = '1'
    fontRange.value = String(prefs.fontSize)
    fontRange.addEventListener('input', () => void updatePref({ fontSize: Number(fontRange.value) }))
    fontWrap.append(fontRange)
    fontGroup.append(fontWrap)

    // Line height slider
    const lhGroup = document.createElement('div')
    lhGroup.className = 'notemd-pop-group'
    lhGroup.innerHTML = `<div class="notemd-pop-label"><span>正文行距</span><strong>${prefs.lineHeight.toFixed(2)}</strong></div>`
    const lhWrap = document.createElement('div')
    lhWrap.className = 'notemd-stepper'
    const lhRange = document.createElement('input')
    lhRange.type = 'range'
    lhRange.min = '1.4'
    lhRange.max = '2.0'
    lhRange.step = '0.05'
    lhRange.value = String(prefs.lineHeight)
    lhRange.addEventListener('input', () => void updatePref({ lineHeight: Number(lhRange.value) }))
    lhWrap.append(lhRange)
    lhGroup.append(lhWrap)

    // Width selector
    const widthGroup = document.createElement('div')
    widthGroup.className = 'notemd-pop-group'
    widthGroup.innerHTML = `<div class="notemd-pop-label"><span>版心宽度</span><strong>${prefs.maxWidth === 0 ? '全宽' : `${prefs.maxWidth}px`}</strong></div>`
    const widthSeg = document.createElement('div')
    widthSeg.className = 'notemd-seg'
    widthSeg.style.gridTemplateColumns = 'repeat(4, 1fr)'
    for (const [w, label] of [[720, '720'], [860, '860'], [1000, '1000'], [0, '全宽']] as const) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      if (prefs.maxWidth === w) b.className = 'active'
      b.addEventListener('click', () => void updatePref({ maxWidth: w }))
      widthSeg.append(b)
    }
    widthGroup.append(widthSeg)

    popoverEl.append(themeGroup, appGroup, fontGroup, lhGroup, widthGroup)

    if (isLocalFile) {
      const autoRow = document.createElement('label')
      autoRow.className = 'notemd-pop-row'
      autoRow.innerHTML = `<span>本地文件变动自动刷新</span>`
      const cb = document.createElement('input')
      cb.type = 'checkbox'
      cb.checked = prefs.autoRefreshLocal
      cb.addEventListener('change', () => void updatePref({ autoRefreshLocal: cb.checked }))
      autoRow.append(cb)
      popoverEl.append(autoRow)
    }

    const optBtn = document.createElement('button')
    optBtn.type = 'button'
    optBtn.className = 'notemd-pop-link'
    optBtn.textContent = '更多设置与自定义 CSS…'
    optBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'notemd:open-options' })
    })
    popoverEl.append(optBtn)
  }

  async function updatePref(patch: Partial<ExtensionPreferences>): Promise<void> {
    const prevScheme = currentScheme
    prefs = await savePreferences(patch)
    const nextScheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
    if (nextScheme !== prevScheme && (lastRendered?.diagramCount ?? 0) > 0) {
      renderContent()
    } else {
      updateStyles()
      if (lastRendered) renderToc(lastRendered)
    }
    syncAutoRefresh()
    if (popoverOpen) renderPopover()
  }

  function syncAutoRefresh(): void {
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    if (!isLocalFile || !prefs.autoRefreshLocal) return
    refreshTimer = setInterval(async () => {
      try {
        const res = await fetch(window.location.href, { cache: 'no-store' })
        const text = await res.text()
        if (text !== rawSource) {
          const scrollY = window.scrollY
          rawSource = text
          pre.textContent = text
          renderContent()
          window.scrollTo(0, scrollY)
        }
      } catch {
        // Ignore transient read errors while the editor is mid-save.
      }
    }, 2000)
  }

  // Toolbar interactions
  tocBtn.addEventListener('click', () => {
    void updatePref({ tocOpen: !prefs.tocOpen })
  })

  rawBtn.addEventListener('click', () => {
    rawMode = !rawMode
    applyBodyMode()
  })

  styleBtn.addEventListener('click', e => {
    e.stopPropagation()
    popoverOpen = !popoverOpen
    popoverEl.hidden = !popoverOpen
    styleBtn.setAttribute('aria-pressed', String(popoverOpen))
    if (popoverOpen) renderPopover()
  })

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(rawSource)
      copyBtn.textContent = '已复制'
      setTimeout(() => { copyBtn.textContent = '复制' }, 1400)
    } catch {
      copyBtn.textContent = '复制失败'
      setTimeout(() => { copyBtn.textContent = '复制' }, 1400)
    }
  })

  // Close popovers on outside click / Escape
  shadow.addEventListener('click', e => {
    const target = e.target as HTMLElement | null
    if (popoverOpen && target && !popoverEl.contains(target) && !styleBtn.contains(target)) {
      popoverOpen = false
      popoverEl.hidden = true
      styleBtn.setAttribute('aria-pressed', 'false')
    }
    if (!noteTipEl.hidden && target && !noteTipEl.contains(target) && !target.classList.contains('note-badge')) {
      noteTipEl.hidden = true
    }
  })

  // CriticMarkup badge click popover
  articleEl.addEventListener('click', e => {
    const target = e.target as HTMLElement | null
    if (!target || !target.classList.contains('note-badge')) return
    e.stopPropagation()
    const note = target.getAttribute('data-note') ?? ''
    if (!note) return
    const rect = target.getBoundingClientRect()
    noteTipEl.textContent = note
    noteTipEl.hidden = false
    const left = Math.min(window.innerWidth - 336, Math.max(12, rect.left))
    const top = Math.min(window.innerHeight - 100, rect.bottom + 8)
    noteTipEl.style.left = `${left}px`
    noteTipEl.style.top = `${top}px`
  })

  // Handle in-page anchor hash clicks inside Shadow DOM
  articleEl.addEventListener('click', e => {
    const anchor = (e.target as HTMLElement | null)?.closest('a[href^="#"]') as HTMLAnchorElement | null
    if (!anchor) return
    const id = decodeURIComponent(anchor.getAttribute('href')!.slice(1))
    if (!id) return
    const target = articleEl.querySelector(`#${CSS.escape(id)}`)
    if (target) {
      e.preventDefault()
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })

  window.addEventListener('keydown', e => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'm') {
      e.preventDefault()
      rawMode = !rawMode
      applyBodyMode()
    } else if (e.key === 'Escape') {
      popoverOpen = false
      popoverEl.hidden = true
      noteTipEl.hidden = true
      styleBtn.setAttribute('aria-pressed', 'false')
    }
  })

  // Live system dark/light listener
  darkQuery.addEventListener('change', () => {
    if (prefs.appearance !== 'system') return
    const next = resolveColorScheme(prefs.appearance, darkQuery.matches)
    if (next !== currentScheme) renderContent()
  })

  // Live storage sync from Popup / Options page
  subscribePreferences(nextPrefs => {
    const prevScheme = currentScheme
    prefs = nextPrefs
    if (isHostDisabled(prefs, window.location.href)) {
      rawMode = true
      applyBodyMode()
      return
    }
    const nextScheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
    if (nextScheme !== prevScheme && (lastRendered?.diagramCount ?? 0) > 0) {
      renderContent()
    } else {
      updateStyles()
      if (lastRendered) renderToc(lastRendered)
    }
    syncAutoRefresh()
    if (popoverOpen) renderPopover()
  })

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false
    if (msg.type === 'notemd:toggle-raw') {
      rawMode = !rawMode
      applyBodyMode()
      sendResponse({ rawMode })
      return false
    }
    if (msg.type === 'notemd:get-status') {
      sendResponse({
        isMarkdownPage: true,
        rendered: !rawMode,
        rawMode,
        isLocalFile,
        url: window.location.href,
      })
      return false
    }
    if (msg.type === 'notemd:reset-prefs') {
      void updatePref(DEFAULT_PREFERENCES)
      sendResponse({ ok: true })
      return false
    }
    return false
  })

  renderContent()
  applyBodyMode()
  syncAutoRefresh()
}

void mountReader()
