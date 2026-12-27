#!/usr/bin/env node
/**
 * P0-5 Baseline Comparison & Regression Budget Gate.
 *
 * Usage:
 *   node scripts/perf/compare.mjs <before.json> <after.json> [--max-regression 0.15] [--md-out <file>]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const args = process.argv.slice(2)
const beforePath = args[0]
const afterPath = args[1]
if (!beforePath || !afterPath) {
  console.error('usage: compare.mjs <before.json> <after.json> [--max-regression 0.15] [--md-out <path>]')
  process.exit(2)
}
const getOpt = name => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const maxRegression = Number(getOpt('--max-regression') ?? '0.15')
const mdOut = getOpt('--md-out')

const before = JSON.parse(readFileSync(resolve(beforePath), 'utf8'))
const after = JSON.parse(readFileSync(resolve(afterPath), 'utf8'))

const metrics = [
  { name: 'notemd binary size (MB)', path: ['binary', 'notemd_mb'], unit: 'MB', maxDeltaAbs: 1.0, gate: true },
  { name: 'searchidx build (1200 files)', path: ['rust', 'searchidx', 'build_ms'], unit: 'ms', gate: true },
  { name: 'searchidx query p50', path: ['rust', 'searchidx', 'query_p50_ms'], unit: 'ms', gate: true },
  { name: 'searchidx query p95', path: ['rust', 'searchidx', 'query_p95_ms'], unit: 'ms', gate: true },
  { name: 'themes bootstrap cold (6 themes)', path: ['rust', 'themes_bootstrap', 'cold_ms'], unit: 'ms', gate: false },
  { name: 'themes bootstrap warm p50 (6 themes)', path: ['rust', 'themes_bootstrap', 'warm_p50_ms'], unit: 'ms', gate: true },
  { name: 'editor typing 10KB p95', path: ['frontend', 'typing_10kb', 'p95_ms'], unit: 'ms', gate: true },
  { name: 'editor typing 100KB p95', path: ['frontend', 'typing_100kb', 'p95_ms'], unit: 'ms', gate: true },
  { name: 'SourceView 5000L highlight plain p95', path: ['frontend', 'source_highlight_5000_plain', 'p95_ms'], unit: 'ms', gate: true },
  { name: 'SourceView 5000L highlight 500-hit p95', path: ['frontend', 'source_highlight_5000_hits', 'p95_ms'], unit: 'ms', gate: true },
  { name: 'docCache 50KB tab switch warm p50', path: ['frontend', 'doc_cache_50kb_warm', 'p50_ms'], unit: 'ms', gate: true },
  { name: 'docCache 50KB tab switch warm p95', path: ['frontend', 'doc_cache_50kb_warm', 'p95_ms'], unit: 'ms', gate: true },
  { name: 'Mermaid 15-diagram mount render calls', path: ['frontend', 'mermaid_15_diagrams', 'mount_render_calls'], unit: 'calls', gate: true },
  { name: 'Mermaid 15-diagram theme-switch calls', path: ['frontend', 'mermaid_15_diagrams', 'theme_switch_render_calls'], unit: 'calls', gate: true },
  { name: 'Mermaid 15-diagram reopen LRU calls', path: ['frontend', 'mermaid_15_diagrams', 'reopen_render_calls'], unit: 'calls', gate: true },
  { name: 'macOS CLI startup median', path: ['macos', 'cli_version_median_ms'], unit: 'ms', gate: false },
  { name: 'macOS background phys_footprint', path: ['macos', 'bg_phys_footprint_mb'], unit: 'MB', gate: false },
  { name: 'macOS background RSS', path: ['macos', 'bg_rss_mb'], unit: 'MB', gate: false },
]

const get = (obj, path) => path.reduce((cur, key) => (cur && typeof cur === 'object' ? cur[key] : undefined), obj)

const lines = [
  '# P0 Performance Baseline Comparison (BEFORE vs AFTER)',
  '',
  `- **BEFORE**: \`${before.git?.commit}\` (moraya-core \`${before.git?.moraya_core_commit}\`, ${before.timestamp})`,
  `- **AFTER**: \`${after.git?.commit}\` (moraya-core \`${after.git?.moraya_core_commit}\`, ${after.timestamp})`,
  `- **Host**: ${after.host?.platform}/${after.host?.arch}, ${after.host?.cpus} CPUs (${after.host?.model})`,
  `- **Regression budget**: +${(maxRegression * 100).toFixed(0)}% (binary max +1.0 MB)`,
  '',
  '| Metric | Before | After | Delta | Change | Status |',
  '|---|---:|---:|---:|---:|---|',
]

let regressions = 0
for (const m of metrics) {
  const b = get(before, m.path)
  const a = get(after, m.path)
  if (typeof b !== 'number' || typeof a !== 'number') continue
  const delta = a - b
  const pct = b === 0 ? (a === 0 ? 0 : Infinity) : delta / b
  let status = 'OK'
  if (m.maxDeltaAbs !== undefined) {
    if (delta > m.maxDeltaAbs) { status = 'FAIL (>budget)'; regressions++ }
    else if (delta < 0) status = 'IMPROVED'
  } else if (m.gate && b > 0 && pct > maxRegression && delta > 0.5) {
    status = 'REGRESSION'
    regressions++
  } else if (pct <= -0.05) {
    status = 'IMPROVED'
  }
  const fmtVal = v => `${v} ${m.unit}`
  const fmtDelta = `${delta >= 0 ? '+' : ''}${delta.toFixed(3)} ${m.unit}`
  const fmtPct = Number.isFinite(pct) ? `${pct >= 0 ? '+' : ''}${(pct * 100).toFixed(1)}%` : 'n/a'
  lines.push(`| ${m.name} | ${fmtVal(b)} | ${fmtVal(a)} | ${fmtDelta} | ${fmtPct} | ${status} |`)
}

const report = lines.join('\n') + '\n'
if (mdOut) {
  mkdirSync(dirname(resolve(mdOut)), { recursive: true })
  writeFileSync(resolve(mdOut), report)
}
console.log(report)
if (regressions > 0) {
  console.error(`[perf] ${regressions} metric(s) exceeded regression budget`)
  process.exit(1)
}
