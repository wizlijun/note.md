import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Packaging-shape guard.
 *
 * `is_process_plugin()` (src-tauri/src/plugin_runtime/commands.rs) gives a
 * plugin a process and a lifecycle iff its manifest declares a non-empty
 * `binary` map. A `universal.notemdpkg` is by construction ui-only — it
 * carries no `bin/` — so publishing a binary-declaring manifest as `universal`
 * installs a process plugin with no process. That is exactly what roam-import
 * would have shipped at 1.1.0: the manifest grew a backend on 2026-08-03 while
 * `release_roam_import()` still built only the Vite bundle.
 *
 * The failure is silent at package time and only shows up on a user's machine,
 * so it is pinned statically here (and, at release time, by the guard inside
 * `zip_pkg`).
 */
const ROOT = join(__dirname, '..')
const SCRIPT = readFileSync(join(ROOT, 'scripts/release-plugins.sh'), 'utf8')
const DEV_INSTALL = readFileSync(join(ROOT, 'scripts/dev-install-plugin.sh'), 'utf8')
const HOST_RELEASE = readFileSync(join(ROOT, 'scripts/release.sh'), 'utf8')

/** `plugin-arg → release_fn` from the dispatch `case` at the foot of the script. */
function dispatchTable(): Map<string, string> {
  const table = new Map<string, string>()
  for (const m of SCRIPT.matchAll(/^\s{4}([a-z0-9-]+)\)\s+(release_[a-z0-9_]+)\s*;;/gm)) {
    table.set(m[1], m[2])
  }
  return table
}

/** A shell function's body, by brace depth (the bodies here nest one level). */
function functionBody(name: string): string {
  const start = SCRIPT.indexOf(`${name}() {`)
  expect(start, `${name}() is not defined in release-plugins.sh`).toBeGreaterThan(-1)
  let depth = 0
  for (let i = SCRIPT.indexOf('{', start); i < SCRIPT.length; i++) {
    if (SCRIPT[i] === '{') depth++
    else if (SCRIPT[i] === '}' && --depth === 0) return SCRIPT.slice(start, i + 1)
  }
  throw new Error(`unbalanced braces in ${name}()`)
}

/**
 * The body that actually zips, following the one level of delegation the
 * script uses (`release_roam_import` → `release_native_ui`, etc.).
 */
function packagingBody(fn: string): string {
  const body = functionBody(fn)
  const delegate = body.match(/\brelease_(native_ui|native_bin)\b/)
  return delegate ? functionBody(`release_${delegate[1]}`) : body
}

const plugins = readdirSync(join(ROOT, 'plugins-src'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(ROOT, 'plugins-src', d.name, 'manifest.v2.json')))
  .map((d) => ({
    dir: d.name,
    manifest: JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', d.name, 'manifest.v2.json'), 'utf8'),
    ) as { id: string; binary?: Record<string, string> },
  }))

