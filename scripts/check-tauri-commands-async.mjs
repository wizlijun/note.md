#!/usr/bin/env node
/**
 * P0-3 Static Gate: prevent blocking I/O or subprocess work in synchronous
 * `#[tauri::command]` handlers (which run on the IPC main thread and can freeze
 * the UI). Any new Tauri command must use `async fn` or `#[tauri::command(async)]`,
 * unless explicitly justified as pure in-memory or main-thread native window/menu
 * work in SYNC_COMMAND_ALLOWLIST below.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Exhaustive allowlist of synchronous `#[tauri::command]` functions (`relPath:fnName`).
 * Keep this strictly to pure in-memory/atomic accessors and main-thread-required
 * native window/menu commands. Any file I/O, SQLite, zip, or subprocess command
 * MUST use `#[tauri::command(async)]` or `async fn`.
 */
export const SYNC_COMMAND_ALLOWLIST = new Map([
  // Pure in-memory state, ring buffers, atomic flags, compile-time constants
  ['lib.rs:drain_pending_files', 'in-memory Mutex drain'],
  ['lib.rs:pending_search_reveals', 'in-memory snapshot'],
  ['lib.rs:acknowledge_search_reveal', 'in-memory set removal'],
  ['lib.rs:dbg_log', 'in-memory log_bus push (release)'],
  ['lib.rs:take_vault_management_request', 'AtomicBool swap'],
  ['log_bus.rs:logs_append_frontend', 'in-memory ring buffer'],
  ['log_bus.rs:logs_get_snapshot', 'in-memory ring buffer snapshot'],
  ['log_bus.rs:logs_clear', 'in-memory ring buffer clear'],
  ['platform.rs:desktop_capabilities', 'compile-time platform capabilities'],
  ['plugin_host.rs:get_plugin_manifests', 'in-memory plugin registry read'],
  ['plugin_runtime/market.rs:plugin_market_host_triple', 'compile-time target triple'],
  ['preview_window/mod.rs:drain_preview_tabs', 'in-memory Mutex drain'],
  ['cli/install.rs:cli_install_candidates', 'in-memory PATH candidate list'],
  ['cli/state.rs:cli_payload', 'in-memory Mutex read'],
  ['cli/state.rs:cli_finish', 'CLI exit channel + process::exit'],
  ['search/mod.rs:notemd_search_index_state', 'in-memory OpenState snapshot'],
  ['search/mod.rs:notemd_search_rebuild', 'atomic flag + background thread spawn'],
  ['search/mod.rs:notemd_search_progress', 'in-memory progress snapshot'],
  ['smart_enhance/mod.rs:smart_lookup_cancel', 'AtomicBool cancel flag'],
  ['vault_ios/mod.rs:vault_status', 'in-memory status snapshot'],
  ['vault_stats.rs:notemd_vault_stats_cancel', 'AtomicBool cancel flag'],
  ['vault_sync/mod.rs:vault_sync_status', 'in-memory Mutex snapshot'],
  ['vault_sync/mod.rs:vault_sync_logs', 'in-memory ring buffer'],
  ['mcp/gate.rs:set_mcp_enabled', 'toggles background MCP server lifecycle'],

  // Main-thread native window, menu, and exit controls
  ['lib.rs:quit_app', 'AppHandle::exit'],
  ['lib.rs:reveal_main_window_ready', 'main-thread startup window show'],
  ['lib.rs:set_plugin_menu_item_enabled', 'native menu mutation'],
  ['lib.rs:open_daily_notes_window', 'native window show/focus'],
  ['lib.rs:set_daily_notes_enabled', 'native menu rebuild'],
  ['lib.rs:open_search_logs_window', 'native window show/focus'],
  ['lib.rs:open_plugin_market_window', 'native window show/focus'],
  ['lib.rs:open_smart_search_window', 'native window show/focus'],
  ['lib.rs:hide_smart_search_window', 'native window hide'],
  ['lib.rs:toggle_smart_search_window', 'native window toggle'],
  ['lib.rs:open_vault_sync_logs', 'native window show/focus'],
  ['lib.rs:linux_window_decorations_set', 'GTK/native window set_decorations'],
  ['lib.rs:update_recent_menu', 'native menu rebuild'],
  ['lib.rs:update_latest_menu', 'native menu rebuild'],
  ['lib.rs:set_menu_locale', 'native menu locale rebuild'],
  ['lib.rs:set_file_history_route', 'native menu route update'],
  ['plugin_runtime/commands.rs:plugin_v2_open_window', 'native WebviewWindow creation/focus'],
  ['preview_window/mod.rs:open_preview_tab', 'native WebviewWindow creation/focus'],
])

const FORBIDDEN_BODY_PATTERNS = [
  { name: 'std::fs', re: /\bstd::fs::/ },
  { name: 'Command::new', re: /\bCommand::new\s*\(/ },
  { name: 'git_ops', re: /\bgit_ops::/ },
  { name: 'rusqlite', re: /\brusqlite::/ },
  { name: 'reqwest', re: /\breqwest::/ },
  { name: 'zip', re: /\bzip::/ },
  { name: 'OpenOptions', re: /\bOpenOptions::/ },
  { name: 'store.save', re: /\.\s*save\s*\(\s*\)/ },
]

function walkRsFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walkRsFiles(full, out)
    else if (name.endsWith('.rs')) out.push(full)
  }
  return out.sort()
}

