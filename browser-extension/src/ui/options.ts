import {
  DEFAULT_PREFERENCES,
  resolveColorScheme,
  type AppearanceMode,
  type ExtensionPreferences,
  type ThemeId,
} from '../core/preferences'
import { renderMarkdownDocument } from '../core/render'
import { loadPreferences, savePreferences } from '../core/storage'
import { BUILT_IN_THEMES, buildReaderStylesheet } from '../core/themes'

const SAMPLE_MD = `---
title: note.md 浏览器阅读器实时预览
type: Guide
tags:
  - Markdown
  - Chromium
  - Typography
---

# note.md Markdown Reader 实时排版预览：调整左侧参数即可即时生效

在浏览器直接打开本地 \`.md\` 文件或 GitHub Raw 链接时，插件会按你的个人偏好套用 **note.md** 的排版与主题体系。支持 ==高亮标记== 与 {==CriticMarkup 批注==}{>>点击角标即可查看批注内容，与 note.md 桌面端保持一致。<<}。

## 一、表格与数据对比

| 项目 | 默认值 | 说明 |
| --- | --- | --- |
| 正文字号 | 16px | 清晰稳健的桌面阅读基准 |
| 正文行距 | 1.7 | 中文长段呼吸感充足 |
| 标题行距 | 1.3 | 长标题折行紧致利落 |
| 表格字号 | 14px | 多列数据层级分明 |

## 二、数学公式与 Mermaid 图表

质能方程 $E = mc^2$ 与高斯积分：

$$
\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}
$$

\`\`\`mermaid
flowchart LR
  A[打开 .md 文件] --> B{检测纯文本}
  B -->|匹配| C[note.md 渲染引擎]
  C --> D[应用个人主题与偏好]
\`\`\`

\`\`\`ts
export function greet(name: string): string {
  return \`Hello, \${name}!\`
}
\`\`\`
`

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

