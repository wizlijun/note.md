# Changelog

What changed in each release, from the point of view of someone using note.md.
For the full commit history, see the git log.

中文版:[CHANGELOG.zh-CN.md](CHANGELOG.zh-CN.md)

## Unreleased

## v7.102.1 — 2027-01-02

- **Pressing `Cmd+W` (macOS) / `Ctrl+W` (Windows & Linux) on the Home screen now hides the main window instead of doing nothing**, keeping note.md resident in memory so it reopens instantly from the Dock or tray without needing `Cmd+Q` / Quit. When Settings or Project Share is open on Home, `Cmd+W` / `Ctrl+W` closes the modal first, and secondary windows never accidentally hide an unfocused main window. Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1229.1 — 2026-12-29

- **Added "Copy Full Path" and "Reveal in Finder" (File Explorer on Windows / File Manager on Linux) to the file tab right-click menu**, and added "Copy Full Path" alongside reveal in the sidebar folder tree context menu. Unsaved untitled tabs disable path actions automatically.

## v6.1228.5 — 2026-12-28

- **WorkBuddy document publishing now encodes HTML as `html_base64` to avoid cloud WAF false positives.** When publishing to a WorkBuddy share service, note.md encodes the rendered HTML (including the reading-time beacon and any `<script>`/SQL code blocks in user documents) as chunked UTF-8 Base64 in `html_base64` instead of plain `html`, preventing `*.app.workbuddy.host` STGW WAF from blocking valid publishes with a CORS-less `403`. Cloudflare Worker publishing remains unchanged. Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1228.4 — 2026-12-28

- **Fixed `401 Unauthorized` when publishing to `*.app.workbuddy.host` share services.** WorkBuddy's hosted app gateway strips the standard `Authorization` request header before forwarding to the backend container; note.md now also sends `X-API-Key` on WorkBuddy private API requests and automatically retries once with `?api_key=...` on `401` (while keeping generated public document/image share links free of `api_key`). Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1228.3 — 2026-12-28

- **WorkBuddy share URLs with `?sharecode=...` now work end-to-end.** You can paste the full `https://<app>.app.workbuddy.host/?sharecode=...` URL directly into Preferences → Share → WorkBuddy Service URL; note.md preserves and propagates `sharecode` across publish/upload/revoke API calls, generated document and image links, WeChat `og:image` thumbnails, embedded reading-time beacons, Reading Insights queries, and Project Share endpoints. Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1228.2 — 2026-12-28

- **Added WorkBuddy Share Service (WeChat Direct) as a second selectable share provider alongside Cloudflare Worker.** Choose between **Cloudflare Worker (Default)** and **WorkBuddy Share Service (WeChat Direct)** in Preferences → Share with independent Service URL and API Key credentials preserved per provider; switching providers cleanly starts fresh shares on the target origin, routes link revocation back to the originating service, points default WorkBuddy link-card thumbnails to `<service>/assets/og-default.png` for direct WeChat rendering, and aggregates Reading Insights audience analytics across all configured services. Existing Cloudflare Worker configurations require no migration. Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1228.1 — 2026-12-28

- **Major Rich-mode editing speedup for long Markdown documents (16×–40× faster typing, down to single-digit milliseconds).** Replaced per-keystroke full-document SHA-256 hashing, full-tree validation, and full ProseMirror re-emission with lazy hashing, localized incremental token/node reuse, O(1) dirty-dot updates, and 200 ms debounced content/TOC synchronization with lossless synchronous flush on save, mode switch, tab switch, and close.
- **Faster full-text search, startup, and diagram-heavy tab switching:** enabled hot-path compiler optimization for search indexing and FTS queries (~34% faster indexing, ~25% faster queries); added built-in theme fingerprint caching, flicker-free window reveal, and parallelized startup initialization; switched Mermaid diagrams to viewport lazy rendering with an SVG LRU cache (flushing automatically before PDF/print export) and activated shared document parse caching; moved blocking Rust filesystem, Git history, theme, and Vault sync commands off the main thread onto async workers. Note: the companion `Fcitx5 for Sumi` input method installer remains Apple Silicon-only on macOS.

## v6.1227.2 — 2026-12-27

- Restored dual-architecture macOS releases with strict feature parity between Intel (`x86_64`) and Apple Silicon (`aarch64`), bringing Intel Macs up to date with all desktop features, OS-native shortcuts/menus, typography updates, HTML project sharing, and auto-updates (including automatic Rosetta 2 self-healing migration to Apple Silicon when running the Intel build on Apple Silicon). Note: the companion `Fcitx5 for Sumi` input method installer and the `notemd.sumi` plugin market package remain Apple Silicon-only on macOS for now.

## v6.1227.1 — 2026-12-27

- Aligned desktop system shortcuts and native menus with each OS's conventions: on macOS, `Cmd+H` now uses the native Hide note.md system action (alongside `Cmd+Option+H` Hide Others, `Cmd+M` Minimize, `Cmd+Q` Quit, and `Cmd+Option+F` Find and Replace); on Windows and Linux, the macOS App menu and Hide items are omitted, `Preferences…` (`Ctrl+,`) and `Exit`/`Quit` (`Alt+F4` on Windows, `Ctrl+Q` on Linux) move to the File menu, `About` moves to Help, `Ctrl+H` opens Find and Replace, and `F11` toggles Full Screen. Text highlight moves to `Cmd+Shift+H` (macOS) / `Ctrl+Shift+H` (Windows & Linux) in both Rich and Source modes.
- Added a standalone Chromium Manifest V3 browser extension (`browser-extension/`) to render raw remote `.md` URLs (`text/markdown` and `.md` plain-text links), local `file:///*.md` files (with optional auto-refresh), and right-click selected Markdown snippets in Chrome/Edge/Arc/Brave using note.md's typography, themes (`Default`, `Effie`, warm paper), KaTeX, offline Pele Mermaid diagrams, folded Frontmatter, CriticMarkup annotations, TOC, and Typora-compatible custom CSS.

## v6.1222.1 — 2026-12-22

- Refined the default theme and public share typography on desktop: body text is now 16px with a 1.7 line-height (replacing the previous 18px PC share clamp), headings tighten to a 1.3 line-height, and tables scale to 14px for clearer hierarchy and readability. Existing unmodified `default.css` copies upgrade automatically while custom user edits are preserved.
- Updated the Markdown reading-view renderers: Pele 1.13.0 (diagrams), marked 18.4.1, highlight.js 11.12.0 and marked-katex-extension 5.1.13. Diagram nodes given a custom fill with `style` or `classDef` now switch their label text to light or dark automatically so it stays readable on that fill. KaTeX stays on 0.16.x for now.

## v6.1207.1 — 2026-12-07

- **Project Share now supports sharing HTML files directly without Markdown rendering.** Open or pick an `.html`/`.htm` entry in Share Project to scan and select its local images, stylesheets, scripts, and linked HTML pages; published links serve the original HTML directly with approved local relative assets inlined (no reader shell, theme wrapper, or collaboration bar).
- **New AGY Agent (`notemd.agy-agent`) plugin runs Antigravity CLI (`agy`) headlessly against your Vault.** Stream tasks live in its window or run detached via `notemd agy-agent <task> [-p ...] [--wait]`, with isolated per-run `--settings` sandboxing across note answers, Smart Search planning/summaries/research, ebook reading & topic design, governed document review, Next kickoff, Agency, and Strata.

## v6.1130.1 — 2026-11-30

- Fixed the macOS menu-bar icon drawing black strokes on dark or vibrant menu bars when macOS is in Light Mode; sync-badged icons now follow the menu bar's live appearance and render crisp white strokes alongside system status icons.

## v6.1129.1 — 2026-11-29

- **New Vault storage-box app icon and adaptive menu-bar / system-tray icon across platforms.** macOS (including Dark, Tinted, and Clear appearances), Windows, Linux, iOS, Android, and notemd.net now share the new front-facing storage-box icon. The menu-bar / tray icon switches to a crisp monochrome outline that adapts to light and dark bars while keeping green, yellow, and red status dots for active sync, skipped large files, and sync errors.

## v6.1120.4 — 2026-11-20

- **Conversation Transcript Corrections 0.1.14 keeps a compact `vocabulary.md` for agents.** It sits next to the corrections dictionary (default `ssot/meetings/vocabulary.md`), regenerated after every confirmed change. It lists only enabled corrections, grouped by context and kind, so agents can load it as context at a fraction of the YAML size. `notemd conversation-dictionary context` refreshes it and prints its path; add `--domain ID` for one context only.
- **Conversation Transcript Corrections 0.1.17 opens `vocabulary.md` from Open Corrections.** The button now shows the read-only, agent-facing list (refreshed first) instead of the raw YAML dictionary; the YAML is still available under Settings.
- **Conversation Transcript Corrections 0.1.16 makes `vocabulary.md` read like a plain find-and-replace list.** Each correction reads left to right as `heard → correct` (for example `邓志辉 → Frank`), `(always)` marks fixes to apply every time, and context headings no longer carry internal IDs.
- **Conversation Transcript Corrections 0.1.15 writes `vocabulary.md` as plain Markdown.** The file no longer carries front matter or metadata (type, generation time, source, revision); it is a one-way projection of the dictionary and is fully rewritten whenever its content changes, so hand edits do not survive.
- Fixed pressing Enter at the end of a line in the Rich editor doing nothing — most noticeable right after typing the first line of a new note.
- Fixed Select All followed by Delete/Backspace not clearing notes that have front matter, including newly created notes.

## v6.1120.3 — 2026-11-20

- The home New Content and Continue Reading lists start with four documents each. Select More to expand a list.

## v6.1120.2 — 2026-11-20

- Home New Content can include or exclude specific Vault folders. Dismissing a fourth distinct document from a folder automatically excludes that folder, and the exclusion can be restored in settings. Both home document lists toggle More and Less, with a button at the bottom to load another 10 items.
- The desktop host now uses the versioned Sumi Write core, keeping the writing engine shared with Sumi Write.

## v6.1120.1 — 2026-11-20

- The File menu now keeps Recently Opened and New Content, removing Open History. Each home document list starts with 10 items and adds 10 per More click instead of rendering the entire list at once.

## v6.1119.2 — 2026-11-19

- The desktop home page now separates unread new content from documents you edited or spent time reading. Process files are filtered from new content, brief previews do not crowd continuing reads, and each suggestion can be dismissed across restarts. The File menu uses the same suggestions and keeps unfiltered open history separately. Read-only shared pages now expose “Open in note.md” to continue in the app. The Safari-inspired layout combines built-in tools, pinned and frequent apps in two shortcut rows, followed by two document columns with three body previews and independent Show All controls, an AI suggestions layout area, and a compact status/settings footer.

- Editor actions now explain blocked composition or unapplied source/annotation drafts instead of waiting indefinitely. Failed drafts can be copied, retried or explicitly discarded; annotation recovery controls remain visible.

- Fixed a Rich editor IME state mismatch after mouse interactions that could disable editing commands and leave mode switches or tab closure waiting indefinitely.

## v6.1119.1 — 2026-11-19

- The desktop home page now puts creation tools and eight app shortcuts in one aligned grid, with installed-app search, categories, pinning and position editing. Daily suggestions stay stable; disabled pinned apps keep their positions and explain availability. Vault statistics remain visible while secondary folder controls are collapsed.

## v6.1117.1 — 2026-11-17

- Fixed the Vault welcome page and settings “Show in file manager” actions failing with a path permission error. Both now reveal and select the Vault folder.

## v6.1116.1 — 2026-11-16

- **Set up your Vault without finding the tray icon.** First-run guidance and one shared Vault menu entry lead to desktop Vault settings. The welcome page shows the current folder, document count and content size; home paths use `~`. Git initialization is optional, and changing the Vault location requires an explicit confirmation in Advanced settings.

- Correct the companion input method name to **Fcitx5 for Sumi** in current UI, installation guidance and future release assets. Previously published packages keep their original historical filenames and signatures.

## v6.1112.2 — 2026-11-12

- **Continue Sumi writing at the end.** Opening or reopening the Sumi window now places the caret at the end of the rendered page and keeps the final line visible, including long Linux documents. Returning from settings preserves the current editing position.

## v6.1112.1 — 2026-11-12

- **Complete Linux Sumi IME typing feedback.** The host and r4 input-method companion use physical key events for Chinese punctuation, Space/Enter confirmation, deleting the last composition character, candidate navigation, and numeric selection. Forwarded keys are paired to avoid duplicate sounds while held-key repeats remain audible. Update both the host and companion module.

## v6.1111.5 — 2026-11-11

- **Restore Linux Sumi typing sounds during IME composition.** Preedit changes now provide feedback before text is committed, without extra sounds for repeated updates or clearing composition; the sound toggle remains effective.

## v6.1111.4 — 2026-11-11

- **Keep BOM front matter when clearing the body.** Clearing all body text in a BOM/CRLF note no longer rolls back after switching from Source to Rich; metadata, original line endings, and undo history are preserved.

- **Omarchy amd64 companion release.** Includes the customized Fcitx 5 Sumi addon with global underline-only preedit styling, frozen addon source, build/verification scripts, and joint installation instructions. Personal themes and DPI settings remain local.

- **Tighter Sumi candidate spacing on Linux.** Remove periods and duplicate spacing after candidate numbers and use a compact, font-scaled gap between candidate groups.

## v6.1111.3 — 2026-11-11

- The macOS host release includes Faitc5 for Sumi 0.5.0.14: default Command-semicolon for Quick Phrases, consistent Restore Defaults, and verified automatic post-install input-source repair. Existing host release assets are unchanged.

- **Smart Lookup is rebuilt local-first.** Return shows local results immediately; typing never calls a model, and the model never reorders local results. With enhancement on, Jev checks the local results for evidence (see below); if a request fails or is not configured, the local results stay as they are. When nothing is found, the search is rephrased (once the answer model’s host is allowed) and re-run locally on its own. Time phrases such as “last month” now group results instead of filtering them out. You can correct a judgement from the ⌘K menu; corrections stay on this device. “In-depth research” is removed from Smart Lookup, and the agent-written answer is replaced by one written from the evidence (see below).

- **New Settings → Lookup enhancement tab.** Choose the Jev endpoint (official, OpenRouter or self-hosted), model and authentication, and test the connection. The key is stored only on this device and is never shown again. Sending to a host needs your consent for that host, and the tab states what one Return may send by default (the evidence check: up to 2 rounds, up to 65 passages per round, or 115 after a line-by-line scan or an expanded search, 10 seconds per round and at most 200,000 tokens; then 1 answer, with its own budget and up to 3 requests) with an example request. Notes marked confidential are never sent, including one just marked whose index has not caught up yet. A separate endpoint, with its own consent, can be set for writing answers and rephrasing.

- **Headless `notemd lookup` command and tunable parameters.** `notemd lookup` runs Smart Lookup from the command line and has an `eval` mode for measuring result quality. Ranking and enhancement parameters live in `smart-lookup/params.json`, documented in `docs/smart-lookup-parameters.md`.

- **Smart Lookup finds the evidence for you.** After Return, local results appear at once while Jev checks the passages round by round, with a progress line (“Looking for evidence · N s”) and a stop with Esc. The footer says which host the passages went to and how many were sent; confidential notes are never sent. Passages that do not fit are hidden, and the rest sit under a collapsed “Other results”. Round-by-round expansion terms, the “restore to round N” button, the “order updated · apply” prompt and the evidence-details popover are gone.

- **Smart Lookup answers first, citing numbered sources.** When the evidence is confirmed and sending to the answer model’s host is allowed in Settings, the answer is written automatically, with no button: the answer on top, numbered citations that open the cited passage with the cited lines marked, and a “Sources” list in citation order. A question that could mean different things is answered once per meaning. If a later evidence round fails, the answer is written from the evidence already confirmed, with one line saying the check did not finish. When nothing in your notes answers the question, you are told so and shown what was tried automatically (searching, rephrasing and re-searching, scanning line by line); only passages that were actually judged are called unrelated, and confidential passages that were not checked are counted. Zero local hits now rephrase and scan by default, also for settings saved by an earlier version (the scan can be turned off again in Settings → Search & Index). The answer is shown as plain text and never logged; an answer that cites a number that does not exist is not shown. “Is this judgement right?” moved into the ⌘K menu as “Mark as fitting” and “Mark as unrelated”, and the criterion and time-mode chips, “Rephrase”, and the editable wordings are removed.

## v6.1111.2 — 2026-11-11

- **One consistent plugin workflow.** Native menus and the built-in marketplace now use AI, Capture, Read, Write, Advance, Review, Import & Export, and Other. Write follows Read, with Sumi Write and Idea Spark together.

