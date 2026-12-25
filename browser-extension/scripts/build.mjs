#!/usr/bin/env node
/**
 * Build script for the note.md Chromium MV3 browser extension.
 *
 * Uses root Vite (Rollup + esbuild) to produce self-contained IIFE scripts for
 * each MV3 entrypoint — zero external runtime dependencies, no CDN fetches,
 * resilient under strict host CSP (e.g. raw.githubusercontent.com).
 *
 * Outputs:
 *   browser-extension/dist/                  (unpacked extension for Chrome/Edge/Arc/Brave)
 *   browser-extension/notemd-chrome-extension.zip  (distributable archive)
 */

import { build } from 'vite'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const extRoot = resolve(__dirname, '..')
const repoRoot = resolve(extRoot, '..')
const distDir = join(extRoot, 'dist')
const zipPath = join(extRoot, 'notemd-chrome-extension.zip')

const ENTRYPOINTS = [
  { input: 'src/background/service-worker.ts', outDir: 'background', fileName: 'service-worker.js', name: 'NotemdServiceWorker' },
  { input: 'src/content/detector.ts', outDir: 'content', fileName: 'detector.js', name: 'NotemdDetector' },
  { input: 'src/content/renderer.ts', outDir: 'content', fileName: 'renderer.js', name: 'NotemdRenderer' },
  { input: 'src/content/selection-preview.ts', outDir: 'content', fileName: 'selection-preview.js', name: 'NotemdSelectionPreview' },
  { input: 'src/ui/popup.ts', outDir: 'ui', fileName: 'popup.js', name: 'NotemdPopup' },
  { input: 'src/ui/options.ts', outDir: 'ui', fileName: 'options.js', name: 'NotemdOptions' },
]

function buildIcons(iconsOutDir) {
  mkdirSync(iconsOutDir, { recursive: true })
  const src128 = join(repoRoot, 'src-tauri/icons/128x128.png')
  const src32 = join(repoRoot, 'src-tauri/icons/32x32.png')
  copyFileSync(src128, join(iconsOutDir, 'icon128.png'))
  copyFileSync(src32, join(iconsOutDir, 'icon32.png'))

  // Generate crisp 16x16 and 48x48 icons from the 128x128 master icon (macOS sips with fallback copy).
  for (const size of [16, 48]) {
    const out = join(iconsOutDir, `icon${size}.png`)
    try {
      execFileSync('sips', ['-z', String(size), String(size), src128, '--out', out], { stdio: 'ignore' })
    } catch {
      copyFileSync(size <= 32 ? src32 : src128, out)
    }
  }
}

function copyKatexFonts(fontsOutDir) {
  const srcFontsDir = join(repoRoot, 'node_modules/katex/dist/fonts')
  mkdirSync(fontsOutDir, { recursive: true })
  for (const name of readdirSync(srcFontsDir)) {
    if (name.endsWith('.woff2')) {
      copyFileSync(join(srcFontsDir, name), join(fontsOutDir, name))
    }
  }
}

async function main() {
  rmSync(distDir, { recursive: true, force: true })
  mkdirSync(distDir, { recursive: true })

  for (const entry of ENTRYPOINTS) {
    const outDir = join(distDir, entry.outDir)
    mkdirSync(outDir, { recursive: true })
    await build({
      root: extRoot,
      configFile: false,
      logLevel: 'warn',
      define: {
        'process.env.NODE_ENV': '"production"',
      },
      esbuild: {
        // Chrome's scripting.executeScript rejects lone surrogates emitted by
        // highlight.js/katex regexes under raw UTF-8; ASCII escapes stay 100% valid UTF-8.
        charset: 'ascii',
      },
      build: {
        outDir,
        emptyOutDir: false,
        sourcemap: false,
        minify: 'esbuild',
        cssCodeSplit: false,
        lib: {
          entry: join(extRoot, entry.input),
          name: entry.name,
          formats: ['iife'],
          fileName: () => entry.fileName,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    })
  }

  // Copy static manifest & HTML pages
  copyFileSync(join(extRoot, 'manifest.json'), join(distDir, 'manifest.json'))
  copyFileSync(join(extRoot, 'src/ui/popup.html'), join(distDir, 'ui/popup.html'))
  copyFileSync(join(extRoot, 'src/ui/options.html'), join(distDir, 'ui/options.html'))

  // Copy icons & KaTeX woff2 fonts
  buildIcons(join(distDir, 'icons'))
  copyKatexFonts(join(distDir, 'assets/fonts'))

  // Package ZIP archive for distribution / Chrome Web Store upload
  if (existsSync(zipPath)) rmSync(zipPath, { force: true })
  try {
    execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: distDir })
  } catch (err) {
    console.warn('[build] zip command unavailable, skipped zip archive:', err.message)
  }

  const detectorBytes = statSync(join(distDir, 'content/detector.js')).size
  const rendererBytes = statSync(join(distDir, 'content/renderer.js')).size
  console.log(`✓ Built note.md Chrome extension → ${distDir}`)
  console.log(`  detector.js: ${(detectorBytes / 1024).toFixed(1)} KB | renderer.js: ${(rendererBytes / 1024).toFixed(1)} KB`)
  if (existsSync(zipPath)) {
    console.log(`✓ Packaged archive → ${zipPath} (${(statSync(zipPath).size / 1024).toFixed(1)} KB)`)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
