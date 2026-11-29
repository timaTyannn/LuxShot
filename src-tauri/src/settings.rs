//! The settings: `%APPDATA%\LuxShot\settings.json`, written by the settings window (and the overlay's
//! last colour). A missing or broken file means the defaults; a broken one is kept aside as
//! `settings.broken.json` so nothing the person wrote by hand is lost.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri_plugin_global_shortcut::Shortcut;

/// Ochre, the first of the six mark-up colours.
pub const DEFAULT_COLOR: &str = "#D9C26A";
/// The mark-up palette, as `src/common/palette.ts` (anything else falls back to ochre).
pub const PALETTE: [&str; 12] = [
    "#D9C26A", "#C9B79C", "#E09D69", "#E2574C", "#D49A9A", "#A99BD8", "#7FA7C9", "#6FBFB4", "#9DBF8A", "#8C867E", "#EDE8E1", "#0B0B0B",
];
/// The owner's choice (2026-11-28). It is also «Save as» in most programs while LuxShot runs; inside
/// the overlay it still means «Save as» (hotkeys.rs hands it over).
pub const DEFAULT_KEY_AREA: &str = "Ctrl+Shift+S";
/// What the overlay does on Ctrl+Shift+S (src/shot/engine.ts).
pub const OVERLAY_SAVE_AS: &str = "Ctrl+Shift+S";
pub const DEFAULT_KEY_OCR: &str = "Ctrl+Alt+T";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Settings {
    /// `auto` (Windows' language) | `ru` | `en`.
    pub lang: String,
    pub keys: Keys,
    /// After an area is chosen: `panel` (mark it up), `copy` (to the clipboard and close), `save` (to a
    /// file and close).
    pub after: String,
    /// `png` | `jpg` | `webp`: what «Save» writes. The clipboard always gets a PNG.
    pub format: String,
    /// The mark-up colour, the last one picked.
    pub color: String,
    /// Where «Save» writes; empty = «Pictures\LuxShot».
    pub dir: String,
    /// Start with Windows (the `Run` key), quietly into the tray.
    pub autostart: bool,
    /// A Windows OCR language tag (`ru`, `en-US`); empty = the languages of the Windows profile.
    pub ocr_lang: String,
    /// Where the global keys work: `all` (everywhere), `except` (not in `apps`), `only` (only in
    /// `apps`), as LuxMorph's settings (apps.rs).
    pub apps_mode: String,
    /// Programs by exe name, lower case («photoshop.exe»).
    pub apps: Vec<String>,
    /// Look for a new version on GitHub when the settings window opens (update.rs).
    pub update_auto: bool,
}

/// The global keys, as «Ctrl+Alt+S». Empty = not set.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(default)]
pub struct Keys {
    pub area: String,
    pub window: String,
    pub screen: String,
    pub ocr: String,
}

impl Default for Keys {
    fn default() -> Self {
        Self { area: DEFAULT_KEY_AREA.into(), window: String::new(), screen: String::new(), ocr: DEFAULT_KEY_OCR.into() }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            lang: "auto".into(),
            keys: Keys::default(),
            after: "panel".into(),
            format: "png".into(),
            color: DEFAULT_COLOR.into(),
            dir: String::new(),
            autostart: false,
            ocr_lang: String::new(),
            apps_mode: "all".into(),
            apps: Vec::new(),
            update_auto: true,
        }
    }
}