describe('release-plugins.sh packaging shape', () => {
  const table = dispatchTable()

  it('dispatches every plugin it accepts as an argument', () => {
    expect(table.size).toBeGreaterThan(0)
    for (const [arg, fn] of table) expect(functionBody(fn), arg).toBeTruthy()
  })

  it.each(plugins.filter((p) => Object.keys(p.manifest.binary ?? {}).length > 0))(
    '$dir declares a binary, so it must be packaged per triple',
    ({ dir, manifest }) => {
      const fn = table.get(dir === 'write' ? 'sumi' : dir)
      expect(fn, `${dir} declares ${Object.keys(manifest.binary!).length} binary target(s) but release-plugins.sh has no case for it`).toBeDefined()
      const body = packagingBody(fn!)
      expect(body, `${dir} is packaged as universal.notemdpkg`).not.toContain('universal.notemdpkg')
      expect(body, `${dir} emits no per-triple package`).toContain('$triple.notemdpkg')
    },
  )

  it.each(plugins.filter((p) => Object.keys(p.manifest.binary ?? {}).length === 0))(
    '$dir declares no binary, so universal is the right shape',
    ({ dir }) => {
      const fn = table.get(dir === 'write' ? 'sumi' : dir)
      // Fixtures (custom-editor-fixture) are never released; only assert the
      // shape of the ones the script knows about.
      if (!fn) return
      expect(packagingBody(fn)).toContain('universal.notemdpkg')
    },
  )

  it('refuses a universal package whose manifest declares a binary', () => {
    // The runtime half of the same rule: even a hand-written release function
    // cannot get a binary-declaring manifest into a universal package.
    const zip = functionBody('zip_pkg')
    expect(zip).toContain('universal.notemdpkg')
    expect(zip).toContain('manifest_binary_count')
    expect(zip).toMatch(/exit 4/)
  })

  it('builds and packages codex-agent as a native plugin with UI', () => {
    expect(table.get('codex-agent')).toBe('release_codex_agent')
    const body = functionBody('release_codex_agent')
    expect(body).toContain('notemd.codex-agent')
    expect(body).toContain('plugins-src/codex-agent')
    expect(body).toContain('notemd-codex-agent')
    expect(body).toContain('"codex-agent"')
    expect(packagingBody('release_codex_agent')).toContain('$triple.notemdpkg')
    expect(packagingBody('release_codex_agent')).toContain('cargo build --release --locked')
  })

  it('builds and packages agy-agent as a native plugin with UI', () => {
    expect(table.get('agy-agent')).toBe('release_agy_agent')
    const body = functionBody('release_agy_agent')
    expect(body).toContain('notemd.agy-agent')
    expect(body).toContain('plugins-src/agy-agent')
    expect(body).toContain('notemd-agy-agent')
    expect(body).toContain('"agy-agent"')
    expect(packagingBody('release_agy_agent')).toContain('$triple.notemdpkg')
    expect(packagingBody('release_agy_agent')).toContain('cargo build --release --locked')
  })

  it('Sumi release and development installation both build the native backend from sumiwrite', () => {
    expect(table.get('sumi')).toBe('release_sumi')
    const body = functionBody('release_sumi')
    expect(body).toContain('bash "$app/scripts/build-artifact.sh" --target "$triple"')
    expect(body).toContain('"notemd-plugin-v$version"')
    expect(body).toContain('scripts/sumi/native-release.py --sign-and-notarize')
    expect(body).toContain('"$native_dir/notemd-sumi" "$stage/bin/notemd-sumi"')
    const dev = DEV_INSTALL.split('elif [[ "$PLUGIN" == "sumi" ]]; then')[1]?.split('\nelif ')[0]
    expect(dev).toContain('bash "$SUMI_APP/scripts/build-artifact.sh" --target "$SUMI_TRIPLE"')
    expect(dev).toContain('verify-stage.py" --verify-checklist')
    expect(dev).not.toContain('(ui-only)')
  })

  it('Sumi Linux reaches the native build without Apple credentials', () => {
    // A throwaway sumiwrite checkout, clean and exactly on the release tag, whose
    // build-artifact.sh leaves a marker and fails: the marker proves the build was
    // reached without any Apple gate stopping it first.
    const sumiwrite = mkdtempSync(join(tmpdir(), 'sumiwrite-'))
    const marker = `${sumiwrite}.reached`
    try {
      const app = join(sumiwrite, 'apps/notemd-plugin')
      mkdirSync(join(app, 'scripts'), { recursive: true })
      writeFileSync(join(app, 'manifest.v2.json'), '{"version":"0.1.10"}\n')
      writeFileSync(join(app, 'scripts/build-artifact.sh'), `printf '%s' "$*" > '${marker}'\nexit 91\n`)
      const git = (...args: string[]) => {
        const r = spawnSync('git', ['-C', sumiwrite, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { encoding: 'utf8' })
        expect(r.status, r.stderr).toBe(0)
      }
      git('init', '-q')
      git('add', '-A')
      git('commit', '-qm', 'fixture')
      git('tag', 'notemd-plugin-v0.1.10')
      const result = spawnSync('bash', ['-c', `set -e
REPO_ROOT="$1"
manifest_field() { echo 0.1.10; }
${functionBody('release_sumi')}
release_sumi`, 'test', ROOT], {
        encoding: 'utf8',
        env: { ...process.env, SUMIWRITE_DIR: sumiwrite, SUMI_RELEASE_TARGET: 'x86_64-unknown-linux-gnu', APPLE_SIGNING_IDENTITY: '', APPLE_TEAM_ID: '' },
      })
      expect(result.status, result.stderr).toBe(1)
      expect(existsSync(marker), result.stderr).toBe(true)
      expect(readFileSync(marker, 'utf8')).toContain('--target x86_64-unknown-linux-gnu')
    } finally {
      rmSync(sumiwrite, { recursive: true, force: true })
      rmSync(marker, { force: true })
    }
  })

  it('development installation resolves Linux XDG paths including spaces', () => {
    const start = DEV_INSTALL.indexOf('case "$(uname -s)" in')
    const end = DEV_INSTALL.indexOf('\nesac', start) + 6
    const result = spawnSync('bash', ['-c', `uname() { echo Linux; }
${DEV_INSTALL.slice(start, end)}
printf '%s' "$ROOT"`], {
      encoding: 'utf8', env: { ...process.env, XDG_DATA_HOME: '/tmp/isolated Sumi data' },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('/tmp/isolated Sumi data/net.notemd.app/plugins')
  })

  it('Quick Launch builds the package-name-matched UI in both release and dev installation', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'plugins-src/quick-launch/manifest.v2.json'), 'utf8'))
    const ui = JSON.parse(readFileSync(join(ROOT, 'plugins-src/quick-launch/package.json'), 'utf8'))
    const accepted = SCRIPT.match(/^    ([a-z0-9|_-]+)\) PLUGINS\+=/m)?.[1].split('|')
    expect(accepted).toContain('quick-launch')
    expect(table.get('quick-launch')).toBe('release_quick_launch')
    const release = functionBody('release_quick_launch')
    const development = DEV_INSTALL.split('elif [[ "$PLUGIN" == "quick-launch" ]]; then')[1]?.split('\nelif ')[0]
    expect(development).toBeDefined()
    for (const body of [release, development]) {
      expect(body).toMatch(new RegExp(`^  pnpm --filter ${ui.name} build$`, 'm'))
      expect(body).toContain(manifest.id)
      expect(body).toContain('plugins-src/quick-launch')
    }
    expect(release).toContain('universal.notemdpkg')
    expect(release).toContain('cp -R "$src/dist/." "$stage/ui/"')
    expect(release).toContain('sign_pkg "$pkg"')
    expect(development).toContain('cp -R "$SRC/dist/." "$DEST/ui/"')
    expect(manifest.binary ?? {}).toEqual({})
  })

  it('accepts HABITAT and builds both manifest targets with its matching backend and UI', () => {
    const manifest = JSON.parse(readFileSync(join(ROOT, 'plugins-src/habitat/manifest.v2.json'), 'utf8'))
    const ui = JSON.parse(readFileSync(join(ROOT, 'plugins-src/habitat/package.json'), 'utf8'))
    const body = functionBody('release_habitat')
    const shared = packagingBody('release_habitat')
    const accepted = SCRIPT.match(/^    ([a-z0-9|_-]+)\) PLUGINS\+=/m)?.[1].split('|')
    expect(accepted).toContain('habitat')
    expect(table.get('habitat')).toBe('release_habitat')
    expect(body).toContain(`release_native_ui "${manifest.id}" "$REPO_ROOT/plugins-src/habitat"`)
    expect(body).toContain(`"notemd-habitat" "${ui.name}"`)
    expect(Object.keys(manifest.binary).sort()).toEqual(['aarch64-apple-darwin', 'x86_64-apple-darwin'])
    expect(Object.values(manifest.binary)).toEqual(['bin/notemd-habitat', 'bin/notemd-habitat'])
    expect(shared).toContain('for triple in aarch64-apple-darwin x86_64-apple-darwin')
    expect(shared).toContain('cargo build --release --locked')
    expect(shared).toContain('cp -R "$src/dist/." "$stage/ui/"')
    expect(shared).toContain('sign_pkg "$pkg"')
  })

  it('does not ship Python interpreter caches from bundled Skills', () => {
    const body = functionBody('release_native_ui')
    expect(body).toContain('__pycache__')
    expect(body).toContain("'*.pyc'")
    expect(body).toContain("'*.pyo'")
  })

  it('packages Knowledge Browser third-party license notices', () => {
    const body = functionBody('release_knowledge_browser')
    expect(body).toContain('THIRD_PARTY_LICENSES.txt')
    expect(existsSync(join(ROOT, 'plugins-src/knowledge-browser/THIRD_PARTY_LICENSES.txt'))).toBe(true)
  })

  it('packages Typeset Reader as a native UI plugin with its license notice', () => {
    expect(dispatchTable().get('typst-reader')).toBe('release_typst_reader')
    const body = functionBody('release_typst_reader')
    expect(body).toContain('notemd.typst-reader')
    expect(body).toContain('notemd-typst-reader')
    expect(body).toContain('"typst-reader"')
    expect(packagingBody('release_typst_reader')).toContain('$triple.notemdpkg')
    expect(functionBody('release_native_ui')).toContain('THIRD_PARTY_LICENSES.txt')
    expect(existsSync(join(ROOT, 'plugins-src/typst-reader/THIRD_PARTY_LICENSES.txt'))).toBe(true)
  })

  it('packages Conversation Dictionary with its review-dataset Skill', () => {
    expect(table.get('conversation-dictionary')).toBe('release_conversation_dictionary')
    const body = functionBody('release_conversation_dictionary')
    expect(body).toContain('notemd.conversation-dictionary')
    expect(body).toContain('skills/build-conversation-dictionary')
    expect(packagingBody('release_conversation_dictionary')).toContain('$stage/skills')
    expect(existsSync(join(ROOT, 'skills/build-conversation-dictionary/SKILL.md'))).toBe(true)
    expect(existsSync(join(ROOT, 'skills/build-conversation-dictionary/references/conversation-dictionary.example.yml'))).toBe(true)
  })
})

