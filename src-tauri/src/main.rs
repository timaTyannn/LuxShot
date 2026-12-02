//! LuxShot: screenshots for Windows. It lives in the tray; a global key (Ctrl+Shift+S by default)
//! freezes the monitor under the cursor, and an overlay lets you pick an area or a window, mark it up
//! and copy, save, pin it over the other windows or read its text (Windows OCR, offline).
//!
//! `LuxShot.exe` opens the settings; `LuxShot.exe --autostart` (how Windows starts it) goes straight to
//! the tray. A second launch only brings the running copy's settings up.

// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod apps;
mod boost;
mod clipboard;
mod hotkeys;
mod i18n;
mod paths;
mod screenshot;
mod settings;
mod table;
mod tray;
mod update;
mod win;

use std::collections::BTreeMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, RunEvent, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::hotkeys::Hotkeys;
use crate::settings::{Settings, Store};

/// The settings window.
const SETTINGS: &str = "settings";
/// To the settings window: the settings changed elsewhere (the overlay's colour, the tray).
const EVENT_SETTINGS: &str = "luxshot://settings";
/// To the settings window: how much of an update is downloaded (`{got, total}`).
const EVENT_UPDATE: &str = "luxshot://update";
/// Started by an update (`--after-update`): the settings say so once.
static JUST_UPDATED: AtomicBool = AtomicBool::new(false);