impl Keys {
    /// `(role, key)` in the order the settings list them; a role is also the overlay's mode.
    pub fn roles(&self) -> [(&'static str, &str); 4] {
        [("area", &self.area), ("window", &self.window), ("screen", &self.screen), ("ocr", &self.ocr)]
    }
}

/// «ctrl + alt + s» → «Ctrl+Alt+S»; `None` if the global-shortcut parser does not take it.
pub fn normalize_key(raw: &str) -> Option<String> {
    let parts: Vec<String> = raw.split('+').map(str::trim).filter(|p| !p.is_empty()).map(word).collect();
    if parts.is_empty() {
        return None;
    }
    let label = parts.join("+");
    label.parse::<Shortcut>().ok().map(|_| label)
}

/// A key's word in the usual spelling: modifiers and named keys capitalised, letters upper-case.
fn word(p: &str) -> String {
    match p.to_ascii_lowercase().as_str() {
        "ctrl" | "control" => "Ctrl".into(),
        "alt" | "option" => "Alt".into(),
        "shift" => "Shift".into(),
        "super" | "win" | "meta" | "cmd" | "command" => "Super".into(),
        "printscreen" | "prtsc" | "print" => "PrintScreen".into(),
        _ if p.chars().count() == 1 => p.to_uppercase(),
        _ => {
            let mut c = p.chars();
            c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
        }
    }
}

/// The same shortcut, whatever the spelling («ctrl+shift+s» = «Ctrl+Shift+S» = «Shift+Ctrl+S»).
pub fn same_key(a: &str, b: &str) -> bool {
    match (a.parse::<Shortcut>(), b.parse::<Shortcut>()) {
        (Ok(x), Ok(y)) => x == y,
        _ => false,
    }
}

/// Keeps every value inside what the app understands; a key used twice keeps its first role only.
pub fn sanitize(mut s: Settings) -> Settings {
    if !matches!(s.lang.as_str(), "auto" | "ru" | "en") {
        s.lang = "auto".into();
    }
    if !matches!(s.after.as_str(), "panel" | "copy" | "save") {
        s.after = "panel".into();
    }
    if !matches!(s.format.as_str(), "png" | "jpg" | "webp") {
        s.format = "png".into();
    }
    let color = s.color.trim().to_ascii_uppercase();
    s.color = if PALETTE.contains(&color.as_str()) { color } else { DEFAULT_COLOR.into() };
    s.dir = s.dir.trim().to_owned();
    if !crate::apps::MODES.contains(&s.apps_mode.as_str()) {
        s.apps_mode = "all".into();
    }
    s.apps = crate::apps::clean_list(&s.apps);
    s.ocr_lang = if s.ocr_lang.len() <= 35 && s.ocr_lang.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { s.ocr_lang } else { String::new() };
    let mut seen: Vec<String> = Vec::new();
    for key in [&mut s.keys.area, &mut s.keys.window, &mut s.keys.screen, &mut s.keys.ocr] {
        *key = normalize_key(key).unwrap_or_default();
        if key.is_empty() {
            continue;
        }
        if seen.iter().any(|k| k.eq_ignore_ascii_case(key)) {
            key.clear();
        } else {
            seen.push(key.clone());
        }
    }
    s
}

/// Reads the settings from text; never fails (broken = defaults).
pub fn parse(text: &str) -> Option<Settings> {
    serde_json::from_str::<Settings>(text.trim_start_matches('\u{feff}')).ok().map(sanitize)
}

/// Lays `patch` (an object of the fields to change; `keys` may be partial) over `current`.
pub fn merge(current: &Settings, patch: &Value) -> Result<Settings, String> {
    let Value::Object(patch) = patch else {
        return Err("settings patch must be an object".into());
    };
    let mut whole = serde_json::to_value(current).map_err(|e| e.to_string())?;
    for (k, v) in patch {
        if k == "keys"
            && let (Some(Value::Object(dst)), Value::Object(src)) = (whole.get_mut("keys"), v)
        {
            for (role, key) in src {
                dst.insert(role.clone(), key.clone());
            }
            continue;
        }
        whole[k] = v.clone();
    }
    serde_json::from_value::<Settings>(whole).map(sanitize).map_err(|e| e.to_string())
}

/// The settings in memory and their file.
pub struct Store {
    path: PathBuf,
    inner: Mutex<Settings>,
    /// There was no file yet: the first start.
    pub first_run: bool,
    /// What happened to a broken file, for the log once it is up.
    pub note: Option<String>,
}

impl Store {
    pub fn load(path: PathBuf) -> Store {
        let mut note = None;
        let (settings, first_run) = match std::fs::read_to_string(&path) {
            Ok(text) => match parse(&text) {
                Some(s) => (s, false),
                None => {
                    let aside = path.with_file_name("settings.broken.json");
                    let _ = std::fs::rename(&path, &aside);
                    note = Some(format!("settings file was broken, kept as {}; using the defaults", aside.display()));
                    (Settings::default(), false)
                }
            },
            Err(_) => (Settings::default(), true),
        };
        Store { path, inner: Mutex::new(settings), first_run, note }
    }

