# note.md Chromium Markdown Reader Extension — Design Spec

Date: 2026-12-25

## Goal

Provide a standalone, zero-configuration Chromium Manifest V3 browser extension (`browser-extension/`) so users opening Markdown files in Chrome / Edge / Arc / Brave see them rendered with note.md's typography, themes, math, diagrams, frontmatter folding, and CriticMarkup instead of raw plain text.

## Scope & Supported Scenarios

1. **Remote raw Markdown pages**: HTTP(S) responses served with `Content-Type: text/markdown` / `text/x-markdown`, or `text/plain` whose URL path ends with `.md`, `.markdown`, `.mdown`, `.mkd`, `.mkdn`, or `.mdx` (e.g. GitHub Raw, Gist Raw, GitLab Raw, static hosts, intranets).
2. **Local Markdown files (`file:///*.md`)**: Rendered automatically once the user enables Chrome's "Allow access to file URLs" toggle (detected via `chrome.extension.isAllowedFileSchemeAccess()` with one-click guidance in the popup). Supports optional live auto-refresh on file changes while preserving scroll position.
3. **Selection preview on any web page**: Right-click context menu ("用 note.md 预览选中的 Markdown") opens an isolated Shadow DOM modal rendering any selected Markdown snippet using the user's saved theme and typography preferences.

## Architecture

### Two-stage MV3 injection (Zero overhead on normal pages + CSP resilience)
- `content/detector.js` (~2 KB) runs at `document_end` on `<all_urls>` in the isolated world. It checks whether the top-level document is a Chrome raw-text wrapper (`<body><pre>...</pre></body>`) matching Markdown MIME/extension rules and not disabled globally or for the current host.
- Only when matched does it message `background/service-worker.js`, which injects `content/renderer.js` into frame 0 via `chrome.scripting.executeScript`.
- Non-Markdown web pages incur <1 ms detection cost and zero DOM mutations.
- Selection preview (`content/selection-preview.js`) is injected on demand only when the user clicks the context menu item.

### Shared Rendering Pipeline (`browser-extension/src/core/render.ts`)
- **Frontmatter**: Leading `---` YAML fences parsed with `yaml` + shared `src/lib/frontmatter-segment.ts` / `frontmatter-inline.ts` into a collapsible `<details class="frontmatter-details">` card.
- **Markdown**: `marked` 18.x (GFM tables, task lists, strikethrough) + `marked-highlight` + `highlight.js` 11.x + `marked-katex-extension` (`katex` 0.16.x with bundled `.woff2` fonts via `web_accessible_resources` / extension URLs) + CriticMarkup extensions (`^^`, `==`, `{==...==}{>>...<<}`, `{>>...<<}`).
- **XSS Security**: Rendered HTML is sanitized through `DOMPurify` 3.5.x before DOM insertion (forbidding scripts, event handlers, iframes, objects, styles, and unsafe URI schemes).
- **Mermaid Diagrams**: Code blocks with `language-mermaid` are rendered synchronously and offline via `src/lib/diagrams/pele-renderer.ts` (`pele` 1.13.x), which runs its own strict SVG DOMPurify + paint/ID sanitization and adapts automatically to light/dark themes.

### Theme & Preference System
- Built-in themes sourced directly from note.md's repository (`src-tauri/resources/themes/default.css` v1.1.0 with 16px/1.7/1.3/14px desktop baseline, `src-tauri/resources/themes/effie.css` with external CDN `@import` stripped for offline reliability, plus a warm `paper` reading theme).
- User preferences persisted in `chrome.storage.sync` (`theme`, `appearance`, `fontSize`, `lineHeight`, `headingLineHeight`, `tableFontSize`, `maxWidth`, `tocOpen`, `autoRefreshLocal`, `enabled`, `disabledHosts`) and `chrome.storage.local` (`customCss`).
- Custom CSS supports Typora / note.md `#write` selectors via safe selector scoping to `.notemd-reader-root .moraya-editor` and strips `<style>` breakout attempts.

### Reading UI
- Isolated Shadow DOM container keeping the original raw `<pre>` hidden (never destroyed) for instant, lossless Raw/Rendered toggling (`Alt+M`).
- Floating frosted-glass toolbar: TOC toggle, Raw/Rendered toggle, quick Typography/Theme/Appearance popover, local auto-refresh toggle (on `file://`), Copy Markdown button, and Options link.
- Collapsible TOC sidebar (H1–H4) with smooth scroll and active-section tracking.
- CriticMarkup badge click/hover popover showing note text.
- Popup (`popup.html`) with per-site toggle, quick theme/typography controls, and `file://` permission status banner.
- Full Options page (`options.html`) with live side-by-side preview and custom CSS editor.

## Build & Distribution
- Built via `node browser-extension/scripts/build.mjs` using root `esbuild` (no additional npm packages or lockfile changes).
- Outputs unpacked MV3 extension in `browser-extension/dist/` and distributable archive `browser-extension/notemd-chrome-extension.zip`.