/// The release «Check for updates» found, for «Update».
#[derive(Default)]
struct Updates(Mutex<Option<update::Release>>);

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let quiet = args.iter().any(|a| a == "--autostart" || a == "--tray");
    // started by an update: the copy that downloaded it must end first (it holds the single-instance lock)
    update::wait_for_previous(&args);
    JUST_UPDATED.store(args.iter().any(|a| a == "--after-update"), Ordering::SeqCst);
    let Some(instance) = win::single_instance() else {
        // the running copy opens its settings
        return;
    };
    let store = Store::load(paths::settings_file());
    i18n::set(i18n::Lang::resolve(&store.get().lang));
    let first_run = store.first_run;

    let app = tauri::Builder::default()
        .plugin(log_plugin())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(store)
        .manage(Hotkeys::default())
        .manage(Updates::default())
        .invoke_handler(tauri::generate_handler![
            settings_get,
            settings_set,
            settings_pick_folder,
            settings_open_folder,
            settings_keys_pause,
            settings_take,
            settings_quit,
            open_source,
            apps_running,
            apps_pick_exe,
            update_check,
            update_install,
            update_page,
            ocr_languages,
            shot_state,
            shot_show,
            shot_cancel,
            shot_finish,
            shot_color,
            clipboard_write_text,
            pin_info,
            pin_close,
            pin_action,
        ])
        // the frozen frame and the pins' pictures, never through the IPC as base64
        .register_uri_scheme_protocol(screenshot::SCHEME, |_ctx, request| screenshot::serve(request.uri().path()))
        .on_window_event(|window, event| {
            // the settings closed while recording a key: the keys must not stay off
            if window.label() == SETTINGS && matches!(event, tauri::WindowEvent::Destroyed) {
                let app = window.app_handle();
                let hotkeys = app.state::<Hotkeys>();
                if hotkeys.is_paused() {
                    hotkeys.pause(app, false, &app.state::<Store>().get().keys);
                }
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            log::info!("LuxShot {} starting", handle.package_info().version);
            // what an earlier update left beside the exe
            if let Ok(exe) = std::env::current_exe() {
                update::tidy(&exe);
            }
            let store = handle.state::<Store>();
            if let Some(note) = &store.note {
                log::warn!("{note}");
            }
            if first_run {
                // the file appears with the defaults, so it is there to look at
                let _ = store.put(store.get());
            }
            let s = store.get();
            tray::create(&handle)?;
            handle.state::<Hotkeys>().apply(&handle, &s.keys);
            // «Programs»: the keys follow the window in front (checked on the main thread, where the
            // keys are registered)
            front_changed(&handle);
            let watcher = handle.clone();
            apps::watch(move || {
                let app = watcher.clone();
                let _ = watcher.run_on_main_thread(move || front_changed(&app));
            });
            // the Run key follows the setting (the exe may have moved since)
            if s.autostart
                && let Err(err) = win::set_autostart(true)
            {
                log::warn!("cannot refresh the autostart entry: {err}");
            }
            let poked = handle.clone();
            instance.listen(move || {
                let app = poked.clone();
                let _ = poked.run_on_main_thread(move || open_settings(&app));
            });
            if !quiet {
                open_settings(&handle);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building LuxShot");

    app.run(|_app, event| {
        // closing the last window keeps LuxShot in the tray; only «Quit» ends it (an explicit exit code)
        if let RunEvent::ExitRequested { code: None, api, .. } = event {
            api.prevent_exit();
        }
    });
}

/// `%APPDATA%\LuxShot\logs\luxshot.log`, 3 × 1 MB.
fn log_plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    use tauri_plugin_log::{Builder, RotationStrategy, Target, TargetKind, TimezoneStrategy};
    Builder::new()
        .clear_targets()
        .targets([Target::new(TargetKind::Stdout), Target::new(TargetKind::Folder { path: paths::logs_dir(), file_name: Some("luxshot".into()) })])
        .level(log::LevelFilter::Info)
        .max_file_size(1_000_000)
        .rotation_strategy(RotationStrategy::KeepSome(3))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .build()
}

/// Shows the settings window, making it the first time (it shows itself once drawn).
pub fn open_settings<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window(SETTINGS) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let built = WebviewWindowBuilder::new(app, SETTINGS, WebviewUrl::App("settings.html".into()))
        .title("LuxShot")
        .inner_size(1040.0, 680.0)
        .resizable(false)
        .maximizable(false)
        .decorations(false)
        .shadow(true)
        .center()
        .visible(false)
        .build();
    match built {
        Ok(w) => square_corners(&w),
        Err(err) => log::warn!("cannot open the settings: {err}"),
    }
}

/// Windows 11 rounds every window; LuxShot's settings stay square, as the Lux hub.
fn square_corners<R: Runtime>(w: &WebviewWindow<R>) {
    #[cfg(windows)]
    if let Ok(hwnd) = w.hwnd() {
        use windows::Win32::Graphics::Dwm::{DWM_WINDOW_CORNER_PREFERENCE, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DwmSetWindowAttribute};
        let pref = DWMWCP_DONOTROUND;
        // SAFETY: our own live window; the value is a 4-byte enum as the attribute expects.
        let _ = unsafe { DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, (&pref as *const DWM_WINDOW_CORNER_PREFERENCE).cast(), size_of_val(&pref) as u32) };
    }
    #[cfg(not(windows))]
    let _ = w;
}

// ---------------------------------------------------------------- the settings window

/// What the settings window shows.
#[derive(Serialize)]
struct SettingsView {
    settings: Settings,
    /// The interface language now (`ru` | `en`), `auto` resolved.
    lang: &'static str,
    version: String,
    /// The folder «Save» writes to, the way Explorer would name it, and in full.
    dir_label: String,
    dir_path: String,
    /// «Скриншот 2026-11-28 14.32.05.png»: how a saved file is named.
    file_example: String,
    /// role → registered; false = taken by another program.
    keys_ok: BTreeMap<String, bool>,
    /// This run was started by an update.
    just_updated: bool,
}

fn view<R: Runtime>(app: &AppHandle<R>) -> SettingsView {
    let settings = app.state::<Store>().get();
    let dir = screenshot::save_dir(&settings.dir);
    SettingsView {
        lang: i18n::current().code(),
        version: app.package_info().version.to_string(),
        dir_label: win::human_path(&dir, &win::known_folders()),
        dir_path: dir.to_string_lossy().into_owned(),
        file_example: format!("{}.{}", screenshot::file_stem(), settings.format),
        keys_ok: app.state::<Hotkeys>().status(),
        just_updated: JUST_UPDATED.load(Ordering::SeqCst),
        settings,
    }
}