    pub fn get(&self) -> Settings {
        self.inner.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Keeps `new` in memory and writes it (temp file, then rename).
    pub fn put(&self, new: Settings) -> Result<(), String> {
        if let Ok(mut s) = self.inner.lock() {
            *s = new.clone();
        }
        save(&self.path, &new)
    }
}

pub fn save(path: &Path, s: &Settings) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(s).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, text).and_then(|()| std::fs::rename(&tmp, path)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_when_empty_or_partial() {
        assert_eq!(parse("{}").unwrap(), Settings::default());
        let s = parse(r#"{"format": "webp", "keys": {"window": "ctrl+shift+w"}}"#).unwrap();
        assert_eq!(s.format, "webp");
        assert_eq!(s.keys.window, "Ctrl+Shift+W");
        // the keys not in the file keep their defaults
        assert_eq!(s.keys.area, DEFAULT_KEY_AREA);
        assert!(parse("not json").is_none());
        assert!(parse("\u{feff}{}").is_some(), "a BOM is fine");
    }

    #[test]
    fn bad_values_fall_back() {
        let s = parse(r##"{"lang": "de", "after": "print", "format": "bmp", "color": "#123456", "ocr_lang": "ru; rm"}"##).unwrap();
        assert_eq!((s.lang.as_str(), s.after.as_str(), s.format.as_str()), ("auto", "panel", "png"));
        assert_eq!(s.color, DEFAULT_COLOR);
        assert_eq!(s.ocr_lang, "");
        assert_eq!(parse(r##"{"color": "#7fa7c9"}"##).unwrap().color, "#7FA7C9");
    }

    #[test]
    fn programs_for_the_keys() {
        let s = parse(r#"{"apps_mode": "except", "apps": ["C:\\Adobe\\Photoshop.exe", "photoshop.exe", "notes.txt", "Figma.EXE"]}"#).unwrap();
        assert_eq!(s.apps_mode, "except");
        assert_eq!(s.apps, vec!["photoshop.exe".to_string(), "figma.exe".to_string()]);
        assert_eq!(parse(r#"{"apps_mode": "never"}"#).unwrap().apps_mode, "all");
        assert_eq!((Settings::default().apps_mode.as_str(), Settings::default().apps.len()), ("all", 0));
        let m = merge(&s, &serde_json::json!({"apps_mode": "only", "apps": ["obs64.exe"]})).unwrap();
        assert_eq!((m.apps_mode.as_str(), m.apps.as_slice()), ("only", ["obs64.exe".to_string()].as_slice()));
        assert!(merge(&s, &serde_json::json!({"apps": "photoshop.exe"})).is_err(), "a list, not a string");
    }

    #[test]
    fn palette_matches_the_pages() {
        let ts = include_str!("../../src/common/palette.ts");
        let hexes: Vec<&str> = ts.split("hex: \"").skip(1).filter_map(|s| s.get(..7)).collect();
        assert_eq!(hexes, PALETTE, "src/common/palette.ts and settings.rs PALETTE must list the same colours");
        assert_eq!(PALETTE[0], DEFAULT_COLOR);
        assert_eq!(parse(r##"{"color": "#a99bd8"}"##).unwrap().color, "#A99BD8", "a new colour is kept");
    }

    #[test]
    fn keys_are_normalised_and_unique() {
        assert_eq!(normalize_key(" control + alt + s ").as_deref(), Some("Ctrl+Alt+S"));
        assert_eq!(normalize_key("PrintScreen").as_deref(), Some("PrintScreen"));
        assert_eq!(normalize_key("Ctrl+Shift+F5").as_deref(), Some("Ctrl+Shift+F5"));
        assert_eq!(normalize_key("Ctrl+Alt+Nope"), None);
        assert_eq!(normalize_key(""), None);
        let s = parse(r#"{"keys": {"area": "Ctrl+Alt+S", "window": "ctrl+alt+s", "screen": "Ctrl+Alt+Q"}}"#).unwrap();
        assert_eq!(s.keys.window, "", "a key already taken by another role is dropped");
        assert_eq!(s.keys.screen, "Ctrl+Alt+Q");
    }

    #[test]
    fn the_same_key_however_spelt() {
        assert!(same_key("Ctrl+Shift+S", "shift+ctrl+s"));
        assert!(same_key(DEFAULT_KEY_AREA, OVERLAY_SAVE_AS), "the default area key is the overlay's «Save as»");
        assert!(!same_key("Ctrl+Shift+S", "Ctrl+Alt+S"));
        assert!(!same_key("nope", "nope"));
    }

    #[test]
    fn patches_merge() {
        let base = Settings::default();
        let s = merge(&base, &serde_json::json!({"after": "copy", "keys": {"ocr": ""}})).unwrap();
        assert_eq!(s.after, "copy");
        assert_eq!(s.keys.ocr, "", "a key can be cleared");
        assert_eq!(s.keys.area, DEFAULT_KEY_AREA, "other keys stay");
        assert!(merge(&base, &serde_json::json!([1])).is_err());
        assert!(merge(&base, &serde_json::json!({"autostart": "yes"})).is_err());
    }

    #[test]
    fn save_and_load_round_trip() {
        let dir = std::env::temp_dir().join(format!("luxshot-test-{}", std::process::id()));
        let path = dir.join("settings.json");
        let _ = std::fs::remove_dir_all(&dir);
        let store = Store::load(path.clone());
        assert!(store.first_run);
        let mut s = store.get();
        s.format = "jpg".into();
        store.put(s.clone()).unwrap();
        let again = Store::load(path.clone());
        assert!(!again.first_run);
        assert_eq!(again.get(), s);
        std::fs::write(&path, "{broken").unwrap();
        let broken = Store::load(path);
        assert_eq!(broken.get(), Settings::default());
        assert!(dir.join("settings.broken.json").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