- **Context sync belongs to Capture.** Apple Notes, Roam Research and Health Sync move into Capture, including older installed plugin manifests and cached categories. Known legacy categories map to their matching workflow groups; unknown groups remain visible in Other.

- **Apple silicon release.** The modified Faitc5 for Sumi 0.5.0.13 installer is included as a companion download; its App is signed and notarized, while the installer package remains unsigned.

## v6.1111.1 — 2026-11-11

- **Companion input method included.** The release also includes the modified Faitc5 for Sumi 0.5.0.13 Apple silicon installer, with Chinese/English spacing enabled by default. Its App is signed and notarized; the installer package itself is unsigned. Future macOS releases validate the approved package before attaching it.

- **Sumi Write / 玄霜写作.** The writing product now uses its new name in the plugin catalog, windows, menus, settings and recovery messages. Existing writing and settings remain compatible; note.md and Faitc5 keep their names.

- **Sumi windows fit your Mac display.** New standalone windows use the available screen area and support the green full-screen button. “Open new windows in full screen” is on by default; changing it applies to the next new window without switching the current one.

- **Bring macOS writing behavior in line with Linux.** Full-screen text scales proportionally and returns to the saved size on exit. Focus typing uses a rolling two-second input window, and focus layout and inline candidates respect the reserved bottom space. Command shortcuts and drafts paused after a save failure no longer trigger typing sounds.

- **Recover local edits echoed back through cloud sync.** Recognize matching edits without conflicting with their original durable receipts, so recovered edits no longer block appearance and font settings. Different payloads with reused operation IDs remain rejected.

- **Apple silicon update with Sumi 0.1.14.** Update the host and plugin together; the plugin requires note.md 6.1111.1 or later. Existing Linux packages remain available unchanged.

## v6.1110.8 — 2026-11-10

- **Sumi macOS inline candidates with Faitc5 for Sumi.** Candidates follow the body typography, appear below the active line in focus mode, and stay at the bottom without moving the document outside focus mode. Clicking candidates preserves the input position; search fields retain the normal input-method window. Use the companion Faitc5 for Sumi input method and Sumi plugin 0.1.13; the plugin settings explain how to enable the integration.

- **Smart Lookup is rebuilt local-first.** Pressing Enter shows local results immediately instead of first starting an external Agent to interpret the question; neither typing nor searching calls a model. “Create answer” and “In-depth research” work from the local results and start only on click. Research receives the visible results (up to 20) as references, and the Agent window no longer opens by itself — an “Open research” link appears instead. Multi-select, remove and undo, the source filter, “Copy research instructions”, “Copy answer” and the in-window settings panel are gone; the answer’s AI service and model, and the other options, are in Settings → Search & Index.

## v6.1110.7 — 2026-11-10

- **Restore Sumi typing sounds on Linux.** Preserve the desktop session runtime directory in the filtered plugin environment so the existing audio backend can connect to PulseAudio / PipeWire Pulse. macOS and Windows behavior is unchanged.

## v6.1110.6 — 2026-11-10

- **Stabilize Sumi focus writing on Linux.** Fix fractional scroll feedback that made the text jump between adjacent pixels. Hide the native editor scrollbar and frame while preserving scrolling and the input position outside focus mode.

- **Restore mouse input in the Sumi Linux editor.** Make the focus decoration’s own GTK window transparent to input so clicks, text selection and mouse-wheel scrolling reach the native body.

## v6.1110.5 — 2026-11-10

Unpublished validation build. Its focus-writing fix is included in v6.1110.6; this build failed the native mouse-input release gate.

## v6.1110.4 — 2026-11-10

- **Omarchy plugin windows and shortcuts.** Linux plugin windows open with a movable title bar, resize controls and an initial size fitted to the available desktop. App commands use Ctrl; Sumi uses F11 for fullscreen and keeps its controls reachable above the desktop dock. Fullscreen writing uses one proportional font scale and restores the saved size on exit.

- **Matching plugin updates:** Sumi 0.1.12, NEXT 1.13.3 and Idea Spark 1.3.8 require host 6.1110.4 or later, including the Linux menu isolation that keeps plugin shortcuts from editing the main window.

- **Keep the input line in place outside Sumi focus mode.** Fcitx candidates stay at the bottom and expand independently; displaying or paging candidates no longer anchors the body to the bottom or changes its viewport. Focus mode continues to show candidates below the active line.

## v6.1110.3 — 2026-11-10

- **Linux update checks work on startup and on demand.** Detect releases with a package for this machine, show new-version notifications, and open the matching download page. Failed or unperformed checks no longer appear as “up to date.” Install the selected package with the system package manager; older Linux clients need one manual upgrade to receive this fix.

## v6.1110.2 — 2026-11-10 (Linux/Omarchy)

- **Inline Fcitx candidates for Sumi on Linux.** Focus mode places candidates below the active line; outside focus mode, typing anchors the body line at the bottom and candidate expansion pushes it upward. Candidates inherit text typography with no separate background or border, up to four rows. Inline preedit has no selection fill; preedit and the current candidate use subtle underlines. Scoped to the native Sumi editor; requires the matching host and Fcitx sumicandidates addon.

- **Sumi native editing on Linux/Omarchy.** Adds the GTK editor for standalone windows and writing tabs, Secret Service device credentials, PulseAudio/PipeWire typing audio and Linux plugin packaging. Sumi 0.1.11 is available for Linux x86_64 and requires host 6.1110.2; Mac keeps its existing 0.1.10 package.

## v6.1110.1 — 2026-11-10

- **Sumi 0.1.10 requires note.md 6.1110.1 or later.** Update both for the native input-resume and viewport-geometry fixes.

- **Sumi resumes focus on the first input after reading navigation, including IME preedit.** Editing no longer waits for four new keystrokes after moving the caret. Focus geometry is refreshed from the current TextKit viewport so paragraph changes do not overlap or hide preceding lines.

## v6.1109.4 — 2026-11-09

- **Sumi focus follows vertical navigation.** Up/Down moves the caret through the real visual lines while keeping the active line centered and scrolling the page in the opposite direction. New blank pages start at the center immediately; their first characters and line breaks remain centered. Idle fading and local writing-safety protections remain intact.

- **Sumi 0.1.9 requires note.md 6.1109.4 or later.** Update the host and plugin together for the revised native navigation and blank-page placement.

## v6.1109.3 — 2026-11-09

- **Sumi centered focus:** continuous typing keeps the active line at the center of the editor, with the original font size, line spacing and horizontal layout. Context above and below fades more strongly toward the edges, without a five-line limit. After ten seconds without typing, context gently becomes fully visible; the first new input quickly restores the fade. Reading navigation restores the normal page.

- **Sumi 0.1.8 requires note.md 6.1109.3 or later.** Update both for the revised native focus presentation; existing local writing-safety protections and visible save errors remain in place.

## v6.1109.2 — 2026-11-09

- **Hide YAML metadata in Rich mode by default.** Turn off “Hide YAML metadata in Rich mode” in Settings → General → Editor to restore the metadata panel immediately. The preference is saved; Source editing and undo history remain available. Body selection, copying and deletion preserve hidden metadata, including UTF-8 BOM files.

- **Quiet Sumi status:** routine bottom writing-status and offline messages stay hidden until hovered or keyboard-focused; unsaved-draft and save failures, and messages inside opened settings, remain visible.

- **Sumi focused typing:** an optional, default-on writing mode keeps the active line at 57% of the editor height with four preceding visual lines. Continuous typing gently brings the five lines into focus; reading navigation restores the normal page. A small size increase, consistent page scaling, tighter upper-line spacing and fading guide attention without changing the document.

- **Sumi 0.1.7 requires note.md 6.1109.2 or later.** Update the host and plugin together for focused typing and the revised status display; existing local writing-safety protections remain in place.

Earlier deferred release notes are preserved in the [delivery-history audit](docs/superpowers/reports/2026-11-09-combined-release-deferred-history.md); they are not repeated as new features.

## v6.1109.1 — 2026-11-09

- **Sumi local writing safety.** Reopen and continue locally saved drafts when Markdown or line-time files are missing, stale or conflicting. Confirmed input now has a durable local replay journal; failed writes retain a copyable draft for retry, and changed external files remain protected.

- **Sumi fullscreen shortcut:** press Cmd/Win/Super+Enter to enter or leave fullscreen. Command+keypad Enter also works in the macOS native editor; Control-Command-F remains available. Held-key repeats do not retrigger, and composition stays with the input method.

## v6.1108.6 — 2026-11-09

- **Sumi typing sounds.** Typewriter and Thock sounds play only while writing in the native editor, including Chinese composition. Enabled by default with a separate switch and sound choice; macOS input-monitoring permission is requested explicitly. Both small sound packs ship in the plugin.

- **Sumi 0.1.5: Retro Blue Phosphor CRT.** Add black with the light blue from cool-retro-term Deep Blue across writing, caret and settings. Font and size remain independent, with no additional font downloads. Requires note.md 6.1108.6.

- **Sumi Typewriter is 玄霜打字机 in Chinese and すみ in Japanese.** Complete Chinese, English and Japanese writing UI, plugin names, menus and native editing labels. Follow the host language while preserving drafts and writing preferences.

## v6.1108.5 — 2026-11-08

- **Power Mode 1.0.4: typing animations travel with the plugin.** Animation assets now ship in Power Mode instead of the host. Install and enable the updated plugin to use them in Rich mode and Editor Kit; older plugins without the assets keep other typing feedback available.

- **Sumi 0.1.4: keep the host lightweight.** Local persistence, synchronization and font downloads now run in the plugin’s background service. Native editing and secure credential storage stay in the host; existing writing pages and pairing are retained.

- **Sumi lightweight font downloads**: The host and plugin no longer bundle large fonts. Choose a font to download in the background with progress, retry and verified offline caching; keep writing while it downloads. First offline use falls back to system fonts, and only the last font selection applies on completion.

- **Retro Green Phosphor CRT**: Add a black-and-green theme and GNU Unifont for unified English/Chinese pixel glyphs. Fonts download on demand; colors, fonts and size remain independent.

- **Sumi 0.1.4: open settings reliably during Chinese input.** With note.md 6.1108.5, opening settings or another panel commits the current preedit before switching views. If the handoff fails, your text and editor remain available for retry.

- **Sumi: a four-second breathing caret.** The caret gently dims for two seconds and brightens for two seconds. Typing preserves the rhythm, and steady mode remains continuously visible.

- **Sumi: margins grow with the writing font.** Larger text gains proportionate space around the page. Narrow windows retain room for writing, and the reserved input area keeps its chosen size.

## v6.1108.2 — 2026-11-08

- **Sumi breathing follows your choice.** Selecting Gentle breathing now keeps the six-second caret animation even when macOS Reduce Motion is enabled. Steady still disables animation; your system settings stay unchanged.

## v6.1108.1 — 2026-11-08

- **Native editing controls in Sumi.** Add common shortcuts, find and replace, links, paragraph formatting, and typing styles. Copy as Markdown; paste as text or Markdown, including explicit plain-text paste. Keep the steady caret visible during typing and use the custom caret throughout Chinese composition.

- **Sumi: a quiet native writing space for macOS.** Open a fixed writing window or fullscreen, with five font choices—IBM Plex, LXGW WenKai Mono Lite, Zhaohua Typewriter, Youcha Sanz, and Zhuque Fangsong—and a slightly thicker vertical caret with gentle breathing or steady display,plus simple themes including warm beige with dark gray text, and native writing tabs for dedicated Markdown pages.
- **Keep writing across devices and offline.** Sumi stores Markdown with companion line-time snapshots, retains first-written and last-edited times, and merges concurrent edits through its dedicated sync service. Pair devices with a short-lived invitation; credentials stay in Keychain.
- **Recover and export writing without losing the originals.** Restore copied or incomplete writing files as new pages, preserve verified line times, and export plain Markdown or a matched Markdown/metadata archive.

## v6.1107.4 — 2026-11-07

- **Diagram zoom areas blend into the document.** Removed the preview surface background and frame in light and dark themes; keyboard focus is indicated by an underline beneath the toolbar's diagram type label.

## v6.1107.3 — 2026-11-07

- **Zoom and move diagrams in Rich mode.** Scroll inside Mermaid and Graphviz previews to zoom. A small percentage badge appears at the bottom right only away from 100%; click it to reset. Focus the diagram to move with arrow keys (Shift for larger steps), zoom with +/-, reset with 0, or fit with F. Tall diagrams leave room for page scrolling; copying keeps the complete image, and tab switches retain view state without changing Markdown. Supports trackpad pinch-to-zoom on macOS.

## v6.1107.2 — 2026-11-07

- **Diagram toolbars are visible by default in Rich mode.** Code and copy buttons stay visible above Mermaid, Graphviz and other diagram previews without covering the diagram. Turn off “Always show diagram toolbars” in Settings → Core → Editor to restore hover behavior.

## v6.1107.1 — 2026-11-07

- **Fix deleting a Rich selection.** Select All now includes formula and divider blocks after metadata. Clearing text with soft line breaks, footnotes, HTML or reference definitions preserves metadata and hidden definitions, and supports undo and redo.

- **Fix Backspace getting stuck in Rich editing.** Deleting the last character after a space or inside a formatted span now preserves boundary whitespace in Markdown and supports continued deletion, undo and redo.

This Apple Silicon release is available through Check for Updates. A separate terminal soft-line-break deletion issue remains under investigation.

## v6.1104.2 — 2026-11-04

- **A typographic welcome screen.** When no document is open, a large gray major version and note.md wordmark give the window a quiet focal point, with New, Canvas and Open still close at hand.

## v6.1104.1 — 2026-11-04

- **Keep editing responsive while sync status changes.** Avoid a deadlock between background tray updates and rebuilding the native menus when opening a file or switching editor modes.

- **Connect vault search to Claude without guessing at config.** On macOS, Settings → Search & Index → “Copy setup instructions for Claude” (or `notemd mcp setup`) produces text with this Mac’s real path. Paste it into Claude Code, and it registers note.md for Claude Code, Claude Desktop and Cowork after you confirm each change. note.md itself never edits another app’s configuration. If you registered `{"command": "notemd", "args": ["mcp"]}` by hand, replace it: Claude Desktop does not inherit your shell `PATH`, so that entry cannot start. The first search after Claude starts now waits up to 15 seconds for note.md to open, instead of reporting it as not running. Both tools are marked read-only. In new vaults, the AGENTS.md search section tells agents which surface to use, including inside Cowork’s Linux VM. Existing AGENTS.md files are not rewritten; copy the “Which surface to use” section from a new vault if you want it.

## v6.1102.1 — 2026-11-02

- **Fix deleting selected content in Rich mode.** Deletion follows the actual editor selection, preserving unselected metadata and trailing text instead of treating selections over 90% as the entire document.

## v6.1030.1 — 2026-10-30

- **Quick Launch enhancement plugin:** configure local apps and CLI commands in the Plugins menu and run them from Tray → Launch. The first item, Screen Reconnect, runs `uc reconnect`; saved changes refresh the tray immediately, with duplicate-run protection and failure feedback. Requires the accompanying host update.

## v6.1028.1 — 2026-10-28

- **Apple Silicon: Agent concurrency defaults to three.** Keep your saved per-Agent limit unchanged; when unset, NEXT immediately receives the new default without requiring a settings visit. Each Agent still offers limits from 1 to 5.

- **Open NEXT web sources directly in your browser.** NEXT 1.13.0 can use the new host link interface for validated HTTP(S) citations. Update NEXT and your selected Agent separately through the plugin market.

This host release is for macOS Apple Silicon only. Intel Mac and Linux remain on 6.1027.1; Windows remains on 6.811.1.

## Ebook Import plugin v1.5.7 — 2026-10-28

- **Ebook Import 1.5.7: preserve why you want to read a book.** Each queued book has an optional reading-context field for the recommender, reason and situation. It is saved as `reading_reason` in `meta.yml`, viewable in the library, and provided to AI reading as user context. CLI imports support `--reading-reason`, with a detailed usage guide and multiline examples.

## v6.1027.3 — 2026-10-27

- **Keep Markdown mode and tab switching responsive after editing metadata with an IME.** Nested metadata fields no longer leave the main rich editor waiting for an input composition that belongs to a replaced field. This can affect Task files reopened from NEXT.

This host release is for macOS Apple Silicon only. Intel Mac and Linux remain on 6.1027.1; Windows remains on 6.811.1.

## NEXT plugin v1.10.0 — 2026-10-27

- **Complete a Task with a note.** The first Place menu action opens a focused multiline field. Save the note to the Task Markdown before completing it, celebrating and invoking the configured reminder script. Failed saves retain the current draft for an idempotent retry.