function extractFunctionBody(source, fnStartOffset) {
  const braceStart = source.indexOf('{', fnStartOffset)
  if (braceStart < 0) return ''
  let depth = 0
  let inString = false
  let inLineComment = false
  let inBlockComment = false
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i]
    const next = source[i + 1]
    if (inLineComment) {
      if (ch === '\n') inLineComment = false
      continue
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') { inBlockComment = false; i++ }
      continue
    }
    if (inString) {
      if (ch === '\\') { i++; continue }
      if (ch === '"') inString = false
      continue
    }
    if (ch === '/' && next === '/') { inLineComment = true; i++; continue }
    if (ch === '/' && next === '*') { inBlockComment = true; i++; continue }
    if (ch === '"') { inString = true; continue }
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return source.slice(braceStart, i + 1)
    }
  }
  return source.slice(braceStart)
}

export function scanCommandsInSource(relPath, source) {
  const lines = source.split(/\r?\n/)
  const lineOffsets = []
  let off = 0
  for (const line of lines) {
    lineOffsets.push(off)
    off += line.length + 1
  }

  const commands = []
  const attrRe = /^\s*#\[(?:cfg_attr\([^)]*,\s*)?tauri::command(?:\(([^)]*)\))?\]/
  const fnRe = /^\s*(?:pub(?:\([^)]*\))?\s+)?(async\s+)?fn\s+([a-zA-Z0-9_]+)/

  for (let i = 0; i < lines.length; i++) {
    const attrMatch = attrRe.exec(lines[i])
    if (!attrMatch) continue
    const attrArgs = attrMatch[1] || ''
    const attrAsync = /\basync\b/.test(attrArgs)

    // Walk forward only across attributes, doc comments, or blank lines to the first `fn`.
    let fnLine = -1
    let fnMatch = null
    for (let j = i + 1; j < lines.length; j++) {
      const trimmed = lines[j].trim()
      if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#[')) continue
      fnMatch = fnRe.exec(lines[j])
      if (fnMatch) fnLine = j
      break
    }
    if (!fnMatch || fnLine < 0) continue

    const isAsync = attrAsync || Boolean(fnMatch[1])
    const name = fnMatch[2]
    const body = extractFunctionBody(source, lineOffsets[fnLine])
    commands.push({
      id: `${relPath}:${name}`,
      relPath,
      name,
      line: fnLine + 1,
      isAsync,
      body,
    })
  }
  return commands
}

export function checkTauriCommandsAsync(srcDir, allowlist = SYNC_COMMAND_ALLOWLIST) {
  const files = walkRsFiles(srcDir)
  const problems = []
  const seenSync = new Set()
  let totalCommands = 0
  let asyncCommands = 0

  for (const file of files) {
    const relPath = relative(srcDir, file).replaceAll('\\', '/')
    const source = readFileSync(file, 'utf8')
    const cmds = scanCommandsInSource(relPath, source)
    for (const cmd of cmds) {
      totalCommands++
      if (cmd.isAsync) {
        asyncCommands++
        continue
      }
      seenSync.add(cmd.id)
      if (!allowlist.has(cmd.id)) {
        problems.push(
          `${cmd.relPath}:${cmd.line} \`${cmd.name}\` is a synchronous #[tauri::command] not in SYNC_COMMAND_ALLOWLIST. ` +
          `Add \`#[tauri::command(async)]\` or \`async fn\` to avoid blocking the IPC main thread.`,
        )
      }
      // Strip single-line comments before checking for blocking primitives.
      const bodyNoComments = cmd.body.replace(/\/\/[^\n]*/g, '')
      for (const pat of FORBIDDEN_BODY_PATTERNS) {
        if (pat.re.test(bodyNoComments)) {
          problems.push(
            `${cmd.relPath}:${cmd.line} synchronous command \`${cmd.name}\` directly uses blocking primitive \`${pat.name}\`. ` +
            `Mark it \`#[tauri::command(async)]\` or move I/O off the main thread.`,
          )
        }
      }
    }
  }

  for (const id of allowlist.keys()) {
    if (!seenSync.has(id)) {
      problems.push(`stale entry in SYNC_COMMAND_ALLOWLIST: ${id} (command removed or already async)`)
    }
  }

  return { totalCommands, asyncCommands, syncCommands: seenSync.size, problems }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const srcDir = resolve(process.argv[2] || 'src-tauri/src')
  const { totalCommands, asyncCommands, syncCommands, problems } = checkTauriCommandsAsync(srcDir)
  if (problems.length) {
    console.error(`check-tauri-commands-async failed (${problems.length} issue(s)):\n- ${problems.join('\n- ')}`)
    process.exit(1)
  }
  console.log(`check-tauri-commands-async ok (${totalCommands} commands: ${asyncCommands} async, ${syncCommands} allowlisted sync)`)
}