/// Saves the new settings and applies what changed: the keys, the Run key, the language.
fn apply<R: Runtime>(app: &AppHandle<R>, new: Settings) -> Result<(), String> {
    let store = app.state::<Store>();
    let old = store.get();
    if new.autostart != old.autostart {
        win::set_autostart(new.autostart)?;
    }
    store.put(new.clone())?;
    if new.keys != old.keys {
        app.state::<Hotkeys>().apply(app, &new.keys);
    }
    if new.apps_mode != old.apps_mode || new.apps != old.apps {
        front_changed(app);
    }
    if new.lang != old.lang {
        i18n::set(i18n::Lang::resolve(&new.lang));
        tray::relabel(app);
    }
    Ok(())
}

/// Another window came to the front (or the «Programs» rule changed): our keys are held while a program
/// they must not work in is in front.
fn front_changed<R: Runtime>(app: &AppHandle<R>) {
    let s = app.state::<Store>().get();
    let held = apps::rule_on(&s.apps_mode) && !apps::works_in(&s.apps_mode, &s.apps, &apps::front());
    app.state::<Hotkeys>().hold(app, held, &s.keys);
}

#[tauri::command]
fn settings_get(app: AppHandle) -> SettingsView {
    view(&app)
}

/// `patch`: the fields to change, e.g. `{"after": "copy"}` or `{"keys": {"ocr": ""}}`.
#[tauri::command]
fn settings_set(app: AppHandle, patch: Value) -> Result<SettingsView, String> {
    let new = settings::merge(&app.state::<Store>().get(), &patch)?;
    apply(&app, new)?;
    Ok(view(&app))
}

/// «Change» the folder: Windows' folder dialog over the settings. `None` = cancelled.
#[tauri::command]
async fn settings_pick_folder(app: AppHandle, window: WebviewWindow) -> Result<Option<SettingsView>, String> {
    #[cfg(windows)]
    {
        let start = screenshot::save_dir(&app.state::<Store>().get().dir);
        let owner = window.hwnd().ok().map(|h| h.0 as isize);
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let owner = owner.map(|h| windows::Win32::Foundation::HWND(h as *mut _));
            let _ = tx.send(win::pick_folder(owner, &start));
        })
        .map_err(|e| e.to_string())?;
        let picked = tauri::async_runtime::spawn_blocking(move || rx.recv()).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())??;
        let Some(dir) = picked else { return Ok(None) };
        // the default folder is kept as «not set», so it follows Windows' «Pictures» if that moves
        let dir = if std::path::Path::new(&dir) == screenshot::default_dir() { String::new() } else { dir };
        let new = settings::merge(&app.state::<Store>().get(), &serde_json::json!({ "dir": dir }))?;
        apply(&app, new)?;
        Ok(Some(view(&app)))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window);
        Err("Windows only".into())
    }
}

#[tauri::command]
fn settings_open_folder(app: AppHandle) -> Result<(), String> {
    win::open_folder(&screenshot::save_dir(&app.state::<Store>().get().dir))
}

/// The window is recording a new combination: our keys are off until it is done.
#[tauri::command]
fn settings_keys_pause(app: AppHandle, paused: bool) -> BTreeMap<String, bool> {
    let keys = app.state::<Store>().get().keys;
    app.state::<Hotkeys>().pause(&app, paused, &keys);
    app.state::<Hotkeys>().status()
}

/// «Take»: the settings hide (they must not be in the picture), then the screen is frozen.
#[tauri::command]
fn settings_take(app: AppHandle, mode: String) {
    if let Some(w) = app.get_webview_window(SETTINGS) {
        let _ = w.hide();
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(250));
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || screenshot::start(&handle, &mode, true));
    });
}