describe('release.sh transient Apple failures', () => {
  const submissionId = 'afa3e0f4-54ec-4ca3-bdcf-63f3298089a2'
  const receivedId = `Submission ID received\n  id: ${submissionId}\n`
  const connectTimeout = 'Error: HTTPClientError.connectTimeout\n'
  const uploaded = `${receivedId}Successfully uploaded file\n`

  function runNotarization(steps: Array<{ output: string; status: number }>) {
    const fixture = mkdtempSync(join(tmpdir(), 'notemd-notary-retry-test-'))
    try {
      const bin = join(fixture, 'bin')
      mkdirSync(bin)
      for (const [i, step] of steps.entries()) {
        writeFileSync(join(fixture, `${i + 1}.log`), step.output)
        writeFileSync(join(fixture, `${i + 1}.status`), String(step.status))
      }
      writeFileSync(join(bin, 'xcrun'), `#!/bin/bash
set -eu
step=1
if [[ -f "$NOTARY_FIXTURE/step" ]]; then step=$(( $(cat "$NOTARY_FIXTURE/step") + 1 )); fi
printf '%s' "$step" > "$NOTARY_FIXTURE/step"
printf '%s %s\\n' "$2" "$3" >> "$NOTARY_FIXTURE/calls"
cat "$NOTARY_FIXTURE/$step.log"
exit "$(cat "$NOTARY_FIXTURE/$step.status")"
`, { mode: 0o755 })
      writeFileSync(join(bin, 'sleep'), '#!/bin/bash\nexit 0\n', { mode: 0o755 })
      // Execute only the real retry helpers, never the release/versioning steps.
      const helpers = HOST_RELEASE.slice(
        HOST_RELEASE.indexOf('is_transient_apple_service_failure() {'),
        HOST_RELEASE.indexOf('build_arch() {'),
      )
      const result = spawnSync('/bin/bash', ['-c', `set -euo pipefail
say() { printf '%s\\n' "$*"; }
${helpers}
notarize_dmg_with_apple_retries /fixture.dmg aarch64
`], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, NOTARY_FIXTURE: fixture,
          APPLE_ID: 'fixture', APPLE_PASSWORD: 'fixture', APPLE_TEAM_ID: 'fixture' },
        encoding: 'utf8', timeout: 10_000,
      })
      expect(result.error).toBeUndefined()
      return { status: result.status, output: result.stdout + result.stderr,
        calls: readFileSync(join(fixture, 'calls'), 'utf8').trim().split('\n') }
    } finally {
      rmSync(fixture, { recursive: true, force: true })
    }
  }

  it('retries TLS failures from the notarization service', () => {
    expect(HOST_RELEASE).toContain('NSURLErrorDomain Code=-1200')
    expect(HOST_RELEASE).toContain('A TLS error caused the secure connection to fail')
  })

  it('resubmits when Apple allocated an ID but the upload failed', () => {
    const result = runNotarization([
      { output: receivedId + connectTimeout, status: 1 },
      { output: uploaded + 'status: Accepted\n', status: 0 },
    ])
    expect(result.status, result.output).toBe(0)
    expect(result.calls).toEqual(['submit /fixture.dmg', 'submit /fixture.dmg'])
  })

  it('resumes the same ID after a completed upload and repeated transient wait failures', () => {
    const result = runNotarization([
      { output: uploaded + connectTimeout, status: 1 },
      { output: 'Waiting for processing to complete.\n' + connectTimeout, status: 1 },
      { output: 'status: Accepted\n', status: 0 },
    ])
    expect(result.status, result.output).toBe(0)
    expect(result.calls).toEqual(['submit /fixture.dmg', `wait ${submissionId}`, `wait ${submissionId}`])
  })

  it('stops after three incomplete uploads instead of waiting on an orphaned ID', () => {
    const result = runNotarization(Array.from({ length: 3 }, () => ({
      output: receivedId + connectTimeout, status: 7,
    })))
    expect(result.status, result.output).toBe(7)
    expect(result.calls).toEqual(Array(3).fill('submit /fixture.dmg'))
  })

  it('does not retry a permanent rejection after upload', () => {
    const result = runNotarization([{ output: uploaded + 'status: Invalid\n', status: 65 }])
    expect(result.status, result.output).toBe(65)
    expect(result.calls).toEqual(['submit /fixture.dmg'])
  })

  it('rejects untracked files as well as tracked and staged changes', () => {
    expect(HOST_RELEASE).toContain('node scripts/release-inputs.mjs clean ${ALLOW_UNTRACKED:+"$ALLOW_UNTRACKED"}')
    expect(HOST_RELEASE).not.toContain('git diff --quiet && git diff --cached --quiet')
  })

  it('runs type, security and Canvas native gates before version bumps', () => {
    expect(HOST_RELEASE).toContain('pnpm -s check\n')
    expect(HOST_RELEASE).toContain('pnpm audit --prod --audit-level=high')
    expect(HOST_RELEASE).toContain('cargo test --manifest-path src-tauri/Cargo.toml canvas_')
    expect(HOST_RELEASE).toContain('cargo test --manifest-path src-tauri/Cargo.toml --test mobile_project_config')
  })

  it('separates the install preamble from the changelog heading', () => {
    expect(HOST_RELEASE).toContain("NOTES=\"${PREAMBLE}\"$'\\n\\n'\"## What's Changed")
  })
})