- **NEXT reminder feedback distinguishes checks from changes.** Successful script runs show their reported create/update/remove counts; a no-op says no changes were needed. Saving script environment variables explicitly states that the server connection has not been tested.

## v6.1027.2 — 2026-10-27

- **Apple Silicon: configure the NEXT reminder script environment.** With NEXT 1.9.0, paste DESK_DISPLAY_URL and DESK_DISPLAY_TOKEN in the plugin settings. The host saves these values privately per local Vault and passes them only to the selected script; saved credentials are not returned to the UI.

- **See why NEXT script synchronization is pending.** Recognized error codes survive unsuccessful script exits, allowing NEXT 1.9.0 to explain missing Cube configuration, connectivity, busy synchronization or unsupported server capabilities without exposing arbitrary output.

This host release is for macOS Apple Silicon only. Intel Mac and Linux remain on 6.1027.1; Windows remains on 6.811.1.

## NEXT plugin v1.9.0 — 2026-10-27

- **NEXT filters preserve the Show placed toggle.** Project tags, Idea / Task and search no longer reveal future parked or closed cards automatically; explicitly show matching placed cards with the toggle.

## v6.1027.1 — 2026-10-27

- **Run NEXT skill scripts directly after saving a Task.** The host can execute a Python script selected from the current Vault’s skills folder without starting an AI agent. NEXT 1.8.0 uses this to sync Cube reminders after status, reminder or due-date changes; script failures preserve the saved Task and can be retried. Each device keeps its own script selection and credentials. Full Cube creation and updates require the separately deployed safe-create server capability.

## NEXT plugin v1.7.1 — 2026-10-27

- **Filter NEXT cards by Idea or Task.** Type chips are always available beside project filters; click again to clear, and combine them with project and text filters.

## NEXT plugin v1.7.0 — 2026-10-26

- **Manage reminders directly from NEXT Task cards.** The bell menu pauses, mutes, or resumes automatic reminders; More… sets a pause deadline. Reminder controls preserve task status and independent closure records. Closed cards distinguish completed, stopped, and transferred outcomes. Requires the updated Vault reminder scripts.

- **NEXT places cards with a single status choice.** The Place menu offers active, waiting, later, done, stopped, transferred, and More…; dragging saves the destination status immediately. More… opens detailed entry. Cards also have a direct Done action with a brief celebration after a successful save, respecting reduced-motion preferences.

- Fix adding the first due date to a Task that previously had none.

## v6.1025.1 — 2026-10-25

- **Delete files from Folder View.** The file context menu now offers permanent deletion with a confirmation showing the filename and full path. Cancel keeps the file; deletion keeps companion notes and any open editor content.

## v6.1024.1 — 2026-10-24

- **Update HTML sanitization protections.** Use the patched DOMPurify release consistently for rendered HTML and diagrams.

- **Rich Markdown resource menus.** Right-click images and attachments to copy their full pathname and save the original file; images also support copying the bitmap. Desktop resource menus omit Copy Link. Suppress browser refresh/navigation context menus across host and plugin windows.

- **Intel Mac and Linux catch up on rich task checkboxes.** Include the checkbox/source-preservation fix previously shipped in Apple Silicon 6.1022.2.

## v6.1022.2 — 2026-10-22

- **Restore task checkbox clicks in rich Markdown.** Checking tasks now changes only the checkbox marker, including documents with reference definitions, footnotes, or nested tables. Original formatting and undo/redo are preserved.

- **Edit anomaly tags with Timeline 1.2.1 (a separate marketplace update).** Activity and topic editors can independently set Anomaly, No anomaly found, or Pending review. Saving updates the card while retaining existing source evidence.

- **Retire the OpenClaw Chat plugin.** Remove its implementation, dedicated relay, and installation entries. It is no longer offered by the plugin marketplace.

## v6.1022.1 — 2026-10-22

- **Diagram backgrounds follow the current theme.** Pele previews use the actual rendering frame's background, including custom paper colors, and update when its theme changes. Copied PNGs retain the same background.

- **Refresh Linux beta for Debian and Omarchy packaging.** Both architectures include the recent Pele renderer, shared attachments, Chinese rich-formatting and Markdown parser fixes. Linux remains managed by the package manager; Omarchy repository inclusion and native desktop acceptance are still pending.

## v6.1021.1 — 2026-10-21

- **Rich formatting supports Chinese punctuation.** Bold, italic, strikethrough and highlights render correctly beside Chinese text without added spaces. Typing or exposing spaces at formatting boundaries, removing formatting, and undo/redo preserve the intended text and styles.

- **Keep large Markdown inputs responsive.** Update the Markdown parser to fix excessive processing time on specially formed quotes and link reference definitions.

- **Edit Timeline cards directly with Timeline 1.2.0.** The macOS host now saves edits to activity names, descriptions, start/end times, and importance from activity or topic details. Conflict checks prevent overwriting changed files, failed saves retain drafts, and manual importance is clearly labeled. Update the Timeline plugin separately from the marketplace.

## v6.1019.2 — 2026-10-19

- **Pele diagrams keep readable theme styles.** Fix black blocks and dark-theme black text in titled diagrams, separate neutral node surfaces from chart series colors, and provide light/dark defaults when theme variables are absent. The fix applies to previews, static exports, and newly published shares.

## v6.1019.1 — 2026-10-19

- **macOS diagrams now use Pele.** Previews, static exports, and newly published share diagrams use the responsive renderer with the current theme. Existing Mermaid code blocks need no migration; some syntax differs. The original Mermaid implementation remains available through a rebuild; see [compatibility and build instructions](docs/pele-build.md). Linux and Windows downloads remain on their latest available releases.

## v6.1018.1 — 2026-10-18

- **Project shares list referenced attachments in the folder tree.** Click a file to download it without leaving the current document or interrupting an unsaved draft. Wiki links to attachments such as PDFs and ZIPs are included when sharing.

## v6.1016.2 — 2026-10-16

- **Adopt answers after returning to a document and reopen Rich without an initialization error.** Answer cards use the current file session, and startup answer refreshes keep the view in sync to prevent `file-view-state-mismatch`.

## v6.1016.1 — 2026-10-16

- **Start writing in the body of a new Rich note.** The caret stays outside collapsed metadata, pasted content appears in the body, and an old tab's delayed focus request cannot steal focus after switching tabs.

- **Keep adopted answers in Rich documents with footnotes.** Answer adoption uses the file editor's source-preserving insertion. A rejected insertion leaves the answer pending and its card available to retry.

## v6.1015.2 — 2026-10-15

- **Download the latest available package for your platform.** The website now offers Linux beta downloads for x86_64/aarch64 alongside Windows. Links find actual published packages even when the newest release omits that platform; Linux ARM never falls back to an x86_64 package.

- **Recover desktop identity checks without restarting.** Settings retries clear only resolved updater identity errors, the plugin market Refresh retries platform detection, and failed Linux title-bar saves restore the saved selection for another attempt.

- **Linux beta packages.** Debian 12 `.deb` packages target x86_64/aarch64; the Omarchy repository recipe is not yet submitted. Updates use the package manager. Native plugins need a Linux build; app-internal agent panels are excluded. Wayland/fcitx5/tray acceptance is pending, and aarch64 has not been verified on a native desktop machine. See [Linux notes](docs/linux-omarchy.md).

- **Linux desktop launch and window controls.** Wayland sessions can launch smart search or plugin windows through Hyprland bindings shown in Settings. Linux GUI startup accepts allowlisted environment overrides, and window title bars follow Hyprland defaults with a saved override.

## v6.1015.1 — 2026-10-15

- **Choose whether single-file shares use your current theme.** The Share settings checkbox is on by default; turn it off to use the built-in default theme. `notemd share file.md --no-theme` uses the default theme for that command without changing your preference.

## v6.1014.3 — 2026-10-14

- **Restore the Rich editor context menu on shared pages.** Formatting, headings, lists, table alignment, notes and clipboard actions reuse the desktop menu. Menus fit narrow screens and window edges, and delayed paste cannot target a different file or editing mode.

## v6.1014.2 — 2026-10-14

- **Shared pages use a compact editor toolbar matching the desktop app.** Icon tabs switch between Rich and Source with keyboard navigation; undo, notes and changes use compact controls, and submission options open in a popup.
- **Shared-page Source editors fill the available window height.** Both enhanced and basic editors resize with the viewport, while the changes panel leaves space for editing.

## v6.1014.1 — 2026-10-14

### Added

- **Collaborators can use Rich / Source editing directly on shared pages.** Formatting, tables, formulas, selection notes and Mermaid previews use the published document theme. Basic editing remains available if the enhanced editor cannot load.
- **Shared pages gain My changes.** Review changes across files, undo individual edits and add a submission message. Keep editing during submission and retry the original submission if delivery fails.
- **Open received projects in note.md for offline collaboration.** Confirm a share link, download the project, edit and annotate with the local editor, then submit changes and view the owner's response. Read-only links allow local editing without permission to submit.
- **Bring collaborative drafts forward to a newer publication.** Resolve conflicts individually in the browser or desktop app. Desktop updates also handle changed attachments while preserving local work; browser updates can be undone. Removed files and notes that can no longer be located can be exported.

### Improvements

- **Rich and Source editing preserve more of the original Markdown.** Untouched line endings, list styles and reference definitions remain intact. Both modes share undo and draft recovery, protecting pending input when switching modes, closing tabs or saving.
- **Image and table editing is more reliable.** Image insertion, resizing and deletion preserve surrounding text and references. New table rows retain column alignment, including tables with only a header.
- **Memory 2.5.3 updates its collaborative-document interface and shared table controls.** Update it separately from the plugin marketplace.
- **File → Latest Created shows up to 10 documents again, increased from 7.**

### Fixed

- **Basic shared-page editing protects existing owner notes and untouched line endings.** Editing a few words no longer normalizes line endings throughout the document, and existing owner notes cannot be removed through the fallback editor.
- **Draft previews no longer load external or unshared images automatically.** Shared images still display, while other image URLs remain in the Markdown.
- **Received-project submissions and updates protect open files.** Pending saves and in-flight Save As operations finish before updates proceed. Attachments and read-only tabs are not saved as document text.

### Known limitations

- Real mobile Chinese/Japanese IME and some native platform flows remain unverified. Existing iOS build and free-upload CPU acceptance issues remain tracked. See the [verification record](docs/superpowers/reports/2026-10-14-project-share-e1-e4-verification.md) for coverage.

## v6.1013.2 — 2026-10-13

- **Shared projects keep browser drafts across published versions and show your submission results locally.** New-version prompts let you refresh when ready, continue a draft against its original version, or export a backup.

- **Owners can return review decisions and an optional reply to collaborators, with per-submission receipt controls and retry.** Earlier submissions are grouped as superseded and remain available for manual review.

- **Project sharing exposes the current published version and delivers collaboration receipts.** Visitors can securely check review results and replies; withdrawn shares stop exposing them.

- **Project sharing accepts richer external suggestions while keeping existing links and saved feedback compatible.** Review messages, self-reported AI assistance and comments with surrounding context appear alongside suggestions.

## v6.1013.1 — 2026-10-13

### Improvements

- **External suggestions for Git projects can become branches with guest attribution or exported patches.** The merge target is remembered per project, without switching branches, pushing, or changing the working tree.

- **Project sharing supports accepting, rejecting and editing individual suggestions.** Compare later changes to the original with external suggestions, promote reviewed comments into your document, and reopen automatically saved review progress.
- **Project sharing gains a lossless merge foundation for upcoming per-change review.** Merge calculations preserve the original formatting and flag changes to trust fields, hidden characters and existing owner annotations for individual confirmation.

### Fixed

- **Project review restores decisions when switching files and lets you close while comments are locating.** Malformed suggestions no longer repeatedly scan the same text, and trust-field comments stay manual across supported line endings. Risky changes clearly require individual confirmation.
- **Suggestions for files removed from a shared project cannot write back.** Historical feedback remains available to copy or reject.

## v6.1012.2 — 2026-10-12

### Fixed

- **Project sharing resumes interrupted uploads by part.** The entry page becomes readable first, and the full project replaces it only after both uploads are confirmed. ZIP downloads contain only the approved documents and attachments.
- **MEMORY.md and USER.md stop being rewritten during unchanged syncs.** Valid projections are reused until their source or time boundaries change.
- **Heading links work in the Rich editor.** In-document links locate headings, including Chinese text and punctuation.

### Added

- **Agency is available from the plugin market.** Review collaboration with source quotations, generate a date range in a resumable daily queue, and start or stop the same queue from the CLI. Updated Claude, Codex and DeepSeek plugins support its isolated analysis tasks.

## v6.1012.1 — 2026-10-12

### Fixed

- **Finder metadata no longer blocks sharing-project deletion.** Ordinary `.DS_Store` files are cleaned up with the managed mirror; source documents and unknown user files remain protected.

- **The shared reader sidebar toggle keeps its arrows aligned.** Expanding and collapsing the file panel no longer moves the arrow onto the divider.

### Improvements

- **See ZIP upload progress in the sharing project.** The project shows bytes sent and percentage, then waits for extraction and publication confirmation before reporting success.

## v6.1010.5 — 2026-10-10

### Improvements

- **Project sharing becomes available as soon as the entry document is uploaded.** The approved documents and attachments follow in one ZIP; complete publications switch atomically, and Download all reuses the retained archive.
- **Shared reading pages adapt to the window width.** A sidebar icon follows the file panel, the document starts without a toolbar row, and files offer a right-click download action.
- **Choose the shared document theme.** “Use current theme” is selected by default; turning it off publishes with the built-in default theme.

## v6.1010.4 — 2026-10-10

### Changed

- **Shared projects now use your current Markdown theme.** Published pages render diagrams, formulas and highlighted code, with a Folder View file tree that starts collapsed and sorts recent files first. Set a share title before publishing; the browser title shows read-only or editable mode. Personal drafts keep diagram code until reviewed and republished.

## v6.1010.3 — 2026-10-10

### Changed

- **Create a sharing project directly from the current document.** Each entry document has its own project and link, using its folder to resolve references. Unpublished projects stay in the list, missing referenced files no longer prevent sharing existing content, and projects can be deleted after revoking their link without deleting source documents.

## v6.1010.2 — 2026-10-10

### Changed

- **Project sharing now follows the app’s settings layout.** Share contents and the feedback inbox have separate navigation, with a fixed publish action, clearer file selection and links, and consistent light, dark, and narrow-window styling. Switching sections keeps your review draft.

## v6.1010.1 — 2026-10-10

### Added

- **Share a project with its referenced documents from File → Share Project.** Choose a project folder, including folders outside the vault; note.md keeps a local Sync mirror and publishes a static page. Recipients can edit Markdown and annotate selected text in their browser, with local drafts and automatic feedback submission. Retrieve feedback in note.md and review each file before applying changes to the original documents.

## v6.1009.2 — 2026-10-09

### Fixed

- **Rich Markdown resolves root-relative resources from the vault first.** Images, HTML audio/video and posters, and local file links such as `/ssot/...` now try the vault before falling back to the full filesystem path. Encoded spaces and filenames resolve consistently without changing the Markdown; plugin editors use the same rules within their existing vault permissions, and each editor keeps its own document directory.

## v6.1009.1 — 2026-10-09

### Fixed

- **Vault Sync no longer mistakes a HABITAT snapshot path migration for a second edit.** When devices move the same snapshot to the new path and only one generates a new version, sync merges ordinary files and keeps the new snapshot. Truly different edits on both devices still require explicit reconciliation.

## v6.1008.2 — 2026-10-08

### Fixed

- **HABITAT snapshots no longer block Vault Sync on older hosts after migration.** Host 6.1008.2 stores schema 2 snapshots at a new path and moves any existing schema 2 snapshot from the legacy path while preserving its bytes and Git history. HABITAT 0.5.3 requires this host version. A device whose older host has already committed a schema 2 snapshot at the legacy path must upgrade the host before it can resume syncing.

## v6.1008.1 — 2026-10-08

### Changed

- **HABITAT separates recent attention from accumulated knowledge.** HABITAT 0.5.0 can save dated observations and a 30-day focus window alongside the existing knowledge structure. Version comparison distinguishes attention shifts from structural changes, and older snapshots remain readable. The plugin now opens the full concept-and-project city by default, keeps background entities separate, and represents concept growth with varied buildings across connected mountain and river terrain. Install the updated plugin separately.
- Updated the transitive `devalue` dependency to 5.9.3 to address three security advisories without changing the Svelte version.

- Updated `prosemirror-view` to 1.42.3 across editor dependencies to fix an HTML-paste security vulnerability.

## v6.930.3 — 2026-09-30

