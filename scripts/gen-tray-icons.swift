#!/usr/bin/env swift
//
// Deterministically generate status-badged tray PNGs (active / warning / error)
// from the integer-pixel base tray PNGs under src-tauri/icons/tray/.
//
// Usage:
//   xcrun swift -module-cache-path /tmp/notemd-swift-cache scripts/gen-tray-icons.swift
//

import AppKit
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct BadgeSpec {
    let name: String
    let r: CGFloat
    let g: CGFloat
    let b: CGFloat
}

let badges: [BadgeSpec] = [
    BadgeSpec(name: "active",  r: 0x2E / 255.0, g: 0xCC / 255.0, b: 0x5E / 255.0), // #2ECC5E
    BadgeSpec(name: "warning", r: 0xE6 / 255.0, g: 0xAD / 255.0, b: 0x2D / 255.0), // #E6AD2D
    BadgeSpec(name: "error",   r: 0xDE / 255.0, g: 0x35 / 255.0, b: 0x35 / 255.0), // #DE3535
]

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let trayRoot = root.appendingPathComponent("src-tauri/icons/tray")

func loadCGImage(_ url: URL) throws -> CGImage {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil),
          let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        throw NSError(domain: "gen-tray", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to load \(url.path)"])
    }
    return img
}

func savePNG(_ img: CGImage, to url: URL) throws {
    guard let dst = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        throw NSError(domain: "gen-tray", code: 2, userInfo: [NSLocalizedDescriptionKey: "Failed to create destination \(url.path)"])
    }
    CGImageDestinationAddImage(dst, img, nil)
    guard CGImageDestinationFinalize(dst) else {
        throw NSError(domain: "gen-tray", code: 3, userInfo: [NSLocalizedDescriptionKey: "Failed to write \(url.path)"])
    }
}

func makeContext(width: Int, height: Int) -> CGContext {
    let cs = CGColorSpace(name: CGColorSpace.sRGB)!
    return CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: width * 4,
        space: cs,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    )!
}

/// Recolor a monochrome alpha mask CGImage to pure white or pure black, preserving exact alpha.
func recolorMask(_ src: CGImage, white: Bool) -> CGImage {
    let w = src.width
    let h = src.height
    let ctx = makeContext(width: w, height: h)
    let rect = CGRect(x: 0, y: 0, width: w, height: h)
    ctx.clip(to: rect, mask: src)
    let v: CGFloat = white ? 1.0 : 0.0
    ctx.setFillColor(red: v, green: v, blue: v, alpha: 1.0)
    ctx.fill(rect)
    return ctx.makeImage()!
}

/// Overlay a bottom-right status dot with a transparent cutout ring so the dot never sticks to the stroke.
/// CoreGraphics has origin at bottom-left, so bottom-right in image space is (x near width, y near 0).
func addStatusDot(base: CGImage, badge: BadgeSpec) -> CGImage {
    let w = base.width
    let h = base.height
    let n = CGFloat(w)
    let ctx = makeContext(width: w, height: h)
    ctx.setShouldAntialias(true)
    ctx.setAllowsAntialiasing(true)

    let rect = CGRect(x: 0, y: 0, width: w, height: h)
    ctx.draw(base, in: rect)

    let cx = round(0.79 * n * 2.0) / 2.0
    let cy = round(0.21 * n * 2.0) / 2.0
    let rDot = max(2.2, round(0.125 * n * 2.0) / 2.0)
    let gap = max(1.2, round(0.056 * n * 2.0) / 2.0)
    let rCut = rDot + gap

    ctx.saveGState()
    ctx.setBlendMode(.clear)
    ctx.fillEllipse(in: CGRect(x: cx - rCut, y: cy - rCut, width: rCut * 2, height: rCut * 2))
    ctx.restoreGState()

    ctx.setFillColor(CGColor(srgbRed: badge.r, green: badge.g, blue: badge.b, alpha: 1.0))
    ctx.fillEllipse(in: CGRect(x: cx - rDot, y: cy - rDot, width: rDot * 2, height: rDot * 2))

    return ctx.makeImage()!
}

/// Render 512x512 white base icon from Source/Tray-SVG/Vault-tray-1024.svg for legacy tray-icon*.png paths.
func render512WhiteFromSVG(_ svgURL: URL) throws -> CGImage {
    guard let nsImg = NSImage(contentsOf: svgURL) else {
        throw NSError(domain: "gen-tray", code: 4, userInfo: [NSLocalizedDescriptionKey: "Failed to load SVG \(svgURL.path)"])
    }
    let size = 512
    let ctx = makeContext(width: size, height: size)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: false)
    nsImg.draw(in: NSRect(x: 0, y: 0, width: size, height: size))
    NSGraphicsContext.restoreGraphicsState()
    return recolorMask(ctx.makeImage()!, white: true)
}

// 1. macOS (36x36 = 18pt @2x)
let macDir = trayRoot.appendingPathComponent("macos")
let macTemplate = try loadCGImage(macDir.appendingPathComponent("VaultTray-18@2x.png"))
let macWhite = recolorMask(macTemplate, white: true)
let macBlack = recolorMask(macTemplate, white: false)
for b in badges {
    try savePNG(addStatusDot(base: macWhite, badge: b), to: macDir.appendingPathComponent("macos-dark-\(b.name).png"))
    try savePNG(addStatusDot(base: macBlack, badge: b), to: macDir.appendingPathComponent("macos-light-\(b.name).png"))
}

// 2. Windows (16, 20, 24, 32 px for dark taskbar [white stroke] & light taskbar [black stroke])
let winDir = trayRoot.appendingPathComponent("windows")
for px in [16, 20, 24, 32] {
    let darkBase = try loadCGImage(winDir.appendingPathComponent("dark-\(px).png"))
    let lightBase = try loadCGImage(winDir.appendingPathComponent("light-\(px).png"))
    for b in badges {
        try savePNG(addStatusDot(base: darkBase, badge: b), to: winDir.appendingPathComponent("dark-\(px)-\(b.name).png"))
        try savePNG(addStatusDot(base: lightBase, badge: b), to: winDir.appendingPathComponent("light-\(px)-\(b.name).png"))
    }
}

// 3. Linux (44x44 = 22pt @2x)
let linuxDir = trayRoot.appendingPathComponent("linux")
let linuxBase = try loadCGImage(linuxDir.appendingPathComponent("linux-idle.png"))
for b in badges {
    try savePNG(addStatusDot(base: linuxBase, badge: b), to: linuxDir.appendingPathComponent("linux-\(b.name).png"))
}

// 4. Update top-level tray-icon*.png (512x512 white stroke + badges) so no legacy sparkle glyph remains
let svg1024 = root.appendingPathComponent("src-tauri/icons/source/Tray-SVG/Vault-tray-1024.svg")
let base512 = try render512WhiteFromSVG(svg1024)
let iconsRoot = root.appendingPathComponent("src-tauri/icons")
try savePNG(base512, to: iconsRoot.appendingPathComponent("tray-icon.png"))
for b in badges {
    try savePNG(addStatusDot(base: base512, badge: b), to: iconsRoot.appendingPathComponent("tray-icon-\(b.name).png"))
}

print("Generated all macOS, Windows, Linux, and 512px tray icon variants.")