/// What «Check for updates» found.
#[derive(Serialize)]
struct UpdateView {
    current: String,
    latest: String,
    /// The latest release is a later version than this one.
    newer: bool,
    /// Its notes in the interface language.
    notes: String,
    size: u64,
}

/// «Check for updates»: the latest release on GitHub (update.rs).
#[tauri::command]
async fn update_check(app: AppHandle) -> Result<UpdateView, String> {
    let found = tauri::async_runtime::spawn_blocking(update::latest).await.map_err(|e| e.to_string())?;
    let r = found.map_err(|e| format!("{}{e}", i18n::t("GitHub не ответил: ", "GitHub did not answer: ")))?;
    let current = app.package_info().version.to_string();
    let view = UpdateView {
        newer: update::newer(&r.version, &current),
        latest: r.version.clone(),
        notes: update::notes_in(&r.notes, i18n::current() == i18n::Lang::Ru),
        size: r.size,
        current,
    };
    if let Ok(mut f) = app.state::<Updates>().0.lock() {
        *f = Some(r);
    }
    Ok(view)
}

/// «Update»: downloads the new exe (progress to the window), checks it, puts it in this one's place, starts it
/// and quits. Nothing changes if any step fails.
#[tauri::command]
async fn update_install(app: AppHandle) -> Result<(), String> {
    let r = app.state::<Updates>().0.lock().ok().and_then(|f| f.clone()).ok_or(i18n::t("Сначала проверь обновления", "Check for updates first"))?;
    if !update::newer(&r.version, &app.package_info().version.to_string()) {
        return Err(i18n::t("Это уже последняя версия", "This is the latest version already").into());
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let (download, _) = update::side_paths(&exe);
    let (handle, to, release) = (app.clone(), download.clone(), r.clone());
    let fetched = tauri::async_runtime::spawn_blocking(move || {
        let mut shown = u64::MAX;
        update::download(&release, &to, |got, total| {
            // a step per percent, not per piece
            let pct = (got * 100).checked_div(total).unwrap_or(0);
            if pct != shown {
                shown = pct;
                let _ = handle.emit_to(SETTINGS, EVENT_UPDATE, serde_json::json!({"got": got, "total": total}));
            }
        })
    })
    .await
    .map_err(|e| e.to_string())?;
    let installed = fetched.and_then(|()| update::swap(&exe, &download));
    if let Err(e) = installed {
        let _ = std::fs::remove_file(&download);
        log::warn!("update to {} failed: {e}", r.version);
        return Err(format!("{}{e}", i18n::t("Не обновилось: ", "Not updated: ")));
    }
    update::mark_installed_version(&exe, &r.version);
    log::info!("updated to {}, starting it", r.version);
    std::process::Command::new(&exe).arg("--after-update").arg(std::process::id().to_string()).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

/// «What's new»: the release page on GitHub.
#[tauri::command]
fn update_page(app: AppHandle) -> Result<(), String> {
    let page = app.state::<Updates>().0.lock().ok().and_then(|f| f.as_ref().map(|r| r.page.clone())).filter(|p| !p.is_empty());
    win::open_url(&page.unwrap_or_else(|| format!("https://github.com/{}/releases", update::REPO)))
}

/// «Source code» on the settings tab: the repository, in the default browser.
#[tauri::command]
fn open_source() -> Result<(), String> {
    win::open_url(env!("CARGO_PKG_REPOSITORY"))
}

#[tauri::command]
fn settings_quit(app: AppHandle) {
    log::info!("quit from the settings");
    app.exit(0);
}

/// «Add» in «Programs»: the programs with a window open now (not LuxShot).
#[tauri::command]
async fn apps_running() -> Vec<apps::Running> {
    tauri::async_runtime::spawn_blocking(apps::running).await.unwrap_or_default()
}

/// «Choose .exe…»: Windows' open dialog for a program; its exe name, or `None` if cancelled.
#[tauri::command]
async fn apps_pick_exe(app: AppHandle, window: WebviewWindow) -> Result<Option<String>, String> {
    #[cfg(windows)]
    {
        let owner = window.hwnd().ok().map(|h| h.0 as isize);
        let label = i18n::t("Программы", "Programs");
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let owner = owner.map(|h| windows::Win32::Foundation::HWND(h as *mut _));
            let _ = tx.send(win::pick_exe(owner, label));
        })
        .map_err(|e| e.to_string())?;
        let picked = tauri::async_runtime::spawn_blocking(move || rx.recv()).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())??;
        Ok(picked.as_deref().and_then(apps::exe_name))
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window);
        Err("Windows only".into())
    }
}

