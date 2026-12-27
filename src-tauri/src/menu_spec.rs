//! Cross-platform desktop menu & system shortcut policy.
//!
//! Keeps platform conventions explicit and unit-testable on every host:
//! - **macOS**: Native App menu (`note.md`) with Apple HIG predefined items:
//!   `Cmd+H` (Hide), `Cmd+Option+H` (Hide Others), Show All, Services,
//!   `Cmd+,` (Preferences), `Cmd+Q` (Quit); Window menu `Cmd+M` (Minimize);
//!   View menu native Full Screen (`Ctrl+Cmd+F`); Edit menu Find & Replace
//!   (`Cmd+Alt+F`).
//! - **Windows**: No macOS App menu and no Hide/Services items. `Preferences…`
//!   (`Ctrl+,`) and `Exit` (`Alt+F4`) live at the end of `File`; `About` and
//!   `Check for Updates…` live at the end of `Help`; `Edit → Find and Replace…`
//!   uses `Ctrl+H`; `View → Toggle Full Screen` uses `F11`.
//! - **Linux**: Same non-macOS menu structure as Windows, with `Quit` (`Ctrl+Q`)
//!   at the end of `File`, `Ctrl+H` for Find & Replace, `F11` for Full Screen,
//!   and without unsupported Win/macOS predefined Minimize/Maximize items.

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DesktopPlatform {
    Macos,
    Windows,
    Linux,
}

impl DesktopPlatform {
    pub const fn current() -> Self {
        #[cfg(target_os = "macos")]
        {
            Self::Macos
        }
        #[cfg(target_os = "windows")]
        {
            Self::Windows
        }
        #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
        {
            Self::Linux
        }
    }

    /// Whether the top-level menu bar starts with a macOS Application submenu.
    pub const fn has_app_menu(self) -> bool {
        matches!(self, Self::Macos)
    }

    /// Whether the menu includes macOS-only Hide (`Cmd+H`), Hide Others, Show All, and Services.
    #[allow(dead_code)]
    pub const fn has_native_macos_hide(self) -> bool {
        matches!(self, Self::Macos)
    }

    /// Accelerator for `Edit → Find and Replace…`.
    pub const fn find_replace_accelerator(self) -> &'static str {
        match self {
            Self::Macos => "Cmd+Alt+F",
            Self::Windows | Self::Linux => "Ctrl+H",
        }
    }

    /// Custom menu-item accelerator for quitting on platforms without macOS App menu.
    /// Returns `None` on macOS where `PredefinedMenuItem::quit` natively owns `Cmd+Q`.
    pub const fn file_quit_accelerator(self) -> Option<&'static str> {
        match self {
            Self::Macos => None,
            Self::Windows => Some("Alt+F4"),
            Self::Linux => Some("Ctrl+Q"),
        }
    }

    /// Label key for the File-menu quit item on Windows/Linux.
    pub const fn file_quit_label_key(self) -> Option<&'static str> {
        match self {
            Self::Macos => None,
            Self::Windows => Some("sys.exit"),
            Self::Linux => Some("sys.quit"),
        }
    }

    /// Custom accelerator for `View → Toggle Full Screen` on Windows/Linux.
    /// Returns `None` on macOS where `PredefinedMenuItem::fullscreen` natively owns `Ctrl+Cmd+F`.
    pub const fn custom_fullscreen_accelerator(self) -> Option<&'static str> {
        match self {
            Self::Macos => None,
            Self::Windows | Self::Linux => Some("F11"),
        }
    }

    /// Whether `PredefinedMenuItem::minimize` / `maximize` are supported by the platform backend.
    pub const fn has_predefined_window_minmax(self) -> bool {
        matches!(self, Self::Macos | Self::Windows)
    }
}

#[cfg(test)]
mod tests {
    use super::DesktopPlatform;

    #[test]
    fn macos_follows_apple_hig_and_reserves_cmd_h_for_native_hide() {
        let p = DesktopPlatform::Macos;
        assert!(p.has_app_menu());
        assert!(p.has_native_macos_hide());
        assert_eq!(p.find_replace_accelerator(), "Cmd+Alt+F");
        assert_eq!(p.file_quit_accelerator(), None);
        assert_eq!(p.custom_fullscreen_accelerator(), None);
        assert!(p.has_predefined_window_minmax());
    }

    #[test]
    fn windows_follows_windows_conventions() {
        let p = DesktopPlatform::Windows;
        assert!(!p.has_app_menu());
        assert!(!p.has_native_macos_hide());
        assert_eq!(p.find_replace_accelerator(), "Ctrl+H");
        assert_eq!(p.file_quit_accelerator(), Some("Alt+F4"));
        assert_eq!(p.file_quit_label_key(), Some("sys.exit"));
        assert_eq!(p.custom_fullscreen_accelerator(), Some("F11"));
        assert!(p.has_predefined_window_minmax());
    }

    #[test]
    fn linux_follows_freedesktop_gtk_conventions() {
        let p = DesktopPlatform::Linux;
        assert!(!p.has_app_menu());
        assert!(!p.has_native_macos_hide());
        assert_eq!(p.find_replace_accelerator(), "Ctrl+H");
        assert_eq!(p.file_quit_accelerator(), Some("Ctrl+Q"));
        assert_eq!(p.file_quit_label_key(), Some("sys.quit"));
        assert_eq!(p.custom_fullscreen_accelerator(), Some("F11"));
        assert!(!p.has_predefined_window_minmax());
    }
}
