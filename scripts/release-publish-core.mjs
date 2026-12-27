import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createInterface } from 'node:readline/promises'

const tagPattern = /^v\d+\.\d+\.\d+$/
function fail(message) { throw new Error(message) }
function versionOf(tag) {
  if (!tagPattern.test(tag || '')) fail('expected an exact vX.Y.Z tag')
  return tag.slice(1)
}

const companionManifest = 'fcitx5-companion.json'
const companionFields = ['schema', 'product', 'version', 'platform', 'filename', 'sha256', 'bytes', 'sourceCommit', 'appNotarized', 'packageSigned']

/** Validate the approved companion declaration, not an Apple signing receipt.
 * The build/staging gate establishes notarization and signing status separately.
 */
export function validateCompanionMetadata(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== companionFields.length ||
      companionFields.some(key => !Object.hasOwn(value, key))) fail('invalid Fcitx5 companion metadata fields')
  if (value.schema !== 1 || value.product !== 'Fcitx5 for Sumi' || value.platform !== 'darwin-aarch64' ||
      typeof value.version !== 'string' || !/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){3}$/.test(value.version) ||
      value.filename !== `Fcitx5-for-Sumi-${value.version}-arm64.pkg` ||
      typeof value.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(value.sha256) ||
      !Number.isSafeInteger(value.bytes) || value.bytes <= 0 ||
      typeof value.sourceCommit !== 'string' || !/^[a-f0-9]{40}$/.test(value.sourceCommit) ||
      value.appNotarized !== true || typeof value.packageSigned !== 'boolean') fail('invalid Fcitx5 companion metadata')
  return value
}

function approvedUploadedCompanion(content, approved) {
  validateCompanionMetadata(approved)
  const uploaded = validateCompanionMetadata(JSON.parse(content))
  if (companionFields.some(key => uploaded[key] !== approved[key])) fail('Fcitx5 companion differs from repository approval')
  return uploaded
}

function validateLinuxPackages(version, requireCurrentAsset, architectures = ['amd64', 'arm64']) {
  const checksum = requireCurrentAsset('SHA256SUMS-linux.txt')
  const lines = typeof checksum.content === 'string' ? checksum.content.trim().split(/\r?\n/) : []
  if (lines.length !== architectures.length) fail(`Linux checksums must contain exactly ${architectures.length} debs`)
  const hashes = new Map()
  for (const line of lines) {
    const match = /^([a-fA-F0-9]{64}) [ *](note\.md_\d+\.\d+\.\d+_(?:amd64|arm64)\.deb)$/.exec(line)
    if (!match || hashes.has(match[2])) fail('invalid/duplicate Linux checksum entry')
    hashes.set(match[2], match[1].toLowerCase())
  }
  for (const arch of architectures) {
    const name = `note.md_${version}_${arch}.deb`, asset = requireCurrentAsset(name)
    if (!/^[a-f0-9]{64}$/.test(asset.sha256 || '') || hashes.get(name) !== asset.sha256) fail(`Linux checksum mismatch: ${name}`)
  }
}

/** Assets use gh's name/url fields plus downloaded content (signatures/checksums)
 * and sha256/bytes (packages). This validates evidence; it does not cryptographically verify
 * updater payloads or replace the existing signed macOS/Windows build gates.
 */