### Added

- **HABITAT can build a knowledge city from your Vault.** The host now provides scoped access to source-checked index snapshots and a dedicated Git-backed knowledge-structure file. HABITAT 0.1.0 can generate a local structure, inspect its evidence and compare saved versions; Vault Sync protects pending writes and divergent histories. Install the plugin separately from the marketplace.

## v6.930.2 — 2026-09-30

### Fixed

- Fixed STRATA failing to open large Vaults with `SNAPSHOT_LIMIT: unit metadata exceeds budget`. Index snapshots now stream file priorities and load paragraph references only for requested files, preserving source validation and extraction budgets. Metadata memory budgets are now 64 MiB per snapshot/file and 256 MiB across cached snapshots.

## v6.930.1 — 2026-09-30

### Added

- **STRATA turns your indexed knowledge into contour maps and 3D terrain.** Filter by document date, explore topic groups and individual peaks, distinguish personal knowledge from confidentiality, and inspect supporting source passages. The separately installed STRATA 0.1.0 plugin requires this host version.
- **Scoped knowledge extraction with Claude, Codex, and DeepSeek.** Updated Agent plugins support STRATA's explicit document and text budgets, source-quote checks, progress, and interrupted-task recovery. Browsing the local index does not start AI extraction.

### Changed

- **Plugin index access is scoped and source-checked.** New read-only index APIs reuse your search priorities and enforce date ranges, source hashes, and permission changes. The derived search index rebuilds once on upgrade to add explicit confidentiality labels; source documents are unchanged.

## v6.929.1 — 2026-09-29

### Added

- **File → Latest Created shows the seven newest Markdown files in the Vault.** It includes nested folders and ranks files by their latest creation or modification time. The menu updates after file changes and opens the selected document directly.

### Fixed

- **Typeset Reader 0.2.4 completes later pages with local images.** HTML `<img>` elements and Markdown image paths containing percent encoding, query strings, or fragments now use the same validated file snapshots. Missing or disallowed images fail before pagination instead of ending continuation with an opaque access-denied error.
- **Typeset Reader 0.2.3 restores the Chinese book layout.** The original 170 × 240 mm page, red book cover, chapter ornaments, typography, and spacing share one template. Chinese quotations no longer gain an extra gray rule; inline code stays monospace and footnote markers regain readable sizing. Optional verified system-font downloads now match the original Source Han SC and LXGW WenKai faces, with code and footnote fonts; existing subsets remain fallbacks and no fonts are bundled. Existing pagination caches refresh automatically.

## v6.924.1 — 2026-09-24

### Fixed

- **Markdown opens directly in the selected theme.** Effie is ready before the document first appears, without the initial default-theme flash. Theme loading starts earlier, duplicate reads are shared, and unchanged offline fonts no longer undergo repeated full validation.
- **Effie's offline headings and bold text match the original web fonts.** Explicit local font weights prevent macOS from adding another synthetic bold stroke. Normal body text keeps its original weight.

## v6.923.1 — 2026-09-23

### Fixed

- **Effie Markdown themes can install their fonts for offline use.** Theme settings download the verified LXGW WenKai Lite text and monospace faces into the macOS user's font library. Once all faces are present, the host uses local fonts; otherwise Effie keeps its existing CDN subset loading.
- **Typeset Reader 0.2.1 installs optional book fonts for the whole macOS user account.** Template context menus download pinned open-source fonts from public CDNs into `~/Library/Fonts`, verify each file, and refresh pagination. The plugin contains no bundled font files or embedded font set; existing system fonts and offline fallbacks remain available.
- **Typeset Reader 0.2.0 opens and paginates large books much faster.** Fonts and compiler work are reused across batches, opening stays responsive during preparation, and long first chapters no longer bypass the preview budget. Reading views show progress, release offscreen pages, and cancel obsolete work when closed or switched.
- **Ebook Import 1.5.2 shortens titles with a colon when naming imported book folders.** A title such as `Agency: The Psychological History` now creates `Agency/`, matching titles that use `_ `.
- **Conversation Transcript Corrections 0.1.13 no longer mistakes formatter-added spacing for a customized managed block.** Its AGENTS.md block now uses formatter-stable spacing and precisely migrates every exact layout produced by the two previously published templates, while real user edits remain protected from overwrite.
- **Conversation Transcript Corrections 0.1.12 recovers from a synced missing final newline without weakening its reviewed baseline.** When the live dictionary is byte-for-byte the trusted recovery snapshot except for its final LF, initialization restores that exact reviewed byte atomically; comments, fields, any other whitespace, and every other external change still fail closed.
- **Conversation Transcript Corrections 0.1.11 initializes reliably when first opened.** The plugin no longer blocks the protocol loop while waiting for the current Vault and trusted Host author identity; the window waits briefly and continues automatically as soon as the identity service responds.

## v6.922.1 — 2026-09-22

### Changed

- **Ebook Import 1.5.1 preserves more book structure for Typeset Reader.** Calibre now emits semantic HTML tags, and imports retain heading levels, contents links, quotations, notes, superscript/subscript, highlights, strike-through text, definition lists, and figure captions. Page-break markers and hidden content are removed semantically instead of deleting digit-only or code-like lines.

### Fixed

- **Root-relative Markdown links inside the Vault now open the intended Vault document.** Links such as `[Daily note](/dailynote/2020/2020-03-22.note.md)` resolve `/` from the Vault root instead of the computer's filesystem root; plain `/...` values in `resource` metadata are clickable too. Explicit `file://` links keep their filesystem meaning.
- **Popup menus no longer show an extra blue outline when the menu container receives keyboard focus.** Menu items and controls keep their normal focus indication.
- **Conversation Transcript Corrections 0.1.10 can be maintained from another machine or Host author identity.** An existing dictionary keeps its original subject while each human change records the current trusted Host author as its reviewer. Review batches that already contain accepted proposals are retained as audit history and no longer offer a delete action.

## v6.921.2 — 2026-09-21

### Changed

- **Typeset Reader 0.1.1 adds persistent template controls to the page context menu.** Readers can keep automatic content-language detection or explicitly choose Wonderous Book or the AIWriter CJK template; zoom remains in the same context menu.

### Fixed

- **Typeset books now show their metadata title in the editor tab and single-document window title.** `book.typeset.md` falls back to its book-directory name when metadata has no usable title.
- **Large books remain readable while later pages are still being typeset.** Background pagination no longer blocks page requests, and the AIWriter continuation template no longer inserts an unintended blank even page.

## v6.921.1 — 2026-09-21

### Added

- **Typeset Reader 0.1.0 turns `*.typeset.md` books into a paginated Typst reading view.** It uses wonderous-book by default and automatically applies the AIWriter book template to Chinese, Japanese, or Korean content. The first pages appear while the rest of a large book continues rendering, and the finished page cache makes reopening instant. The view keeps the title in the editor tab, uses an ebook icon, and moves zoom controls into the page context menu.

### Changed

- **Ebook Import 1.5.0 now writes book sources as `book.typeset.md`.** Existing `book.md` libraries remain readable, while newly imported books open automatically in Typeset Reader when it is installed.

### Fixed

- **Long-running plugin requests are no longer mistaken for idle processes.** Large Typst books can continue rendering beyond the idle timeout without the plugin channel being closed.

## v6.920.1 — 2026-09-20

### Changed

- **Conversation Dictionary 0.1.0 turns reviewed communication transcripts into reusable, context-specific ASR corrections.** Users can import an evidence-backed historical review dataset, inspect and edit proposed names or terms, and approve selected changes in one transaction. Entries can be shared across contexts while replacement and preserve rules remain independently scoped; Agent-facing CLI actions may query or submit drafts but cannot approve them. The companion `build-conversation-dictionary` Skill is included for explicit installation and analyzes only conversations the user participated in.
- **Knowledge Browser 3.2.0 adds an interactive graph as its default view.** Six
  knowledge-object types and multi-party relations are shown together without
  flattening relation roles into misleading pairwise facts. Users can switch
  between the full dataset and the current record's neighborhood, inspect
  connected details, drag, zoom, fit, and return to Reading, Relation groups,
  Time, or Diagnostics views. The viewer also accepts extractor rules 3.1.0 and
  3.1.1 for dataset schema 3.1.0, including the latest diagnostics, while paired
  3.0.0 files remain readable.

## v6.916.1 — 2026-09-16

### Changed

- **Knowledge Browser now opens selected JSON files in the main editor.**
  Its Reading menu command always presents a JSON file picker, then opens the
  selection directly in Knowledge Viewer with the existing Rich / Source /
  Knowledge Viewer switcher. The standalone plugin window and its duplicate
  dataset-browser path have been removed.

## v6.915.4 — 2026-09-15

### Changed

- **Knowledge datasets now open directly in the main editor's Knowledge Viewer.**
  JSON files identified as `knowledge-representation-dataset/3.0.0` default to
  the read-only knowledge browser while keeping Rich, Source, and Knowledge
  Viewer in the existing mode switcher. Ordinary JSON continues to use the
  standard editor, and the Reading menu contains a single knowledge-browser
  entry without a duplicate source-edit action.
- **JSON Source view now expands compact documents into readable, editable lines.**
  Entering Source for a valid `.json` file applies two-space indentation while
  preserving number spellings, string escapes, duplicate keys, and key order.
  Invalid JSON and JSONC remain untouched; formatting appears as an unsaved
  edit so it can be saved or discarded, and knowledge JSON can still switch
  back to Knowledge Viewer.

## v6.915.3 — 2026-09-15

### Changed

- **Plugin CLI commands now run without opening a note.md window.** File-less
  v2 commands such as `apple-notes-sync` execute directly on the native plugin
  runtime, so macOS no longer creates or focuses a second app window. Plugin
  request timeouts also retain the value declared by the plugin instead of
  falling back to the host's 60-second startup guard.
- **Ebook Import 1.4.1 uses a cleaner directory name for suffixed titles.**
  Text after the first `_` or `-` is omitted from a newly imported book's
  folder name, while the complete original title remains in the book metadata.
- **Apple Notes Sync 1.0.4 can restart from a Finder-touched empty mirror.**
  A lone `.DS_Store` no longer looks like user data after `applenotes/` is
  cleared. Genuine unknown files still fail closed, and a failed preflight no
  longer creates an empty identity map that could bypass that protection.
- **Apple Notes Sync 1.0.3 keeps all persistent sync state in the Vault.**
  Automatic-sync settings, the latest result and source identity map now share
  `applenotes/id-sync.json`; the plugin no longer recreates a separate state
  file in macOS Application Support. Removing `applenotes/` also clears the UI
  history and disables automatic sync instead of resurrecting stale state.
- **Sync plugin menus now use consistent Apple-style action labels.** Product
  names remain Apple Notes Sync and Roam Research Sync, while their menu
  commands read “Sync Apple Notes…” and “Sync Roam Research…”.

## v6.915.2 — 2026-09-15

### Changed

- **Apple Notes Sync now keeps readable paths and one central identity map.**
  Accounts and folders no longer carry ID suffixes, notes use
  `YYYY-MM-DD-title-slug.md`, and attachment names are readable. Source IDs have
  moved out of paths and note YAML into `applenotes/id-sync.json`, which also
  keeps stable numeric suffixes for genuine name collisions. Existing mirrors
  migrate in place with the same conflict, recovery and deletion protections.
- **Roam Research Import is now Roam Research Sync.** The new name and
  description reflect its actual role: keep using Roam while gathering pages
  and daily notes into the Vault for agents to search and compute across. The
  JSON export remains available as a full-graph initialization path, and all
  existing plugin IDs, CLI commands and sync ledgers remain compatible.

## v6.915.1 — 2026-09-15

### Added

- **Apple Notes Sync 1.0.0 mirrors Apple Notes into a read-only Vault archive
  on macOS.** Accounts and nested folders keep their original organization
  under `applenotes/`; filenames combine UTC creation time, a stable source ID
  hash, and a readable title slug. The plugin follows additions, edits, moves,
  renames, and deletions through manual or five-minute automatic sync, exports
  supported attachments, and includes `apple-notes-sync` plus a standalone CLI
  for cron. Interrupted updates recover from a journal, replaced and deleted
  copies remain in plugin trash, and incomplete Notes reads never cascade into
  deletion.

### Changed

- **Markdown with top-level YAML `readonly: true` is now actually read-only.**
  Rich view, Source view, metadata properties, manual and automatic saves,
  Save As, overwrite, and history restore all respect the source-controlled
  boundary while external synchronization can still refresh the open document.

## v6.914.1 — 2026-09-14

### Fixed

- **CLI output no longer crashes when an Agent closes its subprocess pipe.**
  Closed stdout or stderr is now handled without a Rust panic, so commands keep
  their intended exit code instead of producing `SIGABRT` / exit 134 crash
  reports. On macOS, follow-up desktop launches go through LaunchServices to
  avoid inheriting an Agent sandbox; completed plugin commands now reliably
  keep the desktop process running without revealing a hidden window.
- **Assistant Mail 0.1.6 keeps sender filtering disabled until the user turns it
  on again.** The Worker no longer treats the unfiltered setting as a one-hour
  setup window, and the settings window now describes the persistent behavior.
  Exact recipient validation remains enabled.
- **Assistant Mail 0.1.5 no longer reports a successful settings write as a
  Vault directory permission failure.** If a Git, backup or sync tool recreates
  the plugin-owned directories with read-only `0755`-style permissions, the
  plugin safely restores `0700` before reading the existing key. Writable
  directories, symbolic links and exposed key files remain blocked.

## v6.912.1 — 2026-09-12

### Added

- **Assistant Mail 0.1.4 uses the Vault as its portable mail archive and has an
  explicit Agent contract.** Messages are stored under the configurable
  `ssot/mails` archive as paired raw `.eml` and integrity `.json` files. New
  Vaults document that layout, plugin control state, metadata-only query flow,
  trusted HTML preview and human-confirmed deletion boundary in `AGENTS.md`.
- **Assistant Mail 0.1.2 renders HTML email previews safely.** The trusted plugin window now preserves sanitized HTML structure and formatting inside an empty-permission sandbox iframe. Scripts, event handlers, forms, nested pages, navigation attributes and remote resources are removed or blocked by a deny-by-default CSP; plain-text messages keep an escaped fallback, while Agent CLI output remains metadata-only.

### Fixed

- **Operational CLI commands keep note.md available without revealing its main window.** If the desktop process is not running, commands such as Assistant Mail sync start it in the background. A hidden window stays hidden and does not take focus, while an already visible window remains visible. Help, version, invalid commands and explicit file opening retain their prior behavior.
- **Assistant Mail no longer invokes macOS Keychain when its settings open or save.** Plugin 0.1.1 keeps the Worker key in the active Vault at `.notemd/assistant-mail/.local/access-key`, with atomic writes, private file permissions and a colocated Git ignore rule. The settings page shows the exact location and explains that a plaintext Vault key remains readable to processes running as the same OS user.

## v6.911.1 — 2026-09-11

### Added

- **Assistant Mail securely brings a dedicated inbox into note.md.** The new marketplace plugin pulls mail admitted by the configured Cloudflare Email Worker into private local storage, lists every synchronized message and shows a plain-text-only preview without rendering untrusted HTML or remote resources. A one-hour setup window can receive Gmail's forwarding confirmation message before sender filtering automatically returns to strict mode; afterward users can save one exact envelope sender. Agent commands remain metadata-only, the access key stays in macOS Keychain, and permanent deletion still requires reviewing and confirming an exact frozen plan in the trusted plugin window. The deployed mailbox is `xiaobu@5000g.com` and its service endpoint is `https://mail.5000g.com`.

## v6.910.3 — 2026-09-10

### Fixed

- **Rich editing preserves image paths that contain spaces.** Encoded Markdown image destinations such as `%20`, `%23`, and `%25` remain reversible when a document is saved or reopened, so book-index covers no longer turn into invalid plain-text image syntax.

## v6.910.2 — 2026-09-10

### Fixed

- **Index Viewer now uses the consistent Chinese name “索引查看器”.** Its marketplace name, view label, and menu copy are aligned; the Chinese menu entry is “打开索引查看器”.
- **Rich view opens encoded local links correctly.** Markdown links with spaces or Chinese characters now resolve to the actual file path. Encoded filename characters such as `%`, `#`, and `?` are preserved without double decoding, including links from book indexes.

## v6.910.1 — 2026-09-10

### Added

- **Book indexes now default to cover galleries.** Ebook Import generates heading-based, single-line indexes that open the latest summary or other reading notes, list additional reading links, and use local `cover.jpg/png` images. Books without notes remain listed as pending. Category changes and completed summaries rebuild indexes immediately; clean active file viewers refresh automatically. Imports retrieve metadata and covers from Open Library with an Apple Books fallback; existing books offer explicit enrichment, with ISBN or exact title/author matching and preservation of existing covers.