describe('dev-install-plugin.sh codex-agent dispatch', () => {
  it('accepts, builds and installs the codex-agent backend and UI', () => {
    expect(DEV_INSTALL).toMatch(/\|codex-agent\|/)
    expect(DEV_INSTALL).toContain('elif [[ "$PLUGIN" == "codex-agent" ]]')
    expect(DEV_INSTALL).toContain('--bin notemd-codex-agent')
    expect(DEV_INSTALL).toContain('pnpm --filter codex-agent build')
    expect(DEV_INSTALL).toContain('mark_installed "notemd.codex-agent" "$VERSION"')
    expect(DEV_INSTALL).toContain('"$DEST/bin/notemd-codex-agent"')
    expect(DEV_INSTALL).toContain('"$DEST/ui/"')
  })
})

describe('dev-install-plugin.sh agy-agent dispatch', () => {
  it('accepts, builds and installs the agy-agent backend and UI', () => {
    expect(DEV_INSTALL).toMatch(/\|agy-agent\|/)
    expect(DEV_INSTALL).toContain('elif [[ "$PLUGIN" == "agy-agent" ]]')
    expect(DEV_INSTALL).toContain('--bin notemd-agy-agent')
    expect(DEV_INSTALL).toContain('pnpm --filter agy-agent build')
    expect(DEV_INSTALL).toContain('mark_installed "notemd.agy-agent" "$VERSION"')
    expect(DEV_INSTALL).toContain('"$DEST/bin/notemd-agy-agent"')
    expect(DEV_INSTALL).toContain('"$DEST/ui/"')
  })
})