async function initOptions(): Promise<void> {
  let prefs: ExtensionPreferences = await loadPreferences()
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

  const themeSelect = $<HTMLSelectElement>('opt-theme')
  for (const t of BUILT_IN_THEMES) {
    const opt = document.createElement('option')
    opt.value = t.id
    opt.textContent = `${t.name} — ${t.description}`
    themeSelect.append(opt)
  }

  const appearanceSelect = $<HTMLSelectElement>('opt-appearance')
  const fontSizeInput = $<HTMLInputElement>('opt-font-size')
  const lineHeightInput = $<HTMLInputElement>('opt-line-height')
  const headingLhInput = $<HTMLInputElement>('opt-heading-lh')
  const tableFsInput = $<HTMLInputElement>('opt-table-fs')
  const maxWidthSelect = $<HTMLSelectElement>('opt-max-width')
  const tocCb = $<HTMLInputElement>('opt-toc')
  const autoRefreshCb = $<HTMLInputElement>('opt-autorefresh')
  const customCssInput = $<HTMLTextAreaElement>('opt-custom-css')
  const disabledHostsEl = $('disabled-hosts')
  const savedBadge = $('saved-badge')

  // Isolated Shadow DOM preview frame
  const previewFrame = $('preview-frame')
  const shadow = previewFrame.attachShadow({ mode: 'open' })
  const styleEl = document.createElement('style')
  const rootEl = document.createElement('div')
  rootEl.className = 'notemd-reader-root'
  rootEl.style.minHeight = '0'
  const mainEl = document.createElement('div')
  mainEl.className = 'notemd-main'
  mainEl.style.padding = '28px 32px 44px'
  const shellEl = document.createElement('div')
  shellEl.className = 'notemd-shell'
  const articleEl = document.createElement('article')
  articleEl.className = 'moraya-editor'
  shellEl.append(articleEl)
  mainEl.append(shellEl)
  rootEl.append(mainEl)
  shadow.append(styleEl, rootEl)

  const katexFontBaseUrl = typeof chrome !== 'undefined' && chrome.runtime?.getURL
    ? chrome.runtime.getURL('assets/fonts')
    : undefined

  let badgeTimer: ReturnType<typeof setTimeout> | null = null
  function flashSaved(): void {
    savedBadge.textContent = '已保存'
    if (badgeTimer) clearTimeout(badgeTimer)
    badgeTimer = setTimeout(() => { savedBadge.textContent = '' }, 1200)
  }

  function syncControls(): void {
    themeSelect.value = prefs.theme
    appearanceSelect.value = prefs.appearance
    fontSizeInput.value = String(prefs.fontSize)
    $('val-font-size').textContent = `${prefs.fontSize}px`
    lineHeightInput.value = String(prefs.lineHeight)
    $('val-line-height').textContent = prefs.lineHeight.toFixed(2)
    headingLhInput.value = String(prefs.headingLineHeight)
    $('val-heading-lh').textContent = prefs.headingLineHeight.toFixed(2)
    tableFsInput.value = String(prefs.tableFontSize)
    $('val-table-fs').textContent = `${prefs.tableFontSize}px`
    maxWidthSelect.value = String(prefs.maxWidth)
    tocCb.checked = prefs.tocOpen
    autoRefreshCb.checked = prefs.autoRefreshLocal
    if (customCssInput.value !== prefs.customCss) customCssInput.value = prefs.customCss

    disabledHostsEl.innerHTML = ''
    if (prefs.disabledHosts.length === 0) {
      disabledHostsEl.innerHTML = '<span class="hint" style="margin:0;">暂无暂停站点</span>'
    } else {
      for (const host of prefs.disabledHosts) {
        const chip = document.createElement('span')
        chip.className = 'chip'
        chip.textContent = host
        const rm = document.createElement('button')
        rm.type = 'button'
        rm.textContent = '×'
        rm.title = `恢复 ${host}`
        rm.addEventListener('click', () => {
          void update({ disabledHosts: prefs.disabledHosts.filter(h => h !== host) })
        })
        chip.append(rm)
        disabledHostsEl.append(chip)
      }
    }
  }

  function renderPreview(): void {
    const scheme = resolveColorScheme(prefs.appearance, darkQuery.matches)
    rootEl.dataset.colorScheme = scheme
    rootEl.dataset.theme = prefs.theme
    const rendered = renderMarkdownDocument(SAMPLE_MD, { scheme, renderMermaid: true })
    articleEl.innerHTML = rendered.html
    styleEl.textContent = buildReaderStylesheet(prefs, scheme, {
      katexFontBaseUrl,
      includeKatex: true,
    })
  }

  async function update(patch: Partial<ExtensionPreferences>): Promise<void> {
    prefs = await savePreferences(patch)
    syncControls()
    renderPreview()
    flashSaved()
  }

  themeSelect.addEventListener('change', () => void update({ theme: themeSelect.value as ThemeId }))
  appearanceSelect.addEventListener('change', () => void update({ appearance: appearanceSelect.value as AppearanceMode }))
  fontSizeInput.addEventListener('input', () => void update({ fontSize: Number(fontSizeInput.value) }))
  lineHeightInput.addEventListener('input', () => void update({ lineHeight: Number(lineHeightInput.value) }))
  headingLhInput.addEventListener('input', () => void update({ headingLineHeight: Number(headingLhInput.value) }))
  tableFsInput.addEventListener('input', () => void update({ tableFontSize: Number(tableFsInput.value) }))
  maxWidthSelect.addEventListener('change', () => void update({ maxWidth: Number(maxWidthSelect.value) }))
  tocCb.addEventListener('change', () => void update({ tocOpen: tocCb.checked }))
  autoRefreshCb.addEventListener('change', () => void update({ autoRefreshLocal: autoRefreshCb.checked }))

  let cssTimer: ReturnType<typeof setTimeout> | null = null
  customCssInput.addEventListener('input', () => {
    if (cssTimer) clearTimeout(cssTimer)
    cssTimer = setTimeout(() => {
      void update({ customCss: customCssInput.value })
    }, 250)
  })

  $('btn-reset').addEventListener('click', () => void update({ ...DEFAULT_PREFERENCES }))
  darkQuery.addEventListener('change', () => {
    if (prefs.appearance === 'system') renderPreview()
  })

  syncControls()
  renderPreview()
}

void initOptions()
