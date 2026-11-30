//! Platform-adaptive system tray / menu bar icons for Vault / note.md.
//!
//! - **macOS**: Idle uses the 18pt `@2x` (`36×36`) integer-pixel template icon with
//!   `is_template = true` so AppKit automatically tints and inverts for light/dark
//!   menu bars. Badged states (`active` / `warning` / `error`) attach a dynamic
//!   `[NSImage imageWithSize:flipped:drawingHandler:]` (`isTemplate = false`) that
//!   inspects `[NSAppearance currentDrawingAppearance]` at draw time — rendering
//!   white strokes on `NSAppearanceNameVibrantDark` (even when macOS itself is in
//!   Light Mode over a dark wallpaper) and black strokes on `VibrantLight`, while
//!   preserving the colored status dot (`#2ECC5E` / `#E6AD2D` / `#DE3535`).
//! - **Windows**: Selects between dark-taskbar (white stroke) and light-taskbar
//!   (black stroke) integer-pixel layers (`16 / 20 / 24 / 32 px` matching
//!   100% / 125% / 150% / 200% DPI via `SM_CXSMICON` and `SystemUsesLightTheme`).
//! - **Linux**: Uses the `44×44` (`22pt @2x`) crisp white-stroke icon and badged
//!   variants for AppIndicator panels.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayVisualState {
    Idle,
    Active,
    Warning,
    Error,
}

impl TrayVisualState {
    pub const fn from_flags(problem: bool, has_large: bool, active: bool) -> Self {
        if problem {
            Self::Error
        } else if has_large {
            Self::Warning
        } else if active {
            Self::Active
        } else {
            Self::Idle
        }
    }
}

/// Background theme of the OS menu bar / taskbar.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayBarTheme {
    /// Dark bar background → light/white icon strokes.
    Dark,
    /// Light bar background → dark/black icon strokes.
    Light,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrayPlatform {
    MacOs,
    Windows { px: u32 },
    Linux,
}

/// Snap an arbitrary Win32 `SM_CXSMICON` pixel size to the nearest integer-pixel tray frame.
pub const fn snap_windows_tray_px(raw_px: u32) -> u32 {
    if raw_px <= 18 {
        16
    } else if raw_px <= 22 {
        20
    } else if raw_px <= 28 {
        24
    } else {
        32
    }
}

