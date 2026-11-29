import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(__dirname, '..')

function readPngHeader(filePath: string) {
  const buf = readFileSync(filePath)
  expect(buf.subarray(0, 8).toString('hex'), filePath).toBe('89504e470d0a1a0a')
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const bitDepth = buf.readUInt8(24)
  const colorType = buf.readUInt8(25)
  return { width, height, bitDepth, colorType }
}

function readIcoSizes(filePath: string) {
  const buf = readFileSync(filePath)
  expect(buf.readUInt16LE(0)).toBe(0)
  expect(buf.readUInt16LE(2)).toBe(1)
  const count = buf.readUInt16LE(4)
  const sizes: Array<[number, number, number]> = []
  for (let i = 0; i < count; i++) {
    const off = 6 + i * 16
    const w = buf.readUInt8(off) || 256
    const h = buf.readUInt8(off + 1) || 256
    const bpp = buf.readUInt16LE(off + 6)
    sizes.push([w, h, bpp])
  }
  return sizes
}

describe('Multi-platform Vault icon & tray integration', () => {
  it('wires macOS Vault.icns and Xcode 26+ Assets.car into Tauri and Info.plist', () => {
    const icns = readFileSync(join(root, 'src-tauri/icons/icon.icns'))
    expect(icns.subarray(0, 4).toString('ascii')).toBe('icns')
    expect(icns.length).toBeGreaterThan(100_000)

    const baseConf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
    expect(baseConf.bundle.icon[0]).toBe('icons/icon.icns')
    expect(baseConf.bundle.macOS.files['Resources/Assets.car']).toBe('icons/macos/Assets.car')
    expect(existsSync(join(root, 'src-tauri/icons/macos/Assets.car'))).toBe(true)

    const plist = readFileSync(join(root, 'src-tauri/Info.plist'), 'utf8')
    expect(plist).toContain('<key>CFBundleIconName</key>')
    expect(plist).toContain('<string>Vault</string>')
  })

  it('ships an 8-layer Windows icon.ico with 32x32 first and valid Store PNGs', () => {
    const sizes = readIcoSizes(join(root, 'src-tauri/icons/icon.ico'))
    expect(sizes).toEqual([
      [32, 32, 32],
      [16, 16, 32],
      [20, 20, 32],
      [24, 24, 32],
      [48, 48, 32],
      [64, 64, 32],
      [128, 128, 32],
      [256, 256, 32],
    ])
    const winConf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.windows.conf.json'), 'utf8'))
    expect(winConf.bundle.icon).toEqual(['icons/icon.ico', 'icons/windows/Vault-512.png'])
    expect(readPngHeader(join(root, 'src-tauri/icons/windows/Vault-512.png'))).toMatchObject({ width: 512, height: 512 })
    expect(readPngHeader(join(root, 'src-tauri/icons/Square44x44Logo.png'))).toMatchObject({ width: 44, height: 44 })
    expect(readPngHeader(join(root, 'src-tauri/icons/Square150x150Logo.png'))).toMatchObject({ width: 150, height: 150 })
    expect(readPngHeader(join(root, 'src-tauri/icons/StoreLogo.png'))).toMatchObject({ width: 50, height: 50 })
  })

  it('maps full FreeDesktop hicolor sizes and symbolic SVG in Linux deb config', () => {
    const linuxConf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.linux.conf.json'), 'utf8'))
    const files: Record<string, string> = linuxConf.bundle.linux.deb.files
    for (const px of [16, 24, 48, 64, 256, 1024]) {
      const rel = files[`/usr/share/icons/hicolor/${px}x${px}/apps/notemd.png`]
      expect(rel).toBeTruthy()
      expect(readPngHeader(join(root, 'src-tauri', rel))).toMatchObject({ width: px, height: px })
    }
    const scalable = readFileSync(join(root, 'src-tauri', files['/usr/share/icons/hicolor/scalable/apps/notemd.svg']), 'utf8')
    const symbolic = readFileSync(join(root, 'src-tauri', files['/usr/share/icons/hicolor/symbolic/apps/notemd-symbolic.svg']), 'utf8')
    expect(scalable).toContain('<svg')
    expect(symbolic).toContain('<svg')
  })

  it('provides alpha-free 24-bit RGB iOS AppIcon variants (Default / Dark / Tinted) and Android adaptive icons', () => {
    const contents = JSON.parse(
      readFileSync(join(root, 'src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset/Contents.json'), 'utf8'),
    )
    expect(contents.images).toHaveLength(3)
    for (const entry of contents.images) {
      const hdr = readPngHeader(join(root, 'src-tauri/gen/apple/Assets.xcassets/AppIcon.appiconset', entry.filename))
      expect(hdr).toEqual({ width: 1024, height: 1024, bitDepth: 8, colorType: 2 })
    }
    expect(readPngHeader(join(root, 'src-tauri/icons/ios/AppIcon-512@2x.png')).colorType).toBe(2)

    expect(readPngHeader(join(root, 'src-tauri/icons/android/playstore-icon-512.png'))).toEqual({
      width: 512,
      height: 512,
      bitDepth: 8,
      colorType: 2,
    })
    expect(existsSync(join(root, 'src-tauri/icons/android/values/ic_launcher_background.xml'))).toBe(false)
    expect(existsSync(join(root, 'src-tauri/icons/android/drawable/ic_launcher_background.xml'))).toBe(true)
    expect(existsSync(join(root, 'src-tauri/icons/android/mipmap-anydpi-v26/ic_launcher_round.xml'))).toBe(true)
    expect(readPngHeader(join(root, 'src-tauri/icons/android/drawable-xxxhdpi/ic_stat_vault.png'))).toMatchObject({
      width: 96,
      height: 96,
    })
  })

  it('removes dead legacy tray files and syncs website favicons and localized navbars', () => {
    expect(existsSync(join(root, 'src-tauri/icons/tray-icon-22.png'))).toBe(false)
    expect(existsSync(join(root, 'src-tauri/icons/tray-icon-44.png'))).toBe(false)

    expect(readIcoSizes(join(root, 'website/public/favicon.ico'))).toEqual([
      [32, 32, 32],
      [16, 16, 32],
      [48, 48, 32],
    ])
    expect(readPngHeader(join(root, 'website/public/apple-touch-icon.png'))).toEqual({
      width: 180,
      height: 180,
      bitDepth: 8,
      colorType: 2,
    })
    const favSvg = readFileSync(join(root, 'website/public/favicon.svg'), 'utf8')
    expect(favSvg).toContain('#DFE7E2')
    expect(favSvg).not.toContain('76.468676')

    for (const rel of ['index.html', 'de/index.html', 'ja/index.html', 'zh/index.html', 'compare/obsidian/index.html']) {
      const html = readFileSync(join(root, 'website/public', rel), 'utf8')
      expect(html, rel).toContain('id="notemd-bg"')
      expect(html, rel).not.toContain('76.468676')
    }

    expect(readFileSync(join(root, 'tauri-plugin-native-editor/examples/probe/icons/icon.png'))).toEqual(
      readFileSync(join(root, 'src-tauri/icons/32x32.png')),
    )
    const registryPage = readFileSync(join(root, 'plugins-registry/src/page.ts'), 'utf8')
    expect(registryPage).toContain('#DFE7E2')
    expect(registryPage).toContain('FAVICON_DATA_URI')
  })
})