export function validateRelease({ tag, draft, assets, latest, without, macOnly = false, macArm64Only = false, linuxOnly = false, linuxAmd64Only = false, approvedCompanion }) {
  const version = versionOf(tag)
  if (draft !== true) fail('release must be an existing draft')
  if (without !== undefined && !['windows', 'linux'].includes(without)) fail('invalid omitted platform')
  if (typeof macOnly !== 'boolean' || (macOnly && without !== undefined)) fail('invalid macOS-only mode')
  if (typeof macArm64Only !== 'boolean' || (macArm64Only && (macOnly || without !== undefined))) fail('invalid Apple Silicon-only mode')
  if (typeof linuxOnly !== 'boolean' || (linuxOnly && (macOnly || macArm64Only || without !== undefined))) fail('invalid or incompatible Linux-only mode')
  if (typeof linuxAmd64Only !== 'boolean' || (linuxAmd64Only && (linuxOnly || macOnly || macArm64Only || without !== undefined))) fail('invalid or incompatible Linux-amd64-only mode')
  const macOnlyRelease = macOnly || macArm64Only
  const linuxRelease = linuxOnly || linuxAmd64Only
  const linuxArchitectures = linuxAmd64Only ? ['amd64'] : ['amd64', 'arm64']
  if (!Array.isArray(assets)) fail('missing release assets')
  const byName = new Map()
  for (const asset of assets) {
    if (!asset || typeof asset.name !== 'string' || byName.has(asset.name)) fail('invalid/duplicate asset')
    byName.set(asset.name, asset)
  }
  const requireAsset = name => byName.get(name) || fail(`missing release asset: ${name}`)
  const anchorName = linuxRelease ? 'SHA256SUMS-linux.txt' : 'latest.json'
  const manifestAsset = requireAsset(anchorName)
  const manifestURL = new URL(manifestAsset.url)
  if (manifestURL.protocol !== 'https:' || manifestURL.hostname !== 'github.com' ||
      !new RegExp(`^/[^/]+/[^/]+/releases/download/${tag.replaceAll('.', '\\.')}/${anchorName.replaceAll('.', '\\.')}$`).test(manifestURL.pathname) ||
      manifestURL.search || manifestURL.hash) fail(`${anchorName} asset URL is not the current tag`)
  const base = manifestAsset.url.slice(0, -anchorName.length)
  const requireCurrentAsset = name => {
    const asset = requireAsset(name)
    if (asset.url !== base + name) fail(`asset URL is not current tag/name: ${name}`)
    return asset
  }
  if (linuxRelease) {
    const allowed = new Set(['SHA256SUMS-linux.txt', ...linuxArchitectures.map(arch => `note.md_${version}_${arch}.deb`)])
    if (latest !== undefined) fail('Linux-only releases must not contain an updater manifest')
    for (const name of byName.keys()) if (!allowed.has(name)) fail(`unexpected Linux-only asset: ${name}`)
    validateLinuxPackages(version, requireCurrentAsset, linuxArchitectures)
    return { version }
  }
  const companion = approvedUploadedCompanion(requireCurrentAsset(companionManifest).content, approvedCompanion)
  const companionPackage = requireCurrentAsset(companion.filename)
  if (companionPackage.sha256 !== companion.sha256 || companionPackage.bytes !== companion.bytes) fail('Fcitx5 companion package hash/size mismatch')
  for (const name of byName.keys()) if (name.endsWith('.pkg') && name !== companion.filename) fail(`unexpected companion package: ${name}`)
  const macArchitectures = macArm64Only ? ['aarch64'] : ['aarch64', 'x86_64']
  for (const arch of macArchitectures) requireCurrentAsset(`note.md-${version}-${arch}.dmg`)
  if (!latest || latest.version !== version || !latest.platforms || Array.isArray(latest.platforms) || typeof latest.platforms !== 'object') fail('manifest version/platforms mismatch')
  const expected = {
    'darwin-aarch64': 'note.md-aarch64.app.tar.gz',
  }
  if (!macArm64Only) expected['darwin-x86_64'] = 'note.md-x86_64.app.tar.gz'
  if (!macOnlyRelease && without !== 'windows') expected['windows-x86_64'] = `note.md_${version}_x64-setup.exe`
  if (macOnlyRelease) {
    const allowed = new Set([
      'latest.json',
      ...macArchitectures.flatMap(arch => [`note.md-${version}-${arch}.dmg`, `note.md-${arch}.app.tar.gz`, `note.md-${arch}.app.tar.gz.sig`]),
      companionManifest,
      companion.filename,
    ])
    const label = macArm64Only ? 'Apple Silicon-only' : 'macOS-only'
    for (const name of byName.keys()) if (!allowed.has(name)) fail(`unexpected ${label} asset: ${name}`)
  }
  for (const key of Object.keys(latest.platforms)) {
    if (key.startsWith('linux-')) fail('Linux package-manager builds must never appear in latest.json')
    if (key.startsWith('windows-') && without === 'windows') fail('stale updater reference to omitted Windows assets')
    if (!macOnlyRelease && key === 'windows-aarch64') expected[key] = `note.md_${version}_arm64-setup.exe`
    if (!macOnlyRelease && key === 'windows-i686') expected[key] = `note.md_${version}_x86-setup.exe`
    if (!Object.hasOwn(expected, key)) fail(`unsupported updater platform: ${key}`)
  }
  for (const [platform, name] of Object.entries(expected)) {
    const payload = requireCurrentAsset(name), signature = requireCurrentAsset(name + '.sig')
    const entry = latest.platforms[platform]
    if (!entry || entry.url !== payload.url) fail(`missing/mismatched updater URL: ${platform}`)
    if (typeof entry.signature !== 'string' || !entry.signature.trim() ||
        typeof signature.content !== 'string' || entry.signature.trim() !== signature.content.trim()) fail(`updater signature mismatch: ${platform}`)
  }
  if (!macOnlyRelease && without !== 'linux') {
    validateLinuxPackages(version, requireCurrentAsset)
  }
  return { version }
}