describe('Human Signature plugin releases', () => {
  it.each([
    ['idea-spark', '1.3.9'],
    ['trace-source', '1.2.5'],
  ])('%s publishes the Human Signature release version', (dir, version) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', dir, 'manifest.v2.json'), 'utf8'),
    ) as { version?: string }

    expect(manifest.version).toBe(version)
  })
})

describe('Next plugin packaging', () => {
  it('builds and packages Next as a universal UI plugin', () => {
    const table = dispatchTable()
    expect(table.get('next')).toBe('release_next')
    const release = functionBody('release_next')
    expect(release).toContain('notemd.next')
    expect(release).toContain('plugins-src/next')
    expect(release).toContain('pnpm --filter next-plugin build')
    expect(packagingBody('release_next')).toContain('universal.notemdpkg')
  })

  it('accepts, builds and installs Next in the dev installer', () => {
    expect(DEV_INSTALL).toMatch(/\|next\|/)
    expect(DEV_INSTALL).toContain('elif [[ "$PLUGIN" == "next" ]]')
    expect(DEV_INSTALL).toContain('pnpm --filter next-plugin build')
    expect(DEV_INSTALL).toContain('mark_installed "notemd.next" "$VERSION"')
    expect(DEV_INSTALL).toContain('"$DEST/ui/"')
  })

  it('keeps Next settings inside the plugin window instead of global Settings', () => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', 'next', 'manifest.v2.json'), 'utf8'),
    ) as {
      version?: string
      capabilities?: string[]
      contributes?: { settings?: unknown }
      i18n?: Record<string, Record<string, unknown>>
    }

    expect(manifest.contributes?.settings).toBeUndefined()
    expect(manifest.capabilities).toContain('settings')
    for (const catalog of Object.values(manifest.i18n ?? {})) {
      expect(catalog['settings.tab_label']).toBeUndefined()
      expect(catalog['settings.fields']).toBeUndefined()
    }
  })
})