#[tauri::command]
async fn ocr_languages() -> Vec<screenshot::OcrLang> {
    tauri::async_runtime::spawn_blocking(screenshot::ocr_languages).await.unwrap_or_default()
}

// ---------------------------------------------------------------- the overlay

#[tauri::command]
fn shot_state(window: WebviewWindow) -> Option<screenshot::ShotInfo> {
    screenshot::group_of(window.label()).and_then(screenshot::state)
}

#[tauri::command]
fn shot_show(window: WebviewWindow) {
    screenshot::show(window.app_handle(), window.label());
}

/// Async: it may bring the settings window back, and a window must not be made from a sync command.
#[tauri::command]
async fn shot_cancel(app: AppHandle, done: Option<bool>) {
    screenshot::abort(&app, done.unwrap_or(false));
}

/// `action`: `copy` | `save` | `saveas` | `pin` | `ocr`, on the calling overlay's frame.
#[tauri::command]
async fn shot_finish(window: WebviewWindow, action: String, data: Option<String>, rect: [u32; 4]) -> Result<String, String> {
    let app = window.app_handle().clone();
    let group = screenshot::group_of(window.label()).ok_or("not an overlay")?;
    tauri::async_runtime::spawn_blocking(move || screenshot::finish(&app, group, &action, data.as_deref(), rect)).await.map_err(|e| e.to_string())?
}

/// The last mark-up colour picked on the overlay is remembered.
#[tauri::command]
fn shot_color(app: AppHandle, color: String) -> Result<(), String> {
    let new = settings::merge(&app.state::<Store>().get(), &serde_json::json!({ "color": color }))?;
    apply(&app, new)?;
    let _ = app.emit_to(SETTINGS, EVENT_SETTINGS, ());
    Ok(())
}

#[tauri::command]
fn clipboard_write_text(text: String) -> Result<(), String> {
    clipboard::write_text(&text)
}

// ---------------------------------------------------------------- the pins

#[derive(Serialize)]
struct PinInfo {
    format: String,
    lang: &'static str,
}

#[tauri::command]
fn pin_info(app: AppHandle) -> PinInfo {
    PinInfo { format: app.state::<Store>().get().format, lang: i18n::current().code() }
}

#[tauri::command]
fn pin_close(window: WebviewWindow) {
    screenshot::pin_close(window.app_handle(), window.label());
}

/// `action`: `copy` | `save`; `data` is the picture in the chosen format for `save`.
#[tauri::command]
async fn pin_action(window: WebviewWindow, action: String, data: Option<String>) -> Result<String, String> {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    tauri::async_runtime::spawn_blocking(move || screenshot::pin_action(&app, &label, &action, data.as_deref())).await.map_err(|e| e.to_string())?
}

/// What the shell's tests share: a mock LuxShot (tauri's mock runtime, no window, no screen) and a turn
/// lock for the tests that touch process-wide state (the frozen frame, the interface language).
#[cfg(test)]
pub(crate) mod testing {
    use std::path::{Path, PathBuf};
    use std::sync::{Mutex, MutexGuard};

    use crate::hotkeys::Hotkeys;
    use crate::settings::Store;

    static TURN: Mutex<()> = Mutex::new(());

