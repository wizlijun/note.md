#!/usr/bin/env node
/**
 * P0-5 Unified Performance Baseline & Regression Suite Runner.
 *
 * Usage:
 *   node scripts/perf/run.mjs --out scripts/perf/results/before.json [--skip-build]
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { cpus, hostname, platform, arch, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const getArg = name => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const outPath = resolve(getArg('--out') || 'scripts/perf/results/latest.json')
const skipBuild = args.includes('--skip-build')
const root = process.cwd()
const cargoEnv = { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` }

function runChecked(cmd, argv, opts = {}) {
  const res = spawnSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts })
  if (res.status !== 0) {
    console.error(`Command failed: ${cmd} ${argv.join(' ')}`)
    console.error(res.stdout)
    console.error(res.stderr)
    process.exit(res.status || 1)
  }
  return res.stdout
}

function median(values) {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid]
}

async function sampleMacosStartupAndFootprint(binPath) {
  // 1. CLI startup latency (5 runs of `notemd --cli --version`)
  const cliSamples = []
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now()
    runChecked(binPath, ['--cli', '--version'])
    cliSamples.push(performance.now() - t0)
  }
  const result = {
    cli_version_median_ms: Number(median(cliSamples).toFixed(2)),
    cli_version_samples_ms: cliSamples.map(v => Number(v.toFixed(2))),
  }

  if (platform() !== 'darwin') return result

  const parseFootprintMb = pid => {
    const fp = spawnSync('footprint', ['-p', String(pid)], { encoding: 'utf8' })
    if (fp.status !== 0) return undefined
    const match = /phys_footprint:\s*([0-9.]+)\s*(KB|MB|GB|B)/i.exec(fp.stdout)
    if (!match) return undefined
    const val = Number(match[1])
    const unit = match[2].toUpperCase()
    const mb = unit === 'GB' ? val * 1024 : unit === 'KB' ? val / 1024 : unit === 'B' ? val / (1024 * 1024) : val
    return Number(mb.toFixed(2))
  }
  const parseRssMb = pid => {
    const ps = spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })
    const rssKb = Number((ps.stdout || '').trim())
    return Number.isFinite(rssKb) && rssKb > 0 ? Number((rssKb / 1024).toFixed(2)) : undefined
  }

  // 2. Isolated background GUI launch & macOS `footprint` physical memory sampling
  const isoHome = mkdtempSync(join(tmpdir(), 'notemd-perf-home-'))
  try {
    const env = { ...process.env, HOME: isoHome }
    const child = spawn(binPath, ['--cli-background'], { env, stdio: 'ignore' })
    const pid = child.pid
    await new Promise(resolve => setTimeout(resolve, 2200))

    if (pid && child.exitCode === null) {
      const rss = parseRssMb(pid)
      if (rss !== undefined) result.bg_rss_mb = rss
      const fpMb = parseFootprintMb(pid)
      if (fpMb !== undefined) result.bg_phys_footprint_mb = fpMb
      child.kill('SIGTERM')
      await new Promise(resolve => setTimeout(resolve, 400))
      if (child.exitCode === null) child.kill('SIGKILL')
    } else {
      // Single-instance lock held by an already-running desktop notemd; sample it read-only without touching it.
      const pg = spawnSync('pgrep', ['-x', 'notemd'], { encoding: 'utf8' })
      const livePid = Number((pg.stdout || '').trim().split(/\s+/)[0])
      if (Number.isFinite(livePid) && livePid > 0) {
        result.single_instance_active = true
        const rss = parseRssMb(livePid)
        if (rss !== undefined) result.live_notemd_rss_mb = rss
        const fpMb = parseFootprintMb(livePid)
        if (fpMb !== undefined) result.live_notemd_phys_footprint_mb = fpMb
      }
    }
  } finally {
    rmSync(isoHome, { recursive: true, force: true })
  }
  return result
}

async function main() {
  const gitCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  const gitBranch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim()
  const coreCommit = execFileSync('git', ['-C', '../moraya-core', 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()

  // Step 1: Build release notemd + perf_bench
  if (!skipBuild) {
    console.log('[perf] building release notemd + perf_bench...')
    runChecked(
      'cargo',
      ['build', '--release', '--manifest-path', 'src-tauri/Cargo.toml', '--bin', 'notemd', '--example', 'perf_bench'],
      { env: cargoEnv, stdio: 'inherit' },
    )
  }

  const binPath = resolve(root, 'src-tauri/target/release/notemd')
  const benchBinPath = resolve(root, 'src-tauri/target/release/examples/perf_bench')
  const binaryBytes = statSync(binPath).size

  console.log('[perf] running Rust searchidx + themes_bootstrap bench...')
  const rustJson = JSON.parse(runChecked(benchBinPath, [], { env: cargoEnv }))

  console.log('[perf] running frontend typing / SourceView / docCache / Mermaid bench...')
  const feTmp = join(tmpdir(), `notemd-perf-fe-${Date.now()}.json`)
  try {
    runChecked(
      resolve(root, 'node_modules/.bin/vitest'),
      ['run', '--config', 'scripts/perf/vitest.perf.config.ts'],
      { env: { ...process.env, PERF_FRONTEND_OUT: feTmp }, stdio: 'inherit' },
    )
    var frontendJson = JSON.parse(readFileSync(feTmp, 'utf8'))
  } finally {
    rmSync(feTmp, { force: true })
  }

  console.log('[perf] sampling macOS startup & footprint...')
  const macosJson = await sampleMacosStartupAndFootprint(binPath)

  const report = {
    schema: 1,
    timestamp: new Date().toISOString(),
    git: { branch: gitBranch, commit: gitCommit, moraya_core_commit: coreCommit },
    host: { platform: platform(), arch: arch(), cpus: cpus().length, model: cpus()[0]?.model || '', hostname: hostname() },
    binary: {
      notemd_bytes: binaryBytes,
      notemd_mb: Number((binaryBytes / (1024 * 1024)).toFixed(3)),
    },
    rust: rustJson,
    frontend: frontendJson,
    macos: macosJson,
  }

  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n')
  console.log(`[perf] wrote report to ${outPath}`)
  console.log(JSON.stringify(report, null, 2))
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