- **Browse file indexes in four layouts.** The Index Viewer plugin opens `*.index.md` as a searchable table, grouped list, swimlane board or cover gallery. Markdown headings define category hierarchies; each file occupies one list line with inline fields, tags and a description. List indentation can vary without changing category membership, and the default view follows the headings; bundled templates and an Agent skill help create indexes from real files. Tags and WikiLinks open the same knowledge pages through the host, including creating a missing page on click; both appear in backlinks to their index entries. Relative file links remain supported. Requires note.md 6.910.1 or newer. Unsupported content falls back to Markdown editing.

### Fixed

- **Timeline 1.0.4 now opens at the configured time.** The timeline calculates the schedule position inside its own scroll area, so the title, toolbar and legend no longer shift the visible time by about two hours.

## v6.909.6 — 2026-09-09

### Added

- **Tabs can now be closed in groups from their context menu.** Right-click a tab to close that file, close every tab to its left, or close all tabs. Existing save and discard prompts still protect modified files, and cancelling stops the remaining batch.

### Fixed

- **Plugin changes now take effect without restarting note.md.** Installing, updating, reinstalling, enabling, disabling or removing a plugin refreshes its runtime, menus, shortcuts and open plugin views immediately. The marketplace also reports views it closed and any reload failure.

## v6.909.5 — 2026-09-09

### Fixed

- **The Note view icon now matches its neighboring mode controls.** The sparkle keeps its shape while inheriting the same color and active-state treatment as Rich, Source and other file views.

## v6.909.4 — 2026-09-09

### Added

- **Note files use the same format-driven view switch as plugins.** `.note.md` and `.notes.md` now expose their built-in outline beside Rich and Source through the shared file-view routing. The orange sparkle continues to identify Note, while Timeline uses a circular clock icon.
- **Timeline 1.0.3 opens at the time you choose.** The Timeline settings page adds an opening position, defaulting to 09:00, and keeps the entire classification and time configuration together. Moving to the previous, next or selected date replaces the document in the current tab instead of adding another tab.

## v6.909.3 — 2026-09-09

### Added

- **File views now share the Rich/Source switch.** Matching plugins receive one compact host-owned segment beside Rich and Source, including a retry path after loading or parsing falls back to the built-in editor. The host reserves this toolbar space instead of covering plugin content, and plugin navigation can reopen a matching file directly in its declared view.
- **Timeline 1.0.2 adds compact date navigation.** Move exactly one day backward or forward, or click the date to choose another day. Flat diary folders and year archives are supported across year boundaries; a missing date stays on the current timeline and never creates a file.

## v6.909.2 — 2026-09-09

### Fixed

- **Timeline views now finish loading.** The host serves its plugin bridge as a CSP-approved same-origin script, so file views can acknowledge the document instead of remaining on “Loading file view…”. Timeline 1.0.1 also adds **Plugins → Reflect → View Timeline**; it uses the current matching file and opens the file picker when no document is open. Update note.md to 6.909.2 before installing the plugin update.

## v6.909.1 — 2026-09-09

### Added

- **Open files in purpose-built plugin views.** Plugins can declare rules for extensions, file names, paths and frontmatter properties. note.md selects a matching view consistently, keeps source editing available and restores the file’s built-in editor if loading or parsing fails.
- **View daily timelines as a vertical schedule.** Timeline 1.0.0 displays overlapping activities, short moments and nested topics with five soft category colors. Edit keyword rules in the view; classification only checks whether the activity category contains a keyword. Update note.md first, then install Timeline from the plugin marketplace and restart.

## v6.908.1 — 2026-09-08

### Changed

- **Start writing without choosing a filename.** New Document, the keyboard shortcut and tray Quick Note now create an empty temporary note directly in the Vault's configured inbox. New Canvas creates `untitled.canvas` in `Vault/canvas`, with a numbered suffix when needed, and opens immediately without a save dialog.
- **Saving names temporary files for you.** A Canvas uses the first text card's title to form `YYYY-MM-DD-slug.canvas`; if no usable title is available, it uses `YYYY-MM-DD-HHmmss.canvas`. New notes use the same date-and-title convention with `.md`. Existing names are kept, name collisions receive a numbered suffix, and Canvas autosave preserves the temporary name until an explicit save.

### Fixed

- **Canvas navigation and selection behave consistently.** Pan, Space-pan and interaction lock no longer accidentally drag cards. Moving a multi-node selection by its empty area now persists correctly and can be undone once, including grouped contents. Canvas dialogs and popovers support keyboard focus, and contextual controls stay within the canvas.
- **Saving while typing preserves unsaved changes.** File writes and automatic naming are coordinated so autosave cannot recreate an old temporary filename. Continuing to edit or undoing to earlier text while a save is running keeps the correct unsaved state.

## v6.906.2 — 2026-09-06

### Added

- **Sync meetings with one command.** Meetings 1.0.3 adds `notemd meetings-sync` to incrementally archive new or changed Hemory transcripts into the configured Vault. It supports an optional source directory, `--user`, `--timezone`, `--dry-run` and JSON reports. Repeated runs skip unchanged meetings; local edits are protected from overwrite. Update note.md to 6.906.2 first, then update Meetings in the plugin marketplace and restart.

### Fixed

- **Plugin CLI source directories reach the plugin correctly.** Commands that do not request document context no longer try to open their path argument as a text document. This fixes explicit Hemory source paths while preserving PDF file loading and rendering. Meetings CLI processes also exit cleanly when the command finishes.

## v6.906.1 — 2026-09-06

### Changed

- **All 16 production plugins receive a coordinated release.** OpenClaw joins the marketplace for the first time; the developer fixture is excluded. Update note.md first, then update plugins and restart. Memory 2.5.2 requires note.md 6.906.1 or newer for the completed document editor; back up collaborative documents before upgrading, and restore matching data and software together if rolling back.
- **Memory upgrade note:** the next successful save upgrades shared-document state to v6. Before upgrading, save or export unsaved drafts and back up both the Markdown document and `plugin_data/notemd.memory/` in the app data directory. Older plugins cannot read v6; downgrading only the plugin is not a rollback.
- **Settings and plugin windows share a clearer, keyboard-friendly interface.** Settings keep navigation and actions visible in narrow windows. Plugin windows use readable supporting text, consistent light/dark colors, visible focus and shared popup menus while retaining their individual workflows. Settings and confirmation dialogs preserve in-progress work and explain failed saves; Agent chat retains unsent drafts when reconnecting.

### Fixed

- **The collaborative Memory document supports whole-document editing.** Cross-block selection, cut/paste, clearing the document, trailing blank paragraphs and hard breaks now persist correctly, and saving no longer interrupts typing or IME input. Formatting, lists, links, images and tables have visible controls; unsaved drafts can be recovered, compared and retried. Block-aware undo checks its target before restoring text, including after an external move. The updated Memory plugin and host Editor Kit must be deployed together.

## v6.905.6 — 2026-09-05

### Changed

- **Smart Lookup puts the results first.** Matching notes and the first original-text preview appear directly, with just one Open original action and a More menu for copying references, quick answers and in-depth research. The window stays a stable size, supports keyboard navigation and narrow layouts, and shows a scrollable activity history with an explicit Stop action.
- **Time-sensitive questions are narrowed before retrieval.** The fast planning step separates document-date constraints from search topics, using a frozen local date and time zone. Validated boundaries apply to every search query instead of treating phrases such as “last week” as keywords. Update Claude Agent to 1.0.30, Codex Agent to 1.0.17 or DeepSeek Agent to 1.1.16 for the matching planning instructions.

### Fixed

- **Interrupted work no longer replaces newer results or answers.** Stopping, changing the question or selecting different notes invalidates late responses. Failures preserve available matches and show concise, actionable messages without exposing raw service errors; copying research instructions never starts an Agent by accident.

## v6.905.5 — 2026-09-05

### Changed

- **The table of contents uses a cleaner current-position highlight.** The blue highlight remains easy to spot without the extra dark strip on its left edge.

## v6.905.4 — 2026-09-05

### Changed

- **The table of contents now follows your reading position.** While it is open, scrolling a Markdown article in Rich or Source mode highlights the corresponding heading, including when multiple headings share the same title.

## v6.905.3 — 2026-09-05

### Added

- **A read-only table of contents makes long Markdown articles faster to navigate.** Open the new outline-style view beside Sidecar Notes and History to preview the current document's heading hierarchy—including unsaved edits—and jump directly to any section, even when heading titles repeat.

## v6.905.2 — 2026-09-05

### Changed

- **Infinite Canvas controls are easier to scan and stay close to the work.** A centered icon dock now groups creation, navigation, clipboard and history actions, while selection-aware toolbars expose the relevant node, multi-selection, group and connection controls beside the canvas content. Refined cards, group labels, handles and selection states improve visual feedback, and multiple selected nodes can receive one color in a single action.

## v6.905.1 — 2026-09-05

### Added

- **Infinite Canvas gains a fuller editing toolset.** Switch between select, pan, freeform lasso and frame drawing; align, distribute or separate overlapping selections with smart guides; resize multiple cards together; and fit groups around their contents. Connections choose sensible facing sides and their labels edit in place. Touch drawing yields to navigation when a second finger arrives, new and pasted cards follow the last pointer position, and view locking, simplified low-zoom rendering and indexed geometry keep larger boards easier to navigate.

## v6.904.8 — 2026-09-05

### Fixed

- **The governed Memory document now supports normal Markdown editing.** Enter and Shift+Enter, multi-paragraph paste, text insertion and deletion, and undo/redo work inside one stable knowledge block; continuous typing is coalesced before durable save without losing IME input or remapping an acknowledged editor state. Edits that cross governed block boundaries still stop safely instead of guessing identity. Requires Memory 2.5.1.

## v6.904.7 — 2026-09-04

### Added

- **A MEMORY-first governed coauthoring preview.** Memory 2.5.0 can create and locally edit a background document with stable block identities; content, proposals, exact-revision assessments and audit state reopen from one durable commit. Agent suggestions remain pending until a human accepts them, and stale results never overwrite concurrent edits. Claude Agent 1.0.29, Codex Agent 1.0.16 and DeepSeek Agent 1.1.15 run the shared review task inside real input-only isolation.

### Security

- **Governed coauthoring no longer trusts Agent task files in the Vault as its isolation boundary.** All three providers compile in the same task protocol, and Memory enables the action only for a healthy provider advertising that exact task, complete machine results and input-only isolation; older providers fail closed.

## v6.904.6 — 2026-09-04

### Fixed

- **Infinite Canvas controls now perform the actions they show.** Groups can be created around a selection, moved with all fully contained cards—including nested or overlapping selected groups—resized, renamed, styled and ungrouped without deleting their contents. Edge reconnect handles, labels, arrow ends and colors now write back to `.canvas`; undo/redo reacts immediately, keyboard movement persists, and desktop/iOS clipboard fallback and touch targets are reliable.

## v6.904.5 — 2026-09-04

### Added

- **Infinite Canvas adds an Obsidian-compatible visual workspace.** Create and open standard `.canvas` files, arrange text, file/image, link and group cards, connect and label them, and use pan/zoom, multiselect, resize, copy/paste and undo/redo. Canvas documents use guarded atomic autosave and external-change handling, preserve unknown JSON Canvas fields for round trips, render Markdown cards safely with one active editor, and load the Svelte Flow surface only when a canvas tab is opened. Desktop file drops and iOS Open In/export-copy flows use bounded local-resource access without embedding remote webpages.

## v6.904.4 — 2026-09-04

### Changed

- **YAML frontmatter now reads like a metadata card instead of a spreadsheet.** The rich editor and shared pages use a quiet, rounded property panel with compact key/value rows and pill-style scalar lists. Wikilinks, Markdown links and bare web addresses are visually recognizable and clickable in reading mode, while editing still preserves their complete source text.

- **Smart Lookup now narrows time-sensitive questions before searching.** Its single fast Planner first estimates a conservative document-date window for requests about current status, recent progress or the latest work cycle, then chooses search terms inside that range. Explicit `after`/`before` constraints remain authoritative, timeless or genuinely ambiguous questions stay unbounded, and the effective intersected range is now carried consistently into Agent handoff. Claude Agent 1.0.28, Codex Agent 1.0.15 and DeepSeek Agent 1.1.14 include the matching planning contract.

## v6.904.3 — 2026-09-04

### Fixed

- **Owner profile facts are projected to `USER.md` again.** Identity, preferences, work style and boundaries use the `user` projection, while decisions, commitments, practices and other durable context remain in `MEMORY.md`. Both files stay disposable, read-only views grouped by Scope and Role; `.notemd/memory` remains the sole authority.

## v6.904.2 — 2026-09-04

### Fixed

- **Smart Lookup no longer cancels a healthy fast Planner before its first result arrives.** The default planning window now reflects real harness startup time and remains configurable with a hard limit; existing 8-second defaults migrate automatically. If Codex's background model catalog refresh is slow, the explicit fast model stays available, ordinary local matches remain visible, and internal provider diagnostics no longer replace the actual timeout or cancellation status.

## v6.904.1 — 2026-09-04

### Added

- **Memory 2.4.3 lets an external Agent install a validated Role/Scope Registry without hand-entering every item.** `notemd memory context-registry replace --file ... --request-id ...` sends a complete JSON or YAML candidate through the same exact-head, hash-chained Host transaction as the Memory UI and takes effect immediately. Stable request IDs can be retried safely, while Claim approval and reassignment apply remain restricted to the trusted UI.

## v6.903.6 — 2026-09-03

### Changed

- **Smart Search & Answers is now Smart Lookup: a fast path from a natural-language request to useful Vault results.** Typing keeps a zero-token preview; Return uses one fast Agent planning pass to separate dates, paths, tags, source types and sorting from real search terms, then the trusted host runs typed search and renders explainable result cards. It no longer automatically tunes, loads Memory, generates an answer, archives feedback or writes a document.

- **Deeper work is explicit and stays with a full Agent.** A compact “Quick summary” action can summarize only a few complete line-level matches under a hard budget and labels the result as based on current matches. “Continue with Agent” hands off the question, typed constraints and Vault-relative references to Claude, Codex or DeepSeek, which re-searches through `notemd` and requests Memory context under its own policy instead of receiving a copied Vault payload.

- **Smart Lookup behavior is configurable without weakening its safety limits.** Settings cover the planning provider, wait time, result/group limits, optional deep retry for zero results, summary budget/style and default handoff Agent. Claude Agent 1.0.27, Codex Agent 1.0.13 and DeepSeek Agent 1.1.13 add the shared input-only `search-summary` task, read-only `vault-research` handoff, idempotent invocation recovery and cancellation support.

### Fixed

- **Long documents and sections can no longer stop the new flow with `invalid source line range`.** File- and section-level matches remain honest navigation results instead of being clipped into misleading answer evidence; Quick summary accepts only complete, current line blocks and skips stale or oversized sources. The retired answer command keeps a bounded compatibility guard for one release, while invalid paths, reversed ranges and changed content still fail closed.

## v6.903.5 — 2026-09-03

### Changed

- **Smart Search now shows a live, scrolling work log while it understands and answers a question.** Safe status lines expose the current planning, search, tuning, evidence, memory and answer stages without leaking provider internals, and remain visible after either success or failure. If answer generation fails, a dedicated retry reuses the already frozen evidence instead of repeating the search.

### Fixed

- **Smart Search is more resilient to slow Agents and brief status-read failures.** Planning gets a longer quiet window, transient read-only polling failures retry in place, and failed runs report their current stage promptly instead of ending as a generic timeout. Claude Agent 1.0.26, Codex Agent 1.0.12 and DeepSeek Agent 1.1.12 include the matching task updates; Codex also uses the current CLI feature-disable syntax and preserves early stderr diagnostics.

## v6.903.4 — 2026-09-03

### Changed

- **Smart Search now understands a question before it searches.** The selected Agent turns natural-language intent into a strictly validated search plan; dates such as “last month” become timezone-aware document constraints instead of keywords, while paths, tags, types, origins and sort choices remain locked by the host. Low recall may trigger one bounded tuning pass, then the host re-reads and freezes the cited Vault lines before an input-only Answer run. Typing still shows a zero-token Quick Preview, clearly separated from authoritative Intelligent Results.

- **Claude Agent 1.0.25, Codex Agent 1.0.11 and DeepSeek Agent 1.1.11 add phase-aware model routing.** Plan and Tune default to each harness's fast profile while Answer keeps its own default/quality choice; the Smart Search model menu stores these choices per provider and phase. Every run reports the actual resolved model, and all three providers now expose the shared input-only `search-plan` task plus capability negotiation for safe orchestration.