async function main(args) {
  const tag = args.shift()
  versionOf(tag)
  let without, macOnly = false, macArm64Only = false, linuxOnly = false, linuxAmd64Only = false, confirm
  const rest = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--confirm') {
      if (confirm !== undefined || i + 1 >= args.length) fail('usage: release-publish.sh <tag> [--without windows|linux | --mac-only | --mac-arm64-only | --linux-only | --linux-amd64-only] [--confirm "<tag> <mode>"]')
      confirm = args[++i]
    } else {
      rest.push(args[i])
    }
  }
  if (rest.length) {
    if (rest.length === 1 && rest[0] === '--linux-amd64-only') linuxAmd64Only = true
    else if (rest.length === 1 && rest[0] === '--linux-only') linuxOnly = true
    else if (rest.length === 1 && rest[0] === '--mac-only') macOnly = true
    else if (rest.length === 1 && rest[0] === '--mac-arm64-only') macArm64Only = true
    else if (rest.length === 2 && rest[0] === '--without' && ['windows', 'linux'].includes(rest[1])) without = rest[1]
    else fail('usage: release-publish.sh <tag> [--without windows|linux | --mac-only | --mac-arm64-only | --linux-only | --linux-amd64-only] [--confirm "<tag> <mode>"]')
    const expectedConfirm = linuxAmd64Only ? `${tag} linux-amd64-only` : linuxOnly ? `${tag} linux-only` : macArm64Only ? `${tag} mac-arm64-only` : macOnly ? `${tag} mac-only` : `${tag} without ${without}`
    if (confirm !== undefined) {
      if (confirm !== expectedConfirm) fail('omission confirmation did not match the exact tag/platform')
    } else if (!process.stdin.isTTY || !process.stdout.isTTY) {
      fail('platform omission requires an interactive terminal or exact --confirm "<tag> <mode>"')
    }
  } else if (confirm !== undefined) {
    fail('--confirm is only valid with a platform omission flag')
  }
  const macOnlyRelease = macOnly || macArm64Only
  const linuxRelease = linuxOnly || linuxAmd64Only
  const linuxArchitectures = linuxAmd64Only ? ['amd64'] : ['amd64', 'arm64']
  const repo = process.env.GH_REPO || 'wizlijun/note.md'
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) fail('invalid GH_REPO')
  const gh = argv => {
    const result = spawnSync('gh', ['-R', repo, ...argv], { encoding: 'utf8' })
    if (result.error || result.status !== 0) fail(`gh ${argv[1]} failed: ${result.error?.message || result.stderr}`)
    return result.stdout
  }
  const release = JSON.parse(gh(['release', 'view', tag, '--json', 'tagName,isDraft,isPrerelease,url,assets']))
  if (release.tagName !== tag || release.isDraft !== true || typeof release.isPrerelease !== 'boolean') fail('expected the exact existing draft tag and prerelease status')
  // GitHub serves unpublished drafts under their own untagged-* slug even
  // when tagName is already the final tag. Trust only this exact draft page.
  const pageBase = `https://github.com/${repo}/releases/tag/`
  if (typeof release.url !== 'string' || !release.url.startsWith(pageBase)) fail('invalid exact draft release URL')
  const slug = release.url.slice(pageBase.length)
  if (slug !== tag && !/^untagged-[a-f0-9]+$/.test(slug)) fail('invalid exact draft release URL')
  const finalBase = `https://github.com/${repo}/releases/download/${tag}/`
  const draftBase = `https://github.com/${repo}/releases/download/${slug}/`
  const currentAsset = asset => {
    if (!asset || typeof asset.name !== 'string' || !/^[\w.-]+$/.test(asset.name) ||
        ![finalBase + asset.name, draftBase + asset.name].includes(asset.url)) fail(`missing/current-tag or same-draft asset: ${asset?.name}`)
    return { ...asset, url: finalBase + asset.name }
  }
  const root = mkdtempSync(join(tmpdir(), 'notemd-release-publish-'))
  try {
    // Normalize only validated asset metadata. The updater manifest must still
    // reference the final tag, and the raw release remains intact for recheck.
    const assets = release.assets.map(currentAsset)
    const download = name => {
      currentAsset(release.assets.find(a => a.name === name))
      gh(['release', 'download', tag, '--pattern', name, '--dir', root])
      return readFileSync(join(root, name))
    }
    const latest = linuxRelease ? undefined : JSON.parse(download('latest.json').toString('utf8'))
    for (const asset of assets) {
      if (!linuxRelease && asset.name.endsWith('.sig')) asset.content = download(asset.name).toString('utf8')
    }
    if (!macOnlyRelease && without !== 'linux') {
      const checksums = download('SHA256SUMS-linux.txt')
      assets.find(a => a.name === 'SHA256SUMS-linux.txt').content = checksums.toString('utf8')
      for (const arch of linuxArchitectures) {
        const name = `note.md_${tag.slice(1)}_${arch}.deb`, bytes = download(name)
        assets.find(a => a.name === name).sha256 = createHash('sha256').update(bytes).digest('hex')
      }
    }
    let approvedCompanion
    if (!linuxRelease) {
      approvedCompanion = validateCompanionMetadata(JSON.parse(readFileSync(new URL('./release-companions/fcitx5.json', import.meta.url), 'utf8')))
      const content = download(companionManifest).toString('utf8')
      const companion = approvedUploadedCompanion(content, approvedCompanion)
      assets.find(a => a.name === companionManifest).content = content
      const bytes = download(companion.filename), asset = assets.find(a => a.name === companion.filename)
      asset.sha256 = createHash('sha256').update(bytes).digest('hex')
      asset.bytes = bytes.length
    }
    validateRelease({ tag, draft: release.isDraft, assets, latest, without, macOnly, macArm64Only, linuxOnly, linuxAmd64Only, approvedCompanion })
    if ((without || macOnlyRelease || linuxRelease) && confirm === undefined) {
      const exact = linuxAmd64Only ? `${tag} linux-amd64-only` : linuxOnly ? `${tag} linux-only` : macArm64Only ? `${tag} mac-arm64-only` : macOnly ? `${tag} mac-only` : `${tag} without ${without}`
      const terminal = createInterface({ input: process.stdin, output: process.stdout })
      try {
        const answer = await terminal.question(`Type exactly "${exact}" to publish with this omission: `)
        if (answer !== exact) fail('omission confirmation did not match the exact tag/platform')
      } finally { terminal.close() }
    }
    // Re-read immediately before mutation so another operator cannot publish the
    // draft while this process was downloading assets or waiting for confirmation.
    const current = JSON.parse(gh(['release', 'view', tag, '--json', 'tagName,isDraft,isPrerelease,url,assets']))
    const identity = value => JSON.stringify({
      tag: value.tagName, draft: value.isDraft, prerelease: value.isPrerelease, url: value.url,
      assets: value.assets.map(({ id, name, url, size, updatedAt, state }) =>
        ({ id, name, url, size, updatedAt, state })).sort((a, b) => a.name.localeCompare(b.name)),
    })
    // Download counts legitimately increase as this verifier fetches evidence.
    if (identity(current) !== identity(release)) fail('release changed during validation; retry from fresh assets')
    gh(['release', 'edit', tag, '--draft=false', release.isPrerelease || linuxRelease ? '--latest=false' : '--latest'])
    console.log(`Published ${tag}${linuxAmd64Only ? ' (Linux amd64-only; not latest)' : linuxOnly ? ' (Linux-only; not latest)' : release.isPrerelease ? ' (prerelease; not latest)' : ''}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
}