    pub fn serial() -> MutexGuard<'static, ()> {
        TURN.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A fresh folder under the system temp.
    pub fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("luxshot-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// Settings in `dir\settings.json`, screenshots saved to `dir\shots`.
    pub fn app(dir: &Path) -> tauri::App<tauri::test::MockRuntime> {
        let store = Store::load(dir.join("settings.json"));
        let mut s = store.get();
        s.dir = dir.join("shots").to_string_lossy().into_owned();
        store.put(s).unwrap();
        tauri::test::mock_builder()
            .manage(store)
            .manage(Hotkeys::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .expect("a mock app")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A command missing from build.rs is refused at run time («not allowed by ACL»), which no other test sees
    /// (they call the functions directly): every command must be declared and granted to some window.
    #[test]
    fn every_command_is_declared_and_granted() {
        let main = include_str!("main.rs");
        let start = main.find("generate_handler![").unwrap() + "generate_handler![".len();
        let handlers: Vec<&str> = main[start..start + main[start..].find(']').unwrap()].split(',').map(str::trim).filter(|s| !s.is_empty()).collect();
        let build = include_str!("../build.rs");
        let declared: Vec<&str> = build.split('"').skip(1).step_by(2).filter(|s| s.chars().all(|c| c.is_ascii_lowercase() || c == '_')).collect();
        let mut a = handlers.clone();
        let mut b = declared.clone();
        a.sort();
        b.sort();
        assert_eq!(a, b, "generate_handler! and build.rs list the same commands");
        let caps = [include_str!("../capabilities/settings.json"), include_str!("../capabilities/shot.json"), include_str!("../capabilities/pin.json")].concat();
        for c in handlers {
            let permission = format!("\"allow-{}\"", c.replace('_', "-"));
            assert!(caps.contains(&permission), "{c} is granted to no window ({permission})");
        }
    }

    /// The commands a page calls (`invoke("…")`, `call<…>("…")`), from its source.
    fn commands_in(src: &str) -> Vec<String> {
        let mut out = Vec::new();
        for word in ["invoke", "call"] {
            let mut rest = src;
            while let Some(i) = rest.find(word) {
                rest = &rest[i + word.len()..];
                let mut a = rest;
                // a generic, maybe with nested brackets: invoke<{ a: string }>("…")
                if a.starts_with('<') {
                    let mut depth = 0;
                    for (j, c) in a.char_indices() {
                        match c {
                            '<' => depth += 1,
                            '>' => {
                                depth -= 1;
                                if depth == 0 {
                                    a = &a[j + 1..];
                                    break;
                                }
                            }
                            _ => {}
                        }
                    }
                }
                if let Some(b) = a.strip_prefix("(\"")
                    && let Some(e) = b.find('"')
                    && !b[..e].is_empty()
                    && b[..e].chars().all(|c| c.is_ascii_lowercase() || c == '_')
                {
                    out.push(b[..e].to_owned());
                }
            }
        }
        out.sort();
        out.dedup();
        out
    }

    /// Each page may call only what its own window is granted (the settings, the overlays, the pins).
    #[test]
    fn each_page_calls_only_what_its_window_may() {
        let pages: [(&str, &[&str], &str); 3] = [
            ("settings", &[include_str!("../../src/settings/App.tsx"), include_str!("../../src/settings/SettingsTab.tsx"), include_str!("../../src/settings/api.ts")], include_str!("../capabilities/settings.json")),
            ("shot", &[include_str!("../../src/shot/engine.ts"), include_str!("../../src/shot/Overlay.tsx")], include_str!("../capabilities/shot.json")),
            ("pin", &[include_str!("../../src/pin/Pin.tsx")], include_str!("../capabilities/pin.json")),
        ];
        let mut seen = 0;
        for (page, sources, caps) in pages {
            for cmd in sources.iter().flat_map(|s| commands_in(s)) {
                seen += 1;
                let permission = format!("\"allow-{}\"", cmd.replace('_', "-"));
                assert!(caps.contains(&permission), "the {page} page calls {cmd}, but its window is not granted {permission}");
            }
        }
        assert!(seen >= 20, "the scan found the pages' commands ({seen})");
        assert_eq!(commands_in(r#"invoke<{ a: string }>("pin_info"); call<View>("settings_get"); callback("x"); invoke(cmd)"#), vec!["pin_info", "settings_get"]);
    }

    #[test]
    fn settings_change_saves_and_shows() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("settings");
        let app = testing::app(&dir);
        let h = app.handle();
        let patch = serde_json::json!({"format": "jpg", "after": "copy", "lang": "en", "color": "#a99bd8"});
        let new = settings::merge(&h.state::<Store>().get(), &patch).unwrap();
        apply(h, new).unwrap();
        let v = view(h);
        assert_eq!((v.lang, v.settings.format.as_str(), v.settings.after.as_str(), v.settings.color.as_str()), ("en", "jpg", "copy", "#A99BD8"));
        assert!(v.file_example.starts_with("Screenshot ") && v.file_example.ends_with(".jpg"), "{}", v.file_example);
        assert_eq!(PathBuf::from(&v.dir_path), dir.join("shots"));
        assert_eq!(v.version, h.package_info().version.to_string());
        let on_disk = settings::parse(&std::fs::read_to_string(dir.join("settings.json")).unwrap()).unwrap();
        assert_eq!(on_disk, v.settings, "the file holds what the window shows");
        let new = settings::merge(&h.state::<Store>().get(), &serde_json::json!({"lang": "ru"})).unwrap();
        apply(h, new).unwrap();
        assert_eq!(view(h).lang, "ru");
        assert!(view(h).file_example.starts_with("Скриншот "));
        assert!(settings::merge(&h.state::<Store>().get(), &serde_json::json!({"after": 5})).is_err(), "a wrong type is refused");
        i18n::set(i18n::Lang::En);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn global_keys_register_pause_and_report() {
        let _turn = testing::serial();
        let dir = testing::temp_dir("keys");
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_global_shortcut::Builder::new().build())
            .manage(Store::load(dir.join("settings.json")))
            .manage(Hotkeys::default())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .expect("a mock app");
        let h = app.handle();
        let hk = h.state::<Hotkeys>();
        // a combination nobody uses, so the test takes nothing from the person's keyboard
        let keys = settings::Keys { area: "Ctrl+Alt+Shift+F24".into(), window: String::new(), screen: String::new(), ocr: String::new() };
        hk.apply(h, &keys);
        assert_eq!(hk.status().get("area"), Some(&true), "{:?}", hk.status());
        assert_eq!(hk.status().len(), 1, "roles without a key are not reported");
        hk.pause(h, true, &keys);
        assert!(hk.is_paused());
        assert_eq!(hk.status().get("area"), Some(&true), "the window keeps showing the key while listening");
        hk.pause(h, false, &keys);
        assert!(!hk.is_paused());
        assert_eq!(hk.status().get("area"), Some(&true), "registered again");
        // a program the keys must not work in comes to the front, then leaves
        let shortcut: tauri_plugin_global_shortcut::Shortcut = keys.area.parse().unwrap();
        use tauri_plugin_global_shortcut::GlobalShortcutExt;
        assert!(h.global_shortcut().is_registered(shortcut));
        hk.hold(h, true, &keys);
        assert!(hk.is_held() && !h.global_shortcut().is_registered(shortcut), "let go: the press reaches that program");
        assert_eq!(hk.status().get("area"), Some(&true), "the settings still show the key as ours");
        hk.pause(h, false, &keys);
        assert!(!h.global_shortcut().is_registered(shortcut), "stays let go while that program is in front");
        hk.hold(h, false, &keys);
        assert!(!hk.is_held() && h.global_shortcut().is_registered(shortcut), "taken back");
        hk.hold(h, false, &keys);
        assert!(h.global_shortcut().is_registered(shortcut), "a second «left» changes nothing");
        hk.apply(h, &settings::Keys { area: String::new(), window: String::new(), screen: String::new(), ocr: String::new() });
        assert!(hk.status().is_empty(), "everything let go");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