/// Pure icon selector returning `(png_bytes, is_macos_template)`.
pub fn select_tray_icon(
    platform: TrayPlatform,
    theme: TrayBarTheme,
    state: TrayVisualState,
) -> (&'static [u8], bool) {
    match platform {
        TrayPlatform::MacOs => match state {
            TrayVisualState::Idle => (
                include_bytes!("../icons/tray/macos/VaultTray-18@2x.png"),
                true,
            ),
            TrayVisualState::Active => match theme {
                TrayBarTheme::Dark => (
                    include_bytes!("../icons/tray/macos/macos-dark-active.png"),
                    false,
                ),
                TrayBarTheme::Light => (
                    include_bytes!("../icons/tray/macos/macos-light-active.png"),
                    false,
                ),
            },
            TrayVisualState::Warning => match theme {
                TrayBarTheme::Dark => (
                    include_bytes!("../icons/tray/macos/macos-dark-warning.png"),
                    false,
                ),
                TrayBarTheme::Light => (
                    include_bytes!("../icons/tray/macos/macos-light-warning.png"),
                    false,
                ),
            },
            TrayVisualState::Error => match theme {
                TrayBarTheme::Dark => (
                    include_bytes!("../icons/tray/macos/macos-dark-error.png"),
                    false,
                ),
                TrayBarTheme::Light => (
                    include_bytes!("../icons/tray/macos/macos-light-error.png"),
                    false,
                ),
            },
        },
        TrayPlatform::Windows { px } => {
            let snapped = snap_windows_tray_px(px);
            let bytes: &'static [u8] = match (theme, snapped, state) {
                (TrayBarTheme::Dark, 16, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/dark-16.png")
                }
                (TrayBarTheme::Dark, 16, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/dark-16-active.png")
                }
                (TrayBarTheme::Dark, 16, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/dark-16-warning.png")
                }
                (TrayBarTheme::Dark, 16, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/dark-16-error.png")
                }
                (TrayBarTheme::Dark, 20, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/dark-20.png")
                }
                (TrayBarTheme::Dark, 20, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/dark-20-active.png")
                }
                (TrayBarTheme::Dark, 20, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/dark-20-warning.png")
                }
                (TrayBarTheme::Dark, 20, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/dark-20-error.png")
                }
                (TrayBarTheme::Dark, 24, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/dark-24.png")
                }
                (TrayBarTheme::Dark, 24, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/dark-24-active.png")
                }
                (TrayBarTheme::Dark, 24, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/dark-24-warning.png")
                }
                (TrayBarTheme::Dark, 24, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/dark-24-error.png")
                }
                (TrayBarTheme::Dark, _, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/dark-32.png")
                }
                (TrayBarTheme::Dark, _, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/dark-32-active.png")
                }
                (TrayBarTheme::Dark, _, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/dark-32-warning.png")
                }
                (TrayBarTheme::Dark, _, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/dark-32-error.png")
                }
                (TrayBarTheme::Light, 16, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/light-16.png")
                }
                (TrayBarTheme::Light, 16, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/light-16-active.png")
                }
                (TrayBarTheme::Light, 16, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/light-16-warning.png")
                }
                (TrayBarTheme::Light, 16, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/light-16-error.png")
                }
                (TrayBarTheme::Light, 20, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/light-20.png")
                }
                (TrayBarTheme::Light, 20, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/light-20-active.png")
                }
                (TrayBarTheme::Light, 20, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/light-20-warning.png")
                }
                (TrayBarTheme::Light, 20, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/light-20-error.png")
                }
                (TrayBarTheme::Light, 24, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/light-24.png")
                }
                (TrayBarTheme::Light, 24, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/light-24-active.png")
                }
                (TrayBarTheme::Light, 24, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/light-24-warning.png")
                }
                (TrayBarTheme::Light, 24, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/light-24-error.png")
                }
                (TrayBarTheme::Light, _, TrayVisualState::Idle) => {
                    include_bytes!("../icons/tray/windows/light-32.png")
                }
                (TrayBarTheme::Light, _, TrayVisualState::Active) => {
                    include_bytes!("../icons/tray/windows/light-32-active.png")
                }
                (TrayBarTheme::Light, _, TrayVisualState::Warning) => {
                    include_bytes!("../icons/tray/windows/light-32-warning.png")
                }
                (TrayBarTheme::Light, _, TrayVisualState::Error) => {
                    include_bytes!("../icons/tray/windows/light-32-error.png")
                }
            };
            (bytes, false)
        }
        TrayPlatform::Linux => {
            let bytes: &'static [u8] = match state {
                TrayVisualState::Idle => include_bytes!("../icons/tray/linux/linux-idle.png"),
                TrayVisualState::Active => include_bytes!("../icons/tray/linux/linux-active.png"),
                TrayVisualState::Warning => include_bytes!("../icons/tray/linux/linux-warning.png"),
                TrayVisualState::Error => include_bytes!("../icons/tray/linux/linux-error.png"),
            };
            (bytes, false)
        }
    }
}

/// Whether a macOS `NSAppearance` name requires white strokes on the menu bar.
///
/// In macOS Light Mode (`NSAppearanceNameAqua`), the menu bar over a dark or vibrant
/// desktop wallpaper uses `NSAppearanceNameVibrantDark` (white system status icons),
/// so global `AppleInterfaceStyle` cannot be used to choose stroke color.
/// Defaults to `true` (white strokes) when the appearance name is absent.
pub fn macos_appearance_uses_white_strokes(appearance_name: Option<&str>) -> bool {
    match appearance_name {
        Some(name) if !name.is_empty() => name.to_ascii_lowercase().contains("dark"),
        _ => true,
    }
}

