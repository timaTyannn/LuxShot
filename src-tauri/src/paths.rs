//! Where LuxShot keeps its things: `%APPDATA%\LuxShot` (settings.json, logs\).

use std::path::PathBuf;

/// `%APPDATA%\LuxShot`, or a folder next to the exe when there is no %APPDATA%.
pub fn data_dir() -> PathBuf {
    match std::env::var_os("APPDATA").filter(|v| !v.is_empty()) {
        Some(appdata) => PathBuf::from(appdata).join("LuxShot"),
        None => std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.join("LuxShot-data"))).unwrap_or_else(|| PathBuf::from("LuxShot-data")),
    }
}

pub fn settings_file() -> PathBuf {
    data_dir().join("settings.json")
}

pub fn logs_dir() -> PathBuf {
    data_dir().join("logs")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn everything_lives_in_one_folder() {
        let data = data_dir();
        assert!(data.ends_with("LuxShot") || data.ends_with("LuxShot-data"));
        assert_eq!(settings_file(), data.join("settings.json"));
        assert_eq!(logs_dir(), data.join("logs"));
    }
}