- **Memory 2.4.2 can copy a rigorous Role/Scope initialization prompt for external Agents.** The staged workflow derives candidates only from attributable Vault evidence, keeps clients and family in separate security domains, validates a complete Registry candidate, then pauses for owner confirmation before it prepares exact Claim reassignment proposals. Unsupported Registry writes, direct apply, forged human identity, credentials and ambiguous cross-Realm classification are explicitly forbidden.

- **Memory 2.4.1 brings Role and Scope governance into the main workspace.** “Identity & Context” is now a first-class tab beside confirmed memories, pending suggestions and history instead of a separate sheet. Active Role/Scope counts stay visible, and Registry edits plus atomic batch reassignment remain in place without interrupting the rest of the review flow.

## v6.903.3 — 2026-09-03

### Added

- **Memory 2.4.0 keeps one person's roles and working contexts genuinely isolated.** Create, rename, archive and restore Roles and Scopes in one Memory window, preview changes, then reassign existing memories in bulk. Agents get read-only and proposal-oriented CLI commands for batch work but cannot bypass human approval. One `MEMORY.md` remains the only projection, grouped Scope → Role with explicit Agent guidance; the legacy `USER.md` projection is removed on rebuild. Bulk apply binds the current Registry, claim heads and preview hash, so an interrupted or stale plan cannot become partially active.

## v6.903.2 — 2026-09-03

### Added

- **Smart Search & Answers turns the vault into a keyboard-first research surface.** Open it with Command/Ctrl-K, or Option-Space anywhere on macOS; results appear while you type, stay grouped by their real source, and can be opened in the editor or removed singly or in a standard multi-selection without touching the original files. Return asks the selected Claude, Codex or DeepSeek Agent using a frozen evidence packet plus policy-approved USER and MEMORY facts. Answers keep clickable source citations; a helpful vote archives an auditable Markdown answer under `answers/`, and a separate action generates a longer editable note.

- **Meetings 1.0.0 safely brings Hemory conversations into `ssot/meetings/`.** Its window and `meetings-import-hemory` CLI share the same dry-run-first migration engine, preserve the original time-coded speaker transcript and optional summary, write only the agreed flat metadata, never copy audio, and protect local edits, duplicate imports and interrupted transactions with hashes, checkpoints and recovery journals.

- **What you wrote by hand now says so, in the file.** New documents, quick notes, companion `.note.md` files, daily notes, pages created from a `[[wikilink]]`, Idea Spark originals and Trace Source requests — anything produced by a direct action of yours — now carry a signature in their metadata (`generated: by: human:<your git identity>`). Until now "a person wrote this" could only be inferred from the *absence* of an AI stamp, which made an unstamped AI dump indistinguishable from your own draft. Three states, each saying its own name: written by a person, written by a generator, claimed by nobody. The signature is written once, at creation — reopening and saving an old note will not grow one — and imported content (Roam, ebooks) stays unsigned, because carrying something across is not writing it. It reads the same in Obsidian, or in grep.

### Changed

- **Claude Agent 1.0.24, Codex Agent 1.0.10 and DeepSeek Agent 1.1.10 add a shared input-only `search-answer` task.** The task receives only the host's frozen question, approved memory facts and search snippets. It runs outside the vault, does not inherit tab or source context, rejects tool escalation, and keeps short answers and detailed Markdown on the same citation and evidence contract.

- **Claude Agent 1.0.23, Codex Agent 1.0.9 and DeepSeek Agent 1.1.9 reveal recent runs five at a time.** Each window starts with the five newest runs and a compact “Show 5 more” action; every click reveals the next five, with the final action matching the actual remainder. Changing task or history scope returns to the newest five, while background refreshes keep the amount you already expanded.

- **Claude Agent 1.0.22, Codex Agent 1.0.8 and DeepSeek Agent 1.1.8 put recent runs first and keep task templates compact.** Tasks are grouped by the feature plugin that uses them and every group starts collapsed, leaving the sidebar focused on the newest run history. Expand a neutral plugin row to choose a task; its count and running state stay visible while collapsed. Existing vaults are recognized without migration, and custom tasks remain available in their own group.

### Fixed

- **Command/Ctrl-A once again selects the whole document in every main-editor mode.** Source mode no longer loses the shortcut to the native menu responder, and the shared selection handling remains consistent across rich and source editing.

- **Clicking a `[[wikilink]]` that doesn't exist yet, in rich text, no longer creates an empty shell.** It used to write a 0-byte file: no title, no metadata, failing the format check and ranked last in search. It now takes the same page-creation path as the outline panel, and what lands is a well-formed document.

## v6.903.1 — 2026-09-03

### Added

- **Pending Memory suggestions now support multi-selection and safe bulk cleanup.** Click normally to select one, use Command/Ctrl to toggle items, or Shift to select a range; right-clicking the selection opens bulk ignore, reject and delete-candidate actions with an exact impact confirmation. Human approval, editing and importance remain deliberately item-by-item so distinct identity, fact, behavior and lifecycle meanings cannot be approved under one vague gesture.

### Changed

- **Claude Agent 1.0.21, Codex Agent 1.0.7 and DeepSeek Agent 1.1.7 share a clearer workspace design.** The environment, tasks and run history now live in one accessible sidebar scroll area while Settings stays pinned at the bottom, so longer task lists can no longer squeeze history out of view. Two-line history cards keep status, task, time and provider readable, and the input, stream, log and settings surfaces now match the Plugin Market's neutral visual language with consistent hover, selection and keyboard focus feedback.

- **The `notemd` CLI now has one complete, strict contract across built-in and plugin commands.** Top-level and topic help document the real arguments, value placeholders, JSON envelopes, quiet behavior and exit codes; Memory also exposes exact claim lookup, filtered lists, context manifests, purge plans and drift-aware checks as documented.

### Fixed

- **A concurrent change no longer makes a pending bulk action look all-or-nothing.** Items are guarded and processed serially; if one becomes stale, Memory stops, refreshes the real queue and reports exactly how many were completed and how many remain.

- **Plugin and automation commands no longer silently reinterpret bad input.** Dynamic plugin arguments keep their declared names and types, disabled plugins can be inspected and re-enabled, and unknown or conflicting flags fail safely. Share record cleanup works after the source file is gone, Reading Insights validates date ranges consistently, CLI-only runs no longer activate unrelated startup plugins, and WebView commands time out instead of hanging forever.

## v6.902.9 — 2026-09-02

### Added

- **Memory can now pull in what other AI assistants remember about you.** "复制导入记忆Prompt" in the Memory window copies a ready-made prompt; paste it into ChatGPT, Gemini or any other assistant with a memory feature and it exports its own entries as `notemd memory propose` commands. Running them in your vault files everything as pending claims — nothing enters memory until you confirm it here.

- **Confirmed Memory claims are now grouped by projection and category.** `MEMORY.md`, `USER.md` and structured-only context have distinct sections, with category counts inside each. The default order keeps important claims first and otherwise mirrors projection order; recent, oldest and text ordering are also available.

### Changed

- **Decision 1.1.6 uses its shorter product name everywhere.** Plugin menus, the window, the board, the marketplace and all four localized names now consistently show Decision / 决策 / 意思決定 / Entscheidung; the plugin ID and stored data remain unchanged.

### Changed

- **Decision 1.1.6 uses its shorter product name everywhere.** Plugin menus, the window, the board, the marketplace and all four localized names now consistently show Decision / 决策 / 意思決定 / Entscheidung; the plugin ID and stored data remain unchanged.

### Fixed

- **A proposed Claim can now allow several retrieval purposes.** `notemd memory propose` takes a comma-separated `--purpose`, matching the Memory window's own multi-select; previously a CLI-proposed Claim was limited to one purpose and was withheld from every other context. `replace` and `revoke` no longer demand `--category`, `--space` and `--purpose` that they go on to ignore.

## v6.902.8 — 2026-09-02

### Added

- **Memory 2.2.1 lets people correct confirmed and pending memory text before relying on it.** Editing a confirmed claim creates an auditable replacement instead of rewriting history; editing a pending suggestion approves the corrected text in one action while retaining the original proposal. Exact revision heads prevent concurrent changes from being overwritten, and lifecycle proposals remain protected from text edits.

## v6.902.7 — 2026-09-02

### Fixed

- **The first valid Memory proposal now initializes Memory Protocol v2 automatically.** External Agent harnesses can write a pending `propose create` into a completely empty Vault without a separate trusted-UI setup step; read-only or invalid commands, incomplete repositories, restricted content and non-empty existing projections remain fail-closed, while concurrent first writers share one idempotent protocol initialization.

## v6.902.6 — 2026-09-02

### Added

- **Claude Agent 1.0.20, Codex Agent 1.0.6 and DeepSeek Agent 1.1.6 report token usage and cost after every completed run.** Each plugin can show the summary in the completion tip or result area and keeps it in run history. Provider-reported charges take precedence; otherwise known models use dated official API list-price estimates that are visibly marked as estimates rather than subscription usage or an actual bill. Claude distinguishes prompt-cache write durations, Codex avoids guessing per-request long-context surcharges from aggregate turns, and DeepSeek selects its UTC peak or off-peak rate from the completion time. Harnesses that expose no usage continue to say so instead of deriving tokens from text length.

## v6.902.5 — 2026-09-02

### Added

- **Memory 2.2 can clear and rebuild all current memory from one guarded action.** Before anything changes, the plugin shows the exact number of confirmed claims and pending suggestions that will leave `USER.md`, `MEMORY.md` and Agent context. One confirmation removes those current views, safely resolves conflicting heads, resets inference to a full Vault scan, and keeps the owner identity, Memory protocol and immutable audit history.

### Changed

- **Memory inference now prefers no suggestion over a weak suggestion.** A six-part quality gate accepts only durable, useful statements explicitly made by the Vault owner; tasks, implementation details, product defaults, document summaries and one-off behavior inferences are excluded. Confirmed, pending, rejected and ignored history all participate in semantic deduplication, and a normal run usually proposes zero to five items instead of treating the cap as a target.

### Fixed

- **Trace Source 1.2.3 opens Inbox items inside its own window for editing.** Finished reports and saved requests now load into the plugin's existing editor instead of raising the main editor; edits autosave to the original file, and switching, slow writes, deletion and window closing are ordered so current text is not lost or recreated after deletion.

## v6.902.4 — 2026-09-02

### Changed

- **Ebook Import 1.3.5 expands managed topic taxonomies from five to eight topics.** AI topic design now chooses 2–8 natural domains without filling the limit or merging unrelated fields merely to stay under it; manual topic management and batch classification accept the same expanded catalog.

### Fixed

- **Plugin Editor Kit windows now select the whole document with Cmd+A or Ctrl+A in both rich and source modes.** Rich editing intercepts the shortcut before a code block can narrow the selection, while source editing explicitly selects its textarea instead of depending on the embedded WebView's native responder.

## v6.902.3 — 2026-09-02

### Added

- **Ebook Import 1.3.4 can classify every previously unclassified book as one reviewable AI batch.** The Agent reads bounded evidence from the newest AI digest, chapter headings, opening text and bibliographic metadata, suggests only existing topics, and leaves every assignment editable until one transactional confirmation updates book metadata and rebuilds all generated topic indexes.

### Fixed

- **Memory 2.1.1 can persist AI-inferred proposals under the Codex workspace sandbox.** Its repository lock no longer writes into protected Git metadata, linked worktrees still share one lock, and a run is reported as successful only after the matching inference checkpoint is present. Commits created while a scan is running are safely deferred to the next incremental pass instead of invalidating the current run.
- **Claude Agent 1.0.19, Codex Agent 1.0.5 and DeepSeek Agent 1.1.5 preserve complete terminal responses for application workflows.** Human-facing run history remains capped at an 8 KiB summary, while a separate bounded result channel prevents long YAML proposals from being parsed from a truncated tail; Codex also combines multi-message final responses, and Ebook Import retries one malformed protocol response before reporting failure.

## v6.902.2 — 2026-09-02

### Changed

- **The Plugin Market now shows the running note.md version and restart guidance below its subtitle.** After installing or updating a plugin, users are reminded to quit and reopen note.md so startup-loaded integrations take effect consistently.

### Fixed

- **Ebook Import 1.3.3 restores the Agent picker for AI topic design.** Topic design now remembers its own Claude, Codex, or DeepSeek choice independently from AI book reading, while the UI states whether the selected Agent is restricted to the inventory file or may read the Vault under a read-only task policy.
- **Plugin Market refresh now retrieves the current online catalog instead of accepting a cached index.** A user-initiated refresh carries a unique request URL and explicit no-cache policy, while startup still presents installed plugins from local cache first.
- **The native Plugins menu now matches the Plugin Market's current category layout.** AI appears first; Memory and the Claude, Codex, and DeepSeek Agents are grouped under AI, while Next and OpenClaw Chat remain under Move Forward.

## v6.902.1 — 2026-09-02

### Added

- **Memory 2.1 can infer durable owner memory from the existing Vault with a selected AI Agent.** The first successful run performs a full scan; later runs use a successful Git checkpoint for incremental inference. Every result remains a pending Claim for human review, and prompt-injection, secret, third-party and revocation boundaries are embedded in the task protocol.

### Changed

- **Memory now has one pure v2 path.** The Host, CLI and plugin no longer expose v1 compatibility, migration RPCs or legacy projection markers; an empty Vault is initialized directly as Memory Protocol v2 by the trusted UI action.

### Fixed

- **macOS installers now carry notarization on the disk image itself.** Both Apple Silicon and Intel DMGs are submitted to Apple, stapled and checked by Gatekeeper before publication, instead of relying only on the notarized app inside.

## v6.901.10 — 2026-09-02

### Fixed

- **Ebook Import 1.3.2 no longer lets one legacy directory stop AI topic design.** Unsafe book directory paths, such as names ending in whitespace, are left out of the AI inventory while valid books continue through classification; the inventory protocol itself remains strict against handcrafted unsafe paths.
- **Memory 2.0.1 now fails closed across approval, authority and concurrent Git paths.** Control-plane revisions must prove their causal authority; conflicting approve/reject decisions stay explicit; request idempotency is enforced within one clone and deterministically reconciled across clones; Context Manifests bind the exact preview; generated `USER.md` and `MEMORY.md` are recognized as read-only projections and retain a conservative warning during action-sensitive conflicts.
- **Ebook Import 1.3.1 makes topic organization transactional and capability-bounded.** Topic catalogs use revision checks and rollback-safe index rebuilds, symlink escapes are rejected, interrupted work validates the current library, concurrent AI status events are retained, and topic design accepts only the provider whose single-file read allowlist can be verified before untrusted metadata is processed.
- **Plugin updates no longer combine an old window with a new backend.** Replaced runtimes are permanently fenced, superseded plugin windows are destroyed before the installed package changes, and a same-ID process is reused only when its complete manifest and install directory still match.

## v6.901.9 — 2026-09-01

### Added

- **Memory 2.0 introduces a Git-backed personal Claim ledger.** Immutable YAML revisions now distinguish preferences, boundaries, decisions, beliefs, observations and material facts by subject, assertion, approval meaning, valid time, trust, risk and context scope. Agents may only propose pending claims about the Vault owner; a human decision is bound to the exact protocol, authority and revision.
- **Ebook Import now organizes every new book into a managed topic.** A library can define up to five topics, choose one during import, maintain generated topic indexes, and ask the configured AI provider to design a topic system from the existing collection without handing it uncontrolled write access.

### Changed

- **`USER.md` and `MEMORY.md` are now disposable plain-text projections.** The Host deterministically rebuilds their one-level categories and multiline facts from `.notemd/memory`, keeps process metadata out of the Markdown, and fails closed on damaged authority or source conflicts.
- **Memory remains conservative across devices and external models.** Independent Git clones merge immutable records as a set, concurrent edits to one Claim require explicit resolution, action-sensitive conflicts tighten permissions, and Context Manifests record the Space, purpose, caller, provider, model, tools and selection reasons used for Agent context.
- **AI is now the first system category in the Plugin Market.** Claude Agent, Codex Agent, DeepSeek Agent and Memory are grouped together at the top, including when older installed metadata or cached catalog entries still use their previous categories.

## v6.901.8 — 2026-09-01

### Changed