/// Resolve the current host platform's static tray icon `(png_bytes, is_template)`.
/// Safe to invoke from any thread (used at startup for initial `Idle` setup and on
/// Windows / Linux). For runtime updates on macOS, prefer [`apply_tray_visual_state`]
/// so badged states follow the live menu bar `NSAppearance`.
pub fn current_tray_icon(problem: bool, has_large: bool, active: bool) -> (&'static [u8], bool) {
    let state = TrayVisualState::from_flags(problem, has_large, active);
    let (platform, theme) = host_tray_environment();
    select_tray_icon(platform, theme, state)
}

/// Apply the current sync visual state to a live Tauri `TrayIcon`.
///
/// - **macOS `Idle`**: Uses `VaultTray-18@2x.png` with `isTemplate = true`.
/// - **macOS `Active | Warning | Error`**: Installs an AppKit drawing-handler `NSImage`
///   on the underlying `NSStatusBarButton` so strokes adapt dynamically to the live
///   menu bar `NSAppearance` (`VibrantDark` → white, `VibrantLight` → black) while
///   keeping the colored sync dot intact.
/// - **Windows / Linux**: Selects the integer-pixel PNG matching OS taskbar theme & DPI.
#[cfg(not(target_os = "ios"))]
pub fn apply_tray_visual_state<R: tauri::Runtime>(
    tray: &tauri::tray::TrayIcon<R>,
    problem: bool,
    has_large: bool,
    active: bool,
) {
    #[cfg(target_os = "macos")]
    {
        let state = TrayVisualState::from_flags(problem, has_large, active);
        if state == TrayVisualState::Idle {
            let (bytes, is_template) =
                select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Dark, TrayVisualState::Idle);
            if let Ok(img) = tauri::image::Image::from_bytes(bytes) {
                let _ = tray.set_icon_with_as_template(Some(img), is_template);
            }
            return;
        }
        let _ = tray.with_inner_tray_icon(move |inner| {
            if let Some(status_item) = inner.ns_status_item() {
                mac::apply_to_status_item(&*status_item, state);
            }
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let (bytes, is_template) = current_tray_icon(problem, has_large, active);
        if let Ok(img) = tauri::image::Image::from_bytes(bytes) {
            let _ = tray.set_icon_with_as_template(Some(img), is_template);
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{
        macos_appearance_uses_white_strokes, select_tray_icon, TrayBarTheme, TrayPlatform,
        TrayVisualState,
    };
    use block2::RcBlock;
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send, Message};
    use objc2_foundation::{NSData, NSRect, NSSize, NSString};
    use std::cell::RefCell;

    const TRAY_PT_SIZE: f64 = 18.0;

    thread_local! {
        static BADGED_IMAGES: RefCell<[Option<Retained<AnyObject>>; 3]> =
            const { RefCell::new([None, None, None]) };
    }

    fn slot_index(state: TrayVisualState) -> Option<usize> {
        match state {
            TrayVisualState::Idle => None,
            TrayVisualState::Active => Some(0),
            TrayVisualState::Warning => Some(1),
            TrayVisualState::Error => Some(2),
        }
    }

    fn decode_nsimage(png_bytes: &[u8]) -> Option<Retained<AnyObject>> {
        let data = NSData::with_bytes(png_bytes);
        unsafe {
            let alloc: Allocated<AnyObject> = msg_send![class!(NSImage), alloc];
            let img: Option<Retained<AnyObject>> = msg_send![alloc, initWithData: &*data];
            if let Some(ref img) = img {
                let size = NSSize::new(TRAY_PT_SIZE, TRAY_PT_SIZE);
                let (): () = msg_send![&**img, setSize: size];
                let (): () = msg_send![&**img, setTemplate: Bool::NO];
            }
            img
        }
    }

    fn current_drawing_appearance_uses_white_strokes() -> bool {
        unsafe {
            let appearance: Option<Retained<AnyObject>> =
                msg_send![class!(NSAppearance), currentDrawingAppearance];
            let Some(appearance) = appearance else {
                return true;
            };
            let name: Option<Retained<NSString>> = msg_send![&*appearance, name];
            let name_str = name.as_ref().map(|s| s.to_string());
            macos_appearance_uses_white_strokes(name_str.as_deref())
        }
    }

    pub(super) fn build_badged_nsimage(state: TrayVisualState) -> Option<Retained<AnyObject>> {
        let (dark_bytes, _) = select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Dark, state);
        let (light_bytes, _) = select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Light, state);
        let dark_img = decode_nsimage(dark_bytes)?;
        let light_img = decode_nsimage(light_bytes)?;
        let size = NSSize::new(TRAY_PT_SIZE, TRAY_PT_SIZE);

        let handler = RcBlock::new(move |dst_rect: NSRect| -> Bool {
            let src: &AnyObject = if current_drawing_appearance_uses_white_strokes() {
                &dark_img
            } else {
                &light_img
            };
            unsafe {
                let (): () = msg_send![src, drawInRect: dst_rect];
            }
            Bool::YES
        });

        unsafe {
            let dyn_img: Option<Retained<AnyObject>> = msg_send![
                class!(NSImage),
                imageWithSize: size,
                flipped: Bool::NO,
                drawingHandler: &*handler
            ];
            if let Some(ref img) = dyn_img {
                let (): () = msg_send![&**img, setTemplate: Bool::NO];
            }
            dyn_img
        }
    }

    fn cached_badged_nsimage(state: TrayVisualState) -> Option<Retained<AnyObject>> {
        let idx = slot_index(state)?;
        BADGED_IMAGES.with(|cell| {
            let mut cache = cell.borrow_mut();
            if cache[idx].is_none() {
                cache[idx] = build_badged_nsimage(state);
            }
            cache[idx].clone()
        })
    }

    pub(super) fn apply_to_status_item<T: Message>(status_item: &T, state: TrayVisualState) {
        let Some(dyn_img) = cached_badged_nsimage(state) else {
            return;
        };
        unsafe {
            let button: Option<Retained<AnyObject>> = msg_send![status_item, button];
            if let Some(button) = button {
                let current: Option<Retained<AnyObject>> = msg_send![&*button, image];
                let already_set = current
                    .as_deref()
                    .map(|img| core::ptr::eq(img, &*dyn_img))
                    .unwrap_or(false);
                if !already_set {
                    let (): () = msg_send![&*button, setImage: Some(&*dyn_img)];
                }
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn host_tray_environment() -> (TrayPlatform, TrayBarTheme) {
    // Menu bar stroke color on macOS depends on the live NSStatusBarButton's
    // NSAppearance (handled dynamically in `mac::build_badged_nsimage`), never on
    // global `AppleInterfaceStyle`; default static fallback to white strokes (`Dark`).
    (TrayPlatform::MacOs, TrayBarTheme::Dark)
}

#[cfg(target_os = "windows")]
fn host_tray_environment() -> (TrayPlatform, TrayBarTheme) {
    const HKEY_CURRENT_USER: isize = -2147483647i32 as isize; // 0x80000001
    const RRF_RT_REG_DWORD: u32 = 0x0000_0010;
    const SM_CXSMICON: i32 = 49;

    #[link(name = "advapi32")]
    extern "system" {
        fn RegGetValueW(
            hkey: isize,
            lpSubKey: *const u16,
            lpValue: *const u16,
            dwFlags: u32,
            pdwType: *mut u32,
            pvData: *mut core::ffi::c_void,
            pcbData: *mut u32,
        ) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn GetSystemMetrics(nIndex: i32) -> i32;
    }

    let subkey: Vec<u16> = "Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize\0"
        .encode_utf16()
        .collect();
    let val_name: Vec<u16> = "SystemUsesLightTheme\0".encode_utf16().collect();
    let mut data: u32 = 0;
    let mut size = core::mem::size_of::<u32>() as u32;
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            subkey.as_ptr(),
            val_name.as_ptr(),
            RRF_RT_REG_DWORD,
            core::ptr::null_mut(),
            (&mut data as *mut u32).cast(),
            &mut size,
        )
    };
    // Windows 11 defaults to a dark taskbar (`SystemUsesLightTheme == 0`).
    let theme = if status == 0 && data != 0 {
        TrayBarTheme::Light
    } else {
        TrayBarTheme::Dark
    };

    let raw_px = unsafe { GetSystemMetrics(SM_CXSMICON) };
    let px = if raw_px > 0 { raw_px as u32 } else { 16 };
    (TrayPlatform::Windows { px }, theme)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn host_tray_environment() -> (TrayPlatform, TrayBarTheme) {
    (TrayPlatform::Linux, TrayBarTheme::Dark)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::image::Image;

    #[test]
    fn visual_state_priority_matches_sync_contract() {
        assert_eq!(TrayVisualState::from_flags(false, false, false), TrayVisualState::Idle);
        assert_eq!(TrayVisualState::from_flags(false, false, true), TrayVisualState::Active);
        assert_eq!(TrayVisualState::from_flags(false, true, true), TrayVisualState::Warning);
        assert_eq!(TrayVisualState::from_flags(true, true, true), TrayVisualState::Error);
    }

    #[test]
    fn windows_dpi_snaps_to_integer_pixel_layers() {
        assert_eq!(snap_windows_tray_px(16), 16);
        assert_eq!(snap_windows_tray_px(20), 20);
        assert_eq!(snap_windows_tray_px(24), 24);
        assert_eq!(snap_windows_tray_px(32), 32);
        assert_eq!(snap_windows_tray_px(48), 32);
    }

    #[test]
    fn macos_idle_uses_18pt_2x_template_and_badges_disable_template() {
        let (idle, is_tpl) = select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Light, TrayVisualState::Idle);
        assert!(is_tpl);
        let decoded = Image::from_bytes(idle).expect("decode macOS idle tray icon");
        assert_eq!((decoded.width(), decoded.height()), (36, 36));

        for theme in [TrayBarTheme::Dark, TrayBarTheme::Light] {
            for state in [TrayVisualState::Active, TrayVisualState::Warning, TrayVisualState::Error] {
                let (bytes, tpl) = select_tray_icon(TrayPlatform::MacOs, theme, state);
                assert!(!tpl, "badged macOS tray icon must disable template masking");
                let img = Image::from_bytes(bytes).expect("decode macOS badged tray icon");
                assert_eq!((img.width(), img.height()), (36, 36));
            }
        }
        let (dark_active, _) = select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Dark, TrayVisualState::Active);
        let (light_active, _) = select_tray_icon(TrayPlatform::MacOs, TrayBarTheme::Light, TrayVisualState::Active);
        assert_ne!(dark_active, light_active);
    }

    #[test]
    fn all_windows_and_linux_tray_variants_decode_with_exact_dimensions() {
        for px in [16u32, 20, 24, 32] {
            for theme in [TrayBarTheme::Dark, TrayBarTheme::Light] {
                for state in [
                    TrayVisualState::Idle,
                    TrayVisualState::Active,
                    TrayVisualState::Warning,
                    TrayVisualState::Error,
                ] {
                    let (bytes, tpl) = select_tray_icon(TrayPlatform::Windows { px }, theme, state);
                    assert!(!tpl);
                    let img = Image::from_bytes(bytes).expect("decode Windows tray icon");
                    assert_eq!((img.width(), img.height()), (px, px));
                }
            }
        }

        for state in [
            TrayVisualState::Idle,
            TrayVisualState::Active,
            TrayVisualState::Warning,
            TrayVisualState::Error,
        ] {
            let (bytes, tpl) = select_tray_icon(TrayPlatform::Linux, TrayBarTheme::Dark, state);
            assert!(!tpl);
            let img = Image::from_bytes(bytes).expect("decode Linux tray icon");
            assert_eq!((img.width(), img.height()), (44, 44));
        }
    }

    #[test]
    fn macos_appearance_classification_follows_menu_bar_vibrancy() {
        assert!(macos_appearance_uses_white_strokes(Some("NSAppearanceNameVibrantDark")));
        assert!(macos_appearance_uses_white_strokes(Some("NSAppearanceNameDarkAqua")));
        assert!(macos_appearance_uses_white_strokes(Some(
            "NSAppearanceNameAccessibilityHighContrastVibrantDark"
        )));
        assert!(macos_appearance_uses_white_strokes(None));
        assert!(macos_appearance_uses_white_strokes(Some("")));

        assert!(!macos_appearance_uses_white_strokes(Some("NSAppearanceNameVibrantLight")));
        assert!(!macos_appearance_uses_white_strokes(Some("NSAppearanceNameAqua")));
        assert!(!macos_appearance_uses_white_strokes(Some(
            "NSAppearanceNameAccessibilityHighContrastVibrantLight"
        )));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_badged_nsimage_renders_white_strokes_on_vibrant_dark_and_black_on_vibrant_light() {
        use block2::RcBlock;
        use objc2::rc::{Allocated, Retained};
        use objc2::runtime::{AnyObject, Bool};
        use objc2::{class, msg_send};
        use objc2_foundation::{NSPoint, NSRect, NSSize, NSString};

        fn render_under_appearance(img: &AnyObject, appearance_name: &str) -> Vec<u8> {
            unsafe {
                let color_space = NSString::from_str("NSCalibratedRGBColorSpace");
                let alloc: Allocated<AnyObject> = msg_send![class!(NSBitmapImageRep), alloc];
                let rep: Option<Retained<AnyObject>> = msg_send![
                    alloc,
                    initWithBitmapDataPlanes: core::ptr::null_mut::<*mut u8>(),
                    pixelsWide: 36isize,
                    pixelsHigh: 36isize,
                    bitsPerSample: 8isize,
                    samplesPerPixel: 4isize,
                    hasAlpha: Bool::YES,
                    isPlanar: Bool::NO,
                    colorSpaceName: &*color_space,
                    bytesPerRow: (36 * 4) as isize,
                    bitsPerPixel: 32isize
                ];
                let rep = rep.expect("allocate 36x36 NSBitmapImageRep");
                let (): () = msg_send![&*rep, setSize: NSSize::new(18.0, 18.0)];

                let ctx: Option<Retained<AnyObject>> =
                    msg_send![class!(NSGraphicsContext), graphicsContextWithBitmapImageRep: &*rep];
                let ctx = ctx.expect("create NSGraphicsContext for bitmap");

                let app_name = NSString::from_str(appearance_name);
                let appearance: Option<Retained<AnyObject>> =
                    msg_send![class!(NSAppearance), appearanceNamed: &*app_name];
                let appearance = appearance.expect("resolve NSAppearance");

                let draw_block = RcBlock::new(|| {
                    let (): () = msg_send![class!(NSGraphicsContext), saveGraphicsState];
                    let (): () =
                        msg_send![class!(NSGraphicsContext), setCurrentContext: Some(&*ctx)];
                    let rect = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(18.0, 18.0));
                    let (): () = msg_send![img, drawInRect: rect];
                    let (): () = msg_send![class!(NSGraphicsContext), restoreGraphicsState];
                });
                let (): () =
                    msg_send![&*appearance, performAsCurrentDrawingAppearance: &*draw_block];

                let ptr: *mut u8 = msg_send![&*rep, bitmapData];
                assert!(!ptr.is_null());
                core::slice::from_raw_parts(ptr, 36 * 36 * 4).to_vec()
            }
        }

        fn pixel_at(buf: &[u8], x: usize, y: usize) -> (u8, u8, u8, u8) {
            let off = (y * 36 + x) * 4;
            (buf[off], buf[off + 1], buf[off + 2], buf[off + 3])
        }

        let active_img =
            mac::build_badged_nsimage(TrayVisualState::Active).expect("build Active NSImage");
        let is_tpl: Bool = unsafe { msg_send![&*active_img, isTemplate] };
        assert_eq!(is_tpl, Bool::NO);

        // Render the exact same dynamic NSImage under VibrantDark, then VibrantLight,
        // proving automatic appearance adaptation on menu bar changes.
        let dark_pixels = render_under_appearance(&active_img, "NSAppearanceNameVibrantDark");
        let light_pixels = render_under_appearance(&active_img, "NSAppearanceNameVibrantLight");

        let mut opaque_stroke_coords = Vec::new();
        for y in 3..18 {
            for x in 3..33 {
                let (r, g, b, a) = pixel_at(&dark_pixels, x, y);
                if a == 255 {
                    assert_eq!(
                        (r, g, b),
                        (255, 255, 255),
                        "VibrantDark stroke pixel ({x}, {y}) must be white, got ({r}, {g}, {b})"
                    );
                    opaque_stroke_coords.push((x, y));
                }
            }
        }
        assert!(
            opaque_stroke_coords.len() >= 20,
            "expected >= 20 opaque stroke pixels in upper half, got {}",
            opaque_stroke_coords.len()
        );

        for (x, y) in opaque_stroke_coords {
            let (r, g, b, a) = pixel_at(&light_pixels, x, y);
            assert_eq!(
                (r, g, b, a),
                (0, 0, 0, 255),
                "VibrantLight stroke pixel ({x}, {y}) must be black, got ({r}, {g}, {b}, {a})"
            );
        }

        // Bottom-right status dot (28, 28) must remain green (#2ECC5E) in BOTH appearances,
        // and top-right (28, 7) must NOT be green (verifying unflipped vertical orientation).
        for (label, buf) in [("VibrantDark", &dark_pixels), ("VibrantLight", &light_pixels)] {
            let (r, g, b, a) = pixel_at(buf, 28, 28);
            assert!(
                a == 255 && g > 180 && g > r.saturating_add(100) && b < g,
                "{label} Active badge at (28, 28) must be green, got ({r}, {g}, {b}, {a})"
            );
            let (tr_r, tr_g, _tr_b, _tr_a) = pixel_at(buf, 28, 7);
            assert!(
                !(tr_g > 180 && tr_g > tr_r.saturating_add(100)),
                "{label} top-right (28, 7) unexpectedly green — vertical orientation flipped!"
            );
        }

        // Also verify Warning (amber) and Error (red) badges under VibrantDark.
        let warn_img =
            mac::build_badged_nsimage(TrayVisualState::Warning).expect("build Warning NSImage");
        let warn_pixels = render_under_appearance(&warn_img, "NSAppearanceNameVibrantDark");
        let (wr, wg, wb, wa) = pixel_at(&warn_pixels, 28, 28);
        assert!(
            wa == 255 && wr > 190 && wg > 140 && wb < 90,
            "VibrantDark Warning badge must be amber, got ({wr}, {wg}, {wb}, {wa})"
        );

        let err_img =
            mac::build_badged_nsimage(TrayVisualState::Error).expect("build Error NSImage");
        let err_pixels = render_under_appearance(&err_img, "NSAppearanceNameVibrantDark");
        let (er, eg, eb, ea) = pixel_at(&err_pixels, 28, 28);
        assert!(
            ea == 255 && er > 190 && eg < 90 && eb < 90,
            "VibrantDark Error badge must be red, got ({er}, {eg}, {eb}, {ea})"
        );
    }
}
