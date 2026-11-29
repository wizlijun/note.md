//! Platform-adaptive system tray / menu bar icons for Vault / note.md.
//!
//! - **macOS**: Idle uses the 18pt `@2x` (`36×36`) integer-pixel template icon with
//!   `is_template = true` so AppKit automatically tints and inverts for light/dark
//!   menu bars. Badged states (`active` / `warning` / `error`) switch atomically via
//!   `set_icon_with_as_template(..., false)` using crisp dark- or light-appearance
//!   strokes so the colored status dot is preserved.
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

/// Resolve the current host platform's tray icon `(png_bytes, is_template)`.
/// Safe to invoke from any thread.
pub fn current_tray_icon(problem: bool, has_large: bool, active: bool) -> (&'static [u8], bool) {
    let state = TrayVisualState::from_flags(problem, has_large, active);
    let (platform, theme) = host_tray_environment();
    select_tray_icon(platform, theme, state)
}

#[cfg(target_os = "macos")]
fn host_tray_environment() -> (TrayPlatform, TrayBarTheme) {
    use core_foundation::base::TCFType;
    use core_foundation::string::{CFString, CFStringRef};

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFPreferencesAnyApplication: CFStringRef;
        fn CFPreferencesCopyAppValue(
            key: CFStringRef,
            applicationID: CFStringRef,
        ) -> core_foundation::base::CFTypeRef;
    }

    let theme = unsafe {
        let key = CFString::from_static_string("AppleInterfaceStyle");
        let raw = CFPreferencesCopyAppValue(key.as_concrete_TypeRef(), kCFPreferencesAnyApplication);
        if raw.is_null() {
            TrayBarTheme::Light
        } else {
            let cf_type = core_foundation::base::CFType::wrap_under_create_rule(raw);
            match cf_type.downcast::<CFString>() {
                Some(s) if s.to_string().eq_ignore_ascii_case("Dark") => TrayBarTheme::Dark,
                _ => TrayBarTheme::Light,
            }
        }
    };
    (TrayPlatform::MacOs, theme)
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
}