- **The Plugin Market now uses a standard, quieter window palette.** Window, section, card, update and AI surfaces use neutral system colors; category and plugin icons retain their visual identity, while actions share the system accent color.
- **Manual Memory confirmation is now a single action.** Clicking Confirm on a fact, or Approve on a reviewed proposal, immediately writes the SHA-bound human decision without asking for a second confirmation.
- **Memory projections no longer expose citation notes after every fact.** Inline footnote markers, footnote definitions and per-entry source properties stay out of `USER.md` and `MEMORY.md`; immutable proposals retain provenance and decisions bind the exact candidate SHA.

## v6.901.7 — 2026-09-01

### Added

- **Memory facts now have one-click review actions.** Confirm, deny, mark important, mark ignorable, or delete a fact without filling out the full metadata form. Pending facts reuse their exact original candidate, and every write still requires the in-window SHA-bound confirmation step.

### Changed

- **Deleting a memory now has explicit, auditable semantics.** An approved delete removes only the current `USER.md` or `MEMORY.md` projection block while retaining the immutable candidate and decision event; hand-written update candidates without an exact target revision fail closed.
- **Next card titles are now the direct editing entry point.** Clicking an Idea or Task title opens its content and metadata editor without adding another competing card control.

## v6.901.6 — 2026-09-01

### Added

- **Memory entries now separate review status from meaning and evidence.** Each entry can carry critical/high/normal/low priority, positive/negative/neutral behavior direction, epistemic status, certainty, an explicit Agent usage rule and a “must avoid” rule. Existing entries migrate conservatively as neutral and unknown instead of being promoted to confirmed facts.

### Changed

- **Memory now uses a focused macOS-style master-detail review window.** Pending, negative and critical material is easier to distinguish, typography and controls are consistent, and the in-window confirmation sheet shows the exact candidate identity, SHA-256, content and behavior metadata before a decision is written.
- **Idea and Task card metadata is fully editable from Next.** Clicking a project, priority, due-date or context chip now opens the complete metadata editor and keeps the Markdown frontmatter and lifecycle ledger aligned.

### Fixed

- **Plugin windows accept the first click after activation.** Memory no longer depends on a browser confirmation dialog, and interactive controls respond immediately when their window is brought forward.
- **Invalid Memory updates fail closed.** Update proposals require a non-empty target, owner identity uses its dedicated create/replace flow, and owner records are no longer exposed through ordinary memory editing controls.

## v6.901.5 — 2026-09-01

### Added

- **Next now manages Tasks as well as Ideas.** Each Task is stored as its own Markdown file under `inbox/tasks`, can be created directly as the current action, and keeps its content separate from the human-controlled lifecycle ledger. Vault instructions teach agents to add only concrete work owned by the configured Vault owner, with project, source and deduplication metadata instead of silently committing or completing work on the user's behalf.
- **Ideas and Tasks now carry practical action context.** Priority, due date and GTD context are visible and editable on every card; defaults live in Next's own settings page. The In Progress lane shows a persistent, configurable WIP warning based on the complete lane rather than the current search or project filter.
- **Vaults can share a durable user model and long-term memory with agents.** New Vault templates include `USER.md` for owner identity and stable profile facts, plus `MEMORY.md` for sourced cross-session facts and decisions. The new Memory plugin lists current entries, reviews exact before/after proposals and surfaces deterministic cleanup suggestions.
- **Agents can propose controlled memory changes from the command line.** `notemd memory` supports inspection, suggestions, create/replace/merge/revoke/priority proposals, integrity checks and migration. Approval or rejection is bound to the exact proposal SHA-256 and an explicit human actor; a proposal alone never becomes confirmed memory.

### Changed

- **Next settings now stay inside the Next window.** WIP limits and new-card defaults no longer add a private Next tab to note.md's system settings, while existing saved values continue to work.
- **Managed `USER.md` and `MEMORY.md` files are read-only projections.** Source and rich editors, manual and automatic saves, paste/drop, overwrite and history restore all refuse direct changes. Approved revisions are written atomically with immutable candidate and decision records; drift, stale revisions, changed proposal bytes and duplicate decisions fail closed.

## v6.901.4 — 2026-09-01

### Changed

- **The Plugin Market now separates cognitive work from system capabilities.** Capture, Read, Ideas, Move Forward, Reflect and Create describe what people accomplish with plugins; Import & Export and Experience are marked as system features. Roam Import and PDF Export live under Import & Export, while Power Mode has its own Experience category. The same order and wording now appear in the app, the native Plugins menu and the public marketplace.
- **Update every changed plugin in one action.** When updates are available, the Plugin Market presents a prominent Update All button. One confirmation authorizes the batch, each package is still verified before installation, and failures no longer prevent the remaining updates from completing.
- **AI-assisted plugins are easier to discover without turning AI into a catch-all category.** A compact “Create with AI” shelf links to focused collaborators for reading, inspiration, reasoning and action, and each matching card carries a specific AI role badge. Update alerts remain visually dominant.

### Fixed

- **Installed plugins move to the new categories immediately, including offline.** Official plugin IDs migrate old manifests and cached category names locally, while the refreshed marketplace index supplies the same taxonomy after the network connects.

## v6.901.3 — 2026-09-01

### Fixed

- **Sidecar answers now stay paired with the correct annotation when the same question appears more than once.** Each repeated question keeps its own answer card in the Markdown document—even when both annotations share a paragraph or an earlier duplicate is still unanswered. Adopting one answer and regenerating the sidecar also update only the matching occurrence instead of crossing answers between identical question texts.

## v6.901.2 — 2026-09-01

### Fixed

- **Running an Agent from Sidecar Notes now saves the note first.** Pending outline edits are flushed immediately, including a sidecar that has not been created on disk yet, and the Agent starts only after the actual saved path is confirmed. Save conflicts or failures stop the run instead of producing a misleading “outside the vault” error.

## v6.901.1 — 2026-09-01

### Added

- **Plugin tray shortcuts now become available immediately after installation.** Enabling, disabling or removing a plugin updates the registered system-wide shortcuts at the same time as the tray menu, without requiring note.md to restart.

### Changed

- **Localized plugin tray items keep a stable workflow order.** The visible names still follow the current interface language, while their position no longer jumps when the language changes. This lets Next remain directly below Idea Spark in every supported language.

## v6.831.2 — 2026-08-31

### Changed

- **The Plugin Market fits substantially more plugins on screen.** The header, category sections, grid gaps and cards are tighter while preserving clear category boundaries; plugins with an available update now receive an orange card highlight, target-version badge and matching primary action.

### Fixed

- **Plugin names and descriptions now follow the current interface language throughout the market.** Non-Western localized product names retain the English name in parentheses, while Western-language names stay concise. Installed plugins keep this metadata in the local-first cache, including for offline launches after the first refresh.

## v6.831.1 — 2026-08-31

### Changed

- **The Plugin Market is now organized as a spacious catalog instead of two dense lists.** Each capability category has one distinct section containing both installed and available plugins, with responsive cards that make descriptions, versions, enabled state, available updates and actions easy to scan.
- **Installed plugins appear before the network catalog finishes loading.** The market restores a small local snapshot first, reconciles it with the plugins on this device, then adds the full catalog and update state when the registry responds. Going offline no longer makes installed plugins disappear.

## v6.829.2 — 2026-08-29

### Changed

- **Copy context is now limited to the two files an agent needs.** The copied text gives only the source document's role and full path plus the sidecar note's role and full path, without an extra preamble or instructions.

## v6.829.1 — 2026-08-29

### Added

- **Sidecar Notes can copy a ready-to-use context prompt for another agent harness.** The Agent area now provides a Copy context button containing the open document's full path, the resolved sidecar-note path for its highlights, and a clear instruction to load both files. Successful copies confirm briefly in place; the button and copied prompt follow the current UI language.

### Fixed

- **Location Log can request macOS location access and explains permission failures clearly.** Signed builds now carry the Location entitlement required for the system authorization prompt. If access is disabled, the warning names the exact System Settings path instead of exposing only a `kCLErrorDomain code=1` error.

## v6.828.6 — 2026-08-28

### Added

- **More Mermaid diagram families and styling controls are available.** The bundled engine now includes Event Modeling, `cynefin-beta`, swimlanes and the railroad beta variants, plus donut pies, richer XY chart labels/legends, collapsible flowchart subgraphs, additional flowchart shapes and ER subgraphs.

### Changed

- **Mermaid has been upgraded from 11.14.0 to 11.17.2, and every note.md rendering path now uses that exact build.** Rich editing, preview, sharing, printing and PDF export no longer risk resolving different Mermaid versions. The engine remains lazy-loaded, so the extra diagram code does not enlarge note.md's initial application chunk.
- **New Vaults teach AI agents exactly which Mermaid they can generate.** The default `AGENTS.md` now names the bundled 11.17.2 grammar families, Unicode and styling support, beta boundaries, and reliable-generation rules. Existing Vault instructions remain untouched.
- **Several upstream renderer defaults intentionally produce cleaner output.** Class diagrams use Mermaid's unified renderer by default; C4 diagrams use unified pure-SVG shapes and wrap long labels; dotted class namespaces are hierarchical; and tree-view icons are hidden unless requested. Existing diagrams remain valid, but these diagram families may have small spacing, shape or marker differences from 11.14.
- **Mermaid custom CSS is parsed more strictly.** Invalid or unbalanced `classDef`/theme rules and unsafe at-rules are discarded instead of leaking into the page. State-diagram comments must use `%%`; a single `%` is now ordinary diagram text.

### Fixed

- **`quadrantChart` accepts unquoted Chinese, Japanese, Korean, accented and emoji labels.** Axis names, quadrant captions and data-point names no longer fail at the 11.14 lexer. `architecture-beta` titles and labels likewise accept unquoted Unicode and punctuation such as `/` and `-`.
- **Related Mermaid line, marker and label regressions are fixed together.** This includes restored flowchart/block `edgePaths`, single self-loop paths in flowcharts and state diagrams, correctly scaled class-relation markers, ELK arrowheads in dark themes, classDef text colors, wide block labels, C4 long-label wrapping, sequence `alt`/`else` and `rect` backgrounds, RTL message alignment, Gantt marker placement, radar labels, Venn unions, XY chart labels and large tree-view labels.
- **Mermaid 11.17 remains usable on note.md's older supported macOS WebViews.** A compatibility path supplies the CSSOM object needed by Mermaid's safer style sanitizer when WebKit exposes stylesheets but cannot construct `CSSStyleSheet` directly.

### Security

- **Mermaid and its SVG/CSS sanitizer dependencies include the current upstream security fixes.** The upgrade removes the Mermaid, DOMPurify and UUID advisories associated with the previous locked graph stack, including malformed diagram/CSS injection and denial-of-service cases.

## v6.828.5 — 2026-08-28

### Fixed

- **Rich editors in Idea Spark and Trace Source now follow theme fonts immediately.** Open plugin windows no longer race the settings save and briefly keep the previous theme, while Effie's bundled LXGW webfont is allowed through the plugin sandbox's narrowly scoped font policy instead of silently falling back to a system font. The fix comes with the note.md app; no separate plugin update is required.

- **Idea Spark recognizes the existing `*-idea.md` filename convention again.** The inbox now lists only ordinary files with that exact lowercase suffix; new and renamed ideas use the same suffix, while proof documents, other Markdown files, directories and `.idea.md` names stay out of the list.

## v6.828.4 — 2026-08-28

### Changed

- **Position Log is now Location Log.** The plugin name and its Capture menu item now use one concise name in every supported language. Existing installs upgrade in place because the internal plugin ID remains `notemd.pos-log`.

### Fixed

- **The native Plugins menu now displays `Import & Export` with its ampersand intact.** The menu backend's mnemonic marker is escaped before building the category submenu.

## v6.828.3 — 2026-08-28

### Changed

- **Plugin categories now use concise, task-oriented names and one home per plugin.** The Plugins menu and marketplaces now use Agents, Capture, Reading, Thinking, Import & Export, and Editing. Existing category keys remain readable during upgrades, while unknown third-party values still fall back to Other.

## v6.828.2 — 2026-08-28

### Changed

- **Plugins are now organized by capability instead of one long menu.** The Plugins menu and both marketplace views share five stable groups: Agents, Capture & Import, Thinking & Review, Publish & Export, and Editor Extensions. Claude, Codex and DeepSeek now sit together under Agents; unknown third-party group values remain visible under Other.

### Fixed

- **Idea Spark now lists only files explicitly named `*.idea.md`.** Ordinary Markdown, proof documents, directories and case-mismatched suffixes in the idea folder no longer appear as ideas. New and renamed ideas keep the `.idea.md` suffix, and an orphaned proof file can no longer make a fresh idea look already argued.

## v6.828.1 — 2026-08-28

### Fixed

- **Agent concurrency now lives where it belongs: inside each Agent plugin.** Claude Agent, Codex Agent and DeepSeek Agent each have a Settings entry at the bottom of their own window. The page keeps the same 1–5 “Maximum concurrent AI reads” control and preserves values already chosen. The three plugin tabs have been removed from note.md's global Settings, and plugins can read or write only their own settings scope.

## v6.827.2 — 2026-08-27

### Added

- **AI book reading can now use several agents at once without overrunning any provider.** Claude Agent, Codex Agent and DeepSeek Agent each get a “Maximum concurrent AI reads” setting from 1 to 5 (default 1). Ebook Import keeps a separate FIFO lane for each provider, so Claude and DeepSeek can work at the same time while additional Claude jobs wait behind Claude's own limit. Changing the setting takes effect while the queue is running; lowering it lets active reads finish, and the same book is still never dispatched twice.
- **Codex is now a first-class note.md agent.** Install the Codex Agent plugin and it drives your locally authenticated Codex CLI directly: the agent window streams progress, keeps run history, supports cancellation, and exposes the same workflow through `notemd codex-agent`. Built-in tasks share note.md's task directory without overwriting another provider's instructions, while each run uses Codex's native read-only, workspace-write, or danger-full-access sandbox.
- **Ebook Import now shows your whole library, and lets the AI read any of it again.** The window used to know only about the files you dropped into it this session — a book imported last month was out of reach, and re-reading one meant importing it a second time. Below the import queue there is now a Library list of every book already in the vault, searchable by title, showing when each was imported and the date of its latest AI digest. Any row opens `book.md`, opens the digest, or starts a fresh read with the agent of your choice. A re-read overwrites that day's digest and leaves earlier ones alone, so the history stays on disk. Asking for the same book from both lists no longer starts two runs — the second one joins the first instead of racing it to write the same file.
- **The AI reading prompt is a file you can edit.** Settings has a new row for `.notemd/agent-tasks/ai-read-ebook/CLAUDE.md` — the instructions the agent follows when it reads a book. Click it and it opens in the main editor like any other note. Change what the digest should emphasise, and every read after that follows your version. (The file appears once Claude Agent has run at least once; until then the row says so.)
- **Ebook imports now keep their join time as data.** Every imported book directory gets a `meta.yml` with an explicit `added_at` timestamp in RFC 3339 UTC (`YYYY-MM-DDTHH:MM:SSZ`), instead of leaving the time to be guessed later from its month folder or mutable file timestamps. The Library is sorted by this timestamp, newest first.

## v6.827.1 — 2026-08-27

### Fixed

- **DeepSeek Agent can now deliver ebook summaries outside its task workspace.** AI reading keeps the source book and destination summary inside a run-scoped workspace for the harness, then copies only the declared result back into the Vault. The agent no longer reaches the final write with a path that its sandbox rejects, and concurrent reads cannot mistake another run's output for their own.
- **Codex Agent now uses the Vault's real Codex model and no longer turns a completed long run into an error.** Codex starts in the Vault root, resolves the same effective model as a CLI session there, and writes that model into AI provenance instead of the `codex/default` placeholder. A successful `turn.completed` also remains successful when the CLI needs more than three seconds to shut down after delivering the file.
- **Plugin windows got the IME fix too.** Idea Spark, Trace Source and Power Mode write into the same rich editor the main window uses, and it carried the same defect v6.824.3 fixed: backspacing an IME candidate away to nothing ate the character in front of it, and the Enter that confirmed a candidate could act twice. They pick this up from the app — no plugin update to install.

## v6.824.3 — 2026-08-24

### Fixed

- **Deleting the *last* character of an IME pre-edit string no longer eats the character in front of it.** v6.824.2 fixed Backspace during composition, but not the one keystroke that both deletes the last pre-edit character *and* ends the composition: some webviews announce the composition as over *before* they deliver that key, so by the time it arrived it no longer looked like an IME key and the editor treated it as an ordinary edit. A composition is now considered to own that closing keystroke too, so backspacing a candidate away to nothing leaves the text before it alone. Every editor applies the same rule — outline, source mode, rich mode, the annotation popup and recalled-block edits — so the Enter that confirms a candidate is no longer read as "commit this line" either. Rich mode needed more than looking away: the editor engine already recognises that keystroke but only declines to act on it, leaving the browser's own delete to run, so it is now cancelled outright.