describe('agent-owned concurrency and time-planning host requirements', () => {
  const agentDirs = ['claude-agent', 'codex-agent', 'deepseek-agent', 'agy-agent']

  it.each(agentDirs)('%s keeps concurrency plugin-owned and requires a time-aware host', (dir) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', dir, 'manifest.v2.json'), 'utf8'),
    ) as {
      capabilities?: string[]
      engines?: { notemd?: string }
      contributes?: { settings?: unknown }
      i18n?: Record<string, Record<string, unknown>>
    }

    expect(manifest.contributes?.settings).toBeUndefined()
    expect(manifest.capabilities).toContain('settings')
    expect(manifest.capabilities).not.toContain('agent')
    // SearchPlanV1 output is unchanged, but these Planner templates require
    // referenceDate and trusted time anchors supplied by the 6.905.6 host.
    expect(manifest.engines?.notemd).toBe('>=6.905.6')
    for (const catalog of Object.values(manifest.i18n ?? {})) {
      expect(catalog['settings.tab_label']).toBeUndefined()
      expect(catalog['settings.fields']).toBeUndefined()
    }
  })
})

describe('plugin market metadata localization', () => {
  const publishedDirs = [
    'agy-agent',
    'apple-notes',
    'claude-agent',
    'codex-agent',
    'conversation-dictionary',
    'decision-log',
    'deepseek-agent',
    'ebook-import',
    'idea-spark',
    'md2pdf',
    'memory',
    'next',
    'pos-log',
    'power-mode',
    'roam-import',
    'trace-source',
    'typst-reader',
    'weekly-review',
  ]

  it.each(publishedDirs)('%s provides a name and description for every market locale', (dir) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', dir, 'manifest.v2.json'), 'utf8'),
    ) as {
      i18n?: Record<string, { name?: unknown; description?: unknown }>
    }

    for (const locale of ['zh', 'ja', 'de']) {
      expect(manifest.i18n?.[locale]?.name, `${dir}: missing ${locale} name`)
        .toEqual(expect.any(String))
      expect(manifest.i18n?.[locale]?.description, `${dir}: missing ${locale} description`)
        .toEqual(expect.any(String))
      expect((manifest.i18n?.[locale]?.description as string).trim()).not.toBe('')
    }
  })
})

