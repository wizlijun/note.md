import defaultThemeRaw from '../../../src-tauri/resources/themes/default.css?raw'
import effieThemeRaw from '../../../src-tauri/resources/themes/effie.css?raw'
import hljsLightCss from 'highlight.js/styles/github.css?raw'
import hljsDarkCss from 'highlight.js/styles/github-dark.css?raw'
import katexCssRaw from 'katex/dist/katex.min.css?raw'
import type { ColorScheme, ExtensionPreferences, ThemeId } from './preferences'
import { convertDarkMediaToAttribute, scopeCssRules } from './custom-css'

export interface ThemeMeta {
  id: ThemeId
  name: string
  description: string
}

export const BUILT_IN_THEMES: ThemeMeta[] = [
  { id: 'default', name: 'Default', description: 'note.md 默认极简主题（16px / 行距 1.7 / 表格 14px）' },
  { id: 'effie', name: 'Effie', description: '薄荷纸底、青绿标题、紫色强调，暗色自动切换深灰配色' },
  { id: 'paper', name: '暖纸阅读', description: '柔和米白纸感，低对比护眼，适合长文阅读' },
]

const PAPER_THEME_RAW = `
:root {
  background: #faf8f4;
}
#write {
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Serif CJK SC", Georgia, serif;
  color: #2c2a25;
  font-size: 16px;
  line-height: 1.75;
}
#write h1, #write h2, #write h3, #write h4, #write h5, #write h6 {
  color: #1f1d18;
  line-height: 1.3;
}
#write h1 { font-size: 2em; font-weight: 700; margin: 1.2em 0 0.45em; }
#write h2 { font-size: 1.5em; font-weight: 600; margin: 1.15em 0 0.4em; border-bottom: 1px solid rgba(44, 42, 37, 0.12); padding-bottom: 0.25em; }
#write h3 { font-size: 1.25em; font-weight: 600; margin: 1em 0 0.3em; }
#write h4, #write h5, #write h6 { font-size: 1em; font-weight: 600; margin: 1em 0 0.3em; }
#write p { margin: 0.7em 0; }
#write a { color: #8c4a27; text-decoration: underline; text-underline-offset: 2px; }
#write blockquote {
  border-left: 3px solid #cbbba0;
  margin: 0.9em 0;
  padding: 0.3em 14px;
  color: #5e574b;
  background: rgba(203, 187, 160, 0.14);
  border-radius: 0 4px 4px 0;
}
#write ul, #write ol { padding-left: 1.6em; margin: 0.65em 0; }
#write li { margin: 0.25em 0; }
#write table { border-collapse: collapse; margin: 0.9em 0; font-size: 14px; line-height: 1.55; }
#write th, #write td { border: 1px solid rgba(44, 42, 37, 0.16); padding: 6px 10px; }
#write th { background: rgba(44, 42, 37, 0.04); font-weight: 600; }
#write hr { border: 0; border-top: 1px solid rgba(44, 42, 37, 0.16); margin: 1.4em 0; }
#write :not(pre) > code {
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 0.9em;
  padding: 1px 5px;
  background: rgba(140, 74, 39, 0.08);
  color: #7c3f1f;
  border-radius: 3px;
}
@media (prefers-color-scheme: dark) {
  :root { background: #1c1b19; }
  #write { color: #e2ddd3; }
  #write h1, #write h2, #write h3, #write h4, #write h5, #write h6 { color: #f4efe6; }
  #write h2 { border-bottom-color: rgba(226, 221, 211, 0.14); }
  #write a { color: #e09f6d; }
  #write blockquote {
    border-left-color: #6b6152;
    color: #b7afa1;
    background: rgba(107, 97, 82, 0.18);
  }
  #write th, #write td { border-color: rgba(226, 221, 211, 0.16); }
  #write th { background: rgba(226, 221, 211, 0.06); }
  #write hr { border-top-color: rgba(226, 221, 211, 0.16); }
  #write :not(pre) > code {
    background: rgba(224, 159, 109, 0.15);
    color: #f0b889;
  }
}
`