## v6.824.2 — 2026-08-24

### Fixed

- **Backspace with an IME candidate window open no longer eats an extra character.** Typing Japanese, Chinese or Korean in the outline and pressing Backspace to correct the pre-edit string deleted a character in the IME *and* merged the line into the one above it — one keystroke handled twice, once by the input method and once by us. Keys pressed mid-composition now belong to the input method throughout the app: the outline's Backspace/Enter/arrow-key line commands, the source editor's auto-pairing, the rich editor's slash menu, the annotation popup's Enter-to-save and Enter in a recalled-block edit all hold off until the candidate window closes. Once the text is committed nothing changes.
- **Cmd+A in rich mode selects the whole document again.** It used to grab only part of it — just the folded frontmatter block, or, with the caret inside a code block, only that block — while right-clicking ▸ Select All worked fine on the same file. The shortcut was the one path that never used the editor's real select-all: macOS was swallowing the chord as an Edit-menu key equivalent, and whatever slipped through hit the underlying editor's own crude `Mod-a`. All three entry points (keyboard, right-click, Edit menu) now apply the same selection. Side effect worth knowing: Cmd+A no longer shows a shortcut next to Edit ▸ Select All, and it no longer gets stolen from the search box or other text fields — it selects whatever actually has focus.

## v6.824.1 — 2026-08-24

### Added

- **`notemd .` and `notemd xxx.md` open things in the app.** No subcommand to remember: hand `notemd` a path and it lands in the window — a file opens as a tab, a directory becomes the folder view's root. Paths are resolved against the shell's working directory, so relative ones work; if the app is already running the path goes to that window instead of starting a second one, and the command returns to your prompt without waiting. A missing file says so (`cannot open 'x.md': No such file or directory`) instead of "unknown command", and a command name still wins over a same-named file — write `./search` to open the file. See `notemd help open`.

## v6.820.1 — 2026-08-20

### Fixed

- **`notemd reading-insights` no longer reports nothing at all.** It was looking for `.mdeditor/analytics/` in your vault while the app has long been writing to `.notemd/analytics/` — the directory simply wasn't there, so the report came back empty without complaint. A spot the product rename missed.

### Added

- **Trace Source grew an inbox and settings.** (Marketplace: Trace Source 1.1.0.) Reports now land in `inbox/traces/` by default (changeable in the window's settings), named `<date>-<time>-source-trace.md` with full-text materials in a same-named folder beside each report. The new inbox panel — same shape as Idea Spark's — lists past reports newest first; click one to read it in the main editor, right-click to open or delete it (materials included). While a trace runs, the bar shows live progress and the inbox refreshes itself the moment the report lands. The delegation prompt is editable from settings, and the task template migrates itself once — no manual deleting this time.
- **A trace can no longer be lost.** (Marketplace: Trace Source 1.2.0.) The moment you delegate, your ask is saved to disk — `…-source-trace/00-request.md` beside where the report will land — *before* the agent is involved, and the run itself is registered so a closed or refreshed window picks it right back up: still running shows ⧖, finished shows the report, and a run that produced nothing shows ✗ instead of vanishing. A failed row's right-click menu loads your request back into the editor for another go. If saving the request fails, the delegation refuses to start rather than silently proceeding without a safety net.
- **MCP server**: note.md can now serve your vault's search to agents. Register
  `{"command": "notemd", "args": ["mcp"]}` in Claude Code / Cowork / Codex and the agent
  gets Chinese segmentation, relevance ranking and origin weighting instead of falling back
  to grep. Read-only; no network port is opened.

## v6.818.8 — 2026-08-18

### Changed

- **Tracing a passage to its source is now its own plugin.** Install "Trace Source" (溯源) from the marketplace and the right-click 「溯源」 item appears; without it, the item stays out of the menu instead of opening a window that isn't there. Right-clicking a selection opens a dedicated composer prefilled with the quoted passage — add scope notes ("only YouTube and arxiv") and hand it to an agent; the report lands in `traces/` and a notification tells you when it's ready. A menu entry under Plugins opens a blank composer for text copied from elsewhere.
- **The `/溯源` slash command is gone, and the delegation text speaks your language.** The dedicated window IS the trace mode, so there is no command word to type — and no Chinese protocol labels in an English or Japanese UI: the machine-readable lines are now the language-neutral `Source-Doc:` / `Output:`. Idea Spark goes back to being purely about capturing and arguing ideas; the slash-command layer it carried for tracing is removed. (If you used tracing before this release, delete `.notemd/agent-tasks/trace-source/` once so the new template can be seeded.)

## v6.818.7 — 2026-08-18

### Fixed

- **"DeepSeek Harness — found, but it will not start: env: node: No such file or directory" is gone.** Both agents are launched through a small Node script, and an app started from the Dock inherits a much smaller `PATH` than a terminal does — one with no `node` in it. The run itself always compensated for that; the check that reports which harness you have did not, so a perfectly working install was reported as broken, and reporting it broken disabled the Run button. Nothing to do on your side.

## v6.818.6 — 2026-08-18

### Changed

- **DeepSeek Agent now uses the DeepSeek Harness you installed.** It looks for `dsh` on your machine, puts the ACP bridge into a `notemd` profile of its own the first time you run something (`dsh plugin --profile notemd add @deepseek-ai/dsh-acp`), and launches through it. Everything the harness gives you — its tools, skills, subagents, web search — comes along, because the profile does the composing instead of a hand-written file that could only ever mount a subset. Install it with `npm i -g @deepseek-ai/dsh`; the plugin does the rest.
- **The vault's harness file is now an overlay, not a whole composition.** `<vault>/.notemd/dsh/cordis.patch.yml` says only what note.md changes — where writes are allowed, which model, and silencing one thing that would corrupt the protocol stream — layered on top of your profile. It is still plain text in your vault, still yours to edit. The previous `cordis.yml` is removed on first run if you never edited it.

### Fixed

- **"Cannot find package 'tsx'" is gone.** The plugin used to fall back to driving a DeepSeek Harness *source checkout* through its development toolchain, which needed a pinned package manager, a dev dependency, and a 900-package install — none of which anyone has, and all of which failed in ways that had nothing to do with your vault. That path is removed. The setup hint now names the one install that works.

## v6.818.5 — 2026-08-18

### Fixed

- **A failing DeepSeek Agent run no longer shows an empty window.** The real incident: with a stale harness checkout, pnpm silently reinstalled dependencies for minutes before starting the server, then failed on a network hiccup — and all of it went to stdout, so the run record (and the window) had not a single line to show. Both ends are fixed: runs no longer trigger a silent install (broken dependencies now fail within seconds, with a readable "run pnpm install in your checkout" error), and when a run fails, the launcher's last stdout output is kept in the run record so the window can say why.

### Added

- **Idea Spark: the prompt you delegate with is now yours to edit.** Settings has a new "Agent prompts" section listing "Argue an idea" and every `/directive` you have; clicking one opens it in the normal Markdown editor. The prompt has always been an ordinary file in your vault (`.notemd/agent-tasks/<task>/CLAUDE.md`) — this just puts a door on it. Edits apply to the next delegation, and the plugin never overwrites what you wrote.

### Fixed

- **Picking a different agent in a sidecar note now actually takes.** The choice was held in a value the interface did not watch, so the tick and the "by …" label kept showing the previous agent — it looked like selecting DeepSeek had failed. The choice now applies immediately, is remembered across restarts like the other surfaces, and a run in progress keeps reporting through the agent that started it instead of following a later change.

## v6.818.4 — 2026-08-18

### Fixed

- **The agent picker's menu is no longer cut off by the window.** It was positioned inside the panel it lives in, so any scrolling container around it — the sidecar note panel, the ebook queue — clipped it before it ever reached a window edge. It now opens in front of everything and chooses its own direction: downward by default, upward when the button sits near the bottom, and shifted sideways rather than off the edge in a narrow panel. It follows its button while you scroll instead of drifting away from it.

### Added

- **Trace to source: find where a passage really came from.** Select text in the editor → right-click "Trace source", or type `/trace` in Idea Spark, and an agent hunts down the original source across YouTube, paper archives and western tech blogs (scope is yours to narrow in the delegation text), downloads the subtitles or article body, and writes a summary with backlinks into your vault's `traces/` folder — one click back to the document you asked from, and relative links onward into the captured full-text material. A notification opens the summary when the run finishes. YouTube subtitles use a local `yt-dlp` (without it, the report degrades to link + description and says so honestly).
- **Slash directives in Idea Spark.** Any agent task template under `.notemd/agent-tasks/` that declares a `directive` becomes a `/command` on the input surface — write your own template, get your own directive; tracing is just the first one.

## v6.818.3 — 2026-08-18

### Changed

- **One way to choose which agent runs something, everywhere.** Every button that hands work to an agent now carries the same control beside it — `[ Answer ] by Claude ▾` — in the sidecar note panel, in Idea Spark, and on the ebook queue's AI-read action. The menu lists each installed agent with its harness version and the model it will use, and ticks the one in use, so you can tell what you are about to spend tokens on before you click. An agent whose harness cannot start is shown with the reason rather than silently offered as if it worked.
- **Each place remembers its own agent.** Proving an idea with one agent while books are read by another is a normal thing to want, so the choice is per surface rather than one global setting. An ebook queued for a particular agent still runs on that agent even if you change the picker while it waits.
- **The agent windows state which harness they are.** Claude Agent and DeepSeek Agent show `by Claude · 2.1.233` beside their Run button — as a statement, not a menu: that window is that agent, so offering to switch inside it would only be able to send the work elsewhere.

## v6.818.2 — 2026-08-18

### Fixed

- **The agent windows no longer sit on "Checking the harness…" forever.** The banner asked the plugin for its harness over a channel the plugin only answered on for menu and relay calls, so the window's question was never answered — and a failed check rendered exactly like one still in progress, so the spinner never stopped. Both are fixed: the question is answered on the window's own channel, and a check that fails now says so.
- **"Not installed" is no longer shown for a harness that is installed.** A harness that is present but cannot start (a version pin, a missing dependency) now says "found, but it will not start" plus the reason and where it was found, instead of sending you off to install something you already have.
- **DeepSeek Harness works from a local checkout again.** The harness repository pins an exact pnpm version, and corepack refuses to run rather than switching — so on any machine whose pnpm differs, the agent reported itself unavailable. The launcher now downgrades that pin to a warning. It also reads the harness version from the checkout instead of starting a server to ask, which is both instant and accurate.
- **The setup hint no longer recommends something that cannot work.** `npm i -g @deepseek-ai/dsh-acp-demo` was the advice; that package requires two dependencies (`dsh-workspace-context`, `dsh-bash-env`) that were never published, so the install either refuses or produces a binary that will not start. The hint now points at the local-checkout route, which does work.

## v6.818.1 — 2026-08-18

### Fixed

- **The Agent area under a sidecar note is back.** v6.817.4 made it check whether an agent plugin was installed by reading a manifest field the host never sends to the front-end, so the answer was always "none" and the whole section vanished. The check now uses a flag the host computes and projects.
- **A run says which agent performed it.** Both agent plugins share one task directory and one run history, so a Claude run appeared in the DeepSeek Agent window looking exactly like a DeepSeek run — which is how an expired *Claude* login got read as a DeepSeek failure. Every run now records its agent, history rows from the other agent are labelled, and each window's environment warning only reports its own harness's problems. (Runs recorded before this update carry no agent and are attributed to neither.)

### Added

- **Pick which agent answers.** With both agents installed, the Agent area under a sidecar note gets a picker showing each one's harness, version and model — "Claude Code · 2.1.233" — so you know what you are about to spend tokens on before you click.
- **Each agent window states its environment up front.** A banner above the task list: the harness, its version, the model a run uses when the task pins none, and where the executable came from. If the harness is present but cannot start, it says so with the reason instead of reporting itself ready.
- **An expired login is reported as an expired login.** When the newest run failed on something environmental — expired credentials, a missing API key, a rate limit — the window says so, rather than leaving it to look like the task was at fault.

## v6.817.4 — 2026-08-17

### Added

- **A second agent, and a way to choose between them.** New plugin **DeepSeek Agent** (marketplace) runs [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) against your vault over the Agent Client Protocol, alongside the existing Claude Agent. Both read the same task templates in `.notemd/agent-tasks/`, write the same run records, and answer the same questions in your sidecar notes — a task is a job description, not a binding to one model. Which one serves the agent slot is now a setting (`agentDefaultProvider` in `<vault>/.notemd/settings.json`); with only Claude Agent installed, nothing changes.
- **Task permissions are a file you can read.** DeepSeek Agent tasks carry a `policy.json` naming the sandbox the run is confined to (`read-only` / `workspace-write` / `danger-full-access`) and what to answer if the agent asks for more. The mode is enforced by the harness's own sandbox, not by the prompt, and the task list shows it before you press Run. A `policy.json` that will not parse stops the run rather than falling back to defaults.
- **The harness composition lives in your vault.** `<vault>/.notemd/dsh/cordis.yml` — plain text, in git, editable by hand, and pointed elsewhere with the `dsh_config` setting if you want your own.

### Notes

- DeepSeek Agent is **experimental**: it depends on developer-preview releases of DeepSeek Harness, which promise breaking changes. It needs `npm i -g @deepseek-ai/dsh-acp-demo` (or a `deepseek-harness` checkout) plus a `DEEPSEEK_API_KEY`. The protocol carries committed assistant text only — no live tool activity, and no session resume — so a DeepSeek run's log is quieter than a Claude run's. That is the protocol, not a missing feature.

## v6.817.3 — 2026-08-17

### Fixed

- **Sidecar notes never leak into the source folder anymore.** For a file synced into the vault via the "Sync to Vault" menu, annotating it (e.g. asking a question) and then saving used to silently create a second `.note.md` next to the original file outside the vault — a stale orphan that agents and later edits never updated, while the real note lived beside the vault copy. The legacy bidirectional note mirroring behind this is now removed entirely: sidecar notes live only in the vault, no sync path writes the source folder anymore. A pre-existing note next to a source file is still adopted into the vault on first sync (copied, source left untouched). The folder view's "has note" badge now lights up only when a synced file actually has a note, instead of for every shared/synced file.
- **Decision Log no longer hangs on "Loading…" when two decisions share an id.** (Plugin marketplace: Decision Log 1.1.3.) Agent-written day files once assigned the same id to two different decisions; after both ended up archived, rendering the board crashed on the duplicate key and the window sat on the loading screen forever. The board now renders every entry even with duplicate ids.

## v6.817.2 — 2026-08-17

### Fixed

- **Attention-weighted search had no effect at all for anyone.** The ingest assumed one level of nesting more than the day files actually have, so every file failed to parse and was skipped in silence — the log said `attention ingest: 0 files`, Settings showed `0 / 9581`, and ranking counted no attention whatsoever. It now parses the real on-disk shape; on a real vault that means 60 day files and 537 documents with attention data.

## v6.817.1 — 2026-08-17

> **The search index rebuilds itself once, the first time you open a vault after upgrading** (about ten seconds; the search panel shows "building" meanwhile). The index is disposable derived data — the rebuild does not touch a single file in your vault.

### Added

- **Search now counts the time you have spent reading.** Time you put into a document (reading plus editing, editing weighted 1.5×) lifts it in search results, decaying with a 30-day half-life — what you read through last month gives way to what you are working on this week. The data comes from Reading Insights, which was already collecting it; nothing new is recorded. Documents you have never opened are **not penalised**, merely unboosted: the summary an agent generated this morning is exactly the thing you are searching for.
- **Long documents you have actually read no longer get buried.** A long note you spent three hours in, but which mentions your query word only once, used to be cut by the relevance limit before scoring ever happened. It now gets a reserved slot into the ranking stage.
- **Settings ▸ Search** gained a "Files with attention data" row, showing how much of your vault this data covers.
- **`notemd search --json` gained an `attention_minutes` field** — decayed minutes of your own attention on that document, so an agent can explain why the order is what it is. The plain `path:line:text` output is unchanged, to the character.
- **New `notemd doctor` command** — one command that checks environment, config and vault, search index, plugins, and network endpoints, reporting what is wrong in each rather than a blanket "not working".

### Changed

- Search result order will shift. That is the direct consequence of the above: documents you have invested time in move up.
- The strength of the attention boost is configurable: `searchWeights.attention` in `.notemd/settings.json` (default `0.4`; `0` turns it off entirely). A change takes effect on your next search — no need to reopen the vault.

### Fixed

- When a file outside your vault is mirrored into it, the reading time you spent on the original is now credited to the vault-side mirror instead of being lost.