describe('Roam Research Sync product identity', () => {
  const manifest = JSON.parse(
    readFileSync(join(ROOT, 'plugins-src', 'roam-import', 'manifest.v2.json'), 'utf8'),
  ) as {
    id: string
    name: string
    version: string
    description: string
    contributes: {
      menus: Array<{ command: string; label: string }>
      windows: Array<{ id: string; title: string }>
    }
    i18n: Record<string, {
      name: string
      description: string
      menus: Record<string, string>
      windows: Record<string, string>
    }>
  }
  const packageJson = JSON.parse(
    readFileSync(join(ROOT, 'plugins-src', 'roam-import', 'package.json'), 'utf8'),
  ) as { name: string; version: string }

  it('renames only the product surface and keeps the installed identity stable', () => {
    expect(manifest.id).toBe('notemd.roam-import')
    expect(packageJson.name).toBe('roam-import-plugin')
    expect(packageJson.version).toBe(manifest.version)
    expect(manifest.version).toBe('1.2.8')
    expect(manifest.name).toBe('Roam Research Sync')
    expect(manifest.description).toContain('Keep using Roam Research')
    expect(manifest.description).toContain('agents')
    expect(manifest.contributes.menus).toContainEqual(
      expect.objectContaining({ command: 'open', label: 'Sync Roam Research…' }),
    )
    expect(manifest.contributes.windows).toContainEqual(
      expect.objectContaining({ id: 'main', title: 'Roam Research Sync' }),
    )
  })

  it.each([
    ['zh', 'Roam Research 同步', '同步 Roam Research…'],
    ['ja', 'Roam Research 同期', 'Roam Research を同期…'],
    ['de', 'Roam-Research-Synchronisierung', 'Roam Research synchronisieren…'],
  ])('keeps the %s product name while using an action-style menu label', (locale, name, menu) => {
    expect(manifest.i18n[locale]).toMatchObject({
      name,
      menus: { open: menu },
      windows: { main: name },
    })
    expect(manifest.i18n[locale].description).toMatch(/Agent/)
  })
})

describe('sync plugin menu naming convention', () => {
  it.each([
    ['apple-notes', 'Sync Apple Notes…', '同步 Apple Notes…', 'Apple Notes を同期…', 'Apple Notes synchronisieren…'],
    ['roam-import', 'Sync Roam Research…', '同步 Roam Research…', 'Roam Research を同期…', 'Roam Research synchronisieren…'],
  ])('uses action-first Apple-style labels for %s', (dir, en, zh, ja, de) => {
    const manifest = JSON.parse(
      readFileSync(join(ROOT, 'plugins-src', dir, 'manifest.v2.json'), 'utf8'),
    ) as {
      contributes: { menus: Array<{ command: string; label: string }> }
      i18n: Record<string, { menus: Record<string, string> }>
    }
    expect(manifest.contributes.menus).toContainEqual(
      expect.objectContaining({ command: 'open', label: en }),
    )
    expect(manifest.i18n.zh.menus.open).toBe(zh)
    expect(manifest.i18n.ja.menus.open).toBe(ja)
    expect(manifest.i18n.de.menus.open).toBe(de)
  })
})

describe('Location Log product identity', () => {
  const manifest = JSON.parse(
    readFileSync(join(ROOT, 'plugins-src', 'pos-log', 'manifest.v2.json'), 'utf8'),
  ) as {
    id: string
    name: string
    contributes: { menus: Array<{ command: string; label: string }> }
    i18n: Record<string, { name: string; menus: Record<string, string> }>
  }

  it('keeps the stable plugin id while using one display name per locale', () => {
    expect(manifest.id).toBe('notemd.pos-log')
    expect(manifest.name).toBe('Location Log')
    expect(manifest.contributes.menus).toContainEqual(
      expect.objectContaining({ command: 'save-now', label: 'Location Log' }),
    )

    expect(manifest.i18n.zh).toMatchObject({
      name: '位置记录',
      menus: { 'save-now': '位置记录' },
    })
    expect(manifest.i18n.ja).toMatchObject({
      name: '位置記録',
      menus: { 'save-now': '位置記録' },
    })
    expect(manifest.i18n.de).toMatchObject({
      name: 'Standortprotokoll',
      menus: { 'save-now': 'Standortprotokoll' },
    })
  })
})

describe('Next tray shortcut', () => {
  const manifest = JSON.parse(
    readFileSync(join(ROOT, 'plugins-src', 'next', 'manifest.v2.json'), 'utf8'),
  ) as {
    contributes: {
      tray?: Array<{ window: string; section?: string; accelerator?: string }>
    }
  }

  it('opens Next from the capture group with its global shortcut', () => {
    expect(manifest.contributes.tray).toContainEqual({
      window: 'main',
      section: 'capture',
      accelerator: 'Cmd+Ctrl+N',
    })
  })
})