const THEME_SOURCES: Record<ThemeId, string> = {
  default: defaultThemeRaw,
  effie: effieThemeRaw,
  paper: PAPER_THEME_RAW,
}

const FRONTMATTER_READER_CSS = `
.notemd-reader-root .frontmatter-details {
  margin: 0 0 1.2em;
  border: 1px solid var(--notemd-border);
  border-radius: 10px;
  background: var(--notemd-surface);
}
.notemd-reader-root .frontmatter-summary {
  cursor: pointer;
  padding: 10px 14px;
  font-size: 0.86em;
  color: var(--notemd-muted);
  user-select: none;
  list-style-position: inside;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.notemd-reader-root .frontmatter-summary:hover { color: var(--notemd-fg); }
.notemd-reader-root .frontmatter-summary-title { font-weight: 600; }
.notemd-reader-root .frontmatter-summary-keys {
  margin-left: 0.8em;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
  font-size: 0.92em;
  opacity: 0.72;
}
.notemd-reader-root .frontmatter-details[open] > .frontmatter-summary .frontmatter-summary-keys { display: none; }
.notemd-reader-root .frontmatter-segments { padding: 0 14px 12px; }
.notemd-reader-root .frontmatter-properties {
  display: grid;
  gap: 2px;
  font-size: 0.88em;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
}
.notemd-reader-root .frontmatter-properties .fm-property {
  display: grid;
  grid-template-columns: minmax(7rem, 20%) minmax(0, 1fr);
  column-gap: 1rem;
  align-items: start;
  padding: 2px 0;
}
.notemd-reader-root .frontmatter-properties .fm-key { color: var(--notemd-muted); }
.notemd-reader-root .frontmatter-properties .fm-val { min-width: 0; white-space: pre-wrap; overflow-wrap: break-word; line-height: 1.55; }
.notemd-reader-root .frontmatter-properties .fm-list.fm-chips {
  display: flex; flex-wrap: wrap; gap: 5px; padding: 0; margin: 0; list-style: none;
}
.notemd-reader-root .frontmatter-properties .fm-list.fm-chips > li {
  padding: 0 8px; border-radius: 999px; background: var(--notemd-chip-bg); line-height: 1.55;
}
.notemd-reader-root .frontmatter-raw {
  white-space: pre-wrap; border-left: 3px solid var(--notemd-border); padding: 0 10px; color: var(--notemd-muted);
}
`

const CRITIC_READER_CSS = `
.notemd-reader-root .moraya-editor mark {
  background: rgba(255, 241, 118, 0.78);
  color: inherit;
  border-radius: 2px;
  padding: 0 2px;
}
.notemd-reader-root[data-color-scheme="dark"] .moraya-editor mark {
  background: rgba(217, 164, 0, 0.34);
}
.notemd-reader-root .moraya-editor .moraya-annotation {
  background: rgba(255, 213, 79, 0.28);
  border-bottom: 1px dashed #d9a400;
  border-radius: 2px;
  padding: 0 1px;
}
.notemd-reader-root .moraya-editor .note-badge {
  display: inline;
  line-height: 0;
  vertical-align: baseline;
  position: relative;
  top: -0.35em;
  font-size: 0.74em;
  color: #b8860b;
  cursor: pointer;
  user-select: none;
  margin: 0 2px;
}
.notemd-reader-root .moraya-editor .note-badge::before { content: '※'; }
.notemd-reader-root .moraya-editor .note-badge[data-note*='?']::before,
.notemd-reader-root .moraya-editor .note-badge[data-note*='？']::before { content: '⁇'; }
.notemd-reader-root[data-color-scheme="dark"] .moraya-editor .moraya-annotation {
  background: rgba(217, 164, 0, 0.22);
  border-bottom-color: #e3b341;
}
.notemd-reader-root[data-color-scheme="dark"] .moraya-editor .note-badge { color: #e3b341; }
`

const BASE_READER_CSS = `
:host {
  all: initial;
  display: block;
}
.notemd-reader-root {
  --notemd-bg: #ffffff;
  --notemd-fg: #1a1a1a;
  --notemd-muted: #667085;
  --notemd-border: rgba(0, 0, 0, 0.12);
  --notemd-surface: rgba(0, 0, 0, 0.03);
  --notemd-code-bg: rgba(0, 0, 0, 0.045);
  --notemd-chip-bg: rgba(0, 0, 0, 0.07);
  --notemd-accent: #0969da;
  --notemd-panel-bg: rgba(255, 255, 255, 0.92);
  --notemd-panel-shadow: 0 4px 20px rgba(0, 0, 0, 0.10);
  min-height: 100vh;
  box-sizing: border-box;
  background: var(--notemd-bg);
  color: var(--notemd-fg);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.notemd-reader-root[data-color-scheme="dark"] {
  --notemd-bg: #181a1f;
  --notemd-fg: #e2e4e9;
  --notemd-muted: #98a2b3;
  --notemd-border: rgba(255, 255, 255, 0.14);
  --notemd-surface: rgba(255, 255, 255, 0.05);
  --notemd-code-bg: rgba(255, 255, 255, 0.07);
  --notemd-chip-bg: rgba(255, 255, 255, 0.12);
  --notemd-accent: #79c0ff;
  --notemd-panel-bg: rgba(30, 33, 40, 0.92);
  --notemd-panel-shadow: 0 6px 24px rgba(0, 0, 0, 0.42);
  color-scheme: dark;
}
.notemd-reader-root[data-color-scheme="light"] {
  color-scheme: light;
}
.notemd-layout {
  display: flex;
  min-height: 100vh;
}
.notemd-toc {
  width: 252px;
  flex-shrink: 0;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
  box-sizing: border-box;
  padding: 20px 14px 32px;
  border-right: 1px solid var(--notemd-border);
  background: var(--notemd-surface);
  font-size: 13px;
  line-height: 1.5;
}
.notemd-toc[hidden] { display: none; }
.notemd-toc-title {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--notemd-muted);
  margin: 0 0 10px 8px;
}
.notemd-toc-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.notemd-toc-item a {
  display: block;
  padding: 4px 8px;
  border-radius: 6px;
  color: var(--notemd-muted);
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notemd-toc-item a:hover {
  background: var(--notemd-chip-bg);
  color: var(--notemd-fg);
}
.notemd-toc-item a.active {
  background: color-mix(in srgb, var(--notemd-accent) 14%, transparent);
  color: var(--notemd-accent);
  font-weight: 600;
}
.notemd-toc-item[data-level="2"] a { padding-left: 18px; }
.notemd-toc-item[data-level="3"] a { padding-left: 30px; font-size: 12.5px; }
.notemd-toc-item[data-level="4"] a { padding-left: 42px; font-size: 12px; }

.notemd-main {
  flex: 1;
  min-width: 0;
  padding: 58px 28px 80px;
  box-sizing: border-box;
}
.notemd-shell {
  max-width: var(--notemd-max-width, 720px);
  margin: 0 auto;
}
.notemd-doc-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 12.5px;
  color: var(--notemd-muted);
  margin-bottom: 24px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--notemd-border);
}
.notemd-doc-meta-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notemd-reader-root .moraya-editor {
  overflow-wrap: break-word;
}
.notemd-reader-root .moraya-editor img {
  max-width: 100%;
  height: auto;
  border-radius: 4px;
}
.notemd-reader-root .moraya-editor pre {
  overflow-x: auto;
  padding: 12px 14px;
  background: var(--notemd-code-bg);
  border-radius: 6px;
  font-family: ui-monospace, 'SF Mono', Menlo, Consolas, 'JetBrains Mono', monospace;
  font-size: 0.9em;
  line-height: 1.6;
  margin: 0.85em 0;
}
.notemd-reader-root .moraya-editor pre code {
  background: transparent !important;
  padding: 0 !important;
  border-radius: 0;
  font-size: inherit;
  font-family: inherit;
  color: inherit;
}
.notemd-reader-root .moraya-editor .katex-display {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 4px 0;
}
.notemd-reader-root .moraya-editor table {
  border-collapse: collapse;
  max-width: 100%;
  margin: 0.85em 0;
}
.notemd-reader-root .moraya-editor th {
  background: var(--notemd-surface);
  font-weight: 600;
  text-align: left;
}
.notemd-reader-root .moraya-editor ul:has(> li > input[type="checkbox"]) {
  list-style: none;
  padding-left: 0.4em;
}
.notemd-reader-root .moraya-editor input[type="checkbox"] {
  margin-right: 6px;
  accent-color: var(--notemd-accent);
}
.notemd-reader-root .moraya-editor .notemd-diagram {
  margin: 1em 0;
  padding: 12px;
  display: flex;
  justify-content: center;
  overflow-x: auto;
  border-radius: 8px;
  background: var(--notemd-surface);
}
.notemd-reader-root .moraya-editor .notemd-diagram svg {
  max-width: 100%;
  height: auto;
}
.notemd-reader-root .moraya-editor .notemd-diagram-error {
  font-size: 12px;
  color: #cf222e;
  margin: 6px 0 0;
}

/* Floating toolbar */
.notemd-toolbar {
  position: fixed;
  top: 14px;
  right: 16px;
  z-index: 2147483600;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px;
  border-radius: 10px;
  background: var(--notemd-panel-bg);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid var(--notemd-border);
  box-shadow: var(--notemd-panel-shadow);
  font-size: 12.5px;
  color: var(--notemd-fg);
}
.notemd-tb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  white-space: nowrap;
}
.notemd-tb-btn:hover { background: var(--notemd-chip-bg); }
.notemd-tb-btn[aria-pressed="true"] {
  background: color-mix(in srgb, var(--notemd-accent) 16%, transparent);
  color: var(--notemd-accent);
  font-weight: 600;
}
.notemd-tb-sep {
  width: 1px;
  height: 16px;
  background: var(--notemd-border);
  margin: 0 2px;
}

/* Quick style popover */
.notemd-popover {
  position: fixed;
  top: 54px;
  right: 16px;
  z-index: 2147483601;
  width: 286px;
  padding: 14px;
  border-radius: 12px;
  background: var(--notemd-panel-bg);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  border: 1px solid var(--notemd-border);
  box-shadow: var(--notemd-panel-shadow);
  color: var(--notemd-fg);
  font-size: 13px;
  box-sizing: border-box;
}
.notemd-popover[hidden] { display: none; }
.notemd-pop-group { margin-bottom: 12px; }
.notemd-pop-group:last-child { margin-bottom: 0; }
.notemd-pop-label {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--notemd-muted);
  margin-bottom: 6px;
}
.notemd-seg {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  background: var(--notemd-surface);
  padding: 3px;
  border-radius: 8px;
}
.notemd-seg button {
  border: 0;
  border-radius: 6px;
  padding: 5px 4px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.notemd-seg button.active {
  background: var(--notemd-bg);
  color: var(--notemd-accent);
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}
.notemd-stepper {
  display: flex;
  align-items: center;
  gap: 8px;
}
.notemd-stepper input[type="range"] { flex: 1; accent-color: var(--notemd-accent); }
.notemd-pop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0;
}
.notemd-pop-link {
  width: 100%;
  margin-top: 6px;
  padding: 7px 10px;
  border-radius: 8px;
  border: 1px solid var(--notemd-border);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
}
.notemd-pop-link:hover { background: var(--notemd-chip-bg); }

/* CriticMarkup note popover */
.notemd-note-tip {
  position: fixed;
  z-index: 2147483602;
  max-width: 320px;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--notemd-panel-bg);
  border: 1px solid color-mix(in srgb, #b8860b 45%, var(--notemd-border));
  box-shadow: var(--notemd-panel-shadow);
  color: var(--notemd-fg);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}
.notemd-note-tip[hidden] { display: none; }

@media (max-width: 900px) {
  .notemd-toc {
    position: fixed;
    left: 0;
    top: 0;
    z-index: 2147483599;
    background: var(--notemd-bg);
    box-shadow: 4px 0 24px rgba(0, 0, 0, 0.18);
  }
  .notemd-main { padding: 56px 18px 64px; }
}
@media print {
  .notemd-toolbar, .notemd-popover, .notemd-toc, .notemd-note-tip { display: none !important; }
  .notemd-main { padding: 0 !important; }
  .notemd-shell { max-width: none !important; }
}
`

function scopeHljs(css: string, scheme: ColorScheme): string {
  return scopeCssRules(css, `.notemd-reader-root[data-color-scheme="${scheme}"] .moraya-editor pre`, `.notemd-reader-root[data-color-scheme="${scheme}"]`)
}

export function rewriteKatexCss(katexFontBaseUrl?: string): string {
  if (!katexFontBaseUrl) return katexCssRaw
  const base = katexFontBaseUrl.replace(/\/+$/, '')
  return katexCssRaw.replace(/url\(fonts\/([^)]+)\)/g, `url("${base}/$1")`)
}

export function buildReaderStylesheet(
  prefs: ExtensionPreferences,
  scheme: ColorScheme,
  options: { katexFontBaseUrl?: string; includeKatex?: boolean } = {},
): string {
  const themeSource = THEME_SOURCES[prefs.theme] ?? THEME_SOURCES.default
  const compiledTheme = convertDarkMediaToAttribute(themeSource)
  const maxWidthVal = prefs.maxWidth === 0 ? 'none' : `${prefs.maxWidth}px`

  // User typography preferences override the theme baseline cleanly while
  // keeping customCss able to override everything afterward.
  const typographyOverrides = `
.notemd-reader-root {
  --notemd-max-width: ${maxWidthVal};
}
.notemd-reader-root .moraya-editor {
  font-size: ${prefs.fontSize}px;
  line-height: ${prefs.lineHeight};
}
.notemd-reader-root .moraya-editor h1,
.notemd-reader-root .moraya-editor h2,
.notemd-reader-root .moraya-editor h3,
.notemd-reader-root .moraya-editor h4,
.notemd-reader-root .moraya-editor h5,
.notemd-reader-root .moraya-editor h6 {
  line-height: ${prefs.headingLineHeight};
}
.notemd-reader-root .moraya-editor table {
  font-size: ${prefs.tableFontSize}px;
  line-height: 1.55;
}
${prefs.theme === 'effie' ? `
.notemd-reader-root .moraya-editor h1 { font-size: 1.45em; }
.notemd-reader-root .moraya-editor h2 { font-size: 1.28em; }
.notemd-reader-root .moraya-editor h3 { font-size: 1.12em; }
.notemd-reader-root .moraya-editor h4,
.notemd-reader-root .moraya-editor h5,
.notemd-reader-root .moraya-editor h6 { font-size: 1em; }
@media (max-width: 700px) {
  .notemd-reader-root .moraya-editor { padding-left: 0; }
  .notemd-reader-root .moraya-editor h1::before,
  .notemd-reader-root .moraya-editor h2::before,
  .notemd-reader-root .moraya-editor h3::before,
  .notemd-reader-root .moraya-editor h4::before { display: none; }
}
` : ''}
`

  const customCss = prefs.customCss.trim()
    ? convertDarkMediaToAttribute(prefs.customCss)
    : ''

  const parts = [
    options.includeKatex !== false ? rewriteKatexCss(options.katexFontBaseUrl) : '',
    BASE_READER_CSS,
    FRONTMATTER_READER_CSS,
    CRITIC_READER_CSS,
    compiledTheme,
    scopeHljs(hljsLightCss, 'light'),
    scopeHljs(hljsDarkCss, 'dark'),
    typographyOverrides,
    customCss,
  ]

  // Keep `scheme` referenced so callers know styles are scheme-complete
  void scheme
  return parts.filter(Boolean).join('\n')
}
